import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { node } from '../helpers/fixtures.js';
import '../helpers/startgg.js';

// every server's checks share start.gg's 80 a minute. a pass of one check across the servers asks once for
// what two servers both need, and commands take turns by server so one busy server can't take every slot
process.env.MULTI_GUILD = 'true';
const startgg = await import('../../src/startgg/index.js');
const { query } = await import('../../src/startgg/queue.js');
const tracker = await import('../../src/tracker/index.js');
const { forGuild, state } = await import('../../src/store.js');
const { askTogether } = await import('../../src/tracker/channels.js');

// start.gg answering with whatever reply gives back for each request body, counting them
let asked = [];
function answer(reply) {
  asked = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    asked.push(body);
    const data = reply(body);
    if (data instanceof Error) return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
}

beforeEach(() => startgg.resetOutage());

test('the same request twice in one pass goes to start.gg once, and each server gets its own copy', async () => {
  answer(() => ({ tournament: { name: 'Local', events: [{ id: 1, state: 'ACTIVE' }] } }));
  const text = '{ tournament(id: 5) { name } }';
  const [first, second, together] = await startgg.inBackground(() => startgg.sharingAcrossServers(async () => {
    const one = await query(text);
    // one server changing what it got, the way Object.assign onto a saved tournament does
    one.tournament.events[0].state = 'COMPLETED';
    const two = await query(text);
    // asked at the same moment shares too
    const both = await Promise.all([query('{ other }'), query('{ other }')]);
    return [one, two, both];
  }));
  assert.equal(asked.length, 2);
  assert.equal(first.tournament.events[0].state, 'COMPLETED');
  assert.equal(second.tournament.events[0].state, 'ACTIVE');
  assert.notEqual(together[0], together[1]);

  // outside a pass nothing is shared, so commands and single-server builds ask every time
  await startgg.inBackground(() => query(text));
  await startgg.inBackground(() => query(text));
  assert.equal(asked.length, 4);
});

test('a request that failed for one server is asked again for the next', async () => {
  let failing = true;
  answer(() => (failing ? new Error('down') : { ok: 1 }));
  const results = await startgg.inBackground(() => startgg.sharingAcrossServers(async () => {
    const first = await query('{ flaky }').catch((err) => err.message);
    failing = false;
    const second = await query('{ flaky }');
    return [first, second];
  }));
  assert.match(results[0], /start\.gg/);
  assert.deepEqual(results[1], { ok: 1 });
  // three tries for the first, one for the second
  assert.equal(asked.length, 4);
});

test('two servers\' set checks seconds apart share one request, and each keeps only its own window', async () => {
  // a multiple of the 5 minute step, so both times below round down to it
  const base = 1_800_000_000 - (1_800_000_000 % 300);
  const set = (id, updatedAt) => ({ ...node(id, updatedAt), updatedAt });
  answer(({ variables }) => {
    const after = variables.filters.updatedAfter;
    return { e7: { sets: { pageInfo: { totalPages: 1 }, nodes: [set('a', base + 10), set('b', base + 100), set('c', base + 200)].filter((each) => each.updatedAt >= after) } } };
  });
  const [one, two] = await startgg.inBackground(() => startgg.sharingAcrossServers(async () => [
    await startgg.getEventSets([7], base + 50),
    await startgg.getEventSets([7], base + 150),
  ]));
  assert.equal(asked.length, 1);
  assert.equal(asked[0].variables.filters.updatedAfter, base);
  assert.deepEqual(one.map((each) => each.id), ['b', 'c']);
  assert.deepEqual(two.map((each) => each.id), ['c']);

  // on its own it asks for exactly the time it was given
  await startgg.inBackground(() => startgg.getEventSets([7], base + 50));
  assert.equal(asked.at(-1).variables.filters.updatedAfter, base + 50);
});

test('a background check across two servers asks once for a tournament both track', async () => {
  // a posts channel the bot can post in
  const channel = (id) => ({ id, client: { user: { id: 'bot' } }, isTextBased: () => true, permissionsFor: () => ({ has: () => true }), send: async () => ({}) });
  const channels = { 'posts-a': channel('posts-a'), 'posts-b': channel('posts-b') };
  tracker.setBotClient({ channels: { fetch: async (id) => channels[id] ?? null } });
  forGuild('server-a').channelId = 'posts-a';
  forGuild('server-b').channelId = 'posts-b';
  answer(() => ({ tournament: { streamQueue: [] } }));
  const seen = [];
  await startgg.inBackground(() => tracker.eachGuild(async (id) => {
    seen.push(id);
    await startgg.getStreamQueues(5);
  }));
  assert.ok(seen.includes('server-a') && seen.includes('server-b'));
  assert.equal(asked.length, 1);
});

// two servers with a channel, each tracking its own players
function twoServers(lastCheck) {
  const channel = (id) => ({ id, client: { user: { id: 'bot' } }, isTextBased: () => true, permissionsFor: () => ({ has: () => true }), send: async () => ({}) });
  tracker.setBotClient({ channels: { fetch: async (id) => channel(id) } });
  for (const [id, playerIds] of [['server-a', [10, 11]], ['server-b', [20]]]) {
    const server = forGuild(id);
    server.channelId = `posts-${id}`;
    server.players = Object.fromEntries(playerIds.map((playerId) => [playerId, { userId: playerId, playerId, tag: `P${playerId}`, lastCheck }]));
  }
}
const players = ({ query: text }) => [...text.matchAll(/player\(id: (\d+)\)/g)].map(([, id]) => Number(id));

test('a check across servers asks about every player at once, and then only about the ones playing', async () => {
  const now = Math.floor(Date.now() / 1000);
  twoServers(now - 40);
  answer((body) => Object.fromEntries(players(body).map((id) => [`p${id}`, { sets: { nodes: id === 11 ? [{ id: 5 }] : [] } }])));
  const seen = {};
  await startgg.inBackground(() => tracker.eachGuild(async (id) => {
    const theirs = id === 'server-a' ? [10, 11] : [20];
    // 99 isn't tracked anywhere, like someone who only turned match call pings on
    await startgg.getCalledSets(id === 'server-b' ? [...theirs, 99] : theirs);
    seen[id] = asked.length;
  }));
  assert.deepEqual(asked.map(players), [[10, 11, 20], [11], [99]]);
  assert.deepEqual(seen, { 'server-a': 2, 'server-b': 3 });

  // further back than the shared question goes, so it asks about everyone it was given
  await startgg.inBackground(() => tracker.eachGuild((id) => id === 'server-b' && startgg.getSets([20], { since: now - 7200 })));
  assert.deepEqual(asked.slice(3).map(players), [[20]]);
});

test('when that first question fails, each server asks about its own players', async () => {
  twoServers(Math.floor(Date.now() / 1000) - 40);
  answer((body) => (players(body).length === 3 ? new Error('down') : {}));
  await startgg.inBackground(() => tracker.eachGuild((id) => startgg.getStreamedSets(id === 'server-a' ? [10, 11] : [20])));
  // three tries, once for the whole check
  assert.deepEqual(asked.map(players), [[10, 11, 20], [10, 11, 20], [10, 11, 20], [10, 11], [20]]);
});

test('sign-ups are read for every server in one request, and each server only gets its own players\'', async () => {
  twoServers(0);
  const upcoming = (id) => ({ id: 7, name: 'Weekly', slug: 'tournament/weekly', startAt: Math.floor(Date.now() / 1000) + 9 * 86400, images: [], enteredBy: id });
  const users = ({ query: text }) => [...text.matchAll(/user\(id: (\d+)\)/g)].map(([, id]) => Number(id));
  answer((body) => Object.fromEntries(users(body).map((id) => [`u${id}`, { tournaments: { nodes: id === 11 ? [] : [upcoming(id)] } }])));
  const seen = {};
  const signUps = () => startgg.inBackground(() => tracker.eachGuild(async (id) => {
    seen[id] = await askTogether('signUps', () => Object.keys(state.players).map(Number), async (ids) => new Map(await startgg.getUpcomingTournaments(ids)));
  }));
  await signUps();
  assert.deepEqual(asked.map(users), [[10, 11, 20]]);
  assert.deepEqual([[...seen['server-a'].keys()], [...seen['server-b'].keys()]], [[10, 11], [20]]);
  // each server's copy is its own
  seen['server-a'].get(10)[0].name = 'Changed';
  await signUps();
  assert.equal(seen['server-a'].get(10)[0].name, 'Weekly');
});

test('with a lot of players, their sign-ups are read less often, and someone new right away', async () => {
  twoServers(0);
  const { players: tracked } = forGuild('server-a');
  for (let id = 1000; id < 1600; id++) tracked[id] = { userId: id, playerId: id, tag: `P${id}`, lastCheck: 0 };
  answer(() => ({}));
  const usersAsked = () => asked.reduce((sum, { query: text }) => sum + (text.match(/user\(id: /g) ?? []).length, 0);
  const check = async () => {
    asked = [];
    await tracker.checkTournaments();
    return usersAsked();
  };
  assert.equal(await check(), 603);
  tracked[5] = { userId: 5, playerId: 5, tag: 'New', lastCheck: 0 };
  assert.equal(await check(), 1);
});

test('a server whose messages hang doesn\'t hold up the others', async () => {
  twoServers(0);
  let letGo;
  const done = [];
  const pass = startgg.inBackground(() => tracker.eachGuild(async (id) => {
    if (id === 'server-a') await new Promise((resolve) => { letGo = resolve; });
    done.push(id);
  }));
  while (!done.length) await new Promise(setImmediate);
  assert.deepEqual(done, ['server-b']);
  letGo();
  await pass;
  assert.deepEqual(done, ['server-b', 'server-a']);
});

test('commands take turns by server, so one busy server can\'t hold up another', async () => {
  answer(() => ({}));
  const order = [];
  const command = (server, label, requests) => startgg.asCommand(async () => {
    for (let n = 0; n < requests; n++) {
      await query(`{ ${label}${n} }`);
      order.push(server);
    }
  }, null, server);
  // five commands at once in the busy server, one in the quiet one
  await Promise.all([
    ...Array.from({ length: 5 }, (_, i) => command('busy', `busy${i}x`, 4)),
    command('quiet', 'quietx', 4),
  ]);
  // the quiet server's four go out within its first eight turns, every other request, instead of one in six
  const lastQuiet = order.lastIndexOf('quiet');
  assert.ok(lastQuiet < 8, `quiet's last request was number ${lastQuiet + 1}: ${order.join(' ')}`);
  assert.equal(order.filter((server) => server === 'busy').length, 20);
  assert.equal(startgg.queueLength(), 0);
});

test('separate commands share only matching in-flight requests and get independent answers', async () => {
  let calls = 0;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { nested: [++calls] } }) });
  const ask = (id) => startgg.asCommand(() => query('{ player }', { id }));
  const [a, b] = await Promise.all([ask(1), ask(1), ask(2)]);
  assert.equal(calls, 2);
  a.nested.push(9);
  assert.deepEqual(b.nested, [1]);
  await ask(1);
  assert.equal(calls, 3);
});

test('a server late in a long check still counts as checked from when the check started', async (t) => {
  // moving the clock leaves start.gg's line waiting for that time
  t.after(() => startgg.setRequestGap(0));
  // just ahead of start.gg's line, which would wait forever on a stopped clock behind it
  const start = Math.floor(Date.now() / 1000) + 2;
  t.mock.timers.enable({ apis: ['Date'], now: start * 1000 });
  twoServers(start - 40);
  // the servers before it took five minutes, and what they were told can be that old by the time it's this one's turn
  answer(() => ({}));
  await startgg.inBackground(() => tracker.eachGuild(async (id) => {
    if (id === 'server-b') t.mock.timers.setTime((start + 300) * 1000);
    await tracker.postNewSets();
  }));
  assert.equal(forGuild('server-b').players[20].lastCheck, start);
});
