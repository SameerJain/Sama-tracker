// the server side of the website: its files, what it sends each page, and running the bot's own commands from it
import {
  BOT_CHANNEL, MEMBER, OTHER_ROLE, OWNER, TO_ROLE, VOICE, adminSees, asOwner, fakeChannel, fakeServer, logIn, owner, ownerSees, request,
  signInToBuffalo, trackedCrew,
} from '../helpers/website.js';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test, { beforeEach } from 'node:test';
import { Collection } from 'discord.js';
import { node } from '../helpers/fixtures.js';
import { mockApi } from '../helpers/startgg.js';
import { serverAction } from '../../src/master/actions.js';
import { limiter } from '../../src/master/guard.js';
import { setMasterClient } from '../../src/master/index.js';
import { serverSnapshot } from '../../src/master/snapshot.js';
import { state } from '../../src/store.js';

let server;
let client;
beforeEach(() => { ({ server, client } = signInToBuffalo()); });

const command = (name, values, guildId = 'home') => asOwner(guildId, 'command', { name, values });
const preview = (name, values) => asOwner('home', 'command', { name, values, discord: false });
// the owner's way in without discord, which has nobody's id
const recovery = { ...owner, id: null, name: 'Recovery key', recovery: true, sessionId: 'recovery' };
const press = ({ customId }) => asOwner('home', 'button', { customId });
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

test('made-up addresses can\'t fill the memory: the oldest one goes, along with its misses', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const wrong = limiter(1, 15);
  wrong.note('first');
  assert.equal(wrong.over('first'), 900);
  for (let i = 0; i < 5000; i += 1) wrong.note(`made-up-${i}`);
  assert.deepEqual([wrong.over('first'), wrong.over('made-up-0')], [0, 900]);
});

test('every file the pages ask for is served with its type, and nothing else in the folder is left over', async () => {
  const TYPES = { css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', svg: 'image/svg+xml', png: 'image/png' };
  const found = new Set();
  for (const path of ['/', '/login', '/login/help', '/login/recovery', '/privacy', '/terms', '/servers', '/nope']) {
    for (const [, address] of (await request(path)).body.matchAll(/\b(?:src|href|content)="(?:https?:\/\/[^/"]+)?(\/assets\/[^"]+)"/g)) found.add(address);
  }
  for (const address of found) {
    const { handled, status, headers, body } = await request(address);
    const type = address.split('.').pop();
    assert.deepEqual([handled, status, headers['content-type']], [true, 200, TYPES[type]], address);
    if (type !== 'js') continue;
    const imports = body.matchAll(/\b(?:from|import)\s*['"]([^'"]+)['"]/g);
    for (const [, name] of imports) found.add(new URL(name, `http://bot${address}`).pathname);
  }
  const files = readdirSync('src/master/page', { recursive: true }).filter((name) => /\.(js|css|svg|png)$/.test(name));
  assert.deepEqual([...found].sort(), files.map((name) => `/assets/${name.replaceAll('\\', '/')}`).sort());
});

test('a link to the site shows its name, what it does and a picture', async () => {
  const { body } = await request('/privacy');
  const tag = (name) => body.match(new RegExp(`<meta property="og:${name}" content="([^"]+)"`))[1];
  assert.equal(tag('title'), 'Privacy | Sama-tracker');
  assert.match(tag('description'), /Discord bot/);
  const picture = new URL(tag('image'));
  const sent = await request(picture.pathname);
  assert.deepEqual([picture.protocol.startsWith('http'), Buffer.from(sent.body).subarray(1, 4).toString()], [true, 'PNG']);
});

test('the browser tab shows josh allen, on every kind of page', async () => {
  for (const path of ['/', '/login', '/nope']) {
    assert.match((await request(path)).body, /<link\s+rel="icon"[^>]+static\.clubs\.nfl\.com\/[^"]+\.png"/);
  }
});

test('a page only runs its own files, nothing keeps a copy, and no other site may frame it', async () => {
  const cookie = logIn(OWNER);
  for (const path of ['/', '/login', '/servers', '/nope']) {
    const { headers } = await request(path);
    assert.equal(headers['content-type'], 'text/html; charset=utf-8', path);
    assert.deepEqual(Object.fromEntries(headers['content-security-policy'].split('; ').map((rule) => {
      const [name, ...sources] = rule.split(' ');
      return [name, sources.join(' ')];
    })), {
      'default-src': "'none'", 'script-src': "'self'", 'style-src': "'self'", 'connect-src': "'self'", 'img-src': "'self' https: data:",
      'base-uri': "'none'", 'form-action': "'none'", 'frame-ancestors': "'none'",
    }, path);
    assert.equal(headers['referrer-policy'], 'no-referrer', path);
    assert.equal(headers['cache-control'], 'no-store', path);
  }
  assert.equal((await request('/api/server?id=home', { cookie })).headers['cache-control'], 'no-store');
});

test('a query is read carefully, and a page address only answers a read', async () => {
  const cookie = logIn(OWNER);
  // only the id counts, and a lone % never throws
  assert.equal((await request('/api/server?xid=other&id=home', { cookie })).json().current, 'home');
  assert.equal((await request('/api/server?id=%', { cookie })).status, 403);
  for (const path of ['/', '/servers', '/api/me', '/api/nope']) assert.equal((await request(path, { method: 'POST', cookie })).handled, false, path);
});

test('the login page has the bot\'s own picture once discord is up', async () => {
  const pictures = async (path) => (await request(path)).body.match(/<img src="https:[^>]+>/g);
  setMasterClient({ user: { displayAvatarURL: ({ extension }) => `https://cdn.example/bot.${extension}` } });
  assert.deepEqual(await pictures('/login'), ['<img src="https://cdn.example/bot.png" alt="" width="96" height="96" />']);
  assert.equal(await pictures('/privacy'), null);
  setMasterClient(null);
  assert.equal(await pictures('/login'), null);
});

test('before discord is up, a command still runs, with no server to look at', async () => {
  setMasterClient(null);
  const snap = await ownerSees();
  assert.deepEqual([snap.current, snap.name, snap.runsAs], ['home', 'home', 'Sammy']);
  assert.deepEqual([snap.channels, snap.roles, snap.members], [[], [], []]);
  assert.equal((await serverSnapshot(recovery, 'home')).runsAs, 'master');
  assert.match(textOf(await command('help', {})), /\/help verbose:True/);
  assert.match((await asOwner('home', 'preview-tracking', { source: 'server' })).error, /connect/);
});

test('the snapshot has the server\'s channels, roles and people and every command, and is a copy', async () => {
  const snap = await ownerSees();
  assert.deepEqual([snap.current, snap.name, snap.multi], ['home', 'Buffalo Smash', false]);
  assert.deepEqual(snap.channels, [{ id: BOT_CHANNEL, name: 'bot', type: 0 }], 'no voice, no threads');
  assert.deepEqual(snap.roles, [{ id: TO_ROLE, name: 'TO' }, { id: OTHER_ROLE, name: 'Tournament Organizers' }]);
  assert.deepEqual(snap.members, [{ id: OWNER, name: 'Sammy' }, { id: MEMBER, name: 'Crew Discord' }]);
  // every command has an area, so none lands under Other
  assert.deepEqual(snap.commands.filter(({ area }) => area === 'Other'), []);
  assert.equal(snap.commands.find(({ name }) => name === 'view_pfp').area, 'Fun');
  snap.pings.calls.push('nobody');
  assert.deepEqual(state.callPings, []);
});

test('the snapshot leaves out watched posts and bracket entries', async () => {
  state.tournaments = { 8: { id: 8, name: 'Local', entries: [{ tag: 'Private entry' }] } };
  state.resultPosts = [{ messageId: 'internal-id' }];
  const snap = await ownerSees();
  assert.equal(snap.tournaments[0].name, 'Local');
  assert.doesNotMatch(JSON.stringify(snap), /Private entry|internal-id/);
});

test('the Features list has every command group and every automatic post once', async () => {
  const { features, groups, switches } = await ownerSees();
  assert.deepEqual(features.map(({ group }) => group).filter(Boolean).sort(), Object.keys(groups).sort());
  assert.deepEqual(features.flatMap(({ posts = [] }) => posts).sort(), Object.keys(switches).sort());
});

test('the admin page reuses the deployments answer for a minute instead of asking railway every time', async (t) => {
  const railway = { RAILWAY_TOKEN: 'token', RAILWAY_SERVICE_ID: 'service', RAILWAY_ENVIRONMENT_ID: 'env', RAILWAY_PROJECT_ID: 'project' };
  Object.assign(process.env, railway);
  t.after(() => { for (const key of Object.keys(railway)) delete process.env[key]; });
  const deployment = { id: 'dep-1', status: 'ACTIVE', createdAt: '2026-12-15T00:00:00Z' };
  const ask = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: { deployments: { edges: [{ node: deployment }] } } }));
  assert.deepEqual((await adminSees()).deployments, [deployment]);
  assert.deepEqual((await adminSees()).deployments, [deployment]);
  assert.equal(ask.mock.callCount(), 1);
  const later = Date.now() + 61_000;
  t.mock.method(Date, 'now', () => later);
  await adminSees();
  assert.equal(ask.mock.callCount(), 2);
});

test('commands run the bot\'s own handlers as the owner, so they do what discord does, reminders and all', async () => {
  const settings = await command('t-o auto-posts', { sets: false, channel: BOT_CHANNEL, unknown: 'ignored' });
  assert.match(textOf(settings), new RegExp(`Automatic posts go in <#${BOT_CHANNEL}>`));
  assert.deepEqual([state.messages.sets, state.channelId, (await ownerSees()).channelId], [false, BOT_CHANNEL, BOT_CHANNEL]);
  assert.match(textOf(await command('t-o schedule', { day: 5, time: '20:00' })), /Friday 20:00/);
  await command('player-track add', { profile: 'https://start.gg/user/crew' });
  assert.equal(state.players[1].tag, 'Crew');
  assert.match(textOf(await command('t-o tournament add', { tournament: 'start.gg/tournament/local' })), /Tracking Local/);
  assert.ok(state.tournaments[7].reminder.deadline);
  // DMs are the member's own to turn on, so from here they only go off
  state.startDmPings = [MEMBER];
  assert.match(textOf(await command('notification-settings', { user: MEMBER, dm_registration: 'on' })), /DMs are theirs to turn on/);
  await command('notification-settings', { user: MEMBER, dm_start: 'off' });
  assert.deepEqual([state.regDmPings, state.startDmPings], [[], []]);

  // a picture uploaded from disk comes along as data, and a link stays a link
  const pictures = async (name) => Object.values((await command(name, {})).messages[0].files);
  assert.match((await pictures('slippi leaderboard'))[0], /^data:image\/png;base64,/);
  assert.deepEqual(await pictures('view_pfp'), ['https://cdn.example/avatar.png']);
});

test('the recovery key runs commands as the bot\'s owner, or the team\'s owner for an app a team owns', async () => {
  // match calls are only for people the bot has a start.gg account for
  state.links = { [OWNER]: { userId: 5, playerId: 50, discordId: OWNER, tag: 'Samatron' }, [MEMBER]: trackedCrew };
  const turnOnCalls = () => serverAction(recovery, 'home', 'command', { name: 'notification-settings', values: { calls: 'on' } });
  client.application = { owner: null, async fetch() { this.owner = { id: OWNER }; } };
  await turnOnCalls();
  client.application.owner = { ownerId: MEMBER, id: 'team' };
  await turnOnCalls();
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
    ['notification-settings', { user: '399999999999999999' }, 'Nobody here goes by 399999999999999999. Try their exact Discord name or their ID.'],
    ['notification-settings', { user: 'Nobody Here' }, 'Nobody here goes by Nobody Here. Try their exact Discord name or their ID.'],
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
  assert.match((await command('notification-settings', { user: 'Gone' })).error, /^Nobody here goes by Gone/);
  // someone the bot hasn't met since it started gets looked up, and only the exact name counts
  const { members } = server;
  const found = new Collection(['Newcomer', 'Newcomer Two'].map((displayName, i) => [String(i), { displayName, user: { id: `new-${i}`, username: 'x', displayName } }]));
  members.search = async () => found;
  members.fetch = async (wanted) => ({ ...members.cache.get(MEMBER), id: wanted.user ?? wanted });
  state.callPings = [];
  state.links['new-0'] = { userId: 9, discordId: 'new-0', tag: 'Somebody' };
  await command('notification-settings', { user: 'newcomer', calls: 'on' });
  assert.deepEqual(state.callPings, ['new-0']);
  members.search = async () => { throw new Error('down'); };
  assert.match((await command('notification-settings', { user: 'newcomer' })).error, /^Nobody here goes by newcomer/);
});

test('Are you sure and Undo press the way they do in discord', async () => {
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

});

test('Full report changes its message in place, and one that can\'t run puts it back', async () => {
  state.players = { 1: trackedCrew };
  const sets = { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [{ ...node('1', Math.floor(Date.now() / 1000) - 60), state: 3 }] } } };
  mockApi(({ query }) => {
    if (query.includes('user(slug:')) return { user: null };
    return query.includes('player(id: $id)') ? sets : {};
  });
  const { messages: [short] } = await command('stats', { player: '1' });
  const full = short.buttons.find(({ label }) => label === 'Full report');
  assert.equal((await press(full)).messages[0].replaces, true);
  state.players = {};
  const failed = await press(full);
  assert.deepEqual(failed.messages.map(({ replaces, private: hidden }) => [replaces, hidden]), [[true, undefined], [undefined, true]]);
  assert.match(failed.messages[1].content, /Couldn't find a start\.gg account/);
});

test('autocomplete answers every box with the bot\'s own choices, even an empty one', async () => {
  state.players = { 1: trackedCrew };
  const suggest = (name, option, value) => asOwner('home', 'autocomplete', { name, option, value });
  assert.ok((await suggest('player-track remove', 'player', 'cr')).choices.some((choice) => choice.value === '1'));
  assert.ok((await suggest('t-o schedule', 'timezone', 'New_Y')).choices.some((choice) => choice.value === 'America/New_York'));
  assert.equal((await suggest('nope')).error, 'unknown command');
  const boxes = (await ownerSees()).commands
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
  const { off } = await ownerSees();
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
  assert.match((await asOwner('home', 'force', { type: 'updates', name: 'sama-status' })).error, /stopped/);
  assert.deepEqual(posted, []);
  assert.equal((await ownerSees()).stopped, true);
});

test('a handler that throws gets the same line discord would show', async (t) => {
  t.mock.method(console, 'error', () => {});
  client.user = null;
  assert.match((await command('sama-status', {})).messages.at(-1).content, /went wrong|bug/i);
});

test('something the page made up fails closed without making an entry', async () => {
  assert.equal((await command('nope')).error, 'unknown command');
  assert.equal((await asOwner('home', 'emergency', { op: 'nope' })).error, 'unknown emergency op nope');
  assert.match((await asOwner('home', 'check', {})).error, /pick tournaments/);
  assert.match((await asOwner('home', 'force', { type: 'nope' })).error, /unknown post nope/);
  assert.match((await asOwner('home', 'apply-preset', { preset: '__proto__', confirmed: true })).error, /preset/);
  assert.match((await asOwner('home', 'back-online', { on: 'false' })).error, /on or off/);
  assert.deepEqual(state.guilds, {});
});

test('what can\'t be taken back needs a yes from the page', async () => {
  for (const [action, params] of [
    ['apply-preset', { preset: 'big' }], ['emergency', { op: 'kill' }], ['emergency', { op: 'rollback', confirmed: 'true' }],
  ]) assert.match((await asOwner('home', action, params)).error, /confirm/, params.op);
  assert.deepEqual([state.messages, state.emergency.killed], [{}, false]);
});

test('a railway emergency that fails says why and leaves railway free for the next try', async () => {
  assert.match((await asOwner('home', 'emergency', { op: 'restart-service' })).error, /Railway isn't set up here/);
  assert.match((await asOwner('home', 'emergency', { op: 'restart-service' })).error, /Railway isn't set up here/);
});

test('every server gets its own data, and the checks run in each', async (t) => {
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  client.guilds.cache.set('rochester', fakeServer({ id: 'rochester', name: 'Rochester' }));
  state.players = { 1: trackedCrew };
  // a server that never saved anything starts empty instead of with the root's lists
  const snap = await ownerSees('rochester');
  assert.deepEqual([snap.current, snap.multi, snap.players], ['rochester', true, {}]);
  assert.deepEqual((await adminSees()).servers.map(({ id, name }) => [id, name]).sort(), [['home', 'Buffalo Smash'], ['rochester', 'Rochester']]);
  await command('t-o socials add', { name: 'Stream', link: 'https://twitch.tv/buffalo' }, 'rochester');
  assert.equal(state.guilds.rochester.socials[0].url, 'https://twitch.tv/buffalo');
  assert.deepEqual((await ownerSees('home')).socials, []);
  for (const name of ['tournaments', 'reminders', 'dms']) {
    assert.equal((await asOwner('rochester', 'check', { name })).ok, true, name);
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
  assert.match((await asOwner('home', 'force', { type: 'sets' })).error, /hasn't picked a bot channel/);
  state.channelId = BOT_CHANNEL;
  const posted = postsTo();
  const { messages } = await command('registration-warn', warn);
  assert.equal(posted.length, 1);
  assert.ok(posted[0].content.includes(`<@${MEMBER}>`));
  assert.deepEqual(messages.map((reply) => [reply.posted, reply.content]), [['bot', posted[0].content]]);
  // run anywhere else it would use up a warning nobody got
  for (const name of ['registration-warn', 'matchmaking search']) assert.match((await preview(name, warn)).error, /only runs in Discord/);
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
