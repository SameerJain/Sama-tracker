import { openPage } from '../helpers/master-page.js';
import { asOwner, fakeChannel, fakeServer, ownerSees, signIn } from '../helpers/website.js';
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { COMMAND_GROUPS } from '../../src/commands/groups.js';
import { configSummary, readiness } from '../../src/master/readiness.js';
import { MESSAGE_TYPES, activePause, commandsOn } from '../../src/message-settings.js';
import { checkToken, resetOutage } from '../../src/startgg/index.js';
import { state } from '../../src/store.js';

const POSTING = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles'];
const now = Math.floor(Date.now() / 1000);

// a server where the bot has these permissions in its channel, and these from its role
function server({ here = POSTING, role = POSTING } = {}) {
  const bits = (names) => new PermissionsBitField(names.map((name) => PermissionFlagsBits[name]));
  const guild = fakeServer({ channels: [fakeChannel('bots', { name: 'bot', allowed: bits(here) }), fakeChannel('news')] });
  guild.members.me = { permissions: bits(role) };
  return guild;
}
const byLabel = (guild) => Object.fromEntries(readiness(guild).map(({ label, ok, say }) => [label, [ok, say]]));
beforeEach(() => { state.channelId = 'bots'; });
// how a new server starts
const allOff = () => ({
  commandsOff: Object.keys(COMMAND_GROUPS), ...Object.fromEntries(Object.keys(MESSAGE_TYPES).map((type) => [type, false])),
});

test('a server the bot isn\'t in, or with no channel, says what to fix first', () => {
  const missing = byLabel(undefined);
  assert.deepEqual(missing['Connected to Discord'], [false, 'No. The bot isn\'t in this server, or it\'s still starting.']);
  assert.deepEqual(missing['Can send messages'], [false, 'No channel to check yet.']);
  assert.match(missing['Main bot channel picked'][1], /gone or hidden/);
  state.channelId = null;
  assert.deepEqual(byLabel(server())['Main bot channel picked'], [false, 'Pick one under Posts and channels.']);
});

test('each missing permission names itself, and Attach Files says what goes without it', () => {
  const checks = byLabel(server({ here: ['ViewChannel', 'SendMessages'] }));
  assert.deepEqual(checks['Main bot channel picked'], [true, '#bot']);
  assert.deepEqual(checks['Can see the channel'], [true, 'Yes']);
  assert.deepEqual(checks['Can show cards'], [false, 'No. Give it Embed Links there.']);
  assert.match(checks['Can attach pictures'][1], /Without Attach Files/);
});

test('permissions nothing needs get named, but never one the invite asked for', () => {
  const extra = (role) => byLabel(server({ role }))['No extra permissions'];
  state.messages = { commandsOff: Object.keys(COMMAND_GROUPS) };
  assert.deepEqual(extra(['ManageRoles', 'ManageEvents']), [true, 'Yes']);
  assert.deepEqual(extra(['ManageRoles', 'ManageEvents', 'BanMembers', 'KickMembers']), [null, 'Doesn\'t need Kick Members, Ban Members. Take them off its role.']);
  assert.equal(extra(['Administrator'])[1], 'Doesn\'t need Administrator. Take it off its role.');
});

test('a new server gets told everything is off and where to turn it on', () => {
  state.messages = allOff();
  assert.deepEqual(byLabel(server())['Automatic posts'], [null, 'Everything is still off. Turn on what this server wants under Features.']);
  state.messages.commandsOff = state.messages.commandsOff.filter((group) => group !== 'stats');
  assert.notEqual(byLabel(server())['Automatic posts'][1], 'Everything is still off. Turn on what this server wants under Features.');
});

test('what\'s allowed elsewhere, still posting or paused is worth a look, not broken', () => {
  state.messages = { mentionsAnywhere: true, pause: { what: 'posts', until: null } };
  const checks = byLabel(server());
  assert.deepEqual(checks['Only used in the main channel'], [
    null, 'Allowed anywhere: Bills and Sabres fan commands, Smash helper mentions.',
  ]);
  assert.match(checks['Automatic posts'][1], /^\d+ on: Set results, /);
  assert.deepEqual(checks['Not paused'], [null, 'Automatic posts are paused.']);
  // nothing can be used elsewhere while it's off, and a new server gets told where to start
  Object.assign(state.messages, allOff());
  assert.deepEqual(byLabel(server())['Only used in the main channel'], [true, 'Yes']);
  state.messages.pause.what = 'all';
  assert.equal(byLabel(server())['Not paused'][1], 'Everything is paused.');
});

test('every post off is worth a look only once something is tracked', () => {
  state.messages = Object.fromEntries(Object.keys(MESSAGE_TYPES).map((type) => [type, false]));
  const posts = () => byLabel(server())['Automatic posts'];
  assert.deepEqual(posts(), [true, 'All off']);
  state.tournaments = { 1: { id: 1 } };
  assert.deepEqual(posts(), [true, 'All off'], 'one nobody tracks');
  state.players = { 1: { userId: 1 } };
  assert.equal(posts()[0], null);
  assert.match(posts()[1], /nothing posts about what's tracked here\. Turn some on under Features/);
  state.messages.sets = true;
  assert.deepEqual(posts(), [true, '1 on: Set results.']);
});

test('start.gg being down shows since when', async (t) => {
  // in the past, or the queue would wait for the real clock to catch up with this one
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000_000 });
  t.after(resetOutage);
  globalThis.fetch = async () => { throw new Error('fetch failed'); };
  await checkToken().catch(() => {});
  t.mock.timers.tick(2 * 60 * 1000);
  assert.deepEqual(byLabel(server())['start.gg is answering'], [false, 'Not since 1/12/1970, 8:46:40 AM EST.']);
});

test('Trial Mode leaves nothing posting or tracking, keeps lookups as they were, and passes its own ready check', async () => {
  signIn(server());
  state.messages = { commandsOff: ['slippi', 'bills'], recapTime: '17:45' };
  assert.deepEqual(await asOwner('home', 'apply-preset', { preset: 'trial', confirmed: true, expires: true }), { registered: true });
  assert.deepEqual(Object.keys(COMMAND_GROUPS).filter((group) => !commandsOn(group)).sort(), [
    'ask', 'matchmaking', 'pings', 'samai', 'saved_list', 'setup', 'slippi', 'tournament_tracking', 'tracking',
  ]);
  assert.deepEqual(Object.keys(MESSAGE_TYPES).filter((type) => state.messages[type]), []);
  const { privateHelp, backOnline, sportsMainOnly, mentionsAnywhere, recapTime, trialEnds } = state.messages;
  assert.deepEqual({ privateHelp, backOnline, sportsMainOnly, mentionsAnywhere, recapTime }, {
    privateHelp: true, backOnline: false, sportsMainOnly: true, mentionsAnywhere: false, recapTime: '17:45',
  });
  assert.ok(Math.abs(trialEnds - now - 14 * 86400) < 60);
  assert.deepEqual((await ownerSees()).readiness.filter(({ ok }) => !ok), []);
  assert.equal(activePause(), null);
  assert.equal(activePause(trialEnds + 1).trial, true);
  // without the box ticked it never ends, and another preset ends it
  await asOwner('home', 'apply-preset', { preset: 'trial', confirmed: true });
  assert.equal(state.messages.trialEnds, null);
  state.messages.trialEnds = 1;
  await asOwner('home', 'apply-preset', { preset: 'little', confirmed: true });
  assert.equal(activePause(), null);
});

test('the summary covers the setup and the check without anyone\'s name or id', () => {
  state.messages = { trialEnds: now + 86400, privateHelp: true, commandsOff: ['fun'] };
  state.channels = { updates: 'news', posts: 'deleted' };
  state.players = { 123456: { userId: 123456, tag: 'Secret Tag', discordId: '300000000000000001' } };
  state.tournaments = { 1: { tracked: { by: 'manual' } }, 2: {} };
  assert.match(configSummary(undefined), /^Sama-tracker in this server\n/);
  const text = configSummary(server());
  assert.match(text, /^Sama-tracker in Buffalo Smash\nMain bot channel: #bot\nBot updates: #news\nOther automatic posts: #unknown\n/);
  assert.match(text, /Commands off: Fun commands\n/);
  assert.match(text, /\/help answers: private\nFun posts: 30s per person, 5s apart, 10 a minute\n/);
  assert.match(text, /\nTracking: 1 player, 1 tournament\nTrial ends: /);
  assert.match(text, /\nOK - Connected to Discord: Yes\n[\s\S]*OK - Automatic posts: /);
  assert.doesNotMatch(text, /Secret Tag|123456|300000000000000001/);
  Object.assign(state, { channelId: null, channels: {}, messages: { commandsOff: Object.keys(COMMAND_GROUPS) } });
  assert.match(configSummary(server()), /Main bot channel: not picked\nCommands on: None\n[\s\S]*\/help answers: public/);
});

test('the page previews the trial, applies it with its end date, and shows each check and pause', async () => {
  signIn(server({ here: ['ViewChannel'] }));
  state.messages = { privateHelp: true };
  const page = await openPage();
  const { $, copied, click, view } = page;
  // what's broken is first, and what passed is folded away under it
  const [open, folded] = view().split('<details>');
  assert.match(open, /<tbody><tr><td data-label="Check">[^<]*<\/td><td data-label="Status"><span class="err">Fix\u00a0this/);
  assert.match(open, /Can send messages<\/td><td data-label="Status"><span class="err">Fix\u00a0this/);
  assert.match(folded, /^<summary>\d+ checks passed<\/summary>[\s\S]*Connected to Discord/);
  assert.doesNotMatch(open, /Connected to Discord/);
  await page.visit('/servers/home/features');
  await click('[data-preset="trial"]');
  const preview = $('out').innerHTML;
  assert.match(preview, /Apply Trial Mode to Buffalo Smash\?/);
  for (const [name, becomes] of [
    ['Smash helper', 'Off'], ['Set results', 'Off'], ['Back online posts', 'Off'], ['Bills and Sabres fan commands', 'Main bot channel'],
  ]) assert.match(preview, new RegExp(`${name}</td><td data-label="New setting">${becomes}<`));
  assert.doesNotMatch(preview, /Who sees \/help|Smash helper mentions|Fun posts/, 'what already matches isn\'t a change');
  $('trial-expires').checked = true;
  await click('[data-apply-preset="trial"]');
  assert.match($('out').innerHTML, /Applied Trial Mode/);
  await click('[data-preset="trial"]');
  assert.match($('out').innerHTML, /Already using these settings/);
  await page.visit('/servers/home');
  assert.match(view(), /<dt>Trial<\/dt><dd>Everything pauses on /);
  await click('[data-act="copy-summary"]');
  assert.match(copied[0], /^Sama-tracker in Buffalo Smash/);
  assert.match($('out').innerHTML, /Copied\. It has no names or ids/);

  state.messages = { trialEnds: 1 };
  await page.reload();
  assert.match(view(), /The trial ended, so everything is paused\.<\/b> Until someone resumes it/);
  state.messages = { pause: { what: 'posts', until: now + 600 }, mentionsAnywhere: true, privateHelp: false, funLimits: { user: 0 } };
  await page.reload();
  assert.match(view(), /Automatic posts are paused\.<\/b> Until \w/);
  await page.visit('/servers/home/features');
  await click('[data-preset="trial"]');
  for (const [name, becomes] of [
    ['Who sees /help', 'Only whoever asked'], ['Smash helper mentions', 'Main bot channel'],
    ['Fun posts', '30 seconds a person, 5 seconds apart, 10 a minute'],
  ]) assert.match($('out').innerHTML, new RegExp(`${name}</td><td data-label="New setting">${becomes}<`));
});

test('a browser that blocks copying gets the text to select', async () => {
  const { $, click } = await openPage('/servers/home', { clipboard: false });
  await click('[data-act="copy-summary"]');
  assert.match($('out').innerHTML, /blocked the copy[\s\S]*<textarea[^>]*>Sama-tracker in/);
});
