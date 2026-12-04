import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-master-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.MULTI_GUILD;
process.env.MASTER_KEY = 'test-key';
process.env.STARTGG_TOKEN = 'fake-token';

const { state, save, forGuild } = await import('../src/store.js');
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);
const master = await import('../src/master.js');
const { startHealth, stopHealth } = await import('../src/health.js');

const now = Math.floor(Date.now() / 1000);
const fakeUser = {
  id: 1, slug: 'user/crew', images: [{ url: 'http://img/crew.png' }],
  player: { id: 10, gamerTag: 'Crew' }, authorizations: [{ externalId: 'crew-discord' }],
};
const fakeTournament = {
  id: 7, name: 'Local', slug: 'tournament/local', startAt: now + 86400, endAt: now + 90000,
  city: 'Buffalo', addrState: 'NY', venueName: 'Hall', venueAddress: '1 Main St', isOnline: false,
  images: [{ type: 'profile', url: 'http://img/t.png' }, { type: 'banner', url: 'http://img/b.png' }],
};
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (typeof url !== 'string' || !url.includes('api.start.gg')) return originalFetch(url, opts);
  const { query, variables } = JSON.parse(opts.body);
  if (query.includes('user(slug:')) {
    if (variables.slug.includes('nobody')) return { status: 200, ok: true, json: async () => ({ data: { user: null } }) };
    return { status: 200, ok: true, json: async () => ({ data: { user: fakeUser } }) };
  }
  if (query.includes('tournament(slug:')) {
    if (variables.slug.includes('nobody')) return { status: 200, ok: true, json: async () => ({ data: { tournament: null } }) };
    return { status: 200, ok: true, json: async () => ({ data: { tournament: fakeTournament } }) };
  }
  return { status: 200, ok: true, json: async () => ({ data: {} }) };
};
after(async () => { globalThis.fetch = originalFetch; await stopHealth().catch(() => {}); rmSync(directory, { recursive: true, force: true }); });

test('the master key comes from MASTER_KEY, then ADMIN_SECRET, then nothing', () => {
  assert.equal(master.masterKey({ MASTER_KEY: 'a' }), 'a');
  assert.equal(master.masterKey({ ADMIN_SECRET: 'b' }), 'b');
  assert.equal(master.masterKey({}), '');
});

test('auth needs the key and the right bearer', () => {
  assert.equal(master.masterAuthorized({ headers: { authorization: 'Bearer test-key' } }, { MASTER_KEY: 'test-key' }), true);
  assert.equal(master.masterAuthorized({ headers: { authorization: 'Bearer wrong' } }, { MASTER_KEY: 'test-key' }), false);
  assert.equal(master.masterAuthorized({ headers: {} }, { MASTER_KEY: 'test-key' }), false);
  assert.equal(master.masterAuthorized({ headers: { authorization: 'Bearer test-key' } }, {}), false);
  assert.equal(master.masterAuthorized({ headers: { authorization: 'Bearer b' } }, { ADMIN_SECRET: 'b' }), true);
});

test('the snapshot lists guilds and reads live state', () => {
  const snap = master.masterSnapshot();
  assert.deepEqual(snap.guilds, []);
  assert.equal(snap.current, null);
  assert.equal(snap.multi, false);
  assert.ok(snap.settings);
  assert.ok(snap.pings);
});

test('settings updates validate and skip what they do not know', async () => {
  let out = await master.masterAction(null, 'settings', { changes: {
    sets: true, streams: false, setColors: true, threads: 'tournament', eventLength: 5,
    recapDay: 0, recapTime: '21:00', timezone: 'America/New_York', language: 'es', channelId: 'chan-1', bogus: 1,
  } });
  assert.equal(out.ok, true);
  assert.equal(out.settings.sets, true);
  assert.equal(out.settings.language, 'es');
  assert.equal(state.channelId, 'chan-1');
  // invalid shapes are skipped, not saved
  out = await master.masterAction(null, 'settings', { changes: {
    threads: 'bogus', eventLength: 99, recapDay: 9, recapTime: '99:99', timezone: 'Mars/Olympus',
    language: 'fr', channelId: '', sets: 'yes',
  } });
  assert.equal(out.ok, true);
  assert.equal(out.settings.threads, 'tournament');
  assert.equal(out.settings.language, 'es');
  // turning a switch back on stamps when, and recap changes stamp the schedule
  await master.masterAction(null, 'settings', { changes: { sets: false } });
  assert.equal(state.messages.sets, false);
  out = await master.masterAction(null, 'settings', { changes: { sets: true, recapTime: '20:00' } });
  assert.equal(out.ok, true);
  assert.ok(state.messages.enabledAt.sets);
  assert.ok(state.messages.recapChangedAt);
  // no changes at all still saves
  out = await master.masterAction(null, 'settings', {});
  assert.equal(out.ok, true);
  out = await master.masterAction(null, 'settings');
  assert.equal(out.ok, true);
});

test('track add, posts and remove', async () => {
  assert.deepEqual(await master.masterAction(null, 'track.add', {}), { error: 'paste a start.gg profile link or ID' });
  assert.deepEqual(await master.masterAction(null, 'track.add', { profile: 123 }), { error: 'paste a start.gg profile link or ID' });
  let out = await master.masterAction(null, 'track.add', { profile: 'user/nobody' });
  assert.match(out.error, /couldn't find/);
  out = await master.masterAction(null, 'track.add', { profile: 'https://start.gg/user/crew' });
  assert.equal(out.ok, true);
  assert.equal(state.players[1].tag, 'Crew');
  out = await master.masterAction(null, 'track.add', { profile: 'crew' });
  assert.equal(out.already, true);
  // posts: off, on with a fresh stamp, everyone, and someone missing
  out = await master.masterAction(null, 'track.posts', { player: 1, sets: 'off', stream: 'off' });
  assert.equal(out.ok, true);
  assert.equal(state.players[1].setResults, false);
  out = await master.masterAction(null, 'track.posts', { player: 1, sets: 'on' });
  assert.equal(out.ok, true);
  assert.ok(state.players[1].setResultsOnAt);
  out = await master.masterAction(null, 'track.posts', { player: 'all', stream: 'on' });
  assert.equal(out.ok, true);
  assert.deepEqual(await master.masterAction(null, 'track.posts', { player: 999 }), { error: 'they aren\'t tracked anymore' });
  out = await master.masterAction(null, 'track.remove', { userId: 999 });
  assert.match(out.error, /aren't tracked/);
  out = await master.masterAction(null, 'track.remove', { userId: 1 });
  assert.equal(out.ok, true);
  assert.equal(out.tag, 'Crew');
  assert.deepEqual(state.players, {});
});

test('notify needs a person, a known ping and on or off', async () => {
  let out = await master.masterAction(null, 'notify', { discordId: 'd1', ping: 'calls', on: true });
  assert.equal(out.ok, true);
  assert.deepEqual(state.callPings, ['d1']);
  out = await master.masterAction(null, 'notify', { discordId: 'd1', ping: 'calls', on: false });
  assert.equal(out.ok, true);
  assert.deepEqual(state.callPings, []);
  for (const params of [{ ping: 'calls', on: true }, { discordId: 'd1', ping: 'nope', on: true }, { discordId: 'd1', ping: 'calls', on: 'yes' }]) {
    assert.match((await master.masterAction(null, 'notify', params)).error, /pick a person/);
  }
});

test('tournaments add, override posts and remove', async () => {
  assert.deepEqual(await master.masterAction(null, 'tournament.add', {}), { error: 'paste a start.gg tournament link' });
  let out = await master.masterAction(null, 'tournament.add', { tournament: 'start.gg/tournament/nobody' });
  assert.match(out.error, /couldn't find/);
  out = await master.masterAction(null, 'tournament.add', { tournament: 'https://start.gg/tournament/local' });
  assert.equal(out.ok, true);
  assert.equal(state.tournaments[7].name, 'Local');
  assert.deepEqual(state.tournaments[7].images, [{ url: 'http://img/t.png' }]);
  out = await master.masterAction(null, 'tournament.add', { tournament: 'local' });
  assert.equal(out.already, true);
  // posts: on stamps when, a second on keeps it, default clears, unknown kinds skip, off works
  out = await master.masterAction(null, 'tournament.posts', { id: 7, changes: { sets: 'on', bogus: 'on' } });
  assert.equal(out.posts.sets, true);
  const at = state.tournaments[7].tracked.onAt.sets;
  assert.ok(at);
  out = await master.masterAction(null, 'tournament.posts', { id: 7, changes: { sets: 'on' } });
  assert.equal(state.tournaments[7].tracked.onAt.sets, at);
  out = await master.masterAction(null, 'tournament.posts', { id: 7, changes: { sets: 'default', streams: 'off' } });
  assert.deepEqual(out.posts, { streams: false });
  out = await master.masterAction(null, 'tournament.remove', { id: 999 });
  assert.match(out.error, /isn't tracked/);
  out = await master.masterAction(null, 'tournament.remove', { id: 7 });
  assert.equal(out.ok, true);
  assert.equal(out.name, 'Local');
  assert.equal(state.tournaments[7].tracked, undefined);
  assert.deepEqual(await master.masterAction(null, 'tournament.posts', { id: 7, changes: {} }), { error: 'it isn\'t tracked anymore' });
});

test('unknown actions and checks', async () => {
  assert.match((await master.masterAction(null, 'nope', {})).error, /unknown action/);
  assert.match((await master.masterAction(null, 'check', { name: 'nope' })).error, /pick tournaments/);
  assert.match((await master.masterAction(null, 'check', {})).error, /pick tournaments/);
  assert.match((await master.masterAction(null, 'check')).error, /pick tournaments/);
  // multi-server with no posts channel skips the checks but still answers
  process.env.MULTI_GUILD = 'true';
  forGuild('g1');
  for (const name of ['tournaments', 'reminders', 'dms']) {
    assert.deepEqual(await master.masterAction('g1', 'check', { name }), { ok: true });
  }
  const snap = master.masterSnapshot('g1');
  assert.deepEqual(snap.guilds, ['g1']);
  assert.equal(snap.current, 'g1');
  assert.equal(snap.multi, true);
  assert.deepEqual(master.masterSnapshot().current, 'g1');
  delete process.env.MULTI_GUILD;
  save();
});

function mockRes() {
  return { code: null, headers: null, body: null, writeHead(code, headers) { this.code = code; this.headers = headers; }, end(body) { this.body = body; } };
}

function mockReq({ method = 'GET', url = '/', key = 'test-key' } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = key ? { authorization: `Bearer ${key}` } : {};
  return req;
}

test('the master handler serves the page and gates the api', async () => {
  // the page needs no password, like sam.ai/admin
  let res = mockRes();
  assert.equal(await master.handleMaster(mockReq({ url: '/master' }), res), true);
  assert.equal(res.code, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.body, /master password/);

  // without a key the api is closed
  res = mockRes();
  assert.equal(await master.handleMaster(mockReq({ url: '/api/master/snapshot', key: null }), res), true);
  assert.equal(res.code, 403);

  // with no key configured it says so
  delete process.env.MASTER_KEY;
  res = mockRes();
  assert.equal(await master.handleMaster(mockReq({ url: '/api/master/snapshot', key: 'x' }), res), true);
  assert.equal(res.code, 503);
  process.env.MASTER_KEY = 'test-key';

  // the snapshot reads live state
  res = mockRes();
  assert.equal(await master.handleMaster(mockReq({ url: '/api/master/snapshot?guildId=g1' }), res), true);
  assert.equal(res.code, 200);
  assert.ok(JSON.parse(res.body).settings);

  // actions run and report errors as 400
  const post = (body) => {
    const req = mockReq({ method: 'POST', url: '/api/master/action' });
    process.nextTick(() => { req.emit('data', typeof body === 'string' ? body : JSON.stringify(body)); req.emit('end'); });
    return req;
  };
  res = mockRes();
  assert.equal(await master.handleMaster(post({ action: 'settings', params: { changes: { bills: true } } }), res), true);
  assert.equal(res.code, 200);
  res = mockRes();
  assert.equal(await master.handleMaster(post({ action: 'track.remove', params: { userId: 999 } }), res), true);
  assert.equal(res.code, 400);
  // bad json and oversized bodies fail closed
  res = mockRes();
  assert.equal(await master.handleMaster(post('{bad'), res), true);
  assert.equal(res.code, 400);
  res = mockRes();
  assert.equal(await master.handleMaster(post('x'.repeat(100_001)), res), true);
  assert.equal(res.code, 400);
  // a broken request fails closed too
  res = mockRes();
  const broken = mockReq({ method: 'POST', url: '/api/master/action' });
  process.nextTick(() => broken.emit('error', new Error('socket hung up')));
  assert.equal(await master.handleMaster(broken, res), true);
  assert.equal(res.code, 400);

  // anything else is not the master view's
  assert.equal(await master.handleMaster(mockReq({ url: '/nope' }), mockRes()), false);
});

test('the snapshot reads only the guildId param, and a bad percent never throws', async () => {
  process.env.MULTI_GUILD = 'true';
  try {
    const snap = async (url) => {
      const res = mockRes();
      assert.equal(await master.handleMaster(mockReq({ url }), res), true);
      return res;
    };
    // ?xguildId= shares the name's tail but is another param entirely
    const res = await snap('/api/master/snapshot?xguildId=g2&guildId=g1');
    assert.equal(res.code, 200);
    assert.equal(JSON.parse(res.body).current, 'g1');
    // a lone % used to throw in decodeURIComponent and fail the whole request
    const bad = await snap('/api/master/snapshot?guildId=%');
    assert.equal(bad.code, 200);
    // an unknown server falls back to the first one instead of reading a junk entry
    const fallback = await snap('/api/master/snapshot?guildId=nope');
    assert.equal(fallback.code, 200);
    assert.equal(JSON.parse(fallback.body).current, 'g1');
  } finally {
    delete process.env.MULTI_GUILD;
  }
});
test('an unknown server fails writes without making an entry, and reads fall back', async () => {
  const out = await master.masterAction('junk', 'settings', { changes: { sets: true } });
  assert.equal(out.error, 'unknown server');
  assert.ok(!Object.hasOwn(state.guilds, 'junk'));

  // __proto__ used to reach the store's forGuild and land on Object.prototype
  const evil = await master.masterAction('__proto__', 'check', { name: 'tournaments' });
  assert.equal(evil.error, 'unknown server');
  assert.equal(Object.prototype.tracked, undefined);
  assert.equal({}.players, undefined);
  const snap = master.masterSnapshot('__proto__');
  assert.equal(snap.current, 'g1');
});

test('tournament posts stamp onAt for live kinds but never for registration, like the discord path', async () => {
  process.env.MULTI_GUILD = 'true';
  try {
  await master.masterAction('g1', 'tournament.add', { tournament: 'local' });
  const out = await master.masterAction('g1', 'tournament.posts', { id: 7, changes: { calls: 'on', next: 'on', top8: 'off', registration: 'on' } });
  assert.equal(out.ok, true);
  assert.deepEqual(out.posts, { calls: true, next: true, top8: false, registration: true });
  const tracked = forGuild('g1').tournaments[7].tracked;
  assert.ok(tracked.onAt.calls);
  assert.ok(tracked.onAt.next);
  assert.equal(tracked.onAt.registration, undefined);
  // a stale stamp from before gets cleared too
  tracked.onAt.registration = 123;
  await master.masterAction('g1', 'tournament.posts', { id: 7, changes: { registration: 'off' } });
  assert.equal(forGuild('g1').tournaments[7].tracked.onAt.registration, undefined);
  } finally {
    delete process.env.MULTI_GUILD;
  }
});

test('the snapshot carries every section the page reads, as a copy', () => {
  process.env.MULTI_GUILD = 'true';
  try {
  const snap = master.masterSnapshot('g1');
  for (const key of ['channelId', 'settings', 'players', 'links', 'slippi', 'tournaments', 'pings', 'toRole', 'socials', 'threads', 'discordEvents', 'buttons', 'nextPosts', 'resultPosts', 'callPosts', 'deploy']) {
    assert.ok(snap[key] !== undefined, `${key} missing from the snapshot`);
  }
  const before = JSON.stringify(snap.players);
  snap.players.__probe = { tag: 'Probe' };
  snap.pings.calls.push('nobody');
  assert.equal(JSON.stringify(master.masterSnapshot('g1').players), before);
  assert.deepEqual(forGuild('g1').callPings, []);
  } finally {
    delete process.env.MULTI_GUILD;
  }
});

test('the page carries a tight policy and every id goes through esc', async () => {
  assert.doesNotMatch(master.MASTER_PAGE, /\+ (p\.userId|t\.id) \+/);
  assert.match(master.MASTER_PAGE, /esc\(p\.userId\)/);
  assert.match(master.MASTER_PAGE, /esc\(t\.id\)/);
  const page = mockRes();
  assert.equal(await master.handleMaster(mockReq({ url: '/master' }), page), true);
  assert.match(page.headers['content-security-policy'], /connect-src 'self'/);
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'self' https:\/\/samatracker\.vercel\.app$/);
  assert.equal(page.headers['x-frame-options'], undefined);
  const api = mockRes();
  assert.equal(await master.handleMaster(mockReq({ url: '/api/master/snapshot' }), api), true);
  assert.equal(api.headers['x-content-type-options'], 'nosniff');
});

test('the health server answers the master view', async () => {
  const server = startHealth(0);
  await new Promise((resolve) => server.on('listening', resolve));
  const { port } = server.address();
  const page = await fetch(`http://127.0.0.1:${port}/master`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const denied = await fetch(`http://127.0.0.1:${port}/api/master/snapshot`);
  assert.equal(denied.status, 403);
  const snap = await fetch(`http://127.0.0.1:${port}/api/master/snapshot`, { headers: { Authorization: 'Bearer test-key' } });
  assert.equal(snap.status, 200);
  assert.ok((await snap.json()).settings);
  const action = await fetch(`http://127.0.0.1:${port}/api/master/action`, {
    method: 'POST', headers: { Authorization: 'Bearer test-key', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'settings', params: { changes: { bills: false } } }),
  });
  assert.equal(action.status, 200);
  await stopHealth();
});
