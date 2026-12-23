// start.gg answers with missing, null and half-filled parts now and then, and none of them may stop a check or a command
import assert from 'node:assert/strict';
import test from 'node:test';
import { mockApi } from '../helpers/startgg.js';
import { state } from '../../src/store.js';
import * as startgg from '../../src/startgg/index.js';
import * as tracker from '../../src/tracker/index.js';

const now = Math.floor(Date.now() / 1000);
const event = {
  name: 'Ultimate Singles', slug: 'tournament/local/event/singles', videogame: { id: 1386, displayName: 'Ultimate' },
  tournament: { name: 'Local', slug: 'tournament/local', isOnline: false, images: [] },
};
const slot = (id, name) => ({
  entrant: { id, name, initialSeedNum: null, participants: [{ player: { id: id * 10 } }] }, standing: { stats: null },
});
const setNode = (id, extra) => ({
  id, state: 3, completedAt: now - 60, updatedAt: now - 60, fullRoundText: 'Winners Final',
  winnerId: null, stream: null, event, slots: [{ ...slot(1, 'Crew'), standing: null }, slot(2, 'Rival')], games: [], ...extra,
});
const newSets = () => startgg.getSets([10], { since: now - 3600 });
const answerWith = (...nodes) => mockApi(() => ({ p10: { sets: { nodes } } }));

test('a reply with parts missing reads as nothing found', async () => {
  for (const data of [null, {}, { p10: { sets: null } }, { p10: { sets: { nodes: null } } }]) {
    mockApi(() => data);
    assert.deepEqual(await newSets(), []);
  }
  mockApi(() => ({ tournament: null, event: null }));
  assert.equal(await startgg.getRegistration('missing'), null);
  assert.deepEqual(await startgg.getDoublesEvents({ userId: 1, playerId: 10 }, [50]), new Map());
  mockApi(() => ({ player: { sets: { pageInfo: { totalPages: 5 }, nodes: [] } } }));
  assert.deepEqual(await startgg.getSetHistory(10, 3), { totalPages: 5, sets: [] });
  // a set start.gg doesn't know drops its button cleanly
  mockApi(() => ({}));
  assert.equal((await startgg.getSetStates(['9100'])).get('9100'), null);
});

test('a set with no winner, seeds or scores comes back with nulls', async () => {
  answerWith(setNode('1', { games: [{ winnerId: null, selections: [{ entrant: { id: 1 }, character: null }] }] }));
  const [set] = await newSets();
  assert.equal(set.winnerId, null);
  assert.equal(set.vod, null);
  assert.deepEqual(set.sides.map(({ seed, score }) => [seed, score]), [[null, null], [null, null]]);
  assert.deepEqual(set.sides[0].characters, []);
});

test('sets with no event, one slot or no entrant are left out', async () => {
  const nobody = { entrant: null, standing: null };
  answerWith(
    setNode('kept'), setNode('no-event', { event: null }), setNode('one-slot', { slots: [slot(1, 'Crew')] }),
    setNode('no-entrant', { slots: [nobody, slot(2, 'Rival')] }),
  );
  assert.deepEqual((await newSets()).map(({ id }) => id), ['kept']);
});

test('a set with no winner still posts, with no upset line', async () => {
  Object.assign(state, {
    players: { 1: { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew', setResults: true, lastCheck: now - 3600 } },
    messages: {}, posted: [], dqs: [], tournaments: {},
  });
  answerWith(setNode('801'));
  const sent = [];
  await tracker.postNewSets({ id: 'posts', send: async (payload) => { sent.push(payload); return { id: 'm1', channelId: 'posts' }; } });
  assert.equal(sent.length, 1);
  const { title, description } = sent[0].embeds[0].data;
  assert.equal(title, 'Set result · W · Crew vs Rival · L');
  assert.doesNotMatch(description ?? '', /upset/i);
  assert.deepEqual(state.posted, ['801']);
});

test('120 sets are looked up 50 to a request, and each comes back under its own id', async () => {
  const ids = Array.from({ length: 120 }, (_, i) => String(9000 + i));
  let requests = 0;
  mockApi(({ query }) => {
    requests++;
    return Object.fromEntries([...query.matchAll(/s(\d+): set\(id/g)].map(([, id]) => [`s${id}`, { state: 3 }]));
  });
  const states = await startgg.getSetStates(ids);
  assert.ok(ids.every((id) => states.get(id) === 3));
  assert.equal(requests, 3);
});
