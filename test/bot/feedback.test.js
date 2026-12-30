// /feedback, and the Feedback and Activity sections it and every settings change show up in on the website
import { openPage } from '../helpers/master-page.js';
import { KEY, OWNER, asOwner, fakeChannel, fakeServer, ownerSees, signIn } from '../helpers/website.js';
import { answer, fakeInteraction } from '../helpers/interaction.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Collection, MessageFlags } from 'discord.js';
import { COMMAND_GROUPS } from '../../src/commands/groups.js';
import { handleCommand } from '../../src/commands/index.js';
import { commandsOn, messageEnabled, messageSettings } from '../../src/message-settings.js';
import { dateTime } from '../../src/master/page/parts.js';
import { cleanState, save, state } from '../../src/store.js';

process.env.CHANNEL_ID = 'bots';
const [bots, news] = ['bots', 'news'].map((id) => fakeChannel(id));
const guild = fakeServer({ channels: [bots, news], roles: [{ id: 'staff', name: 'Staff' }] });
signIn(guild);

// a command typed in discord, and what it answered
async function run(command, values, { user = 'sam', channelId = 'bots' } = {}) {
  const interaction = fakeInteraction(command, {
    values, guild, guildId: 'home', channelId, id: `${Math.random()}`, user: { id: user, globalName: `Name of ${user}` },
    member: { roles: { cache: new Collection() } }, client: { user: { id: 'bot' } },
  });
  await handleCommand(interaction);
  return answer(interaction);
}
const undo = (entry) => asOwner('home', 'undo-activity', { id: entry.id });

test('/feedback answers privately in any channel, saves who sent it, and stops after 5 in a day', async () => {
  const send = (message, options) => run('feedback', { type: 'bug', message }, options);
  const sent = await run('feedback', { type: 'incorrect', message: '  Tea\'s record is off  ' }, { channelId: 'general' });
  assert.equal(sent.flags, MessageFlags.Ephemeral);
  assert.match(sent.content, /Sent to whoever runs the bot, with your name on it/);
  const [{ by, name, type, message, status }] = state.feedback;
  assert.deepEqual([by, name, type, message, status], ['sam', 'Name of sam', 'incorrect', 'Tea\'s record is off', 'open']);
  assert.match((await send('   ')).content, /Write what you want to say/);
  for (let i = 0; i < 5; i++) await send(`bug ${i}`);
  assert.equal(state.feedback.length, 5);
  assert.match((await send('one more')).content, /That's 5 in a day/);
  await send('mine', { user: 'tea' });
  assert.equal(state.feedback.length, 6);
  // yesterday's don't count
  for (const each of state.feedback) each.at -= 86_401;
  await send('next day');
  assert.equal(state.feedback.length, 7);
});

test('a bug report carries the command that broke to the owner page and alert, without pings, tokens or who sent it', async (t) => {
  const realFetch = globalThis.fetch;
  const alerts = [];
  globalThis.fetch = async (_url, { body }) => { alerts.push(JSON.parse(body)); return { ok: true }; };
  process.env.ALERT_WEBHOOK = 'https://discord.example/webhooks/1/secret';
  t.after(() => { globalThis.fetch = realFetch; delete process.env.ALERT_WEBHOOK; state.deploy = null; });
  state.deploy = { message: 'Fix the thing *now*' };
  const token = `${'a'.repeat(24)}.${'b'.repeat(6)}.${'c'.repeat(27)}`;
  await run('feedback', { type: 'bug', command: `  /stats <b>@everyone</b> ${token}  `, message: `It broke <@999> *boom* ${token} https://discord.com/api/webhooks/1/secret-token` });
  await new Promise((resolve) => setImmediate(resolve));
  const { command } = state.feedback.at(-1);
  assert.equal(command, `/stats <b>@everyone</b> ${token}`, 'the command is saved as typed, trimmed');
  assert.equal(alerts.length, 1);
  const [{ content, allowed_mentions: mentions }] = alerts;
  assert.deepEqual(mentions, { parse: [] });
  assert.match(content, /Command: \/stats/);
  assert.match(content, /Server: home/);
  assert.match(content, /When: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/);
  assert.match(content, /Bot version: Fix the thing \\\*now\\\*/);
  assert.match(content, /Report: It broke \(ping removed\)/);
  assert.match(content, /\\\[token removed\\\]/);
  assert.doesNotMatch(content, /@everyone|<@|secret-token/);
  assert.ok(!content.includes(token), 'no token in the alert');
  assert.ok(!content.includes('Name of sam'), 'nobody\'s name in the alert');
  // the page shows the command as text, escaped
  const { view } = await openPage('/admin/feedback');
  assert.match(view(), /\/stats &lt;b&gt;@everyone&lt;\/b&gt;/);
  assert.doesNotMatch(view(), /<@999>/);
  // a second bug an hour is saved but not alerted again, and other kinds never alert
  await run('feedback', { type: 'bug', message: 'second' });
  await run('feedback', { type: 'feature', message: 'an idea' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(alerts.length, 1);
  assert.equal(state.feedback.length >= 2, true);
});

test('/feedback is off with no website to read it on, and starts off where everything else is', (t) => {
  assert.equal(commandsOn('feedback'), true);
  t.after(() => Object.assign(process.env, { MASTER_KEY: KEY, DISCORD_CLIENT_SECRET: 'client-secret' }));
  delete process.env.MASTER_KEY;
  assert.equal(commandsOn('feedback'), true, 'logging in with discord is a way to read it');
  delete process.env.DISCORD_CLIENT_SECRET;
  assert.equal(commandsOn('feedback'), false);
  const migrated = (commandsOff, done) => cleanState({ messages: { commandsOff }, ...done }).messages.commandsOff;
  const older = Object.keys(COMMAND_GROUPS).filter((group) => group !== 'feedback');
  assert.equal(migrated(older).at(-1), 'feedback');
  assert.deepEqual(migrated(older, { feedbackGroupSet: true }), older);
  // a lean server saved while pfp had no switch of its own can't have pfp off, so it doesn't block the migration
  const lean = older.filter((group) => group !== 'pfp');
  assert.deepEqual(migrated(lean, { newGroupsSet: true, setupGroupSet: true }), [...lean, 'pfp', 'feedback']);
  assert.deepEqual(migrated(['fun']), ['fun']);
});

test('the page lists feedback, moves it along, and keeps what people typed as text', async () => {
  await run('feedback', { type: 'feature', message: '<img src=x onerror=alert(1)>' });
  const { $, view, click } = await openPage('/admin/feedback');
  assert.match(view(), /<h2>Not resolved yet \(1\)<\/h2>[\s\S]*Name of sam[\s\S]*Feature request[\s\S]*&lt;img src=x[\s\S]*Open/);
  await click('[data-status="investigating"]');
  assert.equal(state.feedback[0].status, 'investigating');
  assert.match($('out').innerHTML, /Marked it investigating/);
  await click('[data-status="resolved"]');
  assert.match(view(), /<h2>Not resolved yet \(0\)<\/h2>[\s\S]*Resolved \(1\)/);
});

test('feedback only moves along when it\'s still there, to a status there is', async () => {
  await run('feedback', { type: 'bug', message: 'It broke' });
  const [{ id }] = state.feedback;
  assert.deepEqual(await asOwner('home', 'feedback-status', { id, status: 'investigating' }), { said: 'Marked it investigating.' });
  for (const wrong of [{ id: 'nope', status: 'open' }, { id, status: 'constructor' }]) {
    assert.match((await asOwner('home', 'feedback-status', wrong)).error, /isn't here anymore/);
  }
  assert.equal(state.feedback[0].status, 'investigating');
});

test('a settings change says who made it, and undo puts it back unless it changed again', async () => {
  await run('t-o feature-select', { group: 'fun', on: false });
  await run('t-o channels', { tournaments: news });
  // a command that changes nothing isn't listed
  await run('help');
  assert.deepEqual(state.activity.map(({ by, name, what, changes }) => [by, name, what, changes]), [
    ['sam', 'Name of sam', '/t-o feature-select', [{ area: 'commandsOff', key: 'fun', from: null, to: true }]],
    ['sam', 'Name of sam', '/t-o channels', [{ area: 'channels', key: 'tournaments', from: null, to: 'news' }]],
  ]);
  const [fun, channel] = state.activity;
  assert.deepEqual(await undo(fun), { said: 'Put it back how it was.' });
  assert.equal(commandsOn('fun'), true);
  const { what, changes } = state.activity.at(-1);
  assert.deepEqual([what, changes], ['Undo', [{ area: 'commandsOff', key: 'fun', from: true, to: null }]]);
  assert.match((await undo(fun)).error, /can't be undone/);

  state.channels = { tournaments: 'bots' };
  save();
  assert.match((await undo(channel)).error, /changed again since/);
  state.channels = { tournaments: 'news' };
  await undo(channel);
  assert.deepEqual(state.channels, {});
});

test('undoing a preset puts every switch, setting and post back, without sending what came due meanwhile', async () => {
  state.messages = { commandsOff: ['fun'], sets: true, privateHelp: false };
  state.matchmakingChannels = { ult: 'news' };
  await asOwner('home', 'apply-preset', { preset: 'trial', confirmed: true, expires: true });
  assert.equal(state.messages.sets, false);
  const [entry] = state.activity;
  assert.deepEqual([entry.what, entry.by], ['Trial Mode', OWNER]);
  await undo(entry);
  const { commandsOff, sets, enabledAt, trialEnds } = state.messages;
  assert.deepEqual([commandsOff, sets, trialEnds], [['fun'], true, null]);
  assert.ok(enabledAt.sets > 0);
  assert.deepEqual(state.matchmakingChannels, { ult: 'news' });
});

test('undoing a pause ends it now, so what came due during it stays skipped', async () => {
  const now = Math.floor(Date.now() / 1000);
  await run('t-o pause', { what: 'posts' });
  await undo(state.activity.at(-1));
  assert.equal(state.messages.pause.what, 'posts');
  assert.ok(Math.abs(state.messages.pause.until - now) < 5);
  assert.equal((await ownerSees()).pause, null);
  assert.equal(messageEnabled('sets', now - 60), false);
  assert.equal(messageEnabled('sets', now + 60), true);

  // one that already ran out keeps its own end
  await run('t-o pause', { what: 'all', for: '1h' });
  const entry = state.activity.at(-1);
  entry.changes[0].from = null;
  entry.changes[0].to.until = now - 600;
  state.messages.pause.until = now - 600;
  await undo(entry);
  assert.equal(state.messages.pause.until, now - 600);
});

test('the main channel goes back only to one discord still has, and never to none', async () => {
  await run('t-o auto-posts', { channel: news });
  assert.equal((await ownerSees()).activity[0].canUndo, false);
  await run('t-o auto-posts', { channel: bots });
  await undo(state.activity.at(-1));
  assert.equal(state.channelId, 'news');
  await run('t-o auto-posts', { channel: bots });
  const entry = state.activity.at(-1);
  entry.changes[0].from = 'deleted';
  assert.match((await undo(entry)).error, /old main channel is gone/);
});

const AT = 1_800_000_000;
// what the page says about a change: its area and key, what it was and what it became
const LINES = {
  'Set results: Off': ['settings', 'sets', true, false],
  'Recap day: Friday': ['settings', 'recapDay', 0, 5],
  'Who sees /help: Only whoever asked': ['settings', 'privateHelp', null, true],
  'Back online posts: On': ['settings', 'backOnline', false, null],
  'Smash helper mentions: Any channel': ['settings', 'mentionsAnywhere', null, true],
  'Bills and Sabres fan commands: Any channel': ['settings', 'sportsMainOnly', null, false],
  'Language: Spanish': ['settings', 'language', 'en', 'es'],
  'Auto-track names: weekly, monthly': ['settings', 'autoTrackNames', [], ['weekly', 'monthly']],
  'Auto-track names: None': ['settings', 'autoTrackNames', ['a'], []],
  [`Pause: Everything until ${dateTime(AT)}`]: ['settings', 'pause', null, { what: 'all', until: AT }],
  'Pause: Automatic posts': ['settings', 'pause', null, { what: 'posts', until: null }],
  'Pause: Off': ['settings', 'pause', {}, null],
  [`Trial ends: ${dateTime(AT)}`]: ['settings', 'trialEnds', null, AT],
  'Trial ends: Not set': ['settings', 'trialEnds', AT, null],
  'Fun posts: 1 seconds a person, 2 seconds apart, 3 a minute': ['settings', 'funLimits', {}, { user: 1, server: 2, minute: 3 }],
  'Discord event length in hours: 6': ['settings', 'eventLength', 5, 6],
  'Who sees stat answers: Always private': ['settings', 'statReplies', 'both', 'private'],
  'Tournament starting list: Everyone entered': ['settings', 'startingList', 'members', 'everyone'],
  'Set result colors: On': ['settings', 'setColors', false, true],
  'Registration reminders: Last call only': ['settings', 'regReminders', 'usual', 'last-call'],
  'Fun commands: Off': ['commandsOff', 'fun', null, true],
  'gone: On': ['commandsOff', 'gone', true, null],
  'Main bot channel: #news': ['channels', 'main', 'bots', 'news'],
  'Tournament feed: Main bot channel': ['channels', 'tournaments', 'news', null],
  'gone: #deleted': ['channels', 'gone', null, 'deleted'],
  'Matchmaking channel (ult): #news': ['matchmakingChannels', 'ult', null, 'news'],
  'Matchmaking channel (ult): Where the command runs': ['matchmakingChannels', 'ult', 'news', null],
  'Role (TO): @Staff': ['roles', 'to', null, 'staff'],
  'Role (ult): None': ['roles', 'ult', 'x', null],
  'Role (ult): @unknown': ['roles', 'ult', null, 'unknown'],
  'Added TO tea': ['tos', 'tea', null, true],
  'Started tracking Tea': ['players', '1', null, 'Tea'],
  'Stopped tracking Old': ['players', '2', 'Old', null],
  'Renamed New': ['players', '3', 'Old', 'New'],
  'Started tracking Weekly': ['tournaments', '1', null, 'Weekly'],
  'Added social YouTube': ['socials', 'YouTube', null, 'https://example.com'],
  'Removed social Twitch': ['socials', 'Twitch', 'https://example.com', null],
  'Saved list name: Crew': ['list', 'name', null, 'Crew'],
  'Saved list name: Saved list': ['list', 'name', 'Crew', null],
  'Set results: Only the saved list': ['list', 'sets', null, true],
  'Set results: Everyone tracked': ['list', 'sets', true, null],
  'Added Tea to the saved list': ['list', '1', null, true],
  'Removed 9 from the saved list': ['list', '9', true, null],
};
const change = ([area, key, from, to]) => ({ area, key, from, to });

test('the activity list reads like sentences, and nothing in it can run', async () => {
  const changes = Object.values(LINES).map(change);
  const entry = (id, from, count, more) => (
    { id, at: AT, by: 'sam', name: 'Sam', what: '/t-o', changes: changes.slice(from, from + count), ...more });
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Tea' } };
  state.activity = [
    // a row shows 8 changes
    ...changes.flatMap((_, i) => (i % 8 ? [] : [entry(`row${i}`, i, 8)])),
    entry('long', 0, 9, { name: '<b>Sam</b>' }),
    entry('mine', 0, 1, { by: null, name: null }),
    entry('undone', 0, 1, { undone: true }),
    entry('newer', 0, 1),
    entry('newest', 0, 1),
  ];
  const { $, view: list, click } = await openPage('/servers/home/activity');
  for (const line of [...Object.keys(LINES), 'and 1 more', 'The bot\'s owner', 'Undone', '&lt;b&gt;Sam']) {
    assert.ok(list().includes(line), line);
  }
  assert.doesNotMatch(list(), /<b>Sam/);
  // the button sends its own entry along
  await click('[data-id="mine"]');
  assert.match($('out').innerHTML, /changed again since/);
});

test('the Activity section has a name for every setting there is', async () => {
  const settings = messageSettings();
  // the times that go along with a setting never get logged, and command groups have their own area
  const elsewhere = ['enabledAt', 'recapChangedAt', 'upcomingChangedAt', 'commandsOff'];
  const keys = Object.keys(settings).filter((key) => !elsewhere.includes(key));
  state.activity = keys.map((key) => (
    { id: key, at: 1, what: '/t-o auto-posts', changes: [change(['settings', key, null, settings[key]])] }));
  const { all } = await openPage('/servers/home/activity');
  const shown = all('td').filter((cell) => cell.getAttribute('data-label') === 'What changed').map((cell) => cell.textContent);
  assert.equal(shown.length, keys.length);
  assert.ok(shown.includes('Website-only controls: Off'));
  // a name nobody wrote comes out as the key itself
  assert.deepEqual(shown.filter((line) => keys.includes(line.split(':')[0])), []);
});

test('a log that breaks never stops a save', (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  state.socials = null;
  save();
  assert.equal(logged.mock.calls[0].arguments[0], 'couldn\'t log a settings change:');
});
