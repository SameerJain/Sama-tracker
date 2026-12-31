// getting in to the website: through discord, with the recovery key, and how a login ends
import { KEY, MEMBER, OWNER, SITE, logIn, request, signIn, signInToBuffalo } from '../helpers/website.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { beforeEach } from 'node:test';
import { stateDir } from '../helpers/bot.js';
import { browserName } from '../../src/master/login.js';
import { publicSite } from '../../src/master/guard.js';
import { setMasterClient } from '../../src/master/index.js';
import { forgetOldHistories } from '../../src/master/server-data.js';
import { flushSave, state } from '../../src/store.js';

const APP = '400000000000000001';
let client;
beforeEach(() => {
  ({ client } = signInToBuffalo());
  client.application.id = APP;
});

// discord's side of a login. asked has what it got sent, and any part can answer something else
function fakeDiscord(t, { token = {}, user = {}, guilds = [], status = 200 } = {}) {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    asked.push({ url, ...options });
    const path = new URL(url).pathname.replace('/api/v10', '');
    const answers = {
      '/oauth2/token': { access_token: 'discords-token', scope: 'guilds identify', ...token },
      '/users/@me': { id: MEMBER, username: 'crew', global_name: 'Crew', avatar: 'abc', mfa_enabled: true, ...user },
      '/users/@me/guilds': guilds,
    };
    return Response.json(answers[path], { status });
  });
  return asked;
}

const cookiesOf = ({ headers }) => headers['set-cookie'].map((cookie) => cookie.split(';')[0]);
const goesTo = ({ status, headers }) => [status, headers.location];
const FAILED = (problem) => [303, `/login?problem=${problem}`];

// presses Log in and says yes on discord, and gives what the way back would be sent
async function start(path = '/login/start', options = {}) {
  const started = await request(path, options);
  const asked = new URL(started.headers.location);
  const [cookie] = cookiesOf(started);
  return { asked, cookie, state: asked.searchParams.get('state') };
}
const back = ({ cookie, state: id }, query = `code=a-code&state=${id}`, options = {}) => request(`/login/callback?${query}`, { cookie, ...options });

test('Log in sends the browser to discord and never says where back is from the request', async () => {
  const { asked } = await start('/login/start?next=/servers/home/posts');
  assert.equal(asked.origin + asked.pathname, 'https://discord.com/oauth2/authorize');
  const sent = Object.fromEntries(asked.searchParams);
  assert.deepEqual([sent.client_id, sent.redirect_uri, sent.scope, sent.response_type, sent.prompt, sent.code_challenge_method], [
    APP, `${SITE}/login/callback`, 'identify guilds', 'code', 'none', 'S256',
  ]);
  const other = await request('/login/start', { headers: { host: 'evil.example', 'x-forwarded-host': 'evil.example' } });
  assert.equal(new URL(other.headers.location).searchParams.get('redirect_uri'), `${SITE}/login/callback`);
  // switching accounts has discord ask, instead of going straight through as the same one
  assert.equal((await start('/login/start?again')).asked.searchParams.get('prompt'), 'consent');
  // every login has its own secret
  assert.notEqual((await start()).state, (await start()).state);
});

test('SITE_URL or railway\'s own address says where the website is', async (t) => {
  t.after(() => {
    delete process.env.SITE_URL;
    delete process.env.RAILWAY_PUBLIC_DOMAIN;
    process.env.DISCORD_CLIENT_SECRET = 'client-secret';
  });
  const backTo = async () => (await start()).asked.searchParams.get('redirect_uri');
  const from = (host) => request('/login/start?next=/account', { headers: { host } });
  process.env.RAILWAY_PUBLIC_DOMAIN = 'bot.up.railway.app';
  assert.equal(await backTo(), 'https://bot.up.railway.app/login/callback');
  assert.match((await from('bot.up.railway.app')).headers.location, /^https:\/\/discord\.com/);
  process.env.SITE_URL = 'https://bot.example/';
  assert.equal(await backTo(), 'https://bot.example/login/callback');
  // a login started at the old address would come back to the new one without its cookie
  assert.deepEqual(goesTo(await from('bot.up.railway.app')), [303, 'https://bot.example/login/start?next=/account']);
  assert.match((await from('bot.example')).headers.location, /^https:\/\/discord\.com/);

  // the bot only links to it in discord once people can log in there
  assert.equal(publicSite('/servers/1'), 'https://bot.example/servers/1');
  delete process.env.DISCORD_CLIENT_SECRET;
  assert.equal(publicSite('/servers/1'), null);
});

test('Add to a server asks for the bot too, with only the permissions it uses', async () => {
  const permissions = async (path) => {
    const { searchParams } = (await start(path)).asked;
    return [searchParams.get('scope'), searchParams.get('permissions'), searchParams.get('guild_id'), searchParams.get('disable_guild_select')];
  };
  const [scope, asked, , locked] = await permissions('/login/add?server=500000000000000001');
  assert.deepEqual([scope, locked], ['identify guilds bot applications.commands', 'true']);
  assert.equal(asked, '2269710095862784');
  assert.deepEqual(await permissions('/login/add'), [scope, asked, null, null]);
  // an id that isn't one doesn't get passed along
  assert.deepEqual(await permissions('/login/add?server=1%26permissions=8'), [scope, asked, null, null]);
});

test('coming back from discord logs that person in, and keeps none of discord\'s tokens', async (t) => {
  const guilds = [
    { id: 'home', name: 'Buffalo Smash', owner: false, permissions: '0' },
    { id: '500000000000000001', name: 'Mine', owner: true, permissions: '0' },
    { id: '500000000000000002', name: 'Managed', owner: false, permissions: '32' },
    { id: '500000000000000003', name: 'Just in it', owner: false, permissions: '1024' },
  ];
  const asked = fakeDiscord(t, { guilds });
  const login = await start('/login/start?next=/servers/home/posts');
  const answer = await back(login);
  assert.deepEqual(goesTo(answer), [303, '/servers/home/posts']);
  const [forgot, cookie] = answer.headers['set-cookie'];
  assert.match(forgot, /^__Host-login=; .*Max-Age=0/);
  assert.match(cookie, /^__Host-session=[\w-]{43}; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict$/);

  const [exchange, ...rest] = asked;
  assert.equal(exchange.headers.authorization, `Basic ${Buffer.from(`${APP}:client-secret`).toString('base64')}`);
  assert.equal(exchange.body.get('code'), 'a-code');
  // discord checks this against the challenge the browser went there with
  const challenge = createHash('sha256').update(exchange.body.get('code_verifier')).digest('base64url');
  assert.equal(challenge, login.asked.searchParams.get('code_challenge'));
  assert.ok(rest.every(({ headers }) => headers.authorization === 'Bearer discords-token'));

  const me = (await request('/api/me', { cookie: cookie.split(';')[0] })).json();
  assert.deepEqual([me.viewer.id, me.viewer.name, me.viewer.twoFactor], [MEMBER, 'Crew', true]);
  assert.deepEqual(state.users[MEMBER].avatar, 'abc');
  // the servers worth listing, and not every one they're in
  const [session] = Object.values(state.webSessions);
  assert.deepEqual(session.guilds.map(({ name, manages }) => [name, manages]), [['Buffalo Smash', false], ['Mine', true], ['Managed', true]]);
  flushSave();
  const saved = readFileSync(join(stateDir, 'state.json'), 'utf8');
  assert.doesNotMatch(saved, new RegExp(`discords-token|${cookie.slice(15, 58)}`), 'neither token is on disk');
});

test('a login only finishes in the browser that started it, once, with discord\'s own answer', async (t) => {
  const asked = fakeDiscord(t);
  const login = await start();
  const wrong = [
    await back({ ...login, cookie: undefined }),
    await back({ ...login, cookie: (await start()).cookie }),
    await back(login, 'code=a-code'),
    await back(login, 'code=a-code&state=made-up'),
    // as many letters as the real one, but more bytes
    await back(login, `code=a-code&state=${encodeURIComponent('é'.repeat(login.state.length))}`),
    await back(login, `state=${login.state}`),
    await back(login, `code=${'x'.repeat(513)}&state=${login.state}`),
    await back(login, `code=a-code&state=${login.state}&iss=https://evil.example`),
  ];
  for (const answer of wrong) assert.deepEqual(goesTo(answer), FAILED('expired'));
  assert.deepEqual(asked, [], 'discord never hears about any of them');
  assert.deepEqual(goesTo(await back(login, `error=access_denied&state=${login.state}`)), FAILED('cancelled'));
  assert.deepEqual(goesTo(await back(login, `error=server_error&state=${login.state}`)), FAILED('discord'));
  assert.deepEqual(state.webSessions, {});
  assert.deepEqual(goesTo(await back(login, `code=a-code&state=${login.state}&iss=https://discord.com`)), [303, '/servers']);
});

test('where to go afterwards is only ever a page on this site', async (t) => {
  fakeDiscord(t);
  const landsOn = async (next) => (await back(await start(`/login/start?next=${encodeURIComponent(next)}`))).headers.location;
  for (const next of ['https://evil.example', '//evil.example', '/\\evil.example', '/servers/../../x', 'javascript:alert(1)', '/servers?x=1', '/api/me']) {
    assert.equal(await landsOn(next), '/servers', next);
  }
  assert.equal(await landsOn('/admin/users'), '/admin/users');
  // adding the bot lands on the server it got added to
  const login = await start('/login/add');
  assert.equal((await back(login, `code=a&state=${login.state}&guild_id=500000000000000001`)).headers.location, '/servers/500000000000000001');
  const odd = await start('/login/add');
  assert.equal((await back(odd, `code=a&state=${odd.state}&guild_id=../x`)).headers.location, '/servers');
});

test('a client secret discord turns down says so, instead of blaming discord', async (t) => {
  t.mock.method(console, 'error', () => {});
  fakeDiscord(t, { status: 401 });
  assert.deepEqual(goesTo(await back(await start())), FAILED('secret'));
  assert.match(String((await request('/login?problem=secret')).body), /copy it again[\s\S]*DISCORD_CLIENT_SECRET/);
});

test('a login discord doesn\'t finish says so and lets nobody in', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const broken of [{ status: 500 }, { token: { scope: 'identify' } }, { guilds: [{ id: '1', permissions: 'x' }] }]) {
    t.mock.restoreAll();
    t.mock.method(console, 'error', () => {});
    fakeDiscord(t, broken);
    assert.deepEqual(goesTo(await back(await start())), FAILED('discord'));
  }
  assert.deepEqual(state.webSessions, {});
  client.application.id = null;
  assert.deepEqual(goesTo(await request('/login/start')), FAILED('starting'));
  assert.deepEqual(goesTo(await request('/login/callback')), FAILED('starting'));
  t.after(() => { process.env.DISCORD_CLIENT_SECRET = 'client-secret'; });
  delete process.env.DISCORD_CLIENT_SECRET;
  for (const path of ['/login/start', '/login/callback']) assert.deepEqual(goesTo(await request(path)), FAILED('off'));
  // whoever runs the bot reads this one, so it names what to set and the exact address
  const { body } = await request('/login?problem=off');
  assert.match(String(body), /client secret in DISCORD_CLIENT_SECRET/);
  assert.ok(String(body).includes(`<code>${SITE}/login/callback</code> under Redirects`));
});

test('logging in again swaps the token, and a 6th browser ends the oldest one', async (t) => {
  fakeDiscord(t);
  const first = logIn(MEMBER);
  // a browser sends the old login's cookie on the way to discord, and holds it back on the way in
  await back(await start('/login/start?again', { cookie: first }));
  assert.equal((await request('/api/me', { cookie: first })).status, 401);
  assert.equal(Object.keys(state.webSessions).length, 1);
  // only one that logs another out has to reach the backup
  const backup = join(stateDir, 'state.json.bak');
  const isIn = (cookie) => readFileSync(backup, 'utf8').includes(createHash('sha256').update(cookie.split('=')[1]).digest('base64url'));
  assert.equal(isIn(logIn(MEMBER)), false);
  for (let i = 0; i < 5; i += 1) logIn(MEMBER);
  assert.equal(Object.keys(state.webSessions).length, 5);
});

test('a login ends after a week unused, after 30 days, on Log out, and when the file comes from the backup', async (t) => {
  const start0 = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: start0 });
  const at = (days) => t.mock.timers.setTime(start0 + days * 86_400_000);
  const status = async (cookie) => (await request('/api/me', { cookie })).status;
  const unused = logIn(MEMBER);
  at(8);
  assert.equal(await status(unused), 401);
  const used = logIn(MEMBER);
  for (let day = 8; day < 38; day += 5) {
    at(day);
    assert.equal(await status(used), 200, `day ${day - 8}`);
  }
  at(38.1);
  assert.equal(await status(used), 401);

  const cookie = logIn(MEMBER);
  const id = Object.keys(state.webSessions).at(-1);
  const out = await request('/api/logout', { method: 'POST', cookie });
  assert.match(out.headers['set-cookie'][0], /^__Host-session=; .*Max-Age=0/);
  assert.equal(await status(cookie), 401);
  // the backup doesn't still have it either
  assert.equal(id in JSON.parse(readFileSync(join(stateDir, 'state.json.bak'), 'utf8')).webSessions, false);
  assert.equal((await request('/api/logout', { method: 'POST' })).status, 200, 'twice is fine');
  for (const junk of ['__Host-session=', '__Host-session=__proto__', 'other=1', '__Host-session=constructor']) assert.equal(await status(junk), 401);
});

test('the recovery key logs the owner in for an hour, and changing it ends that', async (t) => {
  t.after(() => { process.env.MASTER_KEY = KEY; });
  const recover = (key, options) => request('/api/recovery', { method: 'POST', body: { key }, ...options });
  const answer = await recover(KEY);
  assert.deepEqual([answer.status, answer.json()], [200, { ok: true }]);
  const [cookie] = cookiesOf(answer);
  const seen = async () => (await request('/api/admin', { cookie })).status;
  assert.equal(await seen(), 200);
  assert.deepEqual((await request('/api/me', { cookie })).json().viewer, {
    id: null, name: 'Recovery key', avatar: null, owner: true, admin: false, locked: null, recent: true, recovery: true, at: state.audit[0].at,
  });
  assert.equal(state.audit[0].what, 'Logged in with the recovery key');
  process.env.MASTER_KEY = 'another-key-that-is-long-enough';
  assert.equal(await seen(), 401);
  process.env.MASTER_KEY = KEY;
  assert.equal(await seen(), 200);
  const later = Date.now() + 3_600_001;
  t.mock.timers.enable({ apis: ['Date'], now: later });
  assert.equal(await seen(), 401);

  // a key that could be guessed doesn't count as one
  process.env.MASTER_KEY = 'short';
  assert.equal((await recover('short')).status, 503);
  delete process.env.MASTER_KEY;
  assert.equal((await recover('')).status, 503);
});

test('5 wrong recovery keys lock out that address for 15 minutes, right key included, and nobody else', async (t) => {
  t.mock.method(console, 'error', () => {});
  const start0 = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: start0 });
  const from = (ip, key) => request('/api/recovery', { method: 'POST', ip, body: { key } });
  for (const key of ['guess', '', undefined, 5, { length: 28 }]) assert.equal((await from('203.0.113.9', key)).status, 403);
  const locked = await from('203.0.113.9', KEY);
  assert.deepEqual([locked.status, locked.headers['retry-after'], locked.json().error], [429, '900', 'Too many wrong keys. Try again in 15 minutes.']);
  assert.equal((await from('198.51.100.4', KEY)).status, 200);
  // a home's whole block of ipv6 addresses is one address
  for (let i = 1; i < 6; i += 1) await from(`2001:db8:1:2::${i}`, 'guess');
  assert.equal((await from('2001:db8:1:2:ffff::9', KEY)).status, 429);
  assert.equal((await from('2001:db8:1:3::1', KEY)).status, 200);
  assert.equal((await from('::ffff:203.0.113.77', KEY)).status, 200);
  t.mock.timers.setTime(start0 + 15 * 60_000 + 1);
  assert.equal((await from('203.0.113.9', KEY)).status, 200);
});

test('a login is named by its browser, and someone gone 90 days is forgotten', async (t) => {
  const named = (agent) => browserName({ headers: { 'user-agent': agent } });
  assert.equal(named('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0'), 'Edge on Windows');
  assert.equal(named('Mozilla/5.0 (iPhone; CPU iPhone OS 18 like Mac OS X) Version/18.0 Safari/604.1'), 'Safari on iPhone');
  assert.equal(browserName({ headers: {} }), 'A browser on an unknown device');

  logIn('1');
  logIn('2');
  logIn('3');
  state.users[2].admin = true;
  state.users[3].blocked = { at: 1 };
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 91 * 86_400_000 });
  logIn('4');
  forgetOldHistories();
  assert.deepEqual(Object.keys(state.users), ['2', '3', '4']);
  assert.deepEqual(Object.values(state.webSessions).map(({ user }) => user), ['4']);
});

test('the old address goes to the new one, and before discord is up the pages still open', async () => {
  assert.deepEqual(goesTo(await request('/master')), [303, '/servers']);
  signIn();
  setMasterClient(null);
  assert.equal((await request('/')).status, 200);
  const { servers } = (await request('/api/me', { cookie: logIn(OWNER) })).json();
  assert.deepEqual(servers, []);
});

// last, since it uses up the minute every login shares
test('one address gets so many tries, and all of them together so many finished logins a minute', async (t) => {
  fakeDiscord(t);
  const ip = '203.0.113.5';
  for (let i = 0; i < 30; i += 1) assert.equal((await request('/login/start', { ip })).headers.location.startsWith('https://discord.com'), true);
  assert.deepEqual(goesTo(await request('/login/start', { ip })), FAILED('slow'));
  assert.deepEqual(goesTo(await request('/login/callback', { ip })), FAILED('slow'));
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3_600_000 });
  // one address sending made-up codes runs out long before everyone does
  const codes = [];
  for (let i = 0; i < 6; i += 1) codes.push((await back(await start(), undefined, { ip })).headers.location);
  assert.deepEqual([codes[4], codes[5]], ['/servers', '/login?problem=busy']);
  for (let i = 0; i < 295; i += 1) assert.equal((await back(await start())).headers.location, '/servers');
  assert.deepEqual(goesTo(await back(await start())), FAILED('busy'));
});
