import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import '../helpers/startgg.js';

// the same start in a multi-server build: the old root moves to its server once, then each server checks in its own channel
process.env.MULTI_GUILD = 'true';
process.env.GUILD_ID = 'g1';
process.env.CHANNEL_ID = 'c1';
const { state, guildLocal, guildIds, writeHeartbeat } = await import('../../src/store.js');
const tracker = await import('../../src/tracker/index.js');
const startgg = await import('../../src/startgg/index.js');
const realTimeout = globalThis.setTimeout;
afterEach(() => { tracker.stopTracking(); tracker.setBotClient(null); delete process.env.RAILWAY_DEPLOYMENT_ID; });

const now = () => Math.floor(Date.now() / 1000);

function fakeChannel(id) {
  const channel = {
    id, sent: [], guild: null, client: { user: { id: 'bot' } },
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => true }),
    async send(message) {
      channel.sent.push(message);
      return { id: `m${channel.sent.length}`, channelId: id };
    },
  };
  return channel;
}

function fakeClient(channels, ids) {
  return {
    user: { id: 'bot', setPresence: () => {} },
    guilds: { cache: new Map(ids.map((id) => [id, { id }])) },
    channels: { fetch: async (id) => { if (!channels[id]) throw new Error('Unknown Channel'); return channels[id]; } },
  };
}

function holdTimers(t) {
  t.mock.method(globalThis, 'setInterval', () => ({}));
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...rest) => (ms < 3600 * 1000 ? realTimeout(fn, ms, ...rest) : {}));
}

async function until(ready, what) {
  for (let i = 0; i < 2000 && !ready(); i += 1) await new Promise((resolve) => realTimeout(resolve, 5));
  assert.ok(ready(), `never saw: ${what}`);
}

test('the first multi-server start moves the old root to its server, and every server gets its bot update', async (t) => {
  t.mock.method(console, 'error', () => {});
  holdTimers(t);
  const longAgo = now() - 3600;
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Old tag', slug: 'user/old', lastCheck: longAgo } };
  state.tournaments = {};
  writeHeartbeat(now());
  process.env.RAILWAY_DEPLOYMENT_ID = 'deploy-1';
  globalThis.fetch = async (url, options) => {
    if (!String(url).includes('start.gg')) return { ok: true, status: 200, json: async () => ({ events: [] }) };
    const { query } = JSON.parse(options.body);
    const data = query.includes('authorizations') ? { u1: { slug: 'user/new', images: [], player: { gamerTag: 'New tag' }, authorizations: [] } } : {};
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  const channels = { c1: fakeChannel('c1'), c2: fakeChannel('c2') };
  await guildLocal.run('g2', async () => { state.channelId = 'c2'; state.players = { 2: { userId: 2, playerId: 20, tag: 'Second', slug: 'user/second', lastCheck: now() } }; });
  // a server with a channel discord can't find is skipped until it can
  await guildLocal.run('g3', async () => { state.channelId = 'gone'; });

  tracker.startTracking(fakeClient(channels, ['g1', 'g2', 'g3', 'g4']));

  assert.deepEqual(new Set(guildIds()), new Set(['g1', 'g2', 'g3', 'g4']));
  const inG1 = guildLocal.run('g1', () => state.players[1]);
  assert.equal(inG1.tag, 'Old tag');
  assert.ok(inG1.trackedAt >= now() - 5);
  // the oldest check across the servers is when it went down
  assert.equal(tracker.health.downSince, longAgo);

  await until(() => channels.c1.sent.length && channels.c2.sent.length, 'each server getting the update');
  await until(() => guildLocal.run('g1', () => state.players[1].tag) === 'New tag', 'g1\'s profiles refreshing');
  assert.equal(guildLocal.run('g2', () => state.players[2].tag), 'Second');
});

test('one server\'s saved data being odd is logged, and the others still start', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  holdTimers(t);
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: {}, events: [] }) });
  const channels = { c2: fakeChannel('c2') };
  // breaks the first time it's read, which is bringing it up to date
  const odd = { get 1() { delete odd[1]; throw new Error('an odd player'); } };
  guildLocal.run('g1', () => { state.players = odd; });
  guildLocal.run('g2', () => { state.channelId = 'c2'; state.players = { 2: { userId: 2, tag: 'Second', slug: 'user/second' } }; });
  tracker.startTracking(fakeClient(channels, ['g1', 'g2']));
  assert.match(said.join('\n'), /couldn't bring server g1's saved data up to date/);
  assert.ok(guildLocal.run('g2', () => state.players[2].trackedAt), 'g2 came after the broken one and still got brought up to date');
});

test('one server\'s check blowing up is logged and the others still run', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  const channels = { c1: fakeChannel('c1'), c2: fakeChannel('c2') };
  tracker.setBotClient(fakeClient(channels, ['g1', 'g2']));
  const reached = [];
  await tracker.eachGuild((id) => {
    reached.push(id);
    if (id === 'g1') throw new Error('that one broke');
  });
  assert.deepEqual(reached.sort(), ['g1', 'g2']);
  assert.match(said.join('\n'), /background check failed in g1: that one broke/);
});

test('a channel discord won\'t fetch reads as no channel, and one found is kept until it\'s dropped', async () => {
  const channels = { c2: fakeChannel('c2') };
  const client = fakeClient(channels, ['g2', 'g3']);
  tracker.setBotClient(client);
  assert.equal(await tracker.guildChannel('g3'), null);
  assert.equal(await tracker.guildChannel('g2'), channels.c2);
  client.channels.fetch = async () => { throw new Error('should have used the cache'); };
  assert.equal(await tracker.guildChannel('g2'), channels.c2);
  // nothing gets looked up for a channel that would turn the post down, until it takes them again
  channels.c2.permissionsFor = () => ({ has: () => false });
  assert.equal(await tracker.guildChannel('g2'), null);
  channels.c2.permissionsFor = () => ({ has: () => true });
  assert.equal(await tracker.guildChannel('g2'), channels.c2);
  tracker.dropGuildChannel('g2');
  assert.equal(await tracker.guildChannel('g2'), null);
});
