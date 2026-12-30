// who can see and do what on the website, and that nobody gets past it
import {
  BOT_CHANNEL, MEMBER, OTHER_ROLE, OWNER, SITE, TO_ROLE, asOwner, fakeChannel, fakeServer, logIn, owner, request, signInToBuffalo, trackedCrew,
} from '../helpers/website.js';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import test, { beforeEach } from 'node:test';
import { DiscordAPIError, HTTPError, PermissionsBitField } from 'discord.js';
import { accessIn, liveMember } from '../../src/master/access.js';
import { serverAction } from '../../src/master/actions.js';
import { botActions, pageActions } from '../../src/master/admin.js';
import { handleMaster } from '../../src/master/index.js';
import { BOT_ACTIONS, SERVER_ACTIONS, atLeast } from '../../src/master/levels.js';
import { userActions } from '../../src/master/users.js';
import { state } from '../../src/store.js';

let server;
let client;
let member;
beforeEach(async () => {
  ({ server, client } = signInToBuffalo());
  member = await server.members.fetch(MEMBER);
  state.toRole.id = TO_ROLE;
});

const gives = (...names) => { member.permissions = new PermissionsBitField(names); };
const makeTO = () => member.roles.cache.add(TO_ROLE);
const cookieFor = (id = MEMBER, options) => logIn(id, options);
const see = (cookie, id = 'home') => request(`/api/server?id=${id}`, { cookie });
const change = (cookie, action, params, id = 'home') => request('/api/server', { method: 'POST', cookie, body: { server: id, action, params } });
const manage = (cookie, action, params) => request('/api/admin', { method: 'POST', cookie, body: { action, params } });
const viewer = { ...owner, id: MEMBER, name: 'Crew', owner: false, sessionId: 'crew' };
const level = async (who = viewer) => (await accessIn(who, 'home', { fresh: true }))?.level ?? null;

test('a page big enough goes gzipped when the browser asks for it, and small answers do not', async () => {
  const plain = await request('/privacy');
  assert.ok(Buffer.byteLength(plain.body) >= 1024, 'the privacy page is big enough to be worth gzipping');
  const gzipped = await request('/privacy', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(gzipped.headers['content-encoding'], 'gzip');
  assert.equal(gunzipSync(gzipped.body).toString(), plain.body);
  assert.ok(gzipped.body.length < plain.body.length);
  const small = await request('/api/me', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(small.headers['content-encoding'], undefined, 'a small answer is sent as it is');
  assert.equal(typeof small.body, 'string');
});

test('discord decides what someone can do in a server, and it\'s asked again each time', async (t) => {
  assert.equal(await level(), null, 'just being in the server is nothing');
  makeTO();
  assert.equal(await level(), 'to');
  gives('ManageGuild');
  assert.equal(await level(), 'manager');
  server.ownerId = MEMBER;
  assert.equal(await level(), 'head');
  server.ownerId = OWNER;

  // someone in a timeout can't change anything, unless they're an administrator
  member.isCommunicationDisabled = () => true;
  assert.equal(await level(), null);
  gives('Administrator');
  assert.equal(await level(), 'manager');
  member.isCommunicationDisabled = () => false;

  // a server that wants two-factor on its mods gets it here too
  gives('ManageGuild');
  server.mfaLevel = 1;
  member.roles.cache.clear();
  assert.equal(await level({ ...viewer, twoFactor: false }), null);
  assert.equal(await level(), 'manager');
  gives();
  assert.equal(await level(), null, 'gone the moment discord takes it off');

  assert.equal(await level({ ...viewer, id: '399999999999999999' }), null, 'not in the server');
  t.mock.method(console, 'error', () => {});
  server.members.fetch = async () => { throw new Error('503'); };
  await assert.rejects(level(), { status: 503 });
});

test('a role people can give themselves never makes anyone a TO', async () => {
  makeTO();
  state.matchmaking = { ult: TO_ROLE };
  assert.equal(await level(), null);
});

test('an answer from discord is kept for 30 seconds, except for what can\'t be taken back', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 1_000_000 });
  const fetch = t.mock.method(server.members, 'fetch');
  const ask = (options) => liveMember(server, MEMBER, options);
  await Promise.all([ask(), ask(), ask()]);
  assert.equal(fetch.mock.callCount(), 1);
  await ask({ fresh: true });
  assert.equal(fetch.mock.callCount(), 2);
  t.mock.timers.tick(30_001);
  await ask();
  assert.equal(fetch.mock.callCount(), 3);
  // and the oldest go once there are a lot of them
  for (let i = 0; i < 1001; i += 1) await liveMember(server, `${i}`).catch(() => {});
  await ask();
  assert.equal(fetch.mock.callCount(), 3 + 1001 + 1);
});

test('discord taking too long is an error of its own, never an old yes', async (t) => {
  t.mock.method(console, 'error', () => {});
  gives('ManageGuild');
  const cookie = cookieFor();
  assert.equal((await see(cookie)).status, 200);
  server.members.fetch = () => new Promise(() => {});
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() + 31_000 });
  const asked = see(cookie);
  await new Promise(setImmediate);
  t.mock.timers.tick(4001);
  const { status, body } = await asked;
  assert.equal(status, 503);
  assert.match(body, /Discord isn't answering/);
});

test('nobody gets anything without a login, and a server they can\'t open looks like one that isn\'t there', async () => {
  for (const path of ['/api/me', '/api/server?id=home', '/api/account', '/api/admin']) {
    const answer = await request(path);
    assert.deepEqual([answer.status, answer.json()], [401, { error: 'Log in to see this.' }], path);
  }
  for (const path of ['/api/server', '/api/account', '/api/admin']) assert.equal((await request(path, { method: 'POST' })).status, 401, path);
  const cookie = cookieFor();
  const [real, ...made] = await Promise.all(['home', '500000000000000009', '__proto__', '', 'constructor'].map((id) => see(cookie, id)));
  assert.equal(real.status, 403);
  for (const answer of made) assert.deepEqual([answer.status, answer.body], [403, real.body]);
  for (const id of ['home', '__proto__', undefined]) assert.equal((await change(cookie, 'command', { name: 'help' }, id)).body, real.body);
  assert.deepEqual([state.guilds, {}.players], [{}, undefined], 'and no junk server gets made');
  assert.equal((await request('/api/admin', { cookie })).status, 403);
});

test('every action has a level, and one that has none is turned down', async () => {
  for (const name of Object.keys(pageActions)) assert.ok(Object.hasOwn(SERVER_ACTIONS, name), name);
  for (const name of Object.keys({ ...botActions, ...userActions })) assert.ok(Object.hasOwn(BOT_ACTIONS, name), name);
  for (const name of ['nope', '__proto__', 'constructor']) {
    assert.match((await asOwner('home', name)).error, /doesn't know/, name);
    assert.match((await manage(cookieFor(OWNER), name)).json().error, /doesn't know/, name);
  }
  assert.deepEqual([atLeast('nope', 'to'), atLeast('to', 'nope'), atLeast(undefined, undefined), atLeast('admin', 'manager')], [false, false, false, true]);
});

test('an action, an id or a preset that isn\'t plain text gets past nothing', async () => {
  const cookie = cookieFor(OWNER);
  cookieFor('5');
  for (const [send, action, params] of [
    [change, ['delete-server']], [change, 'apply-preset', { preset: ['trial'] }], [manage, 'block', { id: [OWNER] }], [manage, { op: 'kill' }], [manage],
  ]) assert.deepEqual([(await send(cookie, action, params)).status, state.audit], [400, []], JSON.stringify(action));
  assert.match((await manage(cookie, 'block', { id: 5 })).json().error, /isn't here anymore/);
  assert.equal(state.users[5].blocked, null);
});

test('discord only gets asked again for someone who could do it, and its new answer counts', async (t) => {
  makeTO();
  const cookie = cookieFor();
  const fetch = t.mock.method(server.members, 'fetch');
  const wipe = () => change(cookie, 'delete-server', { confirmed: true });
  for (let i = 0; i < 5; i += 1) assert.equal((await wipe()).status, 403);
  assert.equal(fetch.mock.callCount(), 1);
  server.ownerId = MEMBER;
  fetch.mock.mockImplementation(async () => { throw Object.assign(new Error('Unknown Member'), { code: 10007 }); });
  assert.match((await wipe()).body, /can't manage that server/, 'they left since');
});

test('server staff and bot admins cannot trigger or log an owner rollback', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected Railway call'); });
  const cookie = cookieFor();
  for (const role of ['member', 'TO', 'manager', 'server owner', 'bot admin']) {
    if (role === 'TO') makeTO();
    if (role === 'manager') gives('ManageGuild');
    if (role === 'server owner') server.ownerId = MEMBER;
    if (role === 'bot admin') state.users[MEMBER].admin = true;
    assert.equal((await manage(cookie, 'emergency', { op: 'rollback', confirmed: true })).status, 403, role);
  }
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(state.audit, []);
});

test('each level can do its own part and nothing above it', async () => {
  const cookie = cookieFor();
  const refused = async (levels, sent, allowed) => {
    for (const [name, needed] of Object.entries(levels)) {
      if (atLeast(allowed, needed)) continue;
      const answer = await sent(cookie, name, { confirmed: true, on: true, days: '30', id: OWNER, preset: 'big' });
      assert.equal(answer.status, 403, `${allowed} can't ${name}`);
    }
  };
  makeTO();
  await refused(SERVER_ACTIONS, change, 'to');
  await refused(BOT_ACTIONS, manage, null);
  gives('ManageGuild');
  // the TO's answer was kept for a moment
  await liveMember(server, MEMBER, { fresh: true });
  await refused(SERVER_ACTIONS, change, 'manager');
  server.ownerId = MEMBER;
  await refused(SERVER_ACTIONS, change, 'head');
  server.ownerId = OWNER;
  state.users[MEMBER].admin = true;
  await refused(SERVER_ACTIONS, change, 'admin');
  await refused(BOT_ACTIONS, manage, 'admin');
  assert.deepEqual(state.messages, {});
});

test('a TO changes settings as themselves, and sees less than someone with Manage Server', async () => {
  makeTO();
  state.links = { [MEMBER]: trackedCrew };
  const cookie = cookieFor(MEMBER, { name: 'Crew' });
  const run = (name, values, more) => change(cookie, 'command', { name, values, discord: false, ...more });
  assert.equal((await run('t-o schedule', { day: 5 })).status, 200);
  const [entry] = state.activity;
  assert.deepEqual([entry.by, entry.name, entry.what], [MEMBER, 'crew', '/t-o schedule']);
  // discord's own rule for picking the TO role is Manage Server
  assert.match((await run('t-o role set', { role: OTHER_ROLE })).body, /need Manage Server/);
  assert.equal(state.toRole.id, TO_ROLE);

  const seen = (await see(cookie)).json();
  assert.deepEqual([seen.level, seen.runsAs], ['to', 'crew']);
  for (const hidden of ['activity', 'askHistory', 'links', 'usage', 'feedback', 'emergency', 'users', 'audit']) assert.equal(seen[hidden], undefined, hidden);
  gives('ManageGuild');
  await liveMember(server, MEMBER, { fresh: true });
  const more = (await see(cookie)).json();
  assert.deepEqual([more.level, more.activity.length, Object.keys(more.links)], ['manager', 1, [MEMBER]]);
  for (const hidden of ['feedback', 'emergency', 'users', 'audit', 'funModel']) assert.equal(more[hidden], undefined, hidden);
});

test('setup turned off holds TOs on the website too, and only Manage Server turns it back on', async () => {
  makeTO();
  const cookie = cookieFor();
  const flip = (on) => change(cookie, 'command', { name: 't-o feature-select', values: { group: 'setup', on }, discord: false });
  assert.match((await flip(false)).body, /Manage Server can switch the setup commands/);
  state.messages.commandsOff = ['setup'];
  assert.match((await flip(true)).body, /Only someone with Manage Server/);
  // the page has buttons of its own for part of the setup
  for (const [action, params] of [['help-replies', { visibility: 'private' }], ['back-online', { on: true }], ['sports-channel', { channel: 'main' }]]) {
    assert.match((await change(cookie, action, params)).body, /Only someone with Manage Server/, action);
  }
  assert.deepEqual(state.messages, { commandsOff: ['setup'] });
  // nor does a question asked while they were still on
  state.messages = {};
  const { messages: [{ buttons: [turnOff] }] } = (await change(cookie, 'command', {
    name: 't-o auto-posts', values: { sets: false, streams: false }, discord: false,
  })).json();
  state.messages = { commandsOff: ['setup'] };
  assert.match((await change(cookie, 'button', { customId: turnOff.customId })).body, /Only someone with Manage Server/);
  assert.deepEqual(state.messages, { commandsOff: ['setup'] });
  gives('ManageGuild');
  await liveMember(server, MEMBER, { fresh: true });
  assert.equal((await flip(true)).status, 200);
  assert.deepEqual(state.messages.commandsOff, []);
});

test('where mods need two-factor, a command on the website wants it for Manage Server too', async () => {
  makeTO();
  gives('ManageGuild');
  server.mfaLevel = 1;
  const setRole = { name: 't-o role set', values: { role: OTHER_ROLE }, discord: false };
  assert.match((await change(cookieFor(MEMBER, { twoFactor: false }), 'command', setRole)).body, /need Manage Server/);
  assert.equal(state.toRole.id, TO_ROLE);
  await change(cookieFor(), 'command', setRole);
  assert.equal(state.toRole.id, OTHER_ROLE);
});

test('the fun post limits the bot\'s staff set stay through a manager\'s Undo and reset', async () => {
  gives('ManageGuild');
  const cookie = cookieFor();
  await asOwner('home', 'fun-limits', { user: '3600', server: '600', minute: '1' });
  const { funLimits } = state.messages;
  const [{ id }] = state.activity;
  assert.equal((await see(cookie)).json().activity[0].canUndo, false);
  assert.match((await change(cookie, 'undo-activity', { id })).json().error, /can't be undone/);
  await change(cookie, 'reset-settings', { confirmed: true });
  assert.deepEqual(state.messages.funLimits, funLimits);
  state.messages = { funLimits };
  assert.match((await asOwner('home', 'undo-activity', { id })).said, /back how it was/);
});

test('start.gg turning a request down reads as start.gg\'s trouble, never as a login or a success', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const cookie = cookieFor(OWNER);
  const look = (tournament) => change(cookie, 'preview-tracking', { source: 'tournament', tournament });
  for (const [slug, ok, status] of [['one', false, 401], ['two', true, 200]]) {
    globalThis.fetch = async () => ({ ok, status, json: async () => ({ message: 'secret', errors: [{ message: 'secret' }] }) });
    const answer = await look(slug);
    assert.deepEqual([answer.status, answer.json().error], [502, "Couldn't get that from start.gg right now. Try again in a few minutes."]);
  }
  assert.equal(logged.mock.callCount(), 2);
});

test('Post now says what someone can fix, and keeps what broke in the log', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  gives('ManageGuild');
  state.channelId = BOT_CHANNEL;
  state.deploy = { id: 'deployed', at: 1 };
  const cookie = cookieFor();
  const failing = async (err) => {
    server.channels.cache.get(BOT_CHANNEL).send = async () => { throw err; };
    const answer = await change(cookie, 'force', { type: 'updates' });
    return [answer.status, answer.json().error];
  };
  const [status, error] = await failing(new DiscordAPIError({ code: 50013, message: 'secret' }, 50013, 403, 'POST', 'secret', {}));
  assert.equal(status, 502);
  assert.match(error, /missing a permission/);
  // discord being down isn't the bot's fault either
  const [down, why] = await failing(new HTTPError(503, 'Service Unavailable', 'POST', 'secret', {}));
  assert.equal(down, 502);
  assert.match(why, /^Discord is having trouble/);
  const [broke, line] = await failing(new TypeError('secret'));
  assert.equal(broke, 500);
  assert.match(line, /went wrong on the bot's side/);
  assert.equal(logged.mock.callCount(), 3);
});

test('a channel someone can\'t see isn\'t offered, picked or posted in', async () => {
  makeTO();
  const mods = fakeChannel('100000000000000009', { name: 'mods' });
  mods.permissionsFor = (who) => ({ has: () => who?.id !== MEMBER, missing: () => [] });
  server.channels.cache.set(mods.id, mods);
  const cookie = cookieFor();
  assert.deepEqual((await see(cookie)).json().channels.map(({ name }) => name), ['bot']);
  assert.match((await change(cookie, 'command', { name: 't-o auto-posts', values: { channel: mods.id } })).body, /channel can't be/);
  assert.equal(state.channelId, null);
  assert.deepEqual((await see(cookieFor(OWNER))).json().channels.map(({ name }) => name), ['bot', 'mods']);

  state.channelId = mods.id;
  mods.send = async () => assert.fail('it posted there');
  assert.match((await change(cookie, 'command', { name: 'help', values: {} })).body, /can't send messages in #mods/);
  assert.equal((await change(cookie, 'command', { name: 'help', values: {}, discord: false })).status, 200);
});

test('only a button that login got shown can be pressed', async () => {
  makeTO();
  state.players = { 1: trackedCrew };
  const [mine, other] = [cookieFor(), cookieFor()];
  const press = (cookie, customId) => change(cookie, 'button', { customId });
  for (const id of [`confirm:untrack:1:${MEMBER}`, 'more:x', '', undefined, 5]) assert.match((await press(mine, id)).body, /too old/, id);
  const { messages: [{ buttons: [confirm] }] } = (await change(mine, 'command', { name: 'player-track remove', values: { player: '1' } })).json();
  assert.match((await press(other, confirm.customId)).body, /too old/);
  assert.ok(state.players[1]);
  assert.equal((await press(mine, confirm.customId)).status, 200);
  assert.deepEqual(state.players, {});
});

test('shown buttons don\'t pile up', async () => {
  state.players = { 1: trackedCrew };
  const ask = (sessionId) => serverAction({ ...owner, sessionId }, 'home', 'command', { name: 'player-track remove', values: { player: '1' }, discord: false });
  const press = (sessionId, { messages: [{ buttons: [, cancel] }] }) => (
    serverAction({ ...owner, sessionId }, 'home', 'button', { customId: cancel.customId }));
  const first = await ask('first');
  for (let i = 0; i < 500; i += 1) await ask(`login-${i}`);
  assert.match((await press('first', first)).error, /too old/);
  assert.equal((await press('login-499', first)).ok, true);
});

test('a change has to come from the website\'s own page', async () => {
  const cookie = cookieFor(OWNER);
  const send = (headers, body = { server: 'home', action: 'back-online', params: { on: true } }) => (
    request('/api/server', { method: 'POST', cookie, body, headers }));
  for (const headers of [
    { origin: 'https://evil.example' }, { origin: undefined }, { origin: 'null' }, { origin: `${SITE}.evil.example` },
    { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { 'sec-fetch-site': 'none' },
  ]) assert.equal((await send(headers)).status, 403, JSON.stringify(headers));
  // the kinds of body a form on another site can send
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', undefined]) {
    assert.equal((await send({ 'content-type': type })).status, 415, type);
  }
  assert.equal(state.messages.backOnline, undefined);
  for (const body of ['', '{bad', 'null', '5', JSON.stringify({ action: '🍁'.repeat(26_000) })]) {
    assert.match((await send({}, body)).json().error, /can't read/, 'by bytes, not characters');
  }
  assert.equal((await send({ 'sec-fetch-site': 'same-origin', 'content-type': 'application/json; charset=utf-8' })).status, 200);
  assert.equal((await request('/api/server?server=home&action=back-online', { cookie })).status, 403, 'reading never changes anything');
});

test('a body that arrives in the middle of a character is still read whole, and a dropped one fails closed', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const cookie = cookieFor(OWNER);
  const send = () => {
    const req = Object.assign(new PassThrough(), {
      method: 'POST', url: '/api/server', headers: { cookie, 'x-real-ip': 'split', origin: SITE, 'content-type': 'application/json' },
    });
    const res = { writeHead: (status) => { res.status = status; }, end: (body) => { res.body = body; } };
    return { req, answered: handleMaster(req, res).then(() => res) };
  };
  const bytes = Buffer.from(JSON.stringify({ server: 'home', action: 'command', params: { name: 't-o socials add', values: { name: '🍁', link: 'https://twitch.tv/x' }, discord: false } }));
  const split = send();
  const middle = bytes.indexOf('🍁') + 2;
  split.req.write(bytes.subarray(0, middle));
  await new Promise(setImmediate);
  split.req.end(bytes.subarray(middle));
  assert.equal((await split.answered).status, 200);
  assert.equal(state.socials[0].name, '🍁');
  const dropped = send();
  dropped.req.destroy(new Error('socket hung up'));
  const answer = await dropped.answered;
  // what broke stays in the log
  assert.equal(answer.status, 500);
  assert.doesNotMatch(answer.body, /socket/);
  assert.equal(errors.mock.callCount(), 1);
});

test('one address and one person can only ask for so much', async () => {
  const cookie = cookieFor(OWNER);
  const ip = '203.0.113.44';
  for (let i = 0; i < 600; i += 1) await request('/api/me', { ip });
  assert.deepEqual([(await request('/api/me', { ip })).status, (await request('/api/me', { cookie, ip })).status], [429, 429]);
  for (let i = 0; i < 300; i += 1) await request('/api/account', { cookie });
  assert.equal((await request('/api/account', { cookie })).status, 429);
  assert.equal((await request('/api/account', { cookie: cookieFor() })).status, 200);
});

test('the owner needs two-factor and a login from today, and a fresh one for what can\'t be taken back', async (t) => {
  const at = Date.now() + 5_000_000;
  t.mock.timers.enable({ apis: ['Date'], now: at });
  const plain = cookieFor(OWNER, { twoFactor: false });
  const me = async (cookie) => (await request('/api/me', { cookie })).json().viewer;
  // a no says what's in the way and that logging in again helps, which is only so for staff
  const turnedAway = async (answer, why) => {
    const { status, json } = await answer;
    assert.deepEqual([status, json().again], [403, true]);
    assert.match(json().error, why);
  };
  const { owner: isOwner, locked } = await me(plain);
  assert.equal(isOwner, false);
  assert.match(locked, /until your Discord account has two-factor on/);
  await turnedAway(request('/api/admin', { cookie: plain }), /two-factor on/);
  await turnedAway(see(plain), /two-factor on/);
  await turnedAway(manage(plain, 'check', {}), /two-factor on/);
  assert.equal((await request('/api/admin', { cookie: cookieFor() })).json().again, false);

  const cookie = cookieFor(OWNER);
  const makeAdmin = () => manage(cookie, 'make-admin', { id: MEMBER });
  cookieFor();
  t.mock.timers.setTime(at + 16 * 60_000);
  const old = await makeAdmin();
  assert.deepEqual([old.status, old.json().again], [403, true]);
  assert.equal((await change(cookie, 'delete-server', { confirmed: true })).json().again, true);
  assert.equal((await manage(cookie, 'emergency', { op: 'deploy' })).json().again, true);
  // stopping the bot can't wait for that
  assert.equal((await manage(cookie, 'emergency', { op: 'kill', confirmed: true })).status, 200);
  assert.equal(state.emergency.killed, true);
  t.mock.timers.setTime(at + 86_401_000);
  assert.equal((await me(cookie)).owner, false);
  await turnedAway(manage(cookie, 'emergency', { op: 'restart' }), /a login from the last day/);
});

test('while the bot is stopped nothing changes, but the owner can still look and start it again', async () => {
  const cookie = cookieFor(OWNER);
  await manage(cookie, 'emergency', { op: 'kill', confirmed: true });
  assert.match((await change(cookie, 'back-online', { on: true })).json().error, /stopped/);
  assert.match((await change(cookie, 'command', { name: 'sama-status', discord: false })).body, /Stopped/);
  gives('ManageGuild');
  assert.match((await change(cookieFor(), 'command', { name: 'sama-status', discord: false })).json().error, /stopped/);
  assert.equal((await see(cookie)).json().stopped, true);
  assert.equal((await manage(cookie, 'emergency', { op: 'restart' })).status, 200);
  assert.equal(state.emergency.killed, false);
  assert.deepEqual(state.audit.map(({ what }) => what), ['Stopped the bot', 'Started the bot again']);
});

test('everyone gets the servers they can open and the ones they could add the bot to', async (t) => {
  t.after(() => { delete process.env.MULTI_GUILD; });
  process.env.MULTI_GUILD = 'true';
  for (const id of ['away', 'secret']) {
    const other = fakeServer({ id, name: id });
    other.members.fetch = async () => { throw Object.assign(new Error('Unknown Member'), { code: 10007 }); };
    client.guilds.cache.set(id, other);
  }
  gives('ManageGuild');
  const guilds = [
    { id: 'home', name: 'Buffalo Smash', manages: true }, { id: 'away', name: 'away', manages: true },
    { id: 'new', name: 'New one', manages: true }, { id: 'other', name: 'Not theirs', manages: false },
  ];
  const mine = async (cookie) => (await request('/api/me', { cookie })).json();
  const { servers, addable, unsure } = await mine(cookieFor(MEMBER, { guilds }));
  // the one they were kicked from since logging in isn't listed
  assert.deepEqual([servers.map(({ id, level: can }) => [id, can]), addable, unsure], [[['home', 'manager']], [{ id: 'new', name: 'New one' }], false]);
  // the owner's list never waits on discord, since the level is theirs whatever it says
  const asked = t.mock.method(client.guilds.cache.get('secret').members, 'fetch');
  assert.deepEqual((await mine(cookieFor(OWNER))).servers.map(({ id, level: can }) => [id, can]).sort(), [['away', 'owner'], ['home', 'owner'], ['secret', 'owner']]);
  assert.equal(asked.mock.callCount(), 0);

  t.mock.method(console, 'error', () => {});
  client.guilds.cache.get('away').members.fetch = async () => { throw new Error('503'); };
  await liveMember(client.guilds.cache.get('away'), MEMBER, { fresh: true }).catch(() => {});
  assert.equal((await mine(cookieFor(MEMBER, { guilds }))).unsure, true);

  // opening a server the owner isn't in goes in the bot's own log, once a login
  const cookie = cookieFor(OWNER);
  for (let i = 0; i < 2; i += 1) assert.equal((await see(cookie, 'secret')).status, 200);
  assert.deepEqual(state.audit.map(({ what, about }) => [what, about]), [["Opened a server they aren't in", 'secret']]);
});
