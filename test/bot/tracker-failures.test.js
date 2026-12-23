import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { RESTJSONErrorCodes } from 'discord.js';
import '../helpers/startgg.js';

// the background loops never take the bot down: start.gg being out or a send failing gets logged, leaves that one
// item for the next check, and everything else still goes
process.env.CHANNEL_ID = 'posts';
const { onSave, state } = await import('../../src/store.js');
const tracker = await import('../../src/tracker/index.js');
const { trackedFor } = await import('../../src/tracker/saved-tournament.js');
const startgg = await import('../../src/startgg/index.js');

const now = () => Math.floor(Date.now() / 1000);
const local = () => ({ name: 'Local', slug: 'tournament/local', images: [], startAt: now() - 3600, endAt: now() + 3600 });
const node = (id, setState = 6) => ({
  id, state: setState, completedAt: setState === 3 ? now() : null, updatedAt: now(), winnerId: setState === 3 ? 10 : null, fullRoundText: 'Winners round 2', round: 2,
  stream: { streamName: 'example', streamSource: 'TWITCH' },
  event: { id: 601, name: 'Singles', slug: 'tournament/local/event/singles', videogame: { displayName: 'Ultimate' }, tournament: local() },
  slots: [10, 99].map((player, i) => ({
    entrant: { id: player, name: i ? 'Opponent' : 'Active', initialSeedNum: i + 1, participants: [{ player: { id: player } }] },
    standing: setState === 3 ? { stats: { score: { value: i ? 1 : 2 } } } : null,
  })),
});
const trackedLocal = (more = {}) => ({
  id: 5, name: 'Local', slug: 'tournament/local', startAt: now() - 3600, endAt: now() + 3600, entries: [], userIds: [],
  events: [{ id: 601, name: 'Singles', slug: 'tournament/local/event/singles', state: 'ACTIVE', numEntrants: 32 }],
  tracked: { by: 'manual', at: now(), posts: {} }, lastCheck: now() - 120, ...more,
});

// start.gg answering with an error, or with whatever a test gives it
const down = () => { globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ errors: [{ message: 'start.gg says no' }] }) }); };
const answers = (data) => { globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data }) }); };

const logs = (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  return said;
};
const refusing = () => ({ id: 'posts', send: async () => { throw new Error('Discord said no'); } });
const posting = () => {
  const channel = { id: 'posts', sent: [], send: async (message) => { channel.sent.push(message); return { id: `m${channel.sent.length}`, channelId: 'posts' }; } };
  return channel;
};

beforeEach(() => {
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Active', slug: 'user/active', discordId: 'fan', lastCheck: now() - 120, setResults: true, streamAlerts: true } };
  state.messages = {};
  state.links = {};
  Object.assign(state, {
    posted: [], dqs: [], streamed: [], streamPinged: [], called: [], callPosts: [], callPings: [], streamPings: [], nextPings: [], nextPosted: [], nextPosts: [],
    resultPosts: [], tournaments: {}, threads: {}, buttons: [],
  });
});

test('a head to head button stays put while start.gg can\'t say if its set is over', async (t) => {
  const said = logs(t);
  down();
  state.buttons = [{ setId: '1', channelId: 'posts', messageId: 'm', at: now() }];
  await tracker.clearFinishedButtons(posting());
  assert.match(said.join('\n'), /checking sets with buttons failed/);
  assert.equal(state.buttons.length, 1);
});

test('a stream check logs what start.gg won\'t answer, players and queues alike', async (t) => {
  const said = logs(t);
  down();
  state.tournaments = { 5: trackedLocal() };
  await tracker.postStreamAlerts(posting(), 0);
  const log = said.join('\n');
  assert.match(log, /checking streams failed/);
  assert.match(log, /checking stream queue at Local failed/);
});

test('an old stream alert with no record of who it pinged isn\'t replayed', async (t) => {
  logs(t);
  answers({ p10: { sets: { nodes: [node('s1', 2)] } } });
  state.streamPings = ['fan'];
  state.streamed = ['s1'];
  const channel = posting();
  await tracker.postStreamAlerts(channel, 0);
  assert.equal(channel.sent.length, 0);
  assert.deepEqual(state.streamPinged, [{ setId: 's1', discordIds: ['fan'] }]);
});

test('a stream alert that won\'t send waits for the next check, new set or new ping', async (t) => {
  const said = logs(t);
  answers({ p10: { sets: { nodes: [node('s1', 2)] } } });
  state.streamPings = ['fan'];
  await tracker.postStreamAlerts(refusing(), 0);
  assert.match(said.join('\n'), /posting a stream alert for s1 failed/);
  assert.deepEqual(state.streamed, []);
  state.streamed = ['s1'];
  state.streamPinged = [{ setId: 's1', discordIds: [] }];
  said.length = 0;
  await tracker.postStreamAlerts(refusing(), 0);
  assert.match(said.join('\n'), /posting a stream alert for s1 failed/);
  assert.deepEqual(state.streamPinged[0].discordIds, []);
});

test('match calls log a failed check and leave a failed send for the next one', async (t) => {
  const said = logs(t);
  state.callPings = ['fan'];
  down();
  await tracker.postMatchCalls(posting());
  assert.match(said.join('\n'), /checking match calls failed/);

  said.length = 0;
  answers({ p10: { sets: { nodes: [node('c1')] } } });
  await tracker.postMatchCalls(refusing());
  assert.match(said.join('\n'), /posting a match call for c1 failed/);
  assert.deepEqual(state.called, []);

  // someone who turned pings on since gets one, and a failed send keeps them waiting for it
  said.length = 0;
  state.called = ['c1'];
  state.callPosts = [{ setId: 'c1', discordIds: [], calledAt: now() }];
  await tracker.postMatchCalls(refusing());
  assert.match(said.join('\n'), /posting a match call for c1 failed/);
  assert.deepEqual(state.callPosts[0].discordIds, []);
});

test('a tracked tournament\'s match calls fail one tournament or one set at a time', async (t) => {
  const said = logs(t);
  state.tournaments = { 5: trackedLocal({ tracked: { by: 'manual', at: now(), posts: { calls: true } } }) };
  down();
  await tracker.postMatchCalls(posting());
  assert.match(said.join('\n'), /checking match calls at Local failed/);

  said.length = 0;
  answers({ e601: { sets: { pageInfo: { totalPages: 1 }, nodes: [node('c2')] } } });
  await tracker.postMatchCalls(refusing());
  assert.match(said.join('\n'), /posting a match call for c2 failed/);
  assert.deepEqual(state.called, []);
});

test('next opponents log a failed check, per tournament and for the people asking', async (t) => {
  const said = logs(t);
  state.nextPings = ['fan'];
  state.tournaments = { 5: trackedLocal({ tracked: { by: 'manual', at: now(), posts: { next: true } } }) };
  down();
  await tracker.postNextOpponents(posting());
  const log = said.join('\n');
  assert.match(log, /checking next opponents at Local failed/);
  assert.match(log, /checking next opponents failed/);
  // something odd enough in what's saved doesn't get past the check either
  said.length = 0;
  state.nextPings = null;
  await tracker.postNextOpponents(posting());
  assert.match(said.join('\n'), /checking next opponents failed/);
});

test('a next opponent card that won\'t send waits for the next check, new card or new ping', async (t) => {
  const said = logs(t);
  state.nextPings = ['fan'];
  answers({ p10: { sets: { nodes: [node('101', 1)] } } });
  await tracker.postNextOpponents(refusing());
  assert.match(said.join('\n'), /posting a next opponent for 101 failed/);
  assert.deepEqual(state.nextPosted, []);

  said.length = 0;
  state.nextPosted = ['101:10:99'];
  state.nextPosts = [{ setId: '101', key: '101:10:99', channelId: 'posts', messageId: 'm', at: now(), discordIds: [], text: 'Next opponent' }];
  await tracker.postNextOpponents(refusing());
  assert.match(said.join('\n'), /posting a next opponent for 101 failed/);
  assert.deepEqual(state.nextPosts[0].discordIds, []);
});

test('following a next opponent card survives start.gg being out and an edit that fails', async (t) => {
  const said = logs(t);
  state.nextPosts = [{ setId: '101', key: '101:10:99', channelId: 'posts', messageId: 'm', at: now(), discordIds: ['fan'], text: 'Next opponent' }];
  down();
  await tracker.followNextOpponents(posting());
  assert.match(said.join('\n'), /following up next opponents failed/);
  assert.equal(state.nextPosts.length, 1);

  said.length = 0;
  answers({ s101: { state: 1, slots: [{ entrant: { participants: [{ player: { id: 10 } }] } }, { entrant: { participants: [{ player: { id: 55 } }] } }] } });
  const channel = { id: 'posts', client: { channels: { fetch: async () => { throw new Error('Discord is out'); } } } };
  await tracker.followNextOpponents(channel);
  assert.match(said.join('\n'), /crossing out next opponent m failed/);
  // still watched, so the next check tries the edit again
  assert.equal(state.nextPosts.length, 1);
});

test('set checks log what start.gg won\'t answer, and a result to fix waits for the next check', async (t) => {
  const said = logs(t);
  down();
  await tracker.postNewSets(posting());
  assert.match(said.join('\n'), /checking sets failed/);
  assert.match(tracker.health.setError, /./);

  said.length = 0;
  state.players = {};
  state.tournaments = { 5: trackedLocal() };
  await tracker.postNewSets(posting());
  assert.match(said.join('\n'), /checking sets at Local failed/);
  // its last check stays put, so the next one covers the same time
  assert.ok(state.tournaments[5].lastCheck <= now() - 120);

  said.length = 0;
  state.resultPosts = [{ setId: '1', channelId: 'posts', messageId: 'm', at: now(), outcome: 'x' }];
  await tracker.fixCorrectedResults(posting());
  assert.match(said.join('\n'), /checking posted set results for fixes failed/);
  assert.equal(state.resultPosts.length, 1);
});

// a channel for thread trouble: unpinning fails however a test says, and a saved thread can be anything
function threadChannel({ unpin = async () => {}, fetchThread } = {}) {
  const channel = {
    id: 'posts', sent: [], client: { user: { id: 'bot' }, channels: { fetch: async () => ({ messages: { unpin } }) } },
    permissionsFor: () => ({ has: () => true }),
    threads: { fetch: fetchThread ?? (async () => { throw Object.assign(new Error('Unknown Channel'), { code: RESTJSONErrorCodes.UnknownChannel }); }) },
    send: async (message) => {
      channel.sent.push(message);
      return { id: `card-${channel.sent.length}`, channelId: 'posts', pin: async () => {}, startThread: async ({ name }) => ({ id: `thread-${channel.sent.length}`, name, send: async (sent) => { channel.sent.push(sent); return { id: 'in-thread', channelId: 'thread' }; } }) };
    },
  };
  return channel;
}
const oldEntry = (more = {}) => ({ id: 't', at: now() - 40 * 86400, channelId: 'posts', messageId: 'old', pinned: true, ...more });
const refuseUnpin = async () => { throw new Error('Missing Permissions'); };

test('old thread cards come off when a new thread starts, and one that won\'t still lets it start', async (t) => {
  const said = logs(t);
  answers({ p10: { sets: { nodes: [node('t1', 3)] } } });
  state.messages = { threads: 'tournament' };
  state.threads = { 'tournament/older': oldEntry() };
  const channel = threadChannel({ unpin: refuseUnpin });
  await tracker.postNewSets(channel);
  assert.match(said.join('\n'), /unpinning an old thread starter failed/);
  assert.ok(state.threads['tournament/local']);
  assert.equal(state.threads['tournament/older'], undefined);
});

test('a saved thread discord won\'t hand back for some other reason falls back to the channel', async (t) => {
  const said = logs(t);
  answers({ p10: { sets: { nodes: [node('t2', 3)] } } });
  state.messages = { threads: 'tournament' };
  state.threads = { 'tournament/local': { id: 'x', at: now() } };
  const channel = threadChannel({ fetchThread: async () => { throw new Error('Discord is out'); } });
  await tracker.postNewSets(channel);
  assert.match(said.join('\n'), /Discord is out/);
  // the set still posted, in the channel
  assert.equal(channel.sent.length, 1);
  assert.deepEqual(state.posted, ['t2']);
});

test('finished thread cards come off, and one that won\'t waits for the next check', async (t) => {
  const said = logs(t);
  const over = { name: 'Over', slug: 'tournament/over', resultsPosted: true };
  state.tournaments = { 7: over };
  state.threads = { 'tournament/older': oldEntry(), 'tournament/over': oldEntry({ at: now() }) };
  await tracker.unpinFinishedThreads(threadChannel({ unpin: refuseUnpin }));
  const log = said.join('\n');
  assert.match(log, /unpinning an old thread starter failed/);
  assert.match(log, /unpinning the thread starter for Over failed/);
  assert.ok(state.threads['tournament/older']);
  assert.equal(state.threads['tournament/over'].pinned, true);

  // once it works, an old one is forgotten and a finished one stays saved, unpinned
  const unpinned = [];
  await tracker.unpinFinishedThreads(threadChannel({ unpin: async (id) => { unpinned.push(id); } }));
  assert.deepEqual(unpinned, ['old', 'old']);
  assert.equal(state.threads['tournament/older'], undefined);
  assert.equal(state.threads['tournament/over'].pinned, false);
});

test('a card that\'s already gone counts as unpinned, and a tournament going away logs one that won\'t come off', async (t) => {
  const said = logs(t);
  const over = { name: 'Over', slug: 'tournament/over' };
  state.threads = { 'tournament/over': oldEntry({ at: now() }) };
  await tracker.unpinTournamentThread(threadChannel({ unpin: async () => { throw Object.assign(new Error('Unknown Message'), { code: RESTJSONErrorCodes.UnknownMessage }); } }), over);
  assert.equal(state.threads['tournament/over'].pinned, false);
  state.threads = { 'tournament/over': oldEntry({ at: now() }) };
  await tracker.unpinTournamentThread(threadChannel({ unpin: refuseUnpin }), over);
  assert.match(said.join('\n'), /unpinning the thread starter for Over failed/);
  assert.equal(state.threads['tournament/over'].pinned, true);
});

// these go by start.gg's own set ids, which are digits, and each is between two people nobody tracks
const strangers = (id, setState, name = `Player ${id}`) => {
  const set = node(id, setState);
  set.slots.forEach(({ entrant }, i) => Object.assign(entrant, { id: Number(`${id}${i}`), participants: [{ player: { id: Number(`${id}${i}`) } }] }));
  set.slots[0].entrant.name = name;
  return set;
};
const atLocal = (...nodes) => answers({ e601: { sets: { pageInfo: { totalPages: 1 }, nodes } } });

test('a post is marked as sent before anything gets saved, so a crash right after can\'t send it twice', async (t) => {
  logs(t);
  const early = [];
  onSave(() => {
    for (const [watched, sent] of [['resultPosts', 'posted'], ['callPosts', 'called']]) {
      for (const { setId } of state[watched]) if (!state[sent].includes(setId)) early.push(`${watched} ${setId}`);
    }
  });
  t.after(() => onSave(() => {}));
  state.tournaments = { 5: trackedLocal() };
  atLocal(strangers('501', 3));
  await tracker.postNewSets(posting());
  atLocal(strangers('502'));
  await tracker.postMatchCalls(posting());
  assert.deepEqual([state.resultPosts.length, state.callPosts.length], [1, 1]);
  assert.deepEqual(early, []);
});

test('a set whose card can\'t be built is logged and the next one still posts, for calls and next opponents', async (t) => {
  const said = logs(t);
  // start.gg can send an entrant with no name
  for (const [check, setState, name] of [['postMatchCalls', 6, 'a match call'], ['postNextOpponents', 4, 'a next opponent']]) {
    said.length = 0;
    state.tournaments = { 5: trackedLocal() };
    atLocal(strangers('601', setState, null), strangers('602', setState));
    const channel = posting();
    await tracker[check](channel);
    assert.match(said.join('\n'), new RegExp(`posting ${name}.* for 601 failed`));
    assert.match(JSON.stringify(channel.sent), /Player 602/, check);
  }
});

test('a set at a link two saved tournaments share belongs to the tracked one', () => {
  state.tournaments = { 4: { ...trackedLocal(), id: 4, tracked: undefined }, 5: trackedLocal() };
  assert.equal(trackedFor({ event: { tournament: local() } }).id, 5);
});
