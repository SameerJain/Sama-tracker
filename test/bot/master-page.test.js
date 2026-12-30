// a server's pages in a fake browser: what they show, and what pressing and flipping things on them does
import { openPage } from '../helpers/master-page.js';
import {
  BOT_CHANNEL, MEMBER, OTHER_ROLE, OWNER, TO_ROLE, VOICE, asOwner, crew, fakeChannel, fakeServer, local, ownerSees, roster,
  signInToBuffalo, trackedCrew,
} from '../helpers/website.js';
import { mockApi } from '../helpers/startgg.js';
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { PermissionFlagsBits } from 'discord.js';
import { forGuild, state } from '../../src/store.js';

const HOUR = 3600;
const now = Math.floor(Date.now() / 1000);

let server;
let client;
beforeEach(() => {
  ({ server, client } = signInToBuffalo());
  state.channelId = BOT_CHANNEL;
});

const on = (tab) => `/servers/home/${tab}`;
const command = (name, values = {}) => asOwner('home', 'command', { name, values });
const textOf = ({ messages }) => JSON.stringify(messages);
const offline = async () => { throw new Error('offline'); };
const LOST = 'Can\'t reach the bot. It may be restarting, so try again in a minute.';
const answers = (status) => async () => ({ ok: false, status, json: async () => ({}) });

// holds the answers to an action back until the function this returns is called. nothing here settles before that
function hold(page, action) {
  const { fetch } = page;
  const { promise, resolve } = Promise.withResolvers();
  page.fetch = async (path, options) => {
    if (options?.body && JSON.parse(options.body).action === action) await promise;
    return fetch(path, options);
  };
  return resolve;
}

function flipWithoutWaiting(page, selector, on) {
  Object.assign(page.find(selector), { checked: on }).dispatch('change');
}

// the options /notification-settings has in the last command list discord was sent
function pingOptions(set) {
  const [commands] = set.mock.calls.at(-1).arguments;
  return commands.find(({ name }) => name === 'notification-settings')?.options.map(({ name }) => name);
}

const post = (key) => `[data-settings-switch="${key}"]`;
const group = (key) => `[data-group-switch="${key}"]`;
const setting = (key) => `[data-setting="${key}"]`;
const picker = (key) => `[data-picker="${key}"]`;
const selected = (page, selector) => page.find(selector).querySelector('option[selected]').value;

test('only the newest of several loads counts, whatever order they come back in', async () => {
  const page = await openPage();
  const { fetch } = page;
  page.fetch = offline;
  await page.visit('/account');
  assert.deepEqual([page.title(), page.find('[role="alert"]').textContent], ['Can\'t open this page', LOST]);
  const requests = [];
  page.fetch = () => new Promise((resolve, reject) => { requests.push({ resolve, reject }); });
  const again = page.find('[data-again]');
  for (let i = 0; i < 3; i++) again.click();
  const account = await (await fetch('/api/account')).json();
  const named = (browser) => ({ ok: true, json: async () => ({ ...account, sessions: [{ ...account.sessions[0], browser }] }) });
  await new Promise(setImmediate);
  requests[2].resolve(named('Newest'));
  requests[0].resolve(named('Oldest'));
  requests[1].reject(new Error('went offline'));
  await page.settle();
  assert.match(page.view(), /Newest/);
  assert.doesNotMatch(page.view(), /Oldest/);
});

test('each page lists what the server tracks, who is in it and how it\'s set up', async () => {
  Object.assign(state, {
    players: { 1: trackedCrew, 2: { userId: 2, tag: '<Rival>' } },
    slippi: { uid: { uid: 'uid', name: 'Crew', code: 'CREW#1', rank: 'Gold 2', discordId: MEMBER } },
    tournaments: {
      7: { ...local, tracked: { by: 'manual' }, entries: [], userIds: [1] },
      8: { ...local, id: 8, name: 'Weekly', tracked: { by: 'auto', because: { name: 'week' } }, entries: [] },
      9: { ...local, id: 9, name: 'Big', tracked: { by: 'auto', because: { players: 3 } }, entries: [] },
    },
    discordEvents: { 7: { eventId: 'event' } },
    callPings: [MEMBER],
    socials: [{ name: 'Stream', url: 'https://twitch.tv/x' }, { name: 'Bad', url: 'javascript:alert(1)' }],
    matchmaking: { ult: TO_ROLE },
    matchmakingChannels: { ult: BOT_CHANNEL },
    messages: { autoTrackNames: ['MNSB'], autoTrackPlayers: 2, language: 'es' },
  });
  const page = await openPage();
  assert.match(page.$('people').innerHTML, /<option value="Sammy"><\/option><option value="Crew"><\/option>/);
  assert.match(page.$('nav').innerHTML, /<b>Buffalo Smash<\/b>[\s\S]*href="\/servers\/home" aria-current="page">Overview/);
  for (const [tab, ...shown] of [
    ['', /<dt>Bot channel<\/dt><dd>#bot/, />2 players<\/a> and <a [^>]*>3 tournaments</, /<dt>Your access<\/dt><dd>Bot's owner/],
    ['players', /Tracked players \(2\)[\s\S]*&lt;Rival&gt;[\s\S]*Not connected/,
      /Slippi watchlist \(1\)[\s\S]*CREW#1<\/td><td data-label="Rank">Gold 2<\/td><td data-label="Whose">Crew/],
    ['tournaments', /Tracked tournaments \(3\)[\s\S]*By a TO<\/td><td data-label="Discord event">Made/,
      /its name has week[\s\S]*3 tracked players registered/,
      /<dt>Auto-track<\/dt><dd>\s*Names with MNSB, or When 2 tracked players register/],
    ['pings', /Their match gets called<\/td><td data-label="Who">Crew/,
      /Ultimate<\/td><td data-label="Role">@TO<\/td><td data-label="Searches post in">#bot/],
    ['settings', /href="https:\/\/twitch.tv\/x"[\s\S]*<td data-label="Link">javascript:alert\(1\)/],
    ['posts', /<dt>Registration reminders<\/dt><dd>Usual \(7 days, 3 days, 1 day, 6 hours\)/,
      /<dt>Tournament starting<\/dt><dd>\s*Server members who entered\s*<small>[^<]*over 32 people/,
      /<dt>Language<\/dt><dd>Spanish/],
    ['features', /<code>\/registration-warn<\/code>/, /H2H with me/],
    ['commands', /href="\/servers\/home\/commands\/t-o\/auto-posts"><code>\/t-o auto-posts<\/code>/],
  ]) {
    await page.visit(on(tab));
    for (const each of shown) assert.match(page.view(), each);
    assert.doesNotMatch(page.view(), /href="javascript/);
  }
});

test('a command\'s form has a box for each option, the way discord asks for it', async () => {
  const page = await openPage();
  for (const [name, box] of [
    ['t-o auto-posts', /<option value="true">True<\/option>/],
    ['t-o auto-posts', new RegExp(`<option value="${BOT_CHANNEL}">#bot</option>`)],
    ['t-o auto-posts', /<input data-opt="event_length" type="number" placeholder="\d+ to \d+">/],
    ['t-o schedule', /list="ac-timezone"/],
    ['t-o role set', new RegExp(`<option value="${TO_ROLE}">@TO</option>`)],
    ['samai', /Link to a picture in Discord/],
    ['notification-settings', /list="people" placeholder="Discord name, start.gg tag or ID"/],
    ['t-o tournament add', /<code>tournament<\/code> <em>required<\/em>/],
    ['t-o tournament list', /Nothing to fill in\./],
  ]) {
    await page.openCommand(name);
    assert.match(page.$('opts').innerHTML, box, name);
    assert.doesNotMatch(page.$('opts').innerHTML, new RegExp(VOICE));
  }
});

test('a command\'s page says where its answer goes, and hides the button that wouldn\'t work', async () => {
  // what the page says over the buttons, and whether Run here and Run in Discord are there
  const reads = async (name) => {
    const page = await openPage(on(`commands/${name}`));
    const shows = (id) => !new RegExp(`id="${id}"[^>]* hidden`).test(page.view());
    const note = page.view().match(/class="(?:about|warn)">(.*?)<\/p>/s)[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    return [note, shows('here'), shows('run')];
  };
  const who = 'Runs as sam.';
  const here = `${who} Run here shows the answer only on this page. Run in Discord also posts it in #bot, unless the answer is private.`;
  assert.deepEqual(await reads('help'), [here, true, true]);
  assert.deepEqual(await reads('registration-warn'), [`${who} This one pings people, so it only runs in Discord.`, false, true]);
  server.channels.cache.set('106', fakeChannel('106', { name: 'reports' }));
  state.channels = { stats: '106' };
  assert.deepEqual(await reads('stats'), [here.replace('#bot', '#reports'), true, true]);
  state.messages = { commandsOff: ['stats'] };
  assert.deepEqual(await reads('stats'), [
    'Turned off in this server, so it can\'t run in Discord. Turn it on under Features. Run here still works, and shows the answer only on this page.', true, false,
  ]);
  state.channelId = null;
  assert.deepEqual((await reads('help'))[0], 'This server has no bot channel yet, so nothing can post in Discord. Pick one under Posts and channels.');
  state.emergency.killed = true;
  assert.match((await reads('help'))[0], /^The bot is stopped, so commands have to wait/);
});

test('an autocomplete box offers names, narrows them as you type, and sends the id a picked name stands for', async () => {
  state.players = { 1: trackedCrew, 2: { ...trackedCrew, userId: 2, tag: 'Twin' }, 3: { ...trackedCrew, userId: 3, tag: 'Twin' } };
  const page = await openPage();
  const { $, sent } = page;
  await page.openCommand('player-track remove');
  // two people with the same name can't be told apart by it, so those keep their ids
  assert.equal($('ac-player').innerHTML, '<option value="Crew"></option><option value="2">Twin</option><option value="3">Twin</option>');
  const box = $('opts').querySelector('[data-opt="player"]');
  const type = async (value) => {
    Object.assign(box, { value }).dispatch('input');
    await page.settle();
  };
  await type('zz');
  assert.match($('ac-player').innerHTML, /Nobody tracked matches/);
  await type('cr');
  const asked = sent.length;
  await type('Crew');
  assert.equal(sent.length, asked, 'a picked name has nothing left to look up');
  $('here').click();
  await page.settle();
  assert.deepEqual(sent.at(-1).params, { name: 'player-track remove', values: { player: '1' }, discord: false });
  // a box without one asks nothing, and a lookup that fails offers nothing
  await page.openCommand('t-o auto-posts');
  $('opts').querySelector('[data-opt="event_length"]').dispatch('input');
  assert.notEqual(sent.at(-1).action, 'autocomplete');
  page.fetch = offline;
  await page.openCommand('player-track remove');
  assert.equal($('ac-player').innerHTML, '');
});

test('Run sends each box as its type, skips the empty ones, and a double click runs once', async () => {
  const page = await openPage();
  const { $, sent } = page;
  await page.openCommand('t-o auto-posts');
  for (const [name, value] of Object.entries({ bills: 'true', event_length: '6', auto_track: 'MNSB' })) {
    $('opts').querySelector(`[data-opt="${name}"]`).value = value;
  }
  $('here').click();
  $('here').click();
  assert.equal($('here').disabled, true);
  await page.settle();
  assert.equal($('here').disabled, false);
  assert.deepEqual(sent.map(({ params }) => params), [
    { name: 't-o auto-posts', values: { bills: true, event_length: 6, auto_track: 'MNSB' }, discord: false },
  ]);
  assert.deepEqual([state.messages.bills, page.said()], [true, 'Ran /t-o auto-posts.']);
  assert.match($('out').innerHTML, /<b>Automatic posts<\/b>/);
  assert.equal($('view').children.at(-1), $('out'), 'right under the buttons');

  const posted = [];
  server.channels.cache.get(BOT_CHANNEL).send = async (payload) => posted.push(payload);
  await page.openCommand('help');
  $('run').click();
  await page.settle();
  assert.deepEqual([posted.length, page.said()], [1, 'Posted /help in #bot.']);
  assert.match($('out').innerHTML, /Posted in #bot/);

  await page.openCommand('t-o tournament add');
  assert.equal($('out').innerHTML, '');
  $('run').click();
  await page.settle();
  assert.equal($('out').innerHTML, '<p class="err">tournament is needed</p>');
});

test('links open a page at its top without loading the site again, and the browser\'s Back works', async () => {
  const page = await openPage(on('players'));
  const link = page.find('[href="/servers/home/commands/player-track/add"]');
  assert.equal(link.textContent, 'Track a player');
  assert.equal(link.click().defaultPrevented, true);
  await page.settle();
  assert.deepEqual([page.title(), page.doc.title], ['/player-track add', '/player-track add | Buffalo Smash | Sama-tracker']);
  assert.equal(page.scrolls, 1);
  assert.ok(page.doc.activeElement === page.$('view').querySelector('h1'));
  await page.back(on('players'));
  assert.equal(page.title(), 'Players');
  // one meant for a new tab, and one that leaves the site, are the browser's
  for (const [to, event] of [[on('usage'), { ctrlKey: true }], [on('usage'), { button: 1 }], ['/privacy'], ['https://start.gg']]) {
    assert.equal(page.follow(to, event).defaultPrevented, undefined, to);
  }
  assert.equal(page.title(), 'Players');
  for (const wrong of ['nope', 'commands/nope', 'usage/stats']) {
    await page.visit(on(wrong));
    assert.equal(page.title(), 'Page not found', wrong);
  }
});

test('an answer shows up in the section its button is in, and stays there once the page redraws', async () => {
  Object.assign(state, { players: { 1: trackedCrew }, tournaments: { 7: { ...local, tracked: { by: 'manual' }, entries: [] } } });
  const page = await openPage(on('tournaments'));
  const { $ } = page;
  const heading = () => $('out').closest('section').querySelector('h2').textContent;
  await page.click('[data-run="t-o tournament remove"]');
  assert.match($('out').innerHTML, /Stop tracking Local\?/);
  assert.equal(heading(), 'Tracked tournaments (1)');
  $('out').querySelector('[data-press]').click();
  await page.settle();
  assert.match($('out').querySelector('.reply').innerHTML, /Stopped tracking Local\./);
  assert.equal(state.tournaments[7].tracked, undefined);
  assert.equal(heading(), 'Tracked tournaments (0)');
  assert.ok(page.doc.activeElement === $('out'), 'the button it was on is gone');
  // the bot's own checks are on the admin pages
  await page.visit('/admin/servers');
  for (const [name, says] of [
    ['tournaments', 'Checked the tournaments.'],
    ['reminders', 'Sent the registration reminders that were due, if any.'],
    ['dms', 'Sent the 1-hour DMs that were due, if any.'],
  ]) {
    await page.click(`[data-name="${name}"]`);
    assert.deepEqual([page.said(), heading()], [says, 'Run a check now']);
    assert.ok(page.doc.activeElement === page.find(`[data-name="${name}"]`));
  }
  page.fetch = offline;
  await page.click('[data-name="dms"]');
  assert.equal($('out').innerHTML, `<p class="err">${LOST}</p>`);
  // a click on nothing in particular does nothing
  page.fetch = null;
  for (const id of ['view', 'out', 'nav']) $(id).dispatch('click');
  $('view').onclick({ target: $('view').querySelector('h2') });
  assert.equal(page.said(), LOST);
});

test('TOs are added, removed and given another role from Settings, with every group off', async () => {
  state.toRole = { id: TO_ROLE, createdId: TO_ROLE, members: [OWNER, MEMBER] };
  const [owner, member] = [OWNER, MEMBER].map((id) => server.members.cache.get(id).roles.cache);
  for (const role of [TO_ROLE, OTHER_ROLE]) owner.add(role);
  member.add(TO_ROLE);
  const page = await openPage(on('settings'));
  assert.equal(selected(page, picker('to-role')), TO_ROLE);
  await page.choose(picker('to-role'), OTHER_ROLE);
  // a new role starts the list over, with whoever ran it when they have the role
  assert.deepEqual([state.toRole.id, state.toRole.members], [OTHER_ROLE, [OWNER]]);
  state.messages = { commandsOff: Object.keys((await ownerSees()).groups) };
  await page.choose(picker('to-role'), TO_ROLE);
  assert.equal(state.toRole.id, TO_ROLE);
  member.delete(TO_ROLE);
  await page.openCommand('t-o role add');
  page.$('opts').querySelector('[data-opt="user"]').value = MEMBER;
  page.$('here').click();
  await page.settle();
  assert.deepEqual([member.has(TO_ROLE), state.toRole.members.includes(MEMBER)], [true, true]);
  await page.visit(on('settings'));
  await page.click(`[data-user="${MEMBER}"]`);
  assert.deepEqual([page.said(), member.has(TO_ROLE), state.toRole.members.includes(MEMBER)], ['Ran /t-o role remove.', false, false]);
});

test('a server with no TO role yet has nothing to save until one is picked', async () => {
  const page = await openPage(on('settings'));
  assert.equal(page.find(picker('to-role')).children[0].textContent, 'Not made yet');
  await page.choose(picker('to-role'), '');
  assert.deepEqual(page.sent, []);
});

test('Controls asks before it stops the bot or rolls it back, and says when one didn\'t work', async (t) => {
  const railway = {
    RAILWAY_TOKEN: 'token', RAILWAY_SERVICE_ID: 'service', RAILWAY_ENVIRONMENT_ID: 'env', RAILWAY_PROJECT_ID: 'project',
    RAILWAY_DEPLOYMENT_ID: 'now',
  };
  t.after(() => { for (const key of Object.keys(railway)) delete process.env[key]; });
  const page = await openPage('/admin/controls');
  assert.match(page.view(), /set <code>RAILWAY_TOKEN<\/code> in Railway/);
  const press = (op) => page.click(`[data-op="${op}"]`);
  await press('kill');
  assert.match(page.$('out').innerHTML, /Stop the bot on every server\?/);
  assert.ok(page.doc.activeElement === page.find('[data-act="cancel"]'), 'a second Enter can\'t go through by accident');
  page.find('[data-act="cancel"]').dispatch('keydown', { key: 'a' });
  assert.match(page.$('out').innerHTML, /Are you sure/);
  page.find('[data-act="cancel"]').dispatch('keydown', { key: 'Escape' });
  await page.settle();
  assert.equal(page.$('out').innerHTML, '');
  assert.ok(page.doc.activeElement === page.find('[data-op="kill"]'));
  assert.equal(state.emergency.killed, false);
  await press('kill');
  await page.click('[data-confirmed="yes"]');
  assert.equal(state.emergency.killed, true);
  assert.match(page.view(), /<b>Stopped\.<\/b>/);
  assert.match(page.$('notices').innerHTML, /stopped on every server[\s\S]*Start it again/);
  await press('restart');
  assert.deepEqual([state.emergency.killed, page.said(), page.$('notices').innerHTML], [false, 'The bot is running again.', '']);
  const { fetch } = page;
  page.fetch = offline;
  await press('kill');
  await page.click('[data-confirmed="yes"]');
  assert.deepEqual([state.emergency.killed, page.said()], [false, LOST]);

  page.fetch = fetch;
  Object.assign(process.env, railway);
  const asked = [];
  const deployments = [['now', 'ACTIVE'], ['before', 'REMOVED']].map(([id, status]) => (
    { node: { id, status, createdAt: '2026-12-15T00:00:00Z', canRollback: true } }));
  globalThis.fetch = async (_, { body }) => {
    const { query, variables } = JSON.parse(body);
    if (query.includes('mutation')) asked.push([query.match(/\{\s*(\w+)/)[1], variables.id]);
    const done = { deploymentRollback: { id: 'before' }, serviceInstanceRedeploy: true, serviceInstanceDeployV2: 'new' };
    return Response.json({ data: { deployments: { edges: deployments }, ...done } });
  };
  await page.visit('/account');
  await page.visit('/admin/controls');
  assert.match(page.view(), /<dt>Last deploy<\/dt><dd>[^<]* \(active\)/);
  await press('rollback');
  assert.match(page.$('out').innerHTML, /Roll back to the version before this one\?/);
  assert.deepEqual(asked, []);
  await page.click('[data-confirmed="yes"]');
  assert.match(page.view(), /Rolled back\. Deploy the newest version/);
  await press('deploy');
  assert.equal(state.emergency.awaiting, null);
  await press('restart-service');
  assert.match(page.said(), /^Restarting the bot/);
  assert.deepEqual(asked, [
    ['deploymentRollback', 'before'], ['serviceInstanceDeployV2', undefined], ['serviceInstanceRedeploy', undefined],
  ]);
});

test('a tournament nobody tracks can be tracked, or archived out of the way and restored', async () => {
  state.players = { 1: trackedCrew };
  state.tournaments = {
    8: { id: 8, name: 'Weekly', slug: 'tournament/weekly', startAt: now + HOUR, endAt: now + 2 * HOUR, entries: [], userIds: [1] },
    // no start time yet, and the one who entered isn't tracked anymore
    9: { id: 9, name: 'Online', slug: 'tournament/online', endAt: now + HOUR, entries: [], userIds: [99] },
  };
  const page = await openPage(on('tournaments'));
  const [weekly, online] = page.view().split('Not tracked (2)')[1].split('<tr>').slice(2);
  assert.match(weekly, /Weekly<\/a>.*>Crew<.*data-tournament="tournament\/weekly"[^>]*>Track it</);
  assert.match(online, /Online<\/a>.*Not set.*Nobody now/);
  const archived = () => Object.values(state.tournaments).filter(({ archivedAt }) => archivedAt).map(({ name }) => name);
  await page.click('[data-act="archive-tournament"]');
  assert.deepEqual(archived(), ['Online']);
  assert.match(page.view(), /Not tracked \(1\)[\s\S]*Archived tournaments \(1\)/);
  await page.click('[data-act="restore-tournament"]');
  assert.deepEqual(archived(), []);
  // all of them at once asks first
  await page.click('[data-act="archive-tournaments"]');
  assert.deepEqual(archived(), []);
  await page.click('[data-confirmed="yes"]');
  assert.deepEqual(archived(), ['Weekly', 'Online']);
});

test('restoring a tournament that\'s already over doesn\'t post its results', async () => {
  const saved = { slug: 'tournament/old', startAt: now - 50 * HOUR, entries: [], userIds: [], archivedAt: now };
  state.tournaments = { 8: { ...saved, id: 8, name: 'Old', endAt: now - 48 * HOUR }, 9: { ...saved, id: 9, name: 'Running', endAt: now + HOUR } };
  const restore = async (id) => (await asOwner('home', 'restore-tournament', { id })).said;
  assert.equal(await restore(8), "Restored Old. It's already over, so nothing posts for it.");
  assert.equal(await restore(9), 'Restored Running.');
  assert.deepEqual([state.tournaments[8].resultsPosted, state.tournaments[9].resultsPosted], [true, undefined]);
});

test('what only the page can change saves from its dropdown or switch, and a refusal goes back to what\'s saved', async (t) => {
  const set = t.mock.method(server.commands, 'set');
  const page = await openPage(on('features'));
  for (const [key, first, value, saved, path] of [
    ['help-replies', 'public', 'private', () => state.messages.privateHelp, on('features')],
    ['mention-channel', 'main', 'any', () => state.messages.mentionsAnywhere, on('posts')],
    ['sports-channel', 'any', 'main', () => state.messages.sportsMainOnly, on('posts')],
    ['fun-model', 'claude-sonnet-5-5', 'claude-haiku-5-5', () => state.funModel === 'claude-haiku-5-5', '/admin/controls'],
  ]) {
    await page.visit(path);
    assert.equal(selected(page, setting(key)), first, key);
    await page.choose(setting(key), value);
    assert.match(page.said(), /^Saved/);
    assert.deepEqual([saved(), selected(page, setting(key))], [true, value], key);
    await page.choose(setting(key), 'bogus');
    assert.equal(page.$('msg').className, 'err', key);
    assert.equal(selected(page, setting(key)), value, key);
    assert.equal(page.beside(setting(key)), page.said(), `${key} says why beside it`);
  }
  // with the bot gone the change didn't save, so it doesn't look saved
  const { fetch } = page;
  page.fetch = offline;
  await page.choose(setting('fun-model'), 'claude-sonnet-5-5');
  assert.deepEqual([selected(page, setting('fun-model')), page.beside(setting('fun-model'))], ['claude-haiku-5-5', LOST]);
  page.fetch = fetch;
  await page.visit(on('features'));
  await page.flip(setting('back-online'), false);
  assert.deepEqual([state.messages.backOnline, page.find(setting('back-online')).checked], [false, false]);
  await page.flip(setting('web-only'), true);
  assert.equal(state.messages.webOnly, true);
  const listed = JSON.stringify(set.mock.calls.at(-1).arguments[0]);
  assert.doesNotMatch(listed, /"name":"auto-posts"/);
  assert.match(listed, /"name":"pause"/);
  t.mock.method(console, 'error', () => {});
  set.mock.mockImplementation(offline);
  await page.flip(setting('web-only'), false);
  assert.match(page.said(), /Discord didn't take the new command list yet/);
});

test('dropdowns that run a command save quietly, and an empty one follows the main channel', async (t) => {
  // the first channel pick saves the browser timezone unless it's already New York, so pin it
  t.mock.method(Intl.DateTimeFormat.prototype, 'resolvedOptions', () => ({ timeZone: 'America/New_York' }));
  state.channelId = null;
  const page = await openPage(on('posts'));
  await page.choose(picker('main-channel'), BOT_CHANNEL);
  assert.deepEqual([state.channelId, page.said(), page.$('out').innerHTML], [BOT_CHANNEL, 'Ran /t-o auto-posts.', '']);
  // the main channel saves as same as main, which isn't a refusal
  await page.choose(picker('area-channel updates'), BOT_CHANNEL);
  assert.equal(page.$('msg').className, 'ok');
  state.channels = { updates: 'other' };
  await page.choose(picker('area-channel updates'), '');
  assert.equal(state.channels.updates, undefined);
  await page.visit(on('features'));
  assert.equal(selected(page, picker('stat-replies')), 'both');
  await page.choose(picker('stat-replies'), 'private');
  assert.deepEqual([state.messages.statReplies, selected(page, picker('stat-replies'))], ['private', 'private']);
});

test('the first channel pick also saves the browser\'s timezone, unless the server already has one', async (t) => {
  let timeZone = 'America/Los_Angeles';
  t.mock.method(Intl.DateTimeFormat.prototype, 'resolvedOptions', () => ({ timeZone }));
  const pick = async (messages) => {
    Object.assign(state, { channelId: null, messages });
    const page = await openPage(on('posts'));
    await page.choose(picker('main-channel'), BOT_CHANNEL);
    return [page.said(), state.messages.timezone];
  };
  assert.deepEqual(await pick({}), ['Saved. Weekly posts go by your time zone, America/Los_Angeles.', 'America/Los_Angeles']);
  assert.deepEqual((await pick({ timezone: 'Europe/London' }))[1], 'Europe/London');
  timeZone = 'America/New_York';
  assert.deepEqual((await pick({}))[1], undefined);
});

test('a dropdown the bot turns down goes back to what\'s saved, with the reason beside it', async () => {
  server.channels.cache.set('104', fakeChannel('104', { name: 'locked', allowed: { has: () => false, missing: () => [] } }));
  const page = await openPage(on('posts'));
  for (const [key, saved] of [['main-channel', BOT_CHANNEL], ['area-channel updates', '']]) {
    await page.choose(picker(key), '104');
    assert.match(page.said(), /^I need .* in #locked to post there/);
    assert.deepEqual([page.$('msg').className, page.beside(picker(key))], ['err', page.said()]);
    assert.equal(selected(page, picker(key)), saved);
  }
  await page.visit(on('features'));
  page.fetch = offline;
  await page.choose(picker('stat-replies'), 'private');
  assert.deepEqual([selected(page, picker('stat-replies')), page.beside(picker('stat-replies'))], ['both', LOST]);
  // leaving the page before it fails still says so at the top
  Object.assign(page.find(picker('stat-replies')), { value: 'private' }).dispatch('change');
  await page.openCommand('help');
  assert.deepEqual([page.said(), page.title()], [LOST, '/help']);
});

test('a dropdown that saves still says which permission the channel is missing, in either language', async () => {
  const allowed = { has: (flag) => flag !== PermissionFlagsBits.PinMessages, missing: () => [] };
  server.channels.cache.set('105', fakeChannel('105', { name: 'nopins', allowed }));
  for (const [language, note] of [['en', /^Without Pin Messages there/], ['es', /^Sin Fijar mensajes/]]) {
    Object.assign(state, { channels: {}, messages: { language } });
    const page = await openPage(on('posts'));
    await page.choose(picker('area-channel tournaments'), '105');
    assert.match(page.beside(picker('area-channel tournaments')), note);
    assert.equal(state.channels.tournaments, '105');
  }
});

test('a flipped switch saves itself without moving the page, one save at a time', async () => {
  state.messages = { bills: true };
  const page = await openPage(on('features'));
  const { $, sent } = page;
  assert.equal(page.find(post('bills')).getAttribute('aria-label'), 'Bills finals');
  let release = hold(page, 'command');
  flipWithoutWaiting(page, post('bills'), false);
  // nothing has saved or redrawn yet, and the bar says it's on its way
  assert.deepEqual([state.messages.bills, page.find(post('bills')).checked, page.beside(post('bills'))], [true, false, 'Saving…']);
  assert.deepEqual([$('savebar').hidden, $('savecount').textContent], [false, 'Saving…']);
  release();
  await page.settle();
  assert.deepEqual([page.said(), state.messages.bills, $('savebar').hidden], ['Saved 1 change.', false, true]);
  assert.equal(page.find(post('bills')).checked, false);

  // flipping a second one while the first is on its way waits for its turn, and moving around loses neither
  release = hold(page, 'command');
  flipWithoutWaiting(page, post('bills'), true);
  page.follow(on('posts'));
  flipWithoutWaiting(page, post('set_colors'), true);
  page.follow(on('features'));
  assert.equal(page.find(post('bills')).checked, true);
  page.follow(on('posts'));
  assert.equal(page.find(post('set_colors')).checked, true);
  release();
  await page.settle();
  assert.deepEqual([state.messages.bills, state.messages.setColors, $('savebar').hidden], [true, true, true]);
  assert.deepEqual(sent.map(({ params }) => params.values), [{ bills: false }, { bills: true }, { set_colors: true }]);
});

test('flipping every group off empties the Discord command list and /help, one save at a time', async (t) => {
  const set = t.mock.method(server.commands, 'set');
  // wrapped can only be flipped around new year's, see wrapped.test.js
  state.messages = { commandsOff: ['wrapped'] };
  const page = await openPage(on('features'));
  const groups = Object.keys((await ownerSees()).groups).filter((key) => key !== 'wrapped');
  for (const key of groups) flipWithoutWaiting(page, group(key), false);
  await page.settle();
  assert.equal(set.mock.callCount(), groups.length);
  assert.deepEqual(state.messages.commandsOff, ['wrapped', ...groups]);
  // the page itself turns them back on, and /t-o pause has no switch
  assert.deepEqual(set.mock.calls.at(-1).arguments[0].map(({ name }) => name), ['help', 't-o']);
  assert.doesNotMatch(textOf(await command('help')), /player-track|notification-settings|matchmaking/);
  await page.flip(group('fun'), true);
  assert.ok(set.mock.calls.at(-1).arguments[0].some(({ name }) => name === '64'));
});

test('the page says what is paused and until when', async () => {
  for (const [messages, says] of [
    [{}, />Running</],
    [{ pause: { what: 'all', until: null } }, /Everything is paused\.<\/b> Until someone resumes it\./],
    [{ pause: { what: 'posts', until: now + HOUR } }, /Automatic posts are paused\.<\/b> Until (?!someone)/],
    [{ trialEnds: now - HOUR }, /The trial ended, so everything is paused\./],
  ]) {
    state.messages = messages;
    const page = await openPage();
    assert.match(page.view(), says);
  }
});

test('a post switch changes what /notification-settings offers in Discord right away', async (t) => {
  state.messages = { calls: true, next: false, streams: false, registration: false };
  const set = t.mock.method(server.commands, 'set');
  const offered = () => pingOptions(set);
  const page = await openPage(on('features'));
  await page.flip(post('calls'), false);
  assert.equal(offered(), undefined);
  assert.doesNotMatch(textOf(await command('help')), /notification-settings/);
  await page.flip(post('registration'), true);
  assert.deepEqual(offered(), ['user', 'player', 'registration', 'dm_registration', 'dm_start', 'all']);
  // and so does the form here
  await page.openCommand('notification-settings');
  assert.deepEqual(page.$('opts').querySelectorAll('[data-opt]').map(({ dataset }) => dataset.opt), offered());
});

test('a switch the bot turns down stays where it was left and says why, for Retry save to try again', async (t) => {
  const page = await openPage(on('features'));
  await page.flip(post('events'), true);
  const refusal = /Couldn't make a Discord event/;
  assert.match(page.said(), refusal);
  assert.match(page.beside(post('events')), refusal);
  assert.deepEqual([page.find(post('events')).checked, page.$('savebar').hidden, state.messages.events], [true, false, undefined]);
  page.fetch = offline;
  page.$('saveall').click();
  await page.settle();
  assert.match(page.$('savecount').textContent, /^Couldn't save everything\. Can't reach the bot/);
  assert.equal(page.find(post('events')).checked, true);

  // discord turning down the command list is about a switch that did save
  t.mock.method(console, 'error', () => {});
  t.mock.method(server.commands, 'set', offline);
  const other = await openPage(on('features'));
  await other.flip(group('ask'), false);
  assert.match(other.beside(group('ask')), /command picker/);
  assert.deepEqual([state.messages.commandsOff, other.find(group('ask')).checked], [['ask'], false]);
});

test('a save gets one more try after the kind of error that can mean it never arrived', async () => {
  for (const [failures, status, saved] of [[1, 503, true], [2, 502, false], [1, 500, false]]) {
    state.messages = { bills: true };
    const page = await openPage(on('features'));
    const { fetch } = page;
    let tries = 0;
    page.fetch = (path, options) => {
      if (!options?.body) return fetch(path, options);
      tries += 1;
      return tries <= failures ? answers(status)() : fetch(path, options);
    };
    await page.flip(post('bills'), false);
    assert.deepEqual([tries, state.messages.bills], [status === 500 ? 1 : 2, !saved], status);
    assert.equal(page.$('savebar').hidden, saved);
    if (!saved) assert.match(page.$('savecount').textContent, status === 500 ? /error 500/ : /Can't reach the bot/);
  }
});

test('a post switched on with no bot channel says nothing will post yet', async () => {
  // never picked, then picked and deleted since
  for (const channelId of [null, '999']) {
    Object.assign(state, { channelId, messages: { bills: false } });
    const page = await openPage(on('features'));
    await page.flip(post('bills'), true);
    assert.match(page.beside(post('bills')), /nothing posts until you pick a main bot channel/);
    await page.flip(post('bills'), false);
    assert.equal(page.beside(post('bills')), '');
    await page.flip(group('fun'), false);
    assert.equal(page.beside(group('fun')), '', 'a command works without one');
  }
});

test('standings and saved list switches run their own commands and leave each other alone', async () => {
  Object.assign(state, {
    players: { 1: trackedCrew, 2: { userId: 2, tag: 'Rival' } },
    savedList: { name: 'Buffalo', userIds: [1], posts: ['recap'] },
    messages: { recap: false },
  });
  const page = await openPage(on('players'));
  const list = page.view().split('<h2>Buffalo (1)</h2>')[1].split('<h2>')[0];
  assert.match(list, /Crew[\s\S]*data-run="t-o saved-list remove" data-player="1"/);
  assert.doesNotMatch(list, /Rival/);
  await page.visit(on('features'));
  for (const key of ['saved_results', 'weekly_results', 'saved_weekly']) {
    await page.flip(post(key), true);
    assert.deepEqual([page.sent.at(-1).params.name, state.messages[key]], ['t-o standings', true]);
  }
  await page.visit(on('players'));
  const scope = (key) => page.find(`[data-list-switch="${key}"]`).closest('dd').querySelector('[data-scope]').textContent;
  assert.deepEqual([scope('recap'), scope('streams')], ['Only the saved list', 'Everyone tracked']);
  const release = hold(page, 'command');
  flipWithoutWaiting(page, '[data-list-switch="streams"]', true);
  assert.equal(scope('streams'), 'Only the saved list', 'before the save lands');
  release();
  await page.settle();
  assert.deepEqual([state.savedList.posts, scope('streams'), state.messages.recap], [['streams', 'recap'], 'Only the saved list', false]);
});

test('opening another server in the middle of a change leaves that server\'s page alone', async (t) => {
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  forGuild('home').channelId = BOT_CHANNEL;
  client.guilds.cache.set('rochester', fakeServer({ id: 'rochester', name: 'Rochester' }));
  const flip = (page) => flipWithoutWaiting(page, group('ask'), false);
  const change = (selector, value) => (page) => Object.assign(page.find(selector), { value }).dispatch('change');
  const preview = (page) => {
    page.$('tournament-link').value = 'elsewhere';
    page.find('[data-preview="tournament"]').click();
  };
  // a command that ran still says so
  for (const [tab, action, start, says = ''] of [
    ['features', 'command', flip, 'Saved 1 change.'],
    ['features', 'command', change(picker('stat-replies'), 'private'), 'Ran /t-o feature-select.'],
    ['features', 'help-replies', change(setting('help-replies'), 'private')],
    ['features', 'help-replies', change(setting('help-replies'), 'bogus')],
    ['players', 'preview-tracking', preview],
    ['players', 'command', (page) => page.find('[data-run="slippi leaderboard"]').click(), 'Ran /slippi leaderboard.'],
  ]) {
    const page = await openPage(on(tab));
    const release = hold(page, action);
    start(page);
    page.follow('/servers/rochester');
    for (let i = 0; i < 100 && !/Rochester/.test(page.doc.title); i++) await new Promise(setImmediate);
    release();
    await page.settle();
    assert.deepEqual([page.said(), page.$('savebar').hidden, page.title()], [says, true, 'Overview'], action);
    assert.match(page.$('nav').innerHTML, /<b>Rochester<\/b>/);
    assert.equal(page.$('out').innerHTML, '', 'its answer belongs to the page they left');
  }
});

test('Who sees /help keeps every private reply out of the channel, follow-ups too', async () => {
  const posted = [];
  server.channels.cache.get(BOT_CHANNEL).send = async (payload) => posted.push(payload);
  // with every post on, the spanish help needs a follow-up
  const everything = Object.fromEntries(Object.keys((await ownerSees()).switches).map((key) => [key, true]));
  state.messages = { language: 'es', privateHelp: true, ...everything };
  const { messages } = await command('help', { verbose: true });
  assert.ok(messages.length >= 2);
  assert.ok(messages.every((message) => message.private));
  assert.deepEqual(posted, []);
  state.messages.privateHelp = false;
  await command('help');
  assert.ok(posted.length);
});

test('replies show discord\'s markdown, cards, pictures and buttons, and nothing in them can run', async () => {
  const page = await openPage(on('commands/help'));
  const { $ } = page;
  const reply = async (...messages) => {
    page.answers.push({ ok: true, messages });
    $('run').click();
    await page.settle();
    return $('out').innerHTML;
  };
  const mentions = `<#${BOT_CHANNEL}> <#9> <@&${TO_ROLE}> <@${MEMBER}> <@!5>`;
  const out = await reply(
    { content: `**Bold** \`code\` [start.gg](https://start.gg) <t:0:R> <t:0:D> ${mentions}\n### Head\n-# small <script>`, private: true },
    {
      embeds: [
        {
          title: 'Card', url: 'https://start.gg/t', color: 0xff0000, author: { name: 'Author' }, description: 'Desc',
          fields: [{ name: 'F', value: 'V' }], thumbnail: { url: 'attachment://a.png' }, image: { url: 'https://img/b.png' },
          footer: { text: 'Foot' },
        },
        { title: 'Plain', url: 'javascript:alert(1)' },
      ],
      files: { 'a.png': 'data:image/png;base64,AA==' },
      buttons: [{ url: 'https://start.gg', label: 'Open' }, { customId: 'more:x', label: 'Full', disabled: true }],
    },
  );
  const date = new Date(0);
  for (const shown of [
    '<b>Bold</b> <code>code</code> <a href="https://start.gg" target="_blank" rel="noopener noreferrer">start.gg</a>',
    `${date.toLocaleString()} ${date.toLocaleDateString()} #bot #9 @TO @Crew Discord @5`,
    '<b>Head</b>\n<small class="tiny">small &lt;script&gt;</small>',
    'Only you would see this in Discord',
    '<img class="thumb" src="data:image/png;base64,AA=="', '<img class="big" src="https://img/b.png"',
    '<a class="button" href="https://start.gg"', '<button type="button" data-press="more:x" disabled>Full</button>',
  ]) assert.ok(out.includes(shown), shown);
  assert.doesNotMatch(out, /javascript:/);
  assert.deepEqual($('out').querySelectorAll('.card').map(({ style }) => style.borderColor), ['#ff0000', '#00338d']);
  assert.match(await reply(), /Done\./, 'a command with nothing to say');
});

test('pressing a reply\'s button swaps its message in place, adds new ones, and says why it failed', async () => {
  const page = await openPage(on('commands/help'));
  const { $ } = page;
  const ask = async () => {
    page.answers.push({ ok: true, messages: [{ content: 'Sure?', buttons: [{ customId: 'confirm:x', label: 'Go' }] }] });
    $('here').click();
    await page.settle();
    return $('out').querySelector('.reply');
  };
  const press = async (home, messages) => {
    if (messages) page.answers.push({ ok: true, messages });
    home.querySelector('[data-press]').click();
    await page.settle();
  };
  let home = await ask();
  await press(home, [{ replaces: true, content: 'Swapped' }, { content: 'Also' }]);
  assert.equal(home.innerHTML, '<div class="who"><b>/help</b></div><div>Swapped</div>');
  assert.match($('out').innerHTML, /<b>Button<\/b><\/div><div>Also/);
  // a swap with nothing in it leaves the message as it was
  home = await ask();
  await press(home, [{ replaces: true }]);
  assert.deepEqual([page.said(), home.querySelector('[data-press]').textContent], ['Done.', 'Go']);
  page.fetch = offline;
  await press(home);
  assert.match($('out').innerHTML, /Can't reach the bot[\s\S]*Sure\?/);
  assert.equal(home.querySelector('[data-press]').disabled, false);
});

test('Force a post offers every automatic post, says how far along it is, and what came of it', async () => {
  const page = await openPage(on('posts'));
  const { $, intervals } = page;
  assert.equal(page.find('[id="force-type"]').children.length, Object.keys((await ownerSees()).switches).length);
  const { fetch } = page;
  let finish;
  page.fetch = async (path, options) => {
    const { action } = JSON.parse(options?.body ?? '{}');
    const reply = (data) => ({ ok: true, status: 200, json: async () => data });
    if (action === 'force') return new Promise((resolve) => { finish = (data) => resolve(reply(data)); });
    if (action === 'force-progress') return reply({ sent: 14, waiting: 13 });
    return fetch(path, options);
  };
  $('force-type').value = 'weekly_results';
  page.labelled('Post now').click();
  const tick = intervals.at(-1);
  await tick();
  assert.equal(page.said(), 'Posting Weekly standings for tracked players... 14 of 27 start.gg lookups.');
  finish({ sent: 1 });
  await page.settle();
  // a late count can't replace the result, and it stops asking
  await tick();
  assert.equal(page.said(), 'Posted Weekly standings for tracked players in its channel.');
  assert.deepEqual(intervals, [null]);
  page.fetch = fetch;
  page.answers.push({ sent: 0 });
  await page.press('Post now');
  assert.equal(page.said(), 'Nothing to post for Weekly standings for tracked players yet.');
  page.fetch = offline;
  await page.press('Post now');
  assert.equal(page.said(), LOST);
});

test('tracking everyone at a tournament shows who first, and only adds the new ones', async () => {
  state.players = { 1: { userId: 1, tag: 'Already here', trackedAt: 42 } };
  const entrants = [{ user: { id: 1 } }, { user: { id: 2 } }, { user: { id: 2 } }, {}, { user: { id: 3 } }];
  const found = { local, 'local-2': { ...local, numAttendees: 40 } };
  let rosters = 0;
  mockApi(({ query, variables }) => {
    if (query.includes('participants(')) {
      rosters += 1;
      return roster(entrants);
    }
    if (query.includes('tournament(slug:')) return { tournament: found[variables.slug] ?? null };
    return { u1: crew, u2: { id: 2, slug: 'user/new', player: { id: 20, gamerTag: '<New>' } }, u3: null };
  });
  const preview = (params) => asOwner('home', 'preview-tracking', params);
  assert.match((await preview({})).error, /Pick/);
  assert.match((await preview({ source: 'tournament' })).error, /Paste/);
  assert.match((await preview({ source: 'tournament', tournament: 'gone' })).error, /not found/);
  const page = await openPage(on('players'));
  page.$('tournament-link').value = 'https://start.gg/tournament/local/details';
  await page.click('[data-preview="tournament"]');
  assert.match(page.$('out').innerHTML, /Local · 2 matched out of 5\. 1 already tracked\. 1 to add.*&lt;New&gt;/);
  assert.deepEqual(Object.keys(state.players), ['1']);
  await page.click('[data-track]');
  assert.equal(page.said(), 'Added 1 player to Buffalo Smash.');
  assert.deepEqual([state.players[1].trackedAt, state.players[2].playerId, Object.keys(state.players)], [42, 20, ['1', '2']]);
  const { action, params } = page.sent.at(-1);
  assert.match((await asOwner('home', action, params)).error, /Preview/, 'a preview is used once');
  // Preview again soon after reuses the lookup, and has nobody left to add
  await page.click('[data-preview="tournament"]');
  assert.match(page.$('out').innerHTML, /2 already tracked\. 0 to add to Buffalo Smash\.<\/p>$/);
  assert.equal(rosters, 1);
  entrants.length = 0;
  assert.match((await preview({ source: 'tournament', tournament: 'local-2' })).error, /hidden/);
});

test('a preview only offers as many as the server has room for', async () => {
  const page = await openPage(on('players'));
  const tags = ['One', 'Two', 'Three'];
  const shown = async (fits) => {
    page.answers.push({ ok: true, name: 'Local', total: 3, matched: 3, adding: 3, fits, tags, token: 'x' });
    await page.click('[data-preview="server"]');
    return page.$('out').innerHTML;
  };
  assert.match(await shown(3), /3 to add to Buffalo Smash\.<\/p><p>One, Two, Three<\/p>.*Track 3 players</);
  assert.match(await shown(1), /There's only room for 1 more here\.<\/p><p>One<\/p>.*Track 1 player</);
  const none = await shown(0);
  assert.match(none, /already tracks as many players as it can\.<\/p>$/);
  assert.doesNotMatch(none, /data-track/);
});

test('tracking the whole server only takes its own members, and can\'t undo what changed meanwhile', async (t) => {
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  const [here, other] = [forGuild('home'), forGuild('other')];
  Object.assign(here, { accounts: { stranger: 33, robot: 4, [OWNER]: 5 }, tournaments: { 193: { id: 193, tracked: true } } });
  Object.assign(other, { players: { 1: trackedCrew }, links: { [MEMBER]: trackedCrew } });
  const registered = { id: 6, slug: 'user/6', player: { id: 60, gamerTag: 'Registered' }, authorizations: [{ externalId: 'registered' }] };
  server.members.fetch = async ({ user }) => (
    new Map(user.filter((id) => id !== 'stranger').map((id) => [id, { user: { bot: id === 'robot' } }])));
  mockApi(({ query }) => {
    assert.doesNotMatch(query, /u33:|u4:/, 'nobody outside the server, and no bots');
    if (query.includes('participants(')) return roster([{ user: registered }]);
    // 5 took their discord off start.gg since
    return { u1: crew, u5: { ...crew, authorizations: [] }, u6: registered };
  });
  const page = await openPage(on('players'));
  await page.click('[data-preview="server"]');
  assert.match(page.$('out').innerHTML, /2 matched\. .*Registered, Crew/);
  const { track: token } = page.find('[data-track]').dataset;
  assert.match((await asOwner('other', 'track-players', { token })).error, /Preview/);
  here.players[1] = { userId: 1, tag: 'Added while waiting' };
  assert.equal((await asOwner('home', 'track-players', { token })).added, 1);
  assert.deepEqual([here.players[1].tag, here.players[6].discordId], ['Added while waiting', 'registered']);
  assert.deepEqual(Object.keys(other.players), ['1']);

  delete here.players[1];
  const old = await asOwner('home', 'preview-tracking', { source: 'server' });
  const later = Date.now() + 5 * 60_000 + 1;
  t.mock.method(Date, 'now', () => later);
  assert.match((await asOwner('home', 'track-players', old)).error, /Preview/, 'a preview lasts 5 minutes');
});

test('a server preset shows what changes, then applies it in one save, commands and help included', async (t) => {
  state.messages = { bills: true, sabres: false, recapTime: '17:45', commandsOff: ['matchmaking', 'fun'] };
  const set = t.mock.method(server.commands, 'set');
  const offered = () => pingOptions(set);
  const page = await openPage(on('features'));
  const { $, sent } = page;
  await page.click('[data-preset="big"]');
  assert.match($('out').innerHTML, /Apply Big server to Buffalo Smash\?.*Confirm Big server/);
  assert.match($('out').innerHTML, /Player tracking<\/td><td data-label="New setting">Off/);
  await page.click('[data-preset="cancel"]');
  assert.deepEqual([$('out').innerHTML, sent], ['', []]);
  await page.click('[data-preset="big"]');
  await page.click('[data-apply-preset="big"]');
  assert.equal(page.said(), 'Applied Big server to Buffalo Smash.');
  assert.equal(set.mock.callCount(), 1);
  assert.deepEqual(offered(), ['user', 'registration', 'dm_registration', 'dm_start', 'all']);
  const { statReplies, sets, sabres, bills, recapTime, commandsOff } = state.messages;
  assert.deepEqual([statReplies, sets, sabres, bills, recapTime], ['private', false, false, true, '17:45']);
  assert.deepEqual(commandsOff, ['fun', 'tracking', 'saved_list']);
  assert.doesNotMatch(textOf(await command('help', { verbose: true })), /\/player-track|\/t-o saved-list/);

  await page.click('[data-preset="little"]');
  await page.click('[data-apply-preset="little"]');
  assert.ok(offered().includes('calls'));
  assert.deepEqual([state.messages.startingList, state.messages.statReplies, state.messages.commandsOff], ['tracked', 'both', ['fun']]);
  assert.ok(state.messages.enabledAt.sets);
  t.mock.method(console, 'error', () => {});
  set.mock.mockImplementation(offline);
  await page.click('[data-preset="little"]');
  await page.click('[data-apply-preset="little"]');
  assert.match(page.said(), /Discord rejected the command list/);
});

test('a preset waits for the switches that are still saving', async () => {
  const page = await openPage(on('features'));
  await page.click('[data-preset="big"]');
  const apply = page.find('[data-apply-preset="big"]');
  const release = hold(page, 'command');
  flipWithoutWaiting(page, post('calls'), false);
  apply.click();
  assert.match(page.said(), /Finish saving/);
  release();
  await page.settle();
  page.fetch = offline;
  await page.flip(post('calls'), true);
  await page.click('[data-preset="big"]');
  assert.match(page.said(), /Finish saving/);
});

test('clearing the fun post queue asks first', async () => {
  state.funQueue = { melee: [{ id: 1, text: 'waiting' }] };
  const page = await openPage('/admin/controls');
  await page.click('[data-act="clear-fun-queue"]');
  assert.equal(state.funQueue.melee.length, 1);
  await page.click('[data-confirmed="yes"]');
  assert.deepEqual([page.said(), state.funQueue.melee], ['Cleared the fun post queue. New posts are being made.', []]);
});

test('the keyboard goes back to a button that was greyed out while it ran, or to the answer when it\'s gone', async () => {
  Object.assign(state, { players: { 1: trackedCrew }, tournaments: { 7: { ...local, tracked: { by: 'manual' }, entries: [] } } });
  const page = await openPage(on('tournaments'));
  const { fetch } = page;
  // what a browser does when a button gets greyed out
  page.fetch = (...sent) => {
    page.doc.activeElement = page.doc.body;
    return fetch(...sent);
  };
  await page.openCommand('player-track list');
  const here = page.$('here');
  here.focus();
  here.click();
  await page.settle();
  assert.ok(page.doc.activeElement === here);
  await page.openCommand('t-o tournament remove');
  page.$('opts').querySelector('[data-opt="tournament"]').value = '7';
  here.click();
  await page.settle();
  const yes = page.$('out').querySelector('[data-press]');
  yes.focus();
  yes.click();
  await page.settle();
  assert.ok(page.doc.activeElement === page.$('out'));
});
