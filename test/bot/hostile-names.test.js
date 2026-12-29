// anyone can name themselves or a tournament anything on start.gg, so a name never pings, formats a message or runs as code
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fakeInteraction, replies } from '../helpers/interaction.js';
import { mockApi } from '../helpers/startgg.js';
import { state } from '../../src/store.js';
import * as startgg from '../../src/startgg/index.js';
import * as embeds from '../../src/embeds/index.js';
import { handleCommand } from '../../src/commands/index.js';
import { sendEmbeds } from '../../src/commands/replies.js';
import { post } from '../../src/fun/index.js';

const now = Math.floor(Date.now() / 1000);
const NO_PINGS = { parse: [] };

beforeEach(() => {
  Object.assign(state, { players: {}, links: {}, tournaments: {}, socials: [], regWarned: [] });
});

async function run(command, values) {
  const interaction = fakeInteraction(command, { values });
  await handleCommand(interaction);
  return replies(interaction).at(-1);
}

test('a tournament name with @everyone and backticks pings nobody and stays inside its code span', async () => {
  mockApi(() => ({ tournament: null }));
  const notFound = await run('who-registered', { tournament: '@everyone`broke' });
  assert.deepEqual(notFound.allowedMentions, NO_PINGS);
  assert.match(notFound.content, /everyonebroke/);

  mockApi(() => ({
    tournament: {
      id: 5, name: '@everyone closed', slug: 'tournament/evil', registrationClosesAt: now - 10, isRegistrationOpen: false,
      numAttendees: 0, events: [],
    },
  }));
  const closed = await run('registration-warn', { tournament: 'evil', user: { id: 'u9', bot: false, displayName: 'U' } });
  assert.match(closed.content, /closed/);
  assert.deepEqual(closed.allowedMentions, NO_PINGS);
});

test('a profile that breaks out of its code span or carries graphql is only ever a name nobody has', async () => {
  mockApi(() => ({ user: null }));
  for (const profile of ['a`b`c', 'a){evil}']) {
    const { content, allowedMentions } = await run('player-track add', { profile });
    assert.match(content, /Couldn't find/);
    assert.ok(!content.includes('a`b`c'));
    assert.deepEqual(allowedMentions, NO_PINGS);
  }
});

test('a start.gg id with graphql in it never reaches the query', async () => {
  globalThis.fetch = () => assert.fail('a bad id reached start.gg');
  await assert.rejects(startgg.getSetStates(['1) { evil }']), /bad start\.gg id/);
  await assert.rejects(startgg.getProfiles(['__proto__']), /bad start\.gg id/);
  await assert.rejects(startgg.getSetsById(['10\nquery']), /bad start\.gg id/);
});

test('/player-track remove escapes the tag in its question', async () => {
  state.players = { 9: { userId: 9, playerId: 90, tag: '@everyone *boss*', slug: 'user/evil', lastCheck: now } };
  const question = await run('player-track remove', { player: '9' });
  assert.deepEqual(question.allowedMentions, NO_PINGS);
  assert.ok(!question.content.includes('@everyone *boss*'));
});

test('1,000 tracked players with long tags fit discord\'s limits and ping nobody', async () => {
  state.players = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => {
    const userId = 1000 + i;
    return [userId, { userId, playerId: userId * 10, tag: `@everyone Player ${i} ${'x'.repeat(80)}`, slug: `user/p${i}`, lastCheck: now }];
  }));
  const interaction = fakeInteraction('list');
  await sendEmbeds(interaction, embeds.trackedList(state.players, 0, {}));
  const said = replies(interaction);
  assert.ok(said.length > 1);
  for (const { embeds: cards, allowedMentions } of said) {
    const sizes = cards.map(({ data }) => data.description?.length ?? 0);
    assert.ok(sizes.every((size) => size <= 4096));
    assert.ok(sizes.reduce((sum, size) => sum + size, 0) <= 6000);
    assert.deepEqual(allowedMentions, NO_PINGS);
  }
});

test('a saved social link that isn\'t a link shows as text', () => {
  const [card] = embeds.socials([{ name: 'Broken', url: 'not a url at all {{{' }]);
  assert.equal(card.data.description, '**Broken** · not a url at all {{{');
});

test('a stream name with spaces and parens still links', () => {
  const side = (id, name) => ({ id, name, seed: id, playerIds: [id * 10], characters: [], vod: null });
  const card = embeds.onStream({
    id: 1, winnerId: 1, completedAt: now, fullRoundText: 'Winners Final',
    event: {
      name: 'Ultimate Singles', slug: 'tournament/local/event/singles', videogame: { id: 1386, displayName: 'Ultimate' },
      tournament: { name: 'Local', slug: 'tournament/local', images: [] },
    },
    stream: { streamName: 'my stream (live)', streamSource: 'TWITCH' },
    sides: [side(1, 'Crew'), side(2, 'Rival')],
  }, { 1: { userId: 1, playerId: 10, tag: 'Crew' } });
  const { value } = card.data.fields.find(({ name }) => name === 'Watch');
  assert.match(value, /twitch\.tv\/my%20stream/);
});

test('a fun post never pings, even when Claude quotes @everyone', async () => {
  const interaction = fakeInteraction('melee');
  await post(interaction, {
    name: 'melee', line: 'wavedash', enabled: true,
    takePost: async () => ({ text: '@everyone', screenshot: { name: 'wiki', page: 'https://example.com' }, image: { name: 'x.png' } }),
    format: () => ({ content: '@everyone look at this', embeds: [] }),
  });
  assert.deepEqual(replies(interaction)[0].allowedMentions, NO_PINGS);
});

const LINK = '[Free Nitro](https://evil.example)';
const side = (id, name) => ({ id, name, seed: id, playerIds: [id * 10], characters: [], codes: [], score: id === 1 ? 3 : 2 });
const played = (a, b, more) => ({
  id: 1, winnerId: 1, completedAt: now, round: 'Winners Final', sides: [side(1, a), side(2, b)],
  event: { name: 'Doubles', slug: 'tournament/local/event/doubles', tournament: { name: 'Local', slug: 'tournament/local', images: [] } }, ...more,
});

test('a name written like a link never shows as one, on its own or inside a real link', () => {
  const card = embeds.setResult(played(LINK, 'B'), {});
  assert.match(card.data.title, /\\\[Free Nitro\\\]\(https/);
  // discord reads an escaped bracket in a link's text as its end, so they come out there
  const [list] = embeds.trackedList({ 1: { userId: 1, tag: 'click](https://evil.example) [x', slug: 'user/abcd' } }, 0, {});
  assert.ok(list.data.description.includes('[click(https://evil.example) x](https://www.start.gg/user/abcd)'), list.data.description);
});

test('every name goes through the escape that knows about links', () => {
  const root = new URL('../../src/', import.meta.url);
  const direct = readdirSync(root, { recursive: true }).filter((file) => file.endsWith('.js'))
    .filter((file) => /import \{[^}]*\bescapeMarkdown\b[^}]*\} from 'discord\.js'/.test(readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8')));
  assert.deepEqual(direct, ['format.js']);
});

test('two teams with long names still fit a card\'s title', () => {
  const set = played('_'.repeat(100), 'x'.repeat(120), { stream: { streamName: 's', streamSource: 'TWITCH' } });
  for (const card of ['setResult', 'matchCall', 'nextOpponent', 'onStream']) {
    const { title } = embeds[card](set, {}).data;
    assert.ok(title.length > 128 && title.length <= 256, `${card} ${title.length}`);
  }
});
