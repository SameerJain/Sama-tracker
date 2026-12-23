// the owner's page at /master in a fake browser: what it shows, and what pressing and flipping things on it does
import {
  BOT_CHANNEL, MEMBER, OTHER_ROLE, OWNER, TO_ROLE, VOICE, crew, fakeChannel, fakeServer, local, openPage, roster, signInToBuffalo,
  trackedCrew,
} from '../helpers/master-page.js';
import { blockedStorage, fakeStorage } from '../helpers/fake-dom.js';
import { mockApi } from '../helpers/startgg.js';
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { PermissionFlagsBits } from 'discord.js';
import { masterAction, masterSnapshot } from '../../src/master/index.js';
import { forGuild, state } from '../../src/store.js';

const HOUR = 3600;
const now = Math.floor(Date.now() / 1000);

let server;
let client;
beforeEach(() => {
  ({ server, client } = signInToBuffalo());
  state.channelId = BOT_CHANNEL;
});

const command = (name, values = {}) => masterAction('home', 'command', { name, values });
const textOf = ({ messages }) => JSON.stringify(messages);
const offline = async () => { throw new Error('offline'); };
const answers = (status) => async () => ({ ok: false, status, json: async () => ({}) });

// holds the answers to an action back until the function this returns is called. nothing here settles before that
function hold(page, action) {
  const { fetch } = page;
  const { promise, resolve } = Promise.withResolvers();
  page.fetch = async (path, options) => {
    if (options.body && JSON.parse(options.body).action === action) await promise;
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

test('the page signs in with the saved password, folds its menu on a phone, and Log out forgets the password', async () => {
  const page = await openPage();
  const { $, storage } = page;
  assert.equal(page.said(), 'Opened Buffalo Smash.');
  assert.deepEqual([$('signin').hidden, $('menu').hidden, $('lock').hidden], [true, false, false]);
  $('menu').click();
  assert.equal($('layout').classList.contains('menu-open'), true);
  assert.equal($('menu').getAttribute('aria-expanded'), 'true');
  await page.openCommand('stats');
  assert.equal($('layout').classList.contains('menu-open'), false);
  assert.match(page.view(), /<h2>\/stats<\/h2>/);
  $('lock').click();
  assert.deepEqual([storage.getItem('master_pw'), page.reloads], [null, 1]);
});

test('without a saved password the page waits for one, says when it\'s wrong, and works where storage is blocked', async () => {
  const page = await openPage({ storage: blockedStorage() });
  const { $ } = page;
  const enter = (password, key = 'Enter') => {
    $('pw').value = password;
    $('pw').onkeydown({ key });
    return page.settle();
  };
  await enter('test-key', 'a');
  assert.equal(page.said(), '');
  await enter('wrong');
  assert.equal(page.said(), 'That password didn\'t work.');
  assert.equal($('signin').hidden, false);
  await enter('test-key');
  assert.equal(page.said(), 'Opened Buffalo Smash.');
  // before the bot is in any server there's one choice
  delete process.env.GUILD_ID;
  client.guilds.cache.clear();
  $('load').click();
  await page.settle();
  process.env.GUILD_ID = 'home';
  assert.equal($('guild').innerHTML, '<option value="">This server</option>');
});

test('only the newest of several loads counts, whatever order they come back in', async () => {
  const page = await openPage();
  const other = { ...masterSnapshot(), servers: [{ id: 'other', name: 'Other' }], current: 'other' };
  const requests = [];
  page.fetch = () => new Promise((resolve, reject) => { requests.push({ resolve, reject }); });
  for (let i = 0; i < 3; i++) page.$('load').click();
  requests[2].resolve({ ok: true, json: async () => other });
  requests[0].resolve({ ok: true, json: async () => masterSnapshot() });
  requests[1].reject(new Error('old server went offline'));
  await page.settle();
  assert.deepEqual([page.said(), page.$('guild').value, page.$('signin').hidden], ['Opened Other.', 'other', true]);
});

test('the overview lists what the server tracks, who is in it and how it\'s set up', async () => {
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
    deploy: { id: 'deploy', message: 'Fixed <help>' },
  });
  const page = await openPage();
  assert.match(page.$('guild').innerHTML, /<option value="home" selected>Buffalo Smash<\/option>/);
  assert.match(page.$('people').innerHTML, /<option value="Sammy"><\/option><option value="Crew"><\/option>/);
  assert.match(page.$('nav').innerHTML, /\/stats<\/button>/);
  for (const shown of [
    /<h2>Buffalo Smash<\/h2>[\s\S]*#bot/,
    /Developer stats[\s\S]*<code>home<\/code>[\s\S]*Fixed &lt;help&gt;/,
    /Tracked players \(2\)[\s\S]*&lt;Rival&gt;[\s\S]*Not connected/,
    /Tracked tournaments \(3\)[\s\S]*By a TO<\/td><td data-label="Discord event">Made/,
    /its name has week[\s\S]*3 tracked players registered/,
    /<dt>Auto-track<\/dt><dd>Names with MNSB, or When 2 tracked players register/,
    /Their match gets called<\/td><td data-label="Who">Crew/,
    /Slippi watchlist \(1\)[\s\S]*CREW#1<\/td><td data-label="Rank">Gold 2<\/td><td data-label="Whose">Crew/,
    /href="https:\/\/twitch.tv\/x"[\s\S]*<td data-label="Link">javascript:alert\(1\)/,
    /Ultimate<\/td><td data-label="Role">@TO<\/td><td data-label="Searches post in">#bot/,
    /<dt>Registration reminders<\/dt><dd>Usual \(7 days, 3 days, 1 day, 6 hours\)/,
    /<dt>Tournament starting<\/dt><dd>Server members who entered<small>[^<]*over 32 people/,
    /<dt>Language<\/dt><dd>Spanish/,
    /<code>\/registration-warn<\/code>/,
    /H2H with me/,
  ]) assert.match(page.view(), shown);
  assert.doesNotMatch(page.view(), /href="javascript/);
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
    ['notification-settings', /list="people" placeholder="Discord name or start.gg tag"/],
    ['t-o tournament add', /<code>tournament<\/code> <em>required<\/em>/],
    ['t-o tournament list', /Nothing to fill in\./],
  ]) {
    await page.openCommand(name);
    assert.match(page.$('opts').innerHTML, box, name);
    assert.doesNotMatch(page.$('opts').innerHTML, new RegExp(VOICE));
  }
});

test('a command\'s page says where its answer goes, and hides the button that wouldn\'t work', async () => {
  const page = await openPage();
  // what the page says over the buttons, and whether Run here and Run in Discord are there
  const reads = async (name) => {
    page.$('load').click();
    await page.settle();
    await page.openCommand(name);
    const shows = (id) => !new RegExp(`id="${id}"[^>]* hidden`).test(page.view());
    return [page.view().match(/class="(?:about|posts)">(.*?)<\/p>/)[1].replace(/<\/?b>/g, ''), shows('here'), shows('run')];
  };
  const who = 'Runs as sam, the bot\'s owner. Typed in Discord, it runs as whoever typed it.';
  const here = `${who} Run here shows the answer only on this page. Run in Discord also posts it in #bot, unless the answer is private.`;
  assert.deepEqual(await reads('help'), [here, true, true]);
  assert.deepEqual(await reads('registration-warn'), [`${who} This one pings people, so it only runs in Discord.`, false, true]);
  server.channels.cache.set('106', fakeChannel('106', { name: 'reports' }));
  state.channels = { stats: '106' };
  assert.deepEqual(await reads('stats'), [here.replace('#bot', '#reports'), true, true]);
  state.messages = { commandsOff: ['stats'] };
  assert.deepEqual(await reads('stats'), [
    'Turned off in this server, so it can\'t run in Discord. Turn it on under Features on the Overview page.', true, false,
  ]);
  state.channelId = null;
  assert.match((await reads('help'))[0], /^This server has no bot channel yet, so nothing can post in Discord\. Pick one/);
  state.emergency.killed = true;
  assert.match((await reads('help'))[0], /only on this page/);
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

test('buttons open a command at the top of the page, and the browser\'s Back and Overview both leave it', async () => {
  const page = await openPage();
  await page.press('Track a player');
  assert.match(page.view(), /<h2>\/player-track add<\/h2>/);
  assert.equal(page.scrolls, 1);
  page.back();
  assert.match(page.view(), /<h2>Features<\/h2>/);
  page.back();
  await page.press('Change auto-track');
  assert.match(page.view(), /<h2>\/t-o auto-posts<\/h2>/);
  await page.click('[data-open=""]');
  assert.match(page.view(), /<h2>Features<\/h2>/);
});

test('an answer shows up in the section its button is in, and stays there once the page redraws', async () => {
  Object.assign(state, { players: { 1: trackedCrew }, tournaments: { 7: { ...local, tracked: { by: 'manual' }, entries: [] } } });
  const page = await openPage();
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
  for (const [name, says] of [
    ['tournaments', 'Checked the tournaments.'],
    ['reminders', 'Sent the registration reminders that were due, if any.'],
    ['dms', 'Sent the 1-hour DMs that were due, if any.'],
  ]) {
    await page.click(`[data-check="${name}"]`);
    assert.deepEqual([page.said(), heading()], [says, 'Run a check now']);
  }
  page.fetch = offline;
  await page.click('[data-check="dms"]');
  assert.equal($('out').innerHTML, '<p class="err">offline</p>');
  // a click on nothing in particular does nothing
  page.fetch = null;
  for (const id of ['view', 'out', 'preset-details']) $(id).dispatch('click');
  $('view').onclick({ target: page.find('[id="force-type"]') });
  assert.equal(page.said(), 'offline');
});

test('TOs are added, removed and given another role from the overview, with every group off', async () => {
  state.toRole = { id: TO_ROLE, createdId: TO_ROLE, members: [OWNER, MEMBER] };
  const [owner, member] = [OWNER, MEMBER].map((id) => server.members.cache.get(id).roles.cache);
  for (const role of [TO_ROLE, OTHER_ROLE]) owner.add(role);
  member.add(TO_ROLE);
  const page = await openPage();
  assert.equal(selected(page, picker('to-role')), TO_ROLE);
  await page.choose(picker('to-role'), OTHER_ROLE);
  // a new role starts the list over, with whoever ran it when they have the role
  assert.deepEqual([state.toRole.id, state.toRole.members], [OTHER_ROLE, [OWNER]]);
  state.messages = { commandsOff: Object.keys(masterSnapshot().groups) };
  await page.choose(picker('to-role'), TO_ROLE);
  assert.equal(state.toRole.id, TO_ROLE);
  member.delete(TO_ROLE);
  await page.press('Add a TO');
  page.$('opts').querySelector('[data-opt="user"]').value = MEMBER;
  page.$('here').click();
  await page.settle();
  assert.deepEqual([member.has(TO_ROLE), state.toRole.members.includes(MEMBER)], [true, true]);
  await page.click('[data-open=""]');
  await page.click(`[data-user="${MEMBER}"]`);
  assert.deepEqual([page.said(), member.has(TO_ROLE), state.toRole.members.includes(MEMBER)], ['Ran /t-o role remove.', false, false]);
});

test('a server with no TO role yet has nothing to save until one is picked', async () => {
  const page = await openPage();
  assert.equal(page.find(picker('to-role')).children[0].textContent, 'Not made yet');
  await page.choose(picker('to-role'), '');
  assert.deepEqual(page.sent, []);
});

test('the emergency section asks before a kill or a rollback, and says when one didn\'t work', async (t) => {
  const railway = {
    RAILWAY_TOKEN: 'token', RAILWAY_SERVICE_ID: 'service', RAILWAY_ENVIRONMENT_ID: 'env', RAILWAY_PROJECT_ID: 'project',
    RAILWAY_DEPLOYMENT_ID: 'now',
  };
  t.after(() => { for (const key of Object.keys(railway)) delete process.env[key]; });
  const page = await openPage();
  assert.match(page.view(), /set <code>RAILWAY_TOKEN<\/code> in Railway/);
  const press = (name) => page.click(`[data-emergency="${name}"]`);
  await press('kill-open');
  assert.match(page.view(), /Kill the bot on every server\?/);
  await press('cancel');
  assert.doesNotMatch(page.view(), /Kill the bot on every server\?/);
  await press('kill-open');
  await press('kill-confirm');
  assert.equal(state.emergency.killed, true);
  assert.match(page.view(), /<b>Killed\.<\/b>/);
  await press('restart');
  assert.deepEqual([state.emergency.killed, page.said()], [false, 'The bot is back on.']);
  const { fetch } = page;
  page.fetch = offline;
  await press('kill-open');
  await press('kill-confirm');
  assert.deepEqual([state.emergency.killed, page.said()], [false, 'offline']);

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
  page.$('load').click();
  await page.settle();
  assert.match(page.view(), /<dt>Last deploy<\/dt><dd>[^<]* \(active\)/);
  await press('rollback-open');
  assert.match(page.view(), /Roll back to the version before this one\?/);
  assert.deepEqual(asked, []);
  await press('rollback-confirm');
  assert.match(page.view(), /Rolled back\. Deploy latest returns/);
  await press('deploy');
  assert.equal(state.emergency.awaiting, null);
  await press('restart-service');
  assert.equal(page.said(), 'Restarting the bot. This page can stop working for a minute.');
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
  const page = await openPage();
  const [weekly, online] = page.view().split('Not tracked (2)')[1].split('<tr>').slice(1);
  assert.match(weekly, /Weekly<\/a>.*>Crew<.*data-tournament="tournament\/weekly">Track it</);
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

test('what only the page can change saves from its dropdown or switch, and a refusal goes back to what\'s saved', async (t) => {
  const set = t.mock.method(server.commands, 'set');
  const page = await openPage();
  for (const [key, first, value, saved] of [
    ['help-replies', 'public', 'private', () => state.messages.privateHelp],
    ['mention-channel', 'main', 'any', () => state.messages.mentionsAnywhere],
    ['sports-channel', 'any', 'main', () => state.messages.sportsMainOnly],
    ['fun-model', 'claude-sonnet-5-5', 'claude-haiku-5-5', () => state.funModel === 'claude-haiku-5-5'],
  ]) {
    assert.equal(selected(page, setting(key)), first, key);
    await page.choose(setting(key), value);
    assert.match(page.said(), /^Saved/);
    assert.deepEqual([saved(), selected(page, setting(key))], [true, value], key);
    await page.choose(setting(key), 'bogus');
    assert.equal(page.$('msg').className, 'err', key);
    assert.equal(selected(page, setting(key)), value, key);
  }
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

test('dropdowns that run a command save quietly, and an empty one follows the main channel', async () => {
  state.channelId = null;
  const page = await openPage();
  await page.choose(picker('main-channel'), BOT_CHANNEL);
  assert.deepEqual([state.channelId, page.said(), page.$('out').innerHTML], [BOT_CHANNEL, 'Ran /t-o auto-posts.', '']);
  assert.equal(selected(page, picker('stat-replies')), 'both');
  await page.choose(picker('stat-replies'), 'private');
  assert.deepEqual([state.messages.statReplies, selected(page, picker('stat-replies'))], ['private', 'private']);
  // the main channel saves as same as main, which isn't a refusal
  await page.choose(picker('area-channel updates'), BOT_CHANNEL);
  assert.equal(page.$('msg').className, 'ok');
  state.channels = { updates: 'other' };
  await page.choose(picker('area-channel updates'), '');
  assert.equal(state.channels.updates, undefined);
});

test('a dropdown the bot turns down goes back to what\'s saved, with the reason beside it', async () => {
  server.channels.cache.set('104', fakeChannel('104', { name: 'locked', allowed: { has: () => false, missing: () => [] } }));
  const page = await openPage();
  for (const [key, saved] of [['main-channel', BOT_CHANNEL], ['area-channel updates', '']]) {
    await page.choose(picker(key), '104');
    assert.match(page.said(), /^I need .* in #locked to post there/);
    assert.deepEqual([page.$('msg').className, page.beside(picker(key))], ['err', page.said()]);
    assert.equal(selected(page, picker(key)), saved);
  }
  page.fetch = offline;
  await page.choose(picker('stat-replies'), 'private');
  assert.deepEqual([selected(page, picker('stat-replies')), page.beside(picker('stat-replies'))], ['both', 'offline']);
  // leaving the overview before it fails still says so at the top
  Object.assign(page.find(picker('stat-replies')), { value: 'private' }).dispatch('change');
  await page.openCommand('help');
  assert.equal(page.said(), 'offline');
  assert.match(page.view(), /<h2>\/help<\/h2>/);
});

test('a dropdown that saves still says which permission the channel is missing, in either language', async () => {
  const allowed = { has: (flag) => flag !== PermissionFlagsBits.PinMessages, missing: () => [] };
  server.channels.cache.set('105', fakeChannel('105', { name: 'nopins', allowed }));
  for (const [language, note] of [['en', /^Without Pin Messages there/], ['es', /^Sin Fijar mensajes/]]) {
    Object.assign(state, { channels: {}, messages: { language } });
    const page = await openPage();
    await page.choose(picker('area-channel tournaments'), '105');
    assert.match(page.beside(picker('area-channel tournaments')), note);
    assert.equal(state.channels.tournaments, '105');
  }
});

test('a flipped switch saves itself without moving the page, one save at a time', async () => {
  state.messages = { bills: true };
  const page = await openPage();
  const { $, doc, sent } = page;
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

  // flipping a second one while the first is on its way waits for its turn, and leaving the overview loses neither
  release = hold(page, 'command');
  flipWithoutWaiting(page, post('bills'), true);
  flipWithoutWaiting(page, post('set_colors'), true);
  page.labelled('Track a player').click();
  page.find('[data-open=""]').click();
  assert.deepEqual([page.find(post('bills')).checked, page.find(post('set_colors')).checked], [true, true]);
  release();
  await page.settle();
  assert.deepEqual([state.messages.bills, state.messages.setColors, $('savebar').hidden], [true, true, true]);
  assert.deepEqual(sent.map(({ params }) => params.values), [{ bills: false }, { bills: true }, { set_colors: true }]);
  assert.equal(doc.scrolledTo, undefined);
});

test('flipping every group off empties the Discord command list and /help, one save at a time', async (t) => {
  const set = t.mock.method(server.commands, 'set');
  const page = await openPage();
  const groups = Object.keys(masterSnapshot().groups);
  for (const key of groups) flipWithoutWaiting(page, group(key), false);
  await page.settle();
  assert.equal(set.mock.callCount(), groups.length);
  assert.deepEqual(state.messages.commandsOff, groups);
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
  const page = await openPage();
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
  const page = await openPage();
  await page.flip(post('events'), true);
  const refusal = /Couldn't make a Discord event/;
  assert.match(page.said(), refusal);
  assert.match(page.beside(post('events')), refusal);
  assert.deepEqual([page.find(post('events')).checked, page.$('savebar').hidden, state.messages.events], [true, false, undefined]);
  page.fetch = offline;
  page.$('saveall').click();
  await page.settle();
  assert.match(page.$('savecount').textContent, /^Couldn't save everything\. offline/);
  assert.equal(page.find(post('events')).checked, true);

  // discord turning down the command list is about a switch that did save
  t.mock.method(console, 'error', () => {});
  t.mock.method(server.commands, 'set', offline);
  const other = await openPage();
  await other.flip(group('ask'), false);
  assert.match(other.beside(group('ask')), /command picker/);
  assert.deepEqual([state.messages.commandsOff, other.find(group('ask')).checked], [['ask'], false]);
});

test('a save gets one more try after the kind of error that can mean it never arrived', async () => {
  for (const [failures, status, saved] of [[1, 503, true], [2, 502, false], [1, 500, false]]) {
    state.messages = { bills: true };
    const page = await openPage();
    const { fetch } = page;
    let tries = 0;
    page.fetch = (path, options) => {
      if (!options.body) return fetch(path, options);
      tries += 1;
      return tries <= failures ? answers(status)() : fetch(path, options);
    };
    await page.flip(post('bills'), false);
    assert.deepEqual([tries, state.messages.bills], [status === 500 ? 1 : 2, !saved], status);
    assert.equal(page.$('savebar').hidden, saved);
    if (!saved) assert.match(page.$('savecount').textContent, new RegExp(`error ${status}`));
  }
});

test('a post switched on with no bot channel says nothing will post yet', async () => {
  // never picked, then picked and deleted since
  for (const channelId of [null, '999']) {
    Object.assign(state, { channelId, messages: { bills: false } });
    const page = await openPage();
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
  const page = await openPage();
  const list = page.view().split('<h2>Buffalo (1)</h2>')[1].split('<h2>')[0];
  assert.match(list, /Crew[\s\S]*data-run="t-o saved-list remove" data-player="1"/);
  assert.doesNotMatch(list, /Rival/);
  for (const key of ['saved_results', 'weekly_results', 'saved_weekly']) {
    await page.flip(post(key), true);
    assert.deepEqual([page.sent.at(-1).params.name, state.messages[key]], ['t-o standings', true]);
  }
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
  for (const [action, start, says = 'Opened Rochester.'] of [
    ['command', flip, 'Saved 1 change.'],
    ['command', change(picker('stat-replies'), 'private'), 'Ran /t-o feature-select.'],
    ['help-replies', change(setting('help-replies'), 'private')],
    ['help-replies', change(setting('help-replies'), 'bogus')],
    ['preview-tracking', preview],
  ]) {
    const page = await openPage();
    assert.match(page.$('guild').innerHTML, />Buffalo Smash<[\s\S]*>Rochester</);
    const release = hold(page, action);
    start(page);
    page.$('guild').value = 'rochester';
    page.$('guild').onchange();
    for (let i = 0; i < 100 && page.said() !== 'Opened Rochester.'; i++) await new Promise(setImmediate);
    release();
    await page.settle();
    assert.deepEqual([page.said(), page.$('savebar').hidden, page.$('guild').value], [says, true, 'rochester'], action);
    assert.match(page.view(), /<h2>Rochester<\/h2>/);
  }
});

test('Who sees /help keeps every private reply out of the channel, follow-ups too', async () => {
  const posted = [];
  server.channels.cache.get(BOT_CHANNEL).send = async (payload) => posted.push(payload);
  // with every post on, the spanish help needs a follow-up
  const everything = Object.fromEntries(Object.keys(masterSnapshot().switches).map((key) => [key, true]));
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
  const page = await openPage();
  const { $ } = page;
  const reply = async (...messages) => {
    page.answers.push({ ok: true, messages });
    $('run').click();
    await page.settle();
    return $('out').innerHTML;
  };
  await page.openCommand('help');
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
    '<a class="button" href="https://start.gg"', '<button data-press="more:x" disabled>Full</button>',
  ]) assert.ok(out.includes(shown), shown);
  assert.doesNotMatch(out, /javascript:/);
  assert.deepEqual($('out').querySelectorAll('.card').map(({ style }) => style.borderColor), ['#ff0000', '#00338d']);
  assert.match(await reply(), /Done\./, 'a command with nothing to say');
});

test('pressing a reply\'s button swaps its message in place, adds new ones, and says why it failed', async () => {
  const page = await openPage();
  const { $ } = page;
  await page.openCommand('help');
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
  assert.match($('out').innerHTML, /offline[\s\S]*Sure\?/);
  assert.equal(home.querySelector('[data-press]').disabled, false);
});

test('Force a post offers every automatic post, says how far along it is, and what came of it', async () => {
  const page = await openPage();
  const { $, intervals } = page;
  assert.equal(page.find('[id="force-type"]').children.length, Object.keys(masterSnapshot().switches).length);
  const { fetch } = page;
  let finish;
  page.fetch = async (path, options) => {
    const { action } = JSON.parse(options.body ?? '{}');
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
  assert.equal(page.said(), 'offline');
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
  const preview = (params) => masterAction('home', 'preview-tracking', params);
  assert.match((await preview({})).error, /Pick/);
  assert.match((await preview({ source: 'tournament' })).error, /Paste/);
  assert.match((await preview({ source: 'tournament', tournament: 'gone' })).error, /not found/);
  const page = await openPage();
  page.$('tournament-link').value = 'https://start.gg/tournament/local/details';
  await page.click('[data-preview="tournament"]');
  assert.match(page.$('out').innerHTML, /Local · 2 matched out of 5\. 1 already tracked\. 1 to add.*&lt;New&gt;/);
  assert.deepEqual(Object.keys(state.players), ['1']);
  await page.click('[data-track]');
  assert.equal(page.said(), 'Added 1 player to Buffalo Smash.');
  assert.deepEqual([state.players[1].trackedAt, state.players[2].playerId, Object.keys(state.players)], [42, 20, ['1', '2']]);
  const { action, params } = page.sent.at(-1);
  assert.match((await masterAction('home', action, params)).error, /Preview/, 'a preview is used once');
  // Preview again soon after reuses the lookup, and has nobody left to add
  await page.click('[data-preview="tournament"]');
  assert.match(page.$('out').innerHTML, /2 already tracked\. 0 to add to Buffalo Smash\.<\/p>$/);
  assert.equal(rosters, 1);
  entrants.length = 0;
  assert.match((await preview({ source: 'tournament', tournament: 'local-2' })).error, /hidden/);
});

test('tracking the whole server only takes its own members, and can\'t undo what changed meanwhile', async (t) => {
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  const [here, other] = [forGuild('home'), forGuild('other')];
  here.accounts = { stranger: 33, robot: 4, [OWNER]: 5 };
  Object.assign(other, { players: { 1: trackedCrew }, links: { [MEMBER]: trackedCrew }, tournaments: { 193: { id: 193, tracked: true } } });
  const registered = { id: 6, slug: 'user/6', player: { id: 60, gamerTag: 'Registered' }, authorizations: [{ externalId: 'registered' }] };
  server.members.fetch = async ({ user }) => (
    new Map(user.filter((id) => id !== 'stranger').map((id) => [id, { user: { bot: id === 'robot' } }])));
  mockApi(({ query }) => {
    assert.doesNotMatch(query, /u33:|u4:/, 'nobody outside the server, and no bots');
    if (query.includes('participants(')) return roster([{ user: registered }]);
    // 5 took their discord off start.gg since
    return { u1: crew, u5: { ...crew, authorizations: [] }, u6: registered };
  });
  const page = await openPage();
  await page.click('[data-preview="server"]');
  assert.match(page.$('out').innerHTML, /2 matched\. .*Crew, Registered/);
  const { track: token } = page.find('[data-track]').dataset;
  assert.match((await masterAction('other', 'track-players', { token })).error, /Preview/);
  here.players[1] = { userId: 1, tag: 'Added while waiting' };
  assert.equal((await masterAction('home', 'track-players', { token })).added, 1);
  assert.deepEqual([here.players[1].tag, here.players[6].discordId], ['Added while waiting', 'registered']);
  assert.deepEqual(Object.keys(other.players), ['1']);

  delete here.players[1];
  const old = await masterAction('home', 'preview-tracking', { source: 'server' });
  const later = Date.now() + 5 * 60_000 + 1;
  t.mock.method(Date, 'now', () => later);
  assert.match((await masterAction('home', 'track-players', old)).error, /Preview/, 'a preview lasts 5 minutes');
});

test('a server preset shows what changes, then applies it in one save, commands and help included', async (t) => {
  state.messages = { bills: true, sabres: false, recapTime: '17:45', commandsOff: ['matchmaking', 'fun'] };
  const set = t.mock.method(server.commands, 'set');
  const offered = () => pingOptions(set);
  const page = await openPage();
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
  const page = await openPage();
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
  const page = await openPage();
  await page.click('[data-act="clear-fun-queue"]');
  assert.equal(state.funQueue.melee.length, 1);
  await page.click('[data-confirmed="yes"]');
  assert.deepEqual([page.said(), state.funQueue.melee], ['Cleared the fun post queue. New posts are being made.', []]);
});
