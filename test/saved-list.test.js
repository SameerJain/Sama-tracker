import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mockApi, crewPlayer, tracked, event, node, result, playedThisWeek } from './fixtures.js';

const directory = mkdtempSync(join(tmpdir(), 'sama-saved-list-'));
process.env.STATE_DIR = directory;
// the fun posts would call Claude on import
delete process.env.ANTHROPIC_API_KEY;
const { state } = await import('../src/store.js');
const embeds = await import('../src/embeds/index.js');
const { colors } = await import('../src/embeds/shared.js');
const tracker = await import('../src/tracker.js');
const settings = await import('../src/message-settings.js');
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });

const now = Math.floor(Date.now() / 1000);
// Active is on the list, Opponent is tracked but isn't
const opponent = { userId: 2, playerId: 99, tag: 'Opponent', slug: 'user/opponent' };
const list = (posts, userIds = [1]) => { state.savedList = { name: 'Buffalo', userIds, posts }; };

beforeEach(() => {
  state.players = { 1: { ...crewPlayer, lastCheck: now - 600 }, 2: { ...opponent, lastCheck: now - 600 } };
  state.messages = {};
  state.tournaments = {};
  state.posted = [];
  state.dqs = [];
  state.streamed = [];
  state.weeklyRecap = undefined;
  state.savedList = { name: null, userIds: [], posts: [] };
});

test('a post narrowed to the list covers only tracked players on it, and the rest cover everyone tracked', () => {
  assert.deepEqual(Object.keys(settings.playersFor('sets')), ['1', '2']);
  // someone untracked stays saved but doesn't count
  list(['sets'], [1, 3]);
  assert.deepEqual(Object.keys(settings.playersFor('sets')), ['1']);
  assert.deepEqual(Object.keys(settings.playersFor('streams')), ['1', '2']);
  const set = (playerId) => ({ sides: [{ playerIds: [playerId] }, { playerIds: [50] }] });
  assert.equal(settings.setCounts('sets', set(10)), true);
  assert.equal(settings.setCounts('sets', set(99)), false);
  assert.equal(settings.setCounts('streams', set(99)), true);
  // an old file with no list reads as an empty one
  delete state.savedList;
  assert.deepEqual(settings.savedList(), { name: null, userIds: [], posts: [] });
});

test('set result colors narrowed to the list go by how someone on it did', () => {
  const card = (won) => {
    const set = result('c', 100, [10, 'Active', 2], [99, 'Opponent', 3], won, won ? [2, 1] : [1, 2]);
    return embeds.setResult({ ...set, event: { ...set.event, name: 'Singles' }, sides: set.sides.map((side) => ({ ...side, characters: [] })) }, state.players, settings.resultColors()).data.color;
  };
  state.messages = { setColors: true };
  // two tracked players meeting
  assert.equal(card(true), colors.clash);
  list(['colors']);
  assert.equal(card(true), colors.win);
  assert.equal(card(false), colors.loss);
  list(['colors'], [2]);
  assert.equal(card(true), colors.loss);
});

// tracked, but in none of the sets these tests play
const other = { userId: 3, playerId: 30, tag: 'Other', slug: 'user/other' };

test('set results narrowed to the list skip sets with nobody from it, and still mark them seen', async () => {
  state.players[3] = { ...other, lastCheck: now - 600 };
  list(['sets'], [3]);
  // Active against Opponent, neither on the list
  mockApi(() => ({ p10: { sets: { nodes: [{ ...node('skipped', now - 300), state: 3, updatedAt: now - 300 }] } }, p99: { sets: { nodes: [] } }, p30: { sets: { nodes: [] } } }));
  const sent = [];
  await tracker.postNewSets({ send: async (payload) => { sent.push(payload); return { id: 'm1', channelId: 'c1' }; } });
  assert.equal(sent.length, 0);
  assert.ok(state.posted.includes('skipped'));

  list([], [3]);
  mockApi(() => ({ p10: { sets: { nodes: [{ ...node('posted', now - 200), state: 3, updatedAt: now - 200 }] } }, p99: { sets: { nodes: [] } }, p30: { sets: { nodes: [] } } }));
  await tracker.postNewSets({ send: async (payload) => { sent.push(payload); return { id: 'm2', channelId: 'c1' }; } });
  assert.equal(sent.length, 1);
});

test('stream alerts narrowed to the list skip sets with nobody from it, even at a tracked tournament', async () => {
  state.tournaments = { 1: { id: 1, name: 'Local', startAt: now - 3600, endAt: now + 3600, tracked, entries: [{ userId: 1 }] } };
  const onStream = { ...node('onstream', null), state: 2, updatedAt: now, stream: null };
  mockApi(({ query }) => (query.includes('streamQueue')
    ? { tournament: { streamQueue: [{ stream: { streamName: 'iamdoomslug', streamSource: 'TWITCH' }, sets: [onStream] }] } }
    : { p10: { sets: { nodes: [] } }, p99: { sets: { nodes: [] } }, p30: { sets: { nodes: [] } } }));
  const sent = [];
  const channel = { send: async (payload) => sent.push(payload) };
  state.players[3] = { ...other, lastCheck: now - 600 };
  list(['streams'], [3]);
  await tracker.postStreamAlerts(channel, 0);
  assert.equal(sent.length, 0);

  list(['streams'], [1]);
  await tracker.postStreamAlerts(channel, 0);
  assert.equal(sent.length, 1);
  assert.match(JSON.stringify(sent[0].embeds), /twitch\.tv\/iamdoomslug/);
});

test('crew placements narrowed to the list only show the people on it and their upsets', async () => {
  const entries = [1, 2].map((userId) => ({ userId, eventId: 501, event: 'Singles', eventSlug: event.slug, entrants: 32, started: true, done: true, placement: userId * 3, final: true }));
  const upset = (userId, name) => ({ setId: `u${userId}`, eventSlug: event.slug, winnerUserId: userId, winnerName: name, winnerSeed: 20, loserName: 'Seed', loserSeed: 1, factor: 5 });
  const tournament = () => ({ name: 'Local', slug: 'tournament/local', startAt: now - 14 * 3600, endAt: now - 13 * 3600, entries, notableUpsets: [upset(1, 'Active'), upset(2, 'Opponent')] });
  const sent = [];
  const channel = { send: async (payload) => sent.push(payload) };
  state.messages = { top8: false };
  await tracker.postResults(tournament(), channel);
  assert.match(sent[0].embeds[0].data.description, /Active[\s\S]*Opponent/);

  list(['placements']);
  await tracker.postResults(tournament(), channel);
  const description = sent[1].embeds[0].data.description;
  assert.match(description, /Active/);
  assert.doesNotMatch(description, /Opponent/);
  assert.match(description, /Notable upset/);
});

test('the weekly recap narrowed to the list only looks at the people on it', async () => {
  const until = Date.parse('2026-10-26T01:00:00Z') / 1000;
  const asked = [];
  mockApi(({ query }) => {
    if (query.includes('nodes { id }')) {
      asked.push(...[...query.matchAll(/p(\d+): player/g)].map(([, id]) => Number(id)));
      return playedThisWeek(query, []);
    }
    return {};
  });
  list(['recap']);
  await tracker.postWeeklyRecap({ send: async () => assert.fail('nobody played') }, until);
  assert.deepEqual(asked, [10]);
});
