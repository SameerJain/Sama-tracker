// the server side of the owner's page at /master: who gets in, what it's sent, and running the bot's own commands from it
import {
  BOT_CHANNEL, MEMBER, OTHER_ROLE, OWNER, TO_ROLE, VOICE, fakeChannel, fakeServer, request, signInToBuffalo, trackedCrew,
} from '../helpers/master-page.js';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import test, { beforeEach } from 'node:test';
import { handleMaster, masterAction, masterSnapshot, setMasterClient } from '../../src/master/index.js';
import { pageSnapshot } from '../../src/master/snapshot.js';
import { state } from '../../src/store.js';

let server;
let client;
beforeEach(() => { ({ server, client } = signInToBuffalo()); });

const command = (name, values, guildId) => masterAction(guildId, 'command', { name, values });
const preview = (name, values) => masterAction('home', 'command', { name, values, discord: false });
const press = (button) => masterAction('home', 'button', { customId: button?.customId ?? button });
const textOf = ({ messages }) => JSON.stringify(messages);

// a channel the bot can post in, and what it posted there
function postsTo(channel = server.channels.cache.get(BOT_CHANNEL)) {
  const posted = [];
  channel.send = async (payload) => {
    posted.push(payload);
    const message = { edit: async () => message, delete: async () => {} };
    return message;
  };
  return posted;
}

test('the key is MASTER_KEY or ADMIN_SECRET, and with neither the data stays locked', async (t) => {
  t.after(() => {
    process.env.MASTER_KEY = 'test-key';
    delete process.env.ADMIN_SECRET;
  });
  const status = async (key) => (await request('/api/master/snapshot', { key })).status;
  assert.equal(await status('test-key'), 200);
  for (const wrong of ['wrong-ky', 'longer-wrong-key', null]) assert.equal(await status(wrong), 403);
  delete process.env.MASTER_KEY;
  assert.equal(await status(''), 503);
  process.env.ADMIN_SECRET = 'other';
  assert.deepEqual([await status('other'), await status('test-key')], [200, 403]);
});

test('10 wrong passwords lock out that address for 15 minutes, right password included, and nobody else', async (t) => {
  const from = (ip, key) => request('/api/master/snapshot', { ip, key });
  const start = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: start });
  for (let i = 0; i < 10; i += 1) assert.equal((await from('203.0.113.9', 'guess')).status, 403);
  const locked = await from('203.0.113.9');
  assert.deepEqual([locked.status, locked.headers['retry-after']], [429, '900']);
  assert.equal(JSON.parse(locked.body).error, 'Too many wrong passwords. Try again in 15 minutes.');
  assert.equal((await from('198.51.100.4')).status, 200);
  t.mock.timers.setTime(start + 15 * 60_000 + 1);
  assert.equal((await from('203.0.113.9')).status, 200);
  // made-up addresses can't fill the memory: the oldest one goes, along with its misses
  for (let i = 0; i < 9; i += 1) await from('203.0.113.10', 'guess');
  for (let i = 0; i < 5000; i += 1) await from(`made-up-${i}`, 'guess');
  assert.equal((await from('203.0.113.10', 'guess')).status, 403);
  assert.equal((await from('203.0.113.10')).status, 200);
});

test('another website can\'t lock the owner out, since only a tried password counts', async () => {
  const from = (options) => request('/api/master/action', { ip: '203.0.113.20', ...options });
  // a page the owner visits can send these from the owner's address, but never with a password on them
  for (let i = 0; i < 10; i += 1) assert.equal((await from({ method: i % 2 ? 'POST' : 'OPTIONS', key: null })).status, 403);
  assert.notEqual((await from({ method: 'POST' })).status, 429);
});

test('every file the page asks for is served with its type, and nothing else in the folder is left over', async () => {
  const page = await request('/master', { key: null });
  const found = new Set([...page.body.matchAll(/\b(?:src|href)="(\/[^"]+)"/g)].map(([, address]) => address));
  for (const address of found) {
    const { handled, status, headers, body } = await request(address, { key: null });
    assert.deepEqual([handled, status], [true, 200], address);
    assert.equal(headers['content-type'], address.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', address);
    if (address.endsWith('.css')) continue;
    const imports = body.matchAll(/\b(?:from|import)\s*['"]([^'"]+)['"]/g);
    for (const [, name] of imports) found.add(new URL(name, `http://bot${address}`).pathname);
  }
  const files = readdirSync('src/master/page', { recursive: true }).filter((name) => /\.(js|css)$/.test(name));
  assert.deepEqual([...found].sort(), files.map((name) => `/master/${name.replaceAll('\\', '/')}`).sort());
});

test('the page only runs its own files, nothing keeps a copy, and only the hub may frame it', async () => {
  const page = await request('/master', { key: null });
  assert.equal(page.headers['content-type'], 'text/html; charset=utf-8');
  const policy = new Map(page.headers['content-security-policy'].split('; ').map((rule) => {
    const [name, ...sources] = rule.split(' ');
    return [name, sources.join(' ')];
  }));
  assert.deepEqual(Object.fromEntries(policy), {
    'default-src': "'none'", 'script-src': "'self'", 'style-src': "'self'", 'connect-src': "'self'", 'img-src': 'https: data:',
    'base-uri': "'none'", 'form-action': "'none'", 'frame-ancestors': "'self' https://samatracker.vercel.app",
  });
  assert.equal(page.headers['referrer-policy'], 'no-referrer');
  for (const { headers } of [page, await request('/api/master/snapshot')]) assert.equal(headers['cache-control'], 'no-store');
  // the sign-in page shows whatever picture the bot has on discord right now
  const avatar = '<img src="https://cdn.example/avatar.png"';
  assert.ok(page.body.includes(avatar));
  setMasterClient(null);
  const before = await request('/master', { key: null });
  assert.doesNotMatch(before.body, /bot-avatar|<img /, 'no picture before discord is up');
});

test('a request is read whole and carefully, and a bad one fails closed', async () => {
  const post = (body) => request('/api/master/action', { method: 'POST', body });
  const error = ({ status, body }) => [status, JSON.parse(body).error];
  assert.equal((await post(JSON.stringify({ action: 'command', params: { name: 'help', values: {} } }))).status, 200);
  assert.deepEqual(error(await post(JSON.stringify({ action: 'command', params: { name: 'nope' } }))), [400, 'unknown command']);
  assert.deepEqual(error(await post('{bad')), [400, 'bad json']);
  assert.deepEqual(error(await post(JSON.stringify({ action: '🍁'.repeat(26_000) }))), [400, 'body too big'], 'by bytes, not characters');
  assert.deepEqual(error(await post('')), [400, 'unknown action undefined']);
  // only the guildId param counts, and a lone % never throws
  for (const query of ['xguildId=other&guildId=home', 'guildId=%']) {
    assert.equal(JSON.parse((await request(`/api/master/snapshot?${query}`)).body).current, 'home');
  }
  assert.equal((await request('/api/master/snapshot', { method: 'POST' })).handled, false);

  // a body that arrives in the middle of a character, and one whose connection drops
  const send = () => {
    const req = Object.assign(new PassThrough(), {
      method: 'POST', url: '/api/master/action', headers: { authorization: 'Bearer test-key', 'x-real-ip': 'split' },
    });
    const res = { writeHead: (status) => { res.status = status; }, end: (body) => { res.body = body; } };
    return { req, answered: handleMaster(req, res).then(() => res) };
  };
  const bytes = Buffer.from(JSON.stringify({ action: '🍁' }));
  const split = send();
  split.req.write(bytes.subarray(0, bytes.indexOf('🍁') + 2));
  await new Promise(setImmediate);
  split.req.end(bytes.subarray(bytes.indexOf('🍁') + 2));
  assert.deepEqual(error(await split.answered), [400, 'unknown action 🍁']);
  const dropped = send();
  dropped.req.destroy(new Error('socket hung up'));
  assert.deepEqual(error(await dropped.answered), [400, 'socket hung up']);
});

test('before discord is up, a command still runs, as a stand-in owner with no server to look at', async () => {
  setMasterClient(null);
  const snap = await pageSnapshot();
  assert.deepEqual([snap.servers, snap.runsAs], [[{ id: 'home', name: 'home' }], 'master']);
  assert.deepEqual([snap.channels, snap.roles, snap.members], [[], [], []]);
  assert.match(textOf(await command('help', {})), /\/help verbose:True/);
  assert.match((await masterAction('home', 'preview-tracking', { source: 'server' })).error, /connect/);
});

test('the snapshot has the server\'s channels, roles and people and every command, and is a copy', () => {
  const snap = masterSnapshot('home');
  assert.deepEqual([snap.servers, snap.multi], [[{ id: 'home', name: 'Buffalo Smash' }], false]);
  assert.deepEqual(snap.channels, [{ id: BOT_CHANNEL, name: 'bot', type: 0 }], 'no voice, no threads');
  assert.deepEqual(snap.roles, [{ id: TO_ROLE, name: 'TO' }, { id: OTHER_ROLE, name: 'Tournament Organizers' }]);
  assert.deepEqual(snap.members, [{ id: OWNER, name: 'Sammy' }, { id: MEMBER, name: 'Crew Discord' }]);
  // every command has an area, so none lands under Other
  assert.deepEqual(snap.commands.filter(({ area }) => area === 'Other'), []);
  assert.equal(snap.commands.find(({ name }) => name === 'view_pfp').area, 'Fun');
  snap.pings.calls.push('nobody');
  assert.deepEqual(state.callPings, []);
});

test('the snapshot leaves out watched posts and bracket entries', () => {
  state.tournaments = { 8: { id: 8, name: 'Local', entries: [{ tag: 'Private entry' }] } };
  state.resultPosts = [{ messageId: 'internal-id' }];
  const snap = masterSnapshot();
  assert.equal(snap.tournaments[0].name, 'Local');
  assert.doesNotMatch(JSON.stringify(snap), /Private entry|internal-id/);
});

test('the Features list has every command group and every automatic post once', () => {
  const { features, groups, switches } = masterSnapshot();
  assert.deepEqual(features.map(({ group }) => group).filter(Boolean).sort(), Object.keys(groups).sort());
  assert.deepEqual(features.flatMap(({ posts = [] }) => posts).sort(), Object.keys(switches).sort());
});

test('snapshots reuse the deployments answer for a minute instead of asking railway every time', async (t) => {
  const railway = { RAILWAY_TOKEN: 'token', RAILWAY_SERVICE_ID: 'service', RAILWAY_ENVIRONMENT_ID: 'env', RAILWAY_PROJECT_ID: 'project' };
  Object.assign(process.env, railway);
  t.after(() => { for (const key of Object.keys(railway)) delete process.env[key]; });
  const deployment = { id: 'dep-1', status: 'ACTIVE', createdAt: '2026-12-15T00:00:00Z' };
  const ask = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: { deployments: { edges: [{ node: deployment }] } } }));
  assert.deepEqual((await pageSnapshot('home')).deployments, [deployment]);
  assert.deepEqual((await pageSnapshot('home')).deployments, [deployment]);
  assert.equal(ask.mock.callCount(), 1);
  const later = Date.now() + 61_000;
  t.mock.method(Date, 'now', () => later);
  await pageSnapshot('home');
  assert.equal(ask.mock.callCount(), 2);
});

test('commands run the bot\'s own handlers as the owner, so they do what discord does, reminders and all', async () => {
  const settings = await command('t-o auto-posts', { sets: false, channel: BOT_CHANNEL, unknown: 'ignored' });
  assert.match(textOf(settings), new RegExp(`Automatic posts go in <#${BOT_CHANNEL}>`));
  assert.deepEqual([state.messages.sets, state.channelId, masterSnapshot().channelId], [false, BOT_CHANNEL, BOT_CHANNEL]);
  assert.match(textOf(await command('t-o schedule', { day: 5, time: '20:00' })), /Friday 20:00/);
  await command('player-track add', { profile: 'https://start.gg/user/crew' });
  assert.equal(state.players[1].tag, 'Crew');
  assert.match(textOf(await command('t-o tournament add', { tournament: 'start.gg/tournament/local' })), /Tracking Local/);
  assert.ok(state.tournaments[7].reminder.deadline);
  await command('notification-settings', { user: MEMBER, dm_start: 'on' });
  assert.deepEqual(state.startDmPings, [MEMBER]);

  // a picture uploaded from disk comes along as data, and a link stays a link
  const pictures = async (name) => Object.values((await command(name, {})).messages[0].files);
  assert.match((await pictures('slippi leaderboard'))[0], /^data:image\/png;base64,/);
  assert.deepEqual(await pictures('view_pfp'), ['https://cdn.example/avatar.png']);
});

test('the owner is asked for when discord hasn\'t said, and an app a team owns runs as the team\'s owner', async () => {
  // match calls are only for people the bot has a start.gg account for
  state.links = { [OWNER]: { userId: 5, playerId: 50, discordId: OWNER, tag: 'Samatron' }, [MEMBER]: trackedCrew };
  client.application = { owner: null, async fetch() { this.owner = { id: OWNER }; } };
  await command('notification-settings', { calls: 'on' });
  client.application.owner = { ownerId: MEMBER, id: 'team' };
  await command('notification-settings', { calls: 'on' });
  assert.deepEqual(state.callPings, [OWNER, MEMBER]);
});

test('options get discord\'s checks before a handler sees them', async () => {
  for (const [name, values, problem] of [
    ['t-o tournament add', {}, 'tournament is needed'],
    ['t-o auto-posts', { threads: 'bogus' }, 'threads can\'t be bogus'],
    ['t-o auto-posts', { event_length: 99 }, 'event_length can\'t be 99'],
    ['t-o auto-posts', { event_length: 2.5 }, 'event_length can\'t be 2.5'],
    ['t-o auto-posts', { event_length: 'x' }, 'event_length can\'t be x'],
    ['t-o auto-posts', { sets: 'yes' }, 'sets can\'t be yes'],
    ['t-o auto-posts', { channel: VOICE }, `channel can't be ${VOICE}`],
    ['t-o auto-posts', { channel: '1' }, 'channel can\'t be 1'],
    ['t-o socials add', { name: 'x'.repeat(51), link: 'https://twitch.tv/x' }, `name can't be ${'x'.repeat(51)}`],
    ['notification-settings', { user: '399999999999999999' }, 'user can\'t be 399999999999999999'],
    ['notification-settings', { user: 'Nobody Here' }, 'user can\'t be Nobody Here'],
    ['t-o role set', { role: '1' }, 'role can\'t be 1'],
    ['matchmaking role', { game: 'ult', duration: 0.25 }, 'duration can\'t be 0.25'],
    ['samai', { image: 'https://example.com/x.png' }, 'image needs a link to a picture in Discord'],
  ]) assert.deepEqual(await command(name, values), { error: problem });
  await command('t-o role set', { role: TO_ROLE });
  assert.equal(state.toRole.id, TO_ROLE);
});

test('a user box takes an id, a server member\'s discord name, or a tag the bot knows', async () => {
  state.players = { 1: trackedCrew };
  state.links = { [OWNER]: { userId: 5, discordId: OWNER, tag: 'Samatron' }, 3: { userId: 6, discordId: '3', tag: 'Gone' } };
  for (const [user, id] of [[MEMBER, MEMBER], ['crew', MEMBER], ['Samatron', OWNER], ['sammy', OWNER], ['Crew Discord', MEMBER]]) {
    state.callPings = [];
    await command('notification-settings', { user, calls: 'on' });
    assert.deepEqual(state.callPings, [id], user);
  }
  assert.match((await command('notification-settings', { user: 'Gone' })).error, /user can't be Gone/);
});

test('Are you sure, Undo and a report\'s buttons press the way they do in discord', async () => {
  state.players = { 1: trackedCrew };
  const asked = await command('player-track remove', { player: '1' });
  const [confirm, cancel] = asked.messages[0].buttons;
  assert.equal((await press(cancel)).messages[0].replaces, true);
  assert.ok(state.players[1]);
  const removed = await press(confirm);
  assert.equal(removed.messages[0].replaces, true);
  assert.deepEqual(state.players, {});
  await press(removed.messages[0].buttons[0]);
  assert.ok(state.players[1], 'Undo put them back');

  // a private report that can't run drops its thinking reply for a private note, and a Full report puts its message back
  const report = await press('private:nope');
  assert.equal(report.messages.length, 1);
  assert.match(report.messages[0].content, /doesn't work anymore/);
  assert.ok((await press('more:nope')).messages.some((reply) => reply.replaces));
  for (const nothing of ['', 5]) assert.equal((await press(nothing)).error, 'pick a button');
});

test('autocomplete answers every box with the bot\'s own choices, even an empty one', async () => {
  state.players = { 1: trackedCrew };
  const suggest = (name, option, value) => masterAction(null, 'autocomplete', { name, option, value });
  assert.ok((await suggest('player-track remove', 'player', 'cr')).choices.some((choice) => choice.value === '1'));
  assert.ok((await suggest('t-o schedule', 'timezone', 'New_Y')).choices.some((choice) => choice.value === 'America/New_York'));
  assert.equal((await suggest('nope')).error, 'unknown command');
  const boxes = masterSnapshot().commands
    .flatMap(({ name, options }) => options.filter((option) => option.autocomplete).map((option) => [name, option.name]));
  assert.ok(boxes.length > 10);
  for (const [name, option] of boxes) assert.ok(Array.isArray((await suggest(name, option, '')).choices), `${name} ${option}`);
});

test('a command whose group is off runs on the page but not in Discord', async () => {
  state.messages = { commandsOff: ['tournament_tracking'] };
  assert.deepEqual(await command('t-o tournament list'), {
    error: '/t-o tournament list is turned off in this server. Turn it on under Features to run it in Discord.',
  });
  assert.equal((await preview('t-o tournament list')).ok, true);
  const { off } = masterSnapshot();
  assert.ok(off.includes('t-o tournament remove'));
  assert.ok(!off.includes('help') && !off.includes('t-o auto-posts'));
  // the website-only switch gets named instead of the feature ones
  state.messages = { webOnly: true };
  assert.match((await command('t-o auto-posts', {})).error, /Website-only controls is on/);
});

test('while stopped only /sama-status runs, it stays on the page, and the page still loads', async () => {
  state.channelId = BOT_CHANNEL;
  const posted = postsTo();
  state.emergency = { killed: true, awaiting: null };
  const { messages: [{ embeds: [card] }] } = await command('sama-status', {});
  assert.equal(card.title, 'Status: Stopped');
  assert.match(JSON.stringify(card), /Stopped:.*killed the bot/);
  assert.match((await command('help', {})).error, /stopped/);
  assert.match((await masterAction('home', 'force', { type: 'updates', name: 'sama-status' })).error, /stopped/);
  assert.deepEqual(posted, []);
  assert.equal(masterSnapshot().emergency.killed, true);
});

test('a handler that throws gets the same line discord would show', async (t) => {
  t.mock.method(console, 'error', () => {});
  client.user = null;
  assert.match((await command('sama-status', {})).messages.at(-1).content, /went wrong|bug/i);
});

test('an unknown server, action or command fails closed without making an entry', async () => {
  assert.equal((await command('help', {}, 'junk')).error, 'unknown server');
  assert.deepEqual(state.guilds, {});
  // __proto__ used to reach the store's forGuild and land on Object.prototype
  assert.equal((await masterAction('__proto__', 'check', { name: 'tournaments' })).error, 'unknown server');
  assert.equal({}.players, undefined);
  assert.equal(masterSnapshot('__proto__').current, 'home');
  assert.equal((await masterAction(null, 'nope')).error, 'unknown action nope');
  assert.equal((await masterAction(null, 'constructor')).error, 'unknown action constructor');
  assert.equal((await masterAction(null, 'command')).error, 'unknown command');
  assert.equal((await masterAction('home', 'emergency', { op: 'nope' })).error, 'unknown emergency op nope');
  assert.match((await masterAction(null, 'check', {})).error, /pick tournaments/);
  assert.match((await masterAction(null, 'force', { type: 'nope' })).error, /unknown post nope/);
  assert.match((await masterAction(null, 'apply-preset', { preset: '__proto__', confirmed: true })).error, /preset/);
  assert.match((await masterAction(null, 'back-online', { on: 'false' })).error, /on or off/);
});

test('what can\'t be taken back needs a yes from the page', async () => {
  for (const [action, params] of [
    ['apply-preset', { preset: 'big' }], ['emergency', { op: 'kill' }], ['emergency', { op: 'rollback', confirmed: 'true' }],
  ]) assert.match((await masterAction('home', action, params)).error, /confirm/, params.op);
  assert.deepEqual([state.messages, state.emergency.killed], [{}, false]);
});

test('a railway emergency that fails says why and leaves railway free for the next try', async () => {
  assert.match((await masterAction('home', 'emergency', { op: 'restart-service' })).error, /Railway isn't set up here/);
  assert.match((await masterAction('home', 'emergency', { op: 'restart-service' })).error, /Railway isn't set up here/);
});

test('every server gets its own data, and the checks run in each', async (t) => {
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  client.guilds.cache.set('rochester', fakeServer({ id: 'rochester', name: 'Rochester' }));
  state.players = { 1: trackedCrew };
  // a server that never saved anything starts empty instead of with the root's lists
  const snap = masterSnapshot('rochester');
  assert.deepEqual([snap.current, snap.multi, snap.players], ['rochester', true, {}]);
  assert.deepEqual(snap.servers, [{ id: 'home', name: 'Buffalo Smash' }, { id: 'rochester', name: 'Rochester' }]);
  await command('t-o socials add', { name: 'Stream', link: 'https://twitch.tv/buffalo' }, 'rochester');
  assert.equal(state.guilds.rochester.socials[0].url, 'https://twitch.tv/buffalo');
  assert.deepEqual(masterSnapshot('home').socials, []);
  for (const name of ['tournaments', 'reminders', 'dms']) {
    assert.deepEqual(await masterAction('rochester', 'check', { name }), { ok: true });
  }
});

test('Run in Discord posts a public answer in the bot channel with a copy on the page, and a preview posts nothing', async () => {
  state.channelId = BOT_CHANNEL;
  const posted = postsTo();
  assert.ok((await preview('help')).messages.every((reply) => !reply.posted));
  assert.deepEqual(posted, []);
  assert.equal((await command('help', {})).messages[0].posted, 'bot');
  assert.ok(posted[0].embeds.length);
  // nothing to change answers privately, the way discord only shows it to whoever ran it
  const { messages } = await command('notification-settings', {});
  assert.match(messages[0].content, /Your pings/);
  assert.ok(messages.every((reply) => reply.private));
  assert.equal(posted.length, 1);
});

test('a ping goes out for real, only its thinking reply comes off the page, and it needs a bot channel', async () => {
  const warn = { tournament: 'local', user: MEMBER };
  assert.match((await command('registration-warn', warn)).error, /hasn't picked one/);
  assert.match((await masterAction('home', 'force', { type: 'sets' })).error, /hasn't picked a bot channel/);
  state.channelId = BOT_CHANNEL;
  const posted = postsTo();
  const { messages } = await command('registration-warn', warn);
  assert.equal(posted.length, 1);
  assert.ok(posted[0].content.includes(`<@${MEMBER}>`));
  assert.deepEqual(messages.map((reply) => [reply.posted, reply.content]), [['bot', posted[0].content]]);
  // a preview needs none. they were warned already, so the handler says that instead of pinging
  state.channelId = null;
  assert.match((await preview('registration-warn', warn)).messages[0].content, /warned/);
});

test('a stat lookup goes to the stats channel, unless it\'s private', async () => {
  const reports = fakeChannel('106', { name: 'reports' });
  server.channels.cache.set(reports.id, reports);
  Object.assign(state, {
    players: { 1: trackedCrew }, channelId: BOT_CHANNEL, channels: { stats: reports.id }, messages: { statReplies: 'both' },
  });
  const [main, posted] = [postsTo(), postsTo(reports)];
  const shown = await command('profile', { player: '1' });
  assert.match(textOf(shown), /Crew/);
  assert.equal(shown.messages[0].posted, 'reports');
  const hidden = await command('profile', { player: '1', private: true });
  assert.match(textOf(hidden), /Crew/);
  assert.ok(hidden.messages[0].private);
  assert.deepEqual([main.length, posted.length], [0, 1]);
});

test('a go-bills or go-sabres run here posts its picture in the bot channel, at its real type on the page', async (t) => {
  // two photos to one gif a round, in that order with the random pinned, so the third bills run is the gif
  t.mock.method(Math, 'random', () => 0);
  state.channelId = BOT_CHANNEL;
  const posted = postsTo();
  // giphy keeps its list as json inside a string on its page
  const gif = (id, title) => {
    const found = JSON.stringify({ id, title, images: { downsized: { url: `https://media.giphy.com/media/${id}/giphy.gif` } } });
    return new Response(JSON.stringify(found));
  };
  const picture = (bytes, type) => new Response(new Uint8Array(bytes), { headers: { 'content-type': type } });
  globalThis.fetch = async (url) => {
    if (url === 'https://giphy.com/buffalobills') return gif('gif1', 'Bills Celebration GIF by Buffalo Bills');
    if (url === 'https://giphy.com/buffalosabres') return gif('sgif1', 'Sabres Goal GIF by Buffalo Sabres');
    return String(url).endsWith('.gif') ? picture([71, 73, 70, 56], 'image/gif') : picture([255, 216, 255, 224], 'image/jpeg');
  };
  const run = async (name) => (await command(name, {})).messages[0];
  const photo = await run('go-bills');
  assert.equal(photo.posted, 'bot');
  assert.match(photo.files['bills.jpg'], /^data:image\/jpeg;base64,/);
  await run('go-bills');
  assert.match((await run('go-bills')).files['bills.gif'], /^data:image\/gif;base64,/);
  assert.match((await run('go-sabres')).files['sabres.jpg'], /^data:image\/jpeg;base64,/);
  assert.deepEqual(posted.map(({ embeds: [{ data }], files: [file] }) => [data.image.url, file.name]), [
    ['attachment://bills.jpg', 'bills.jpg'], ['attachment://bills.jpg', 'bills.jpg'], ['attachment://bills.gif', 'bills.gif'],
    ['attachment://sabres.jpg', 'sabres.jpg'],
  ]);
});

test('a /samai picture goes as its discord link, and the card shows it', async () => {
  globalThis.fetch = async () => new Response('nice pic');
  const { messages: [reply] } = await command('samai', { prompt: 'what is this', image: 'https://cdn.discordapp.com/pic.png' });
  assert.equal(reply.embeds[0].image.url, 'https://cdn.discordapp.com/pic.png');
});
