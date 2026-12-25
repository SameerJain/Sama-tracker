// /wrapped is only open from december 16 through january 31, by the server's clock, and counts results as they come in
import { openPage } from '../helpers/master-page.js';
import { BOT_CHANNEL, asOwner, ownerSees, signInToBuffalo } from '../helpers/website.js';
import { mockApi } from '../helpers/startgg.js';
import { descriptions, node } from '../helpers/fixtures.js';
import { fakeInteraction, replies } from '../helpers/interaction.js';
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { state } from '../../src/store.js';
import { availableCommands } from '../../src/commands/definitions.js';
import { handleCommand } from '../../src/commands/index.js';
import { followWrappedSeason } from '../../src/commands/picker.js';
import { setRequestGap } from '../../src/startgg/index.js';
import { wrappedYear } from '../../src/stats/reports.js';

const at = (text) => Date.parse(text);
const JULY = at('2027-07-01T12:00:00Z');
const DECEMBER = at('2026-12-20T12:00:00Z');
const JANUARY = at('2027-01-10T12:00:00Z');
const CLOSED = 'Wrapped is only open from December 16 through January 31.';

let server;
function setClock(t, now) {
  t.mock.timers.enable({ apis: ['Date'], now });
  // the clock goes back after each test, and start.gg's line would wait for this one
  t.after(() => setRequestGap(0));
  ({ server } = signInToBuffalo());
  state.channelId = BOT_CHANNEL;
}
beforeEach(() => { state.messages = {}; });

async function say(command, values, extra = {}) {
  const run = fakeInteraction(command, { values, ...extra });
  await handleCommand(run);
  return replies(run);
}
const isOffered = () => availableCommands().some(({ name }) => name === 'wrapped');

test('it opens and closes at midnight where the server is, and january wraps up the year before', () => {
  const zone = 'America/New_York';
  const year = (text) => wrappedYear(zone, at(text) / 1000);
  assert.deepEqual(['2026-12-16T04:59:59Z', '2026-12-16T05:00:00Z', '2027-01-01T04:59:59Z', '2027-01-01T05:00:00Z', '2027-02-01T04:59:59Z', '2027-02-01T05:00:00Z'].map(year),
    [null, 'year', 'year', 'last-year', 'last-year', null]);
});

test('outside its dates nobody can run it or turn it on, and a switch left on is kept', async (t) => {
  setClock(t, JULY);
  assert.equal(isOffered(), false);
  assert.equal((await say('wrapped', {}))[0].content, CLOSED);
  assert.equal((await say('t-o feature-select', { group: 'wrapped', on: true }))[0].content, CLOSED);
  assert.match((await say('t-o feature-select', {}))[0].content, /\*\*Wrapped:\*\* off/i);
  assert.equal((await asOwner('home', 'command', { name: 'wrapped', values: {}, discord: false })).error, CLOSED);
  // another group's switch leaves it alone
  await say('t-o feature-select', { group: 'fun', on: false });
  assert.deepEqual(state.messages.commandsOff, ['fun']);
  // it can still be turned off ahead of december
  await say('t-o feature-select', { group: 'wrapped', on: false });
  assert.deepEqual(state.messages.commandsOff, ['fun', 'wrapped']);

  t.mock.timers.setTime(at('2027-12-16T12:00:00Z'));
  await say('t-o feature-select', { group: 'wrapped', on: true });
  assert.deepEqual([state.messages.commandsOff, isOffered()], [['fun'], true]);
});

test('the website locks its switch and its page outside its dates', async (t) => {
  setClock(t, JULY);
  const look = async () => {
    const page = await openPage('/servers/home/features');
    const toggle = page.find('[data-group-switch="wrapped"]');
    const shown = [toggle.checked, toggle.hasAttribute('disabled')];
    await page.visit('/servers/home/commands/wrapped');
    return [...shown, /id="here"[^>]* hidden/.test(page.view()), /Only open from December 16 through January 31\./.test(page.view())];
  };
  assert.deepEqual(await look(), [false, true, true, true]);
  t.mock.timers.setTime(at('2027-12-20T12:00:00Z'));
  assert.equal((await ownerSees()).allowed.wrapped, true);
  assert.deepEqual(await look(), [true, false, false, false]);
});

test('each run asks start.gg again, so a result counts as soon as it has one', async (t) => {
  setClock(t, DECEMBER);
  state.links = { me: { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew', discordId: 'me' } };
  const played = DECEMBER / 1000 - 3600;
  let finished = 1;
  mockApi(({ query }) => {
    const pageInfo = { totalPages: 1 };
    if (query.includes('events(query:')) {
      return { user: { events: { pageInfo, nodes: Array.from({ length: finished }, (_, i) => ({
        name: 'Singles', slug: `tournament/t${i}/event/singles`, startAt: played, numEntrants: 20, state: 'COMPLETED', videogame: { id: 1386, displayName: 'Ultimate' },
        tournament: { name: `T${i}` }, userEntrant: { initialSeedNum: 4, isDisqualified: false, standing: { placement: 3 } },
      })) } } };
    }
    return { player: { sets: { pageInfo, nodes: Array.from({ length: finished }, (_, i) => node(`s${i}`, played + i)) } } };
  });
  const card = async () => descriptions((await say('wrapped', {}, { user: 'me' })).at(-1).embeds);
  assert.match(await card(), /\*\*Tournaments:\*\* 1\n[^]*\*\*Sets:\*\* 1-0[^]*Up to date as of/);
  finished = 2;
  assert.match(await card(), /\*\*Tournaments:\*\* 2\n[^]*\*\*Sets:\*\* 2-0/);

  // in january it's still about the year that just ended, which is over
  t.mock.timers.setTime(JANUARY);
  const over = await card();
  assert.match(over, /\*\*Tournaments:\*\* 2\n/);
  assert.doesNotMatch(over, /Up to date as of/);
});

test('it joins Discord\'s command list and leaves it on the day, and tries again when Discord says no', async (t) => {
  // from whichever side of the dates this file started on to the other and back
  const isOpen = (now) => Boolean(wrappedYear('America/New_York', now / 1000));
  const [here, there] = isOpen(Date.now()) ? [DECEMBER, JULY] : [JULY, DECEMBER];
  setClock(t, here);
  let up = true;
  const set = t.mock.method(server.commands, 'set', async () => { if (!up) throw new Error('discord is down'); });
  const sent = () => set.mock.calls.map(({ arguments: [list] }) => list.some(({ name }) => name === 'wrapped'));
  await followWrappedSeason(undefined);
  await followWrappedSeason(server);
  assert.deepEqual(sent(), []);

  t.mock.timers.setTime(there);
  t.mock.method(console, 'error', () => {});
  up = false;
  await followWrappedSeason(server);
  up = true;
  await followWrappedSeason(server);
  await followWrappedSeason(server);
  assert.deepEqual(sent(), [isOpen(there), isOpen(there)]);
  t.mock.timers.setTime(here);
  await followWrappedSeason(server);
  assert.deepEqual(sent().at(-1), isOpen(here));
});
