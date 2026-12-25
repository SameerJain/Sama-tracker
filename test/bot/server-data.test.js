import { openPage } from '../helpers/master-page.js';
import { adminSees, asOwner, fakeServer, ownerSees, signIn } from '../helpers/website.js';
import { stateDir } from '../helpers/bot.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { beforeEach } from 'node:test';
import { COMMAND_GROUPS } from '../../src/commands/groups.js';
import { BOT_ACTIONS, needsRecentLogin } from '../../src/master/levels.js';
import { deleteLeftServers, markLeft } from '../../src/master/server-data.js';
import { MESSAGE_TYPES, messageSettings } from '../../src/message-settings.js';
import { flushSave, forGuild, migrateLegacyToGuild, state } from '../../src/store.js';

const DAY = 86_400;
const now = Math.floor(Date.now() / 1000);
const server = (id) => fakeServer({ id, name: `Server ${id}` });
const files = () => ['state.json', 'state.json.bak'].map((name) => readFileSync(`${stateDir}/${name}`, 'utf8')).join('');
const confirmed = (action) => asOwner('home', action, { confirmed: true });

let home;
beforeEach(() => {
  process.env.MULTI_GUILD = 'true';
  home = Object.assign(forGuild('home'), {
    channelId: 'bots', channels: { stats: 'lookups' }, players: { 1: { userId: 1, tag: 'Homebody' } },
    messages: { sets: true, threads: 'event', language: 'es' },
  });
  Object.assign(forGuild('away'), { players: { 2: { userId: 2, tag: 'Traveler' } } });
  signIn(server('home'), server('away'));
});

test('a reset puts settings back to a new server\'s, keeps what it tracks, and lets nothing old go out', async (t) => {
  const guild = server('home');
  const set = t.mock.method(guild.commands, 'set');
  signIn(guild);
  const pause = { what: 'posts', until: null };
  home.messages.pause = pause;
  assert.match((await asOwner('home', 'reset-settings')).error, /confirm/);
  assert.equal(home.messages.threads, 'event');
  assert.deepEqual(await confirmed('reset-settings'), { said: 'Reset the settings.' });
  assert.deepEqual(home.messages.commandsOff, Object.keys(COMMAND_GROUPS));
  assert.deepEqual(Object.keys(MESSAGE_TYPES).filter((type) => home.messages[type]), []);
  assert.equal(home.messages.language, undefined);
  assert.deepEqual([home.channels, home.channelId, home.players[1].tag, home.messages.pause], [{}, 'bots', 'Homebody', pause]);
  assert.ok(home.messages.enabledAt.sets >= now);
  assert.equal(state.guilds.away.messages.commandsOff, undefined);
  assert.equal(set.mock.callCount(), 1, 'discord gets the shorter command list');
});

test('a reset keeps an ended trial\'s pause, since a pause that\'s on stays', async () => {
  home.messages.trialEnds = now - 60;
  await confirmed('reset-settings');
  assert.equal(home.messages.trialEnds, now - 60);
  // a trial that hasn't ended isn't a pause yet, so the reset clears it like any other setting
  home.messages.trialEnds = now + 3600;
  await confirmed('reset-settings');
  assert.equal(home.messages.trialEnds, undefined);
});

test('a single-server build resets to everything on, since it belongs to whoever set it up', async () => {
  delete process.env.MULTI_GUILD;
  state.messages = { sets: false, commandsOff: ['fun'] };
  state.players = { 5: { userId: 5, tag: 'Solo' } };
  await confirmed('reset-settings');
  assert.deepEqual([messageSettings().commandsOff, messageSettings().sets, state.players[5].tag], [[], true, 'Solo']);
  await confirmed('delete-server');
  assert.deepEqual([state.players, state.messages], [{}, {}]);
});

test('deleting a server clears it from the file and its backup, and a server it\'s still in starts over quiet', async () => {
  // what a single-server build left on the root would come back on the next start
  state.players = { 1: { userId: 1, tag: 'Homebody' } };
  flushSave();
  assert.match((await asOwner('home', 'delete-server')).error, /confirm/);
  assert.match(files(), /Homebody/);
  assert.equal((await confirmed('delete-server')).said, 'Deleted everything saved for this server.');
  assert.doesNotMatch(files(), /Homebody/);
  assert.match(files(), /Traveler/);
  assert.deepEqual(state.guilds.home.messages.commandsOff, Object.keys(COMMAND_GROUPS));
  assert.deepEqual(migrateLegacyToGuild('home').players, {});
});

test('discord turning down the new command list still says what was saved', async (t) => {
  t.mock.method(console, 'error', () => {});
  signIn(fakeServer({ commands: { set: async () => { throw new Error('discord said no'); } } }));
  assert.match((await confirmed('delete-server')).said, /^Deleted everything.*didn't take the new command list/);
});

test('a server the bot left keeps its name and data until the number of days on the website', async (t) => {
  const logged = t.mock.method(console, 'log', () => {});
  markLeft('away', 'Road Trip');
  markLeft('away', 'Renamed');
  markLeft('nowhere', 'Never saved');
  assert.equal('nowhere' in state.guilds, false);
  signIn(server('home'));
  const { left } = state.guilds.away;
  const { servers } = await adminSees();
  assert.deepEqual(servers.map(({ name, here, left: gone }) => [name, here, gone]), [['Server home', true, null], ['Road Trip (left)', false, left]]);
  assert.equal((await ownerSees('away')).name, 'Road Trip (left)');

  const guilds = new Map([['home', {}]]);
  deleteLeftServers(guilds, left.at + 89 * DAY);
  assert.ok(state.guilds.away, 'three months unless the owner picked less');
  // start.gg's terms don't allow keeping it for good, which used to be a choice
  for (const days of ['0', '7', undefined]) assert.match((await asOwner('home', 'retention', { days })).error, /Pick how long/);
  assert.ok((await asOwner('home', 'retention', { days: '30' })).said);
  assert.deepEqual(state.retention, { days: 30 });
  deleteLeftServers(guilds, left.at + 29 * DAY);
  deleteLeftServers(new Map([['away', {}]]), left.at + 31 * DAY);
  assert.ok(state.guilds.away, 'not early, and not one it\'s back in');
  // once discord has answered, an empty list means the bot is in no servers at all, which still counts
  deleteLeftServers(new Map(), left.at + 31 * DAY);
  assert.deepEqual(Object.keys(state.guilds), ['home']);
  assert.deepEqual(logged.mock.calls.map(({ arguments: [line] }) => line).filter((line) => !line.startsWith('website: ')), [
    'deleted the saved data of Road Trip, 30 days after the bot left',
  ]);
});

test('deleting a server the bot already left leaves no entry behind', async () => {
  markLeft('away');
  signIn(server('home'));
  assert.equal((await adminSees()).servers.at(-1).name, 'away (left)');
  await asOwner('away', 'delete-server', { confirmed: true });
  assert.deepEqual(Object.keys(state.guilds), ['home']);
});

test('the owner can download everything but the logins, and nobody else can', async (t) => {
  const { files: downloads, doc, click, said } = await openPage('/admin/controls');
  const made = t.mock.method(doc, 'createElement');
  await click('[data-act="download-everything"]');
  assert.match(made.mock.calls[0].result.download, /^sama-tracker-\d{4}-\d\d-\d\d\.json$/);
  const copy = JSON.parse(await downloads[0].text());
  assert.deepEqual([copy.guilds.home.players[1].tag, copy.guilds.away.players[2].tag, copy.webSessions], ['Homebody', 'Traveler', undefined]);
  assert.match(said(), /Downloaded a copy of everything saved/);
  assert.equal(state.audit[0].what, 'Downloaded a copy of everything saved');
  assert.deepEqual([BOT_ACTIONS['download-everything'], needsRecentLogin('download-everything', {})], ['owner', true]);
});

test('the page asks before a reset, Cancel changes nothing, and a copy has only this server\'s data', async (t) => {
  const { $, files: downloads, doc, click } = await openPage('/servers/home/settings');
  const made = t.mock.method(doc, 'createElement');
  await click('[data-act="reset-settings"]');
  assert.match($('out').innerHTML, /Reset the settings of Server home\?/);
  await click('[data-act="cancel"]');
  assert.equal($('out').innerHTML, '');
  await click('[data-act="export-server"]');
  assert.match(made.mock.calls[0].result.download, /^sama-tracker-home-\d{4}-\d\d-\d\d\.json$/);
  const copy = await downloads[0].text();
  assert.deepEqual([JSON.parse(copy).players[1].tag, JSON.parse(copy).messages.threads], ['Homebody', 'event']);
  assert.doesNotMatch(copy, /Traveler|"guilds"/);
  await click('[data-act="reset-settings"]');
  await click('[data-confirmed="yes"]');
  assert.match($('out').innerHTML, /Reset the settings\./);
  assert.equal(home.messages.threads, undefined);
});
