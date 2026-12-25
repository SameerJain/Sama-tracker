import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { Collection, Status } from 'discord.js';
import '../helpers/startgg.js';

// starting the tracker in a single-server build: what it fills in, what it notices about the time it was off, and
// every loop it leaves running. the repeating timers are kept here so a test can fire them itself
process.env.CHANNEL_ID = 'posts';
const { state, readHeartbeat, writeHeartbeat } = await import('../../src/store.js');
const tracker = await import('../../src/tracker/index.js');
const startgg = await import('../../src/startgg/index.js');
const realTimeout = globalThis.setTimeout;
afterEach(() => { tracker.stopTracking(); delete process.env.RAILWAY_DEPLOYMENT_ID; delete process.env.RAILWAY_GIT_COMMIT_MESSAGE; });

test('each minute counts as up only while every connection to discord is', (t) => {
  t.after(() => { delete process.env.MASTER_KEY; });
  process.env.MASTER_KEY = 'test-key';
  startggAnswers();
  const { repeating } = timers(t);
  const shards = new Collection([[0, { status: Status.Ready }], [1, { status: Status.Ready }]]);
  tracker.startTracking({ user: { id: 'bot', setPresence: () => {} }, ws: { shards } }, fakeChannel());
  const minute = repeating.find(({ ms }) => ms === 60_000).fn;
  minute();
  shards.get(1).status = Status.Reconnecting;
  minute();
  shards.clear();
  minute();
  assert.equal(Object.values(state.ops.days)[0].up, 2);
});

const now = () => Math.floor(Date.now() / 1000);
const HOUR_MS = 3600 * 1000;

// start.gg knows one of the two people, under a new tag. anything else it has nothing for
function startggAnswers(answer = {}) {
  globalThis.fetch = async (url, options) => {
    if (!String(url).includes('start.gg')) return { ok: true, status: 200, json: async () => ({ events: [] }) };
    const { query } = JSON.parse(options.body);
    const data = query.includes('authorizations') ? answer : {};
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
}
const profile = { slug: 'user/new', images: [{ url: 'https://example.com/new.png' }], player: { gamerTag: 'New tag' }, authorizations: [{ externalId: 'new-discord' }] };

function timers(t) {
  const repeating = [];
  const bills = [];
  t.mock.method(globalThis, 'setInterval', (fn, ms) => { repeating.push({ fn, ms }); return {}; });
  // only the bills' wait is this long, and the start.gg queue still needs real timers
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...rest) => {
    if (ms < HOUR_MS) return realTimeout(fn, ms, ...rest);
    bills.push({ fn, ms });
    return {};
  });
  return { repeating, bills };
}

function fakeChannel({ failures = 0 } = {}) {
  const channel = {
    id: 'posts', sent: [], failures, client: { user: { id: 'bot', setPresence: () => {} } }, guild: null,
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => true }),
    async send(message) {
      if (channel.failures > 0) {
        channel.failures -= 1;
        throw new Error('Discord said no');
      }
      channel.sent.push(message);
      return { id: `m${channel.sent.length}`, channelId: 'posts' };
    },
  };
  return channel;
}

async function until(ready, what) {
  for (let i = 0; i < 2000 && !ready(); i += 1) await new Promise((resolve) => realTimeout(resolve, 5));
  assert.ok(ready(), `never saw: ${what}`);
}

function fresh() {
  Object.assign(state, { players: {}, links: {}, tournaments: {}, messages: {}, posted: [], deploy: null, deployNotice: null, billsPosted: [] });
  Object.assign(tracker.health, { downSince: null, skippedBefore: null });
  delete state.ops.ran;
}

test('a start fills in old saves, says how long it was off and runs every check', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { repeating, bills } = timers(t);
  fresh();
  const longAgo = now() - 100 * 3600;
  state.players = {
    1: { userId: 1, playerId: 10, tag: 'Old tag', slug: 'user/old', lastCheck: longAgo, lastSetAt: longAgo },
    2: { userId: 2, playerId: 20, tag: 'Gone', slug: 'user/gone' },
  };
  state.links = { old: { userId: 1, discordId: 'old', tag: 'Former owner' } };
  state.askHistory = [{ at: now() - 91 * 86400, question: 'an old one' }];
  state.tournaments = { 9: { id: 9, name: 'Old save', slug: 'tournament/old', startAt: now() + 86400, endAt: now() + 90000 } };
  const heartbeat = now() - 3600;
  writeHeartbeat(heartbeat);
  process.env.RAILWAY_DEPLOYMENT_ID = 'deploy-1';
  process.env.RAILWAY_GIT_COMMIT_MESSAGE = 'Say hello\nand more';
  startggAnswers({ u1: profile });
  const channel = fakeChannel();

  tracker.startTracking(null, channel);

  // saved from before these existed
  assert.deepEqual(state.tournaments[9].entries, []);
  assert.deepEqual(state.tournaments[9].userIds, []);
  assert.equal(state.players[1].trackedAt, longAgo);
  assert.ok(state.players[2].trackedAt >= now() - 5);
  // the heartbeat knows when it went down better than the oldest set check
  assert.equal(tracker.health.downSince, heartbeat);
  assert.ok(tracker.health.skippedBefore > longAgo);
  assert.ok(readHeartbeat() >= now() - 5);
  assert.equal(state.deploy.message, 'Say hello');

  await until(() => state.deployNotice?.id === 'deploy-1', 'the bot update posting');
  assert.equal(channel.sent.length, 1);
  await until(() => state.players[1].tag === 'New tag', 'the profiles refreshing');
  assert.equal(state.players[1].discordId, 'new-discord');
  assert.deepEqual(state.links, {}, 'a Discord account disconnected on start.gg loses its cached identity');
  // nothing came back for this one, so it keeps what it had
  assert.equal(state.players[2].tag, 'Gone');
  assert.deepEqual(state.askHistory, []);
  await until(() => bills.length === 1, 'the bills loop waiting');
  assert.equal(bills[0].ms, 24 * HOUR_MS);

  // the schedule the docs give: heartbeat and notices, then each check's own
  const every = repeating.map(({ ms }) => ms / 1000);
  // sets every 30 seconds, tournaments and reminders every 5 minutes, slippi 10, discord events 15, and an hourly look at
  // whether the daily ones are due
  for (const seconds of [30, 60, 5 * 60, 10 * 60, 15 * 60, 3600]) assert.ok(every.includes(seconds), `nothing runs every ${seconds}s`);
  assert.ok(!every.includes(120), 'an old, slower interval is still running');
});

test('every loop can fire again, and a shutdown leaves the bills waiting on nothing', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { repeating, bills } = timers(t);
  fresh();
  state.messages = { bills: true, sabres: true };
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Old tag', slug: 'user/old', lastCheck: now() } };
  startggAnswers({ u1: profile });
  const channel = fakeChannel();
  tracker.startTracking(null, channel);
  // checked just now, so nothing says it was down
  assert.equal(tracker.health.downSince, null);
  await until(() => bills.length === 1, 'the first bills check');

  writeHeartbeat(1);
  // fired twice in a row a check still only queues one more run
  for (const { fn } of [...repeating, ...repeating]) fn();
  assert.ok(readHeartbeat() >= now() - 5);
  // two rounds at once only checks once
  await Promise.all([bills[0].fn(), bills[0].fn()]);
  assert.equal(bills.length, 3);

  // a round still running when the bot stops doesn't start another
  const last = bills[0].fn();
  tracker.stopTracking();
  await last;
  assert.equal(bills.length, 3);
});

test('the daily checks go by when they last ran, so a restart doesn\'t run them all again', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { repeating } = timers(t);
  fresh();
  let asked = 0;
  let requests = 0;
  startggAnswers({ u1: profile });
  const answers = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    requests += 1;
    if (options?.body?.includes('authorizations')) asked += 1;
    return answers(url, options);
  };
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Old tag', slug: 'user/old', lastCheck: now() } };
  tracker.startTracking(null, fakeChannel());
  await until(() => state.players[1].tag === 'New tag', 'the profiles refreshing');
  assert.ok(state.ops.ran.profiles >= now() - 5);
  // the test before this one can still have a refresh in line
  const once = asked;
  const hourly = repeating.filter(({ ms }) => ms === HOUR_MS);
  assert.equal(hourly.length, 5);
  for (const { fn } of hourly) fn();
  tracker.stopTracking();
  const before = requests;
  tracker.startTracking(null, fakeChannel());
  await until(() => requests >= before + 2, 'the next start\'s checks');
  assert.equal(asked, once);
  // a day later it's due again
  state.ops.ran.profiles = now() - 86400;
  repeating.filter(({ ms }) => ms === HOUR_MS).at(-5).fn();
  await until(() => asked > once, 'the next day\'s refresh');
});

test('a start with nothing saved says nothing, and with no deploy id there\'s no bot update', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { repeating } = timers(t);
  fresh();
  writeHeartbeat(now());
  startggAnswers();
  const channel = fakeChannel();
  tracker.startTracking(null, channel);
  assert.equal(tracker.health.downSince, null);
  assert.equal(tracker.health.skippedBefore, null);
  const notices = repeating.filter(({ ms }) => ms === 60000);
  for (const { fn } of notices) fn();
  await new Promise((resolve) => realTimeout(resolve, 20));
  assert.deepEqual(channel.sent, []);
});

test('a bot update discord turned down tries again on the next minute\'s notice', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  const { repeating } = timers(t);
  fresh();
  writeHeartbeat(now());
  process.env.RAILWAY_DEPLOYMENT_ID = 'deploy-2';
  startggAnswers();
  const channel = fakeChannel({ failures: 1 });
  tracker.startTracking(null, channel);
  await until(() => said.join('\n').includes('posting the bot update failed'), 'the failure logged');
  assert.equal(state.deployNotice, null);
  for (const { fn, ms } of repeating) if (ms === 60000) fn();
  await until(() => state.deployNotice?.id === 'deploy-2', 'the second try posting');
  assert.equal(channel.sent.length, 1);
});

test('a profile refresh start.gg won\'t answer is logged and keeps what\'s saved', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  timers(t);
  fresh();
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Kept', slug: 'user/kept', lastCheck: now() } };
  writeHeartbeat(now());
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ errors: [{ message: 'start.gg says no' }] }) });
  tracker.startTracking(null, fakeChannel());
  await until(() => said.join('\n').includes('refreshing profiles failed'), 'the failure logged');
  assert.equal(state.players[1].tag, 'Kept');
});

test('single-server startup expires a timed role even when the post channel no longer has a guild', async (t) => {
  timers(t);
  fresh();
  startggAnswers();
  process.env.GUILD_ID = 'single-guild';
  t.after(() => { delete process.env.GUILD_ID; });
  const held = new Set(['melee-role']);
  const member = { roles: { cache: held, remove: async (role) => held.delete(role.id) } };
  const guild = {
    roles: { cache: new Map([['melee-role', { id: 'melee-role' }]]) },
    members: { fetch: async () => new Map([['me', member]]) },
  };
  const channel = fakeChannel();
  channel.client.guilds = { cache: new Map([['single-guild', guild]]) };
  state.matchmaking = { melee: 'melee-role' };
  state.matchmakingExpiry = { 'me:melee': now() - 10 };
  tracker.startTracking(channel.client, channel);
  await tracker.checkMatchmaking();
  assert.equal(held.size, 0);
  assert.deepEqual(state.matchmakingExpiry, {});
});

test('a status discord won\'t take is logged, and only a change gets sent', (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  const sent = [];
  const client = { user: { setPresence: (presence) => { sent.push(presence); throw new Error('gateway hiccup'); } } };
  tracker.updatePresence(client, 1000);
  assert.equal(sent[0].status, 'idle');
  assert.match(said.join('\n'), /changing the bot's status failed/);
  tracker.updatePresence(client, 1000);
  assert.equal(sent.length, 1);
  said.length = 0;
  tracker.updatePresence({ user: { setPresence: (presence) => sent.push(presence) } }, null);
  assert.deepEqual(sent[1], { status: 'online', activities: [] });
  assert.deepEqual(said, []);
});
