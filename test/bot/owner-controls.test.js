// what the bot's owner can do about a server or a broken feature, and what they see of what's used and picked
import { openPage } from '../helpers/master-page.js';
import {
  BOT_CHANNEL, KEY, MEMBER, adminSees, asOwner, fakeServer, logIn, owner, ownerSees, signInToBuffalo,
} from '../helpers/website.js';
import { fakeInteraction, replies } from '../helpers/interaction.js';
import { postCounts } from '../helpers/post-counts.js';
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { handleMention } from '../../src/ai/mentions.js';
import { handleCommand } from '../../src/commands/index.js';
import { botAction, serverAction } from '../../src/master/actions.js';
import { adminSnapshot } from '../../src/master/snapshot.js';
import { countPost, countRun } from '../../src/master/usage.js';
import { activePause, messageEnabled } from '../../src/message-settings.js';
import { forGuild, inGuildContext, state } from '../../src/store.js';
import { eachServer, setBotClient } from '../../src/tracker/channels.js';
import { postDmReminders } from '../../src/tracker/index.js';

const HOUR = 3600;
const now = () => Math.floor(Date.now() / 1000);
let client;
let server;
let erie;

// two servers, with the bot open to any
beforeEach((t) => {
  process.env.MULTI_GUILD = 'true';
  ({ client, server } = signInToBuffalo());
  erie = fakeServer({ id: 'erie', name: 'Erie Smash' });
  erie.leave = t.mock.fn(async () => {});
  client.guilds.cache.set('erie', erie);
  setBotClient(client);
  forGuild('home').channelId = BOT_CHANNEL;
  forGuild('erie').channelId = 'erie-posts';
});

const does = (action, params) => asOwner('home', action, { confirmed: true, ...params });
async function run(command, guildId = 'erie') {
  const interaction = fakeInteraction(command, { guildId, guild: client.guilds.cache.get(guildId), channelId: 'erie-posts', channel: { id: 'erie-posts', isThread: () => false }, client });
  await inGuildContext(guildId, () => handleCommand(interaction));
  return replies(interaction)[0].content;
}

test('a server that\'s switched off gets no commands, posts or checks, and nothing changes there', async () => {
  assert.match((await does('server-off', { id: 'erie', reason: ' Spam ' })).said, /^Switched the bot off in Erie Smash/);
  assert.deepEqual({ ...state.serversOff.erie, at: 0 }, { at: 0, by: 'Sammy', name: 'Erie Smash', reason: 'Spam' });
  assert.equal(erie.leave.mock.callCount(), 0);
  assert.match(await run('help'), /owner switched it off in this server/);
  inGuildContext('erie', () => {
    assert.equal(messageEnabled('sets'), false);
    assert.equal(activePause().off, true);
  });
  const checked = [];
  await eachServer((guild) => checked.push(guild.id));
  assert.deepEqual(checked, ['home'], 'the other server carries on');
  // not even the owner changes something there by accident, and its own managers can't resume it
  assert.match((await asOwner('erie', 'help-replies', { value: 'private' })).error, /owner switched it off in this server/);
  assert.equal((await ownerSees('erie')).serverOff, true);
  assert.equal((await ownerSees()).serverOff, false);
  // but its data is still theirs to delete, and that doesn't switch the bot back on
  forGuild('erie').players = { 1: { tag: 'Crew' } };
  assert.equal((await asOwner('erie', 'delete-server', { confirmed: true })).error, undefined);
  assert.deepEqual([Object.keys(forGuild('erie').players), Object.keys(state.serversOff)], [[], ['erie']]);
});

test('switching a server back on skips what came due meanwhile, and leaves a pause of its own alone', async () => {
  forGuild('erie').tournaments = { 1: { startAt: now() - 90 * HOUR, endAt: now() - 80 * HOUR }, 2: { startAt: now() + HOUR, endAt: now() + 9 * HOUR } };
  await does('server-off', { id: 'erie' });
  assert.match((await does('server-on', { id: 'erie' })).said, /What came due meanwhile stays skipped/);
  assert.deepEqual(state.serversOff, {});
  const { messages, tournaments } = state.guilds.erie;
  assert.deepEqual([tournaments[1].resultsPosted, tournaments[2].resultsPosted], [true, undefined]);
  assert.ok(messages.pause.until <= now());
  inGuildContext('erie', () => {
    assert.equal(activePause(), null);
    assert.equal(messageEnabled('sets', now() - HOUR), false, 'due while it was off');
    assert.equal(messageEnabled('sets', now() + 1), true);
  });
  assert.match((await does('server-on', { id: 'erie' })).error, /isn't switched off anymore/);

  messages.pause = { what: 'posts', until: null };
  await does('server-off', { id: 'erie' });
  // the pause that's saved is what counts, not the owner's switch
  await does('server-on', { id: 'erie' });
  assert.deepEqual(state.guilds.erie.messages.pause, { what: 'posts', until: null });

  // one whose saved data ran out while it was off
  await does('server-off', { id: 'erie' });
  delete state.guilds.erie;
  assert.match((await does('server-on', { id: 'erie' })).said, /Erie Smash/);
});

test('the owner takes the bot out of a server, with or without what\'s saved', async () => {
  assert.match((await does('leave-server', { id: 'erie' })).said, /left Erie Smash/);
  assert.equal(erie.leave.mock.callCount(), 1);
  assert.ok(state.guilds.erie, 'what it saved stays');
  await does('server-off', { id: 'erie' });
  assert.match((await does('erase-server', { id: 'erie' })).said, /everything saved for it is deleted/);
  assert.equal(erie.leave.mock.callCount(), 2);
  assert.deepEqual([state.guilds.erie, state.serversOff.erie], [undefined, undefined]);
  assert.ok(state.guilds.home, 'only the one it was about');
  // one the bot is already out of only has its data to delete
  forGuild('gone').left = { at: 1, name: 'Old Server' };
  assert.match((await does('leave-server', { id: 'gone' })).error, /isn't in the list/);
  assert.match((await does('erase-server', { id: 'gone' })).said, /Old Server/);
  assert.equal(state.guilds.gone, undefined);
  for (const action of ['server-off', 'leave-server', 'erase-server']) {
    assert.match((await does(action, { id: '__proto__' })).error, /isn't in the list/);
  }
  assert.ok(state.audit.some(({ what, about }) => what === 'Took the bot out of a server and deleted its data' && about === 'Old Server'));
});

test('nothing is deleted when discord won\'t let the bot leave', async () => {
  erie.leave = async () => { throw new Error('down'); };
  await assert.rejects(does('erase-server', { id: 'erie' }), /down/);
  assert.ok(state.guilds.erie);
});

test('only the owner can use these, they ask first, and deleting needs a recent login', async () => {
  const admin = { ...owner, id: MEMBER, owner: false, admin: true };
  const all = { 'server-off': { id: 'erie' }, 'server-on': { id: 'erie' }, 'leave-server': { id: 'erie' }, 'erase-server': { id: 'erie' }, 'feature-off': { kind: 'posts', name: 'sets' }, 'feature-on': { kind: 'posts', name: 'sets' } };
  for (const [action, params] of Object.entries(all)) {
    for (const viewer of [admin, { ...admin, admin: false }]) {
      assert.ok((await botAction(viewer, action, { ...params, confirmed: true })).error, `${action} as someone else`);
    }
    // it isn't a server's own action either, where a manager's level would count
    assert.ok((await serverAction(admin, 'erie', action, { ...params, confirmed: true })).error);
  }
  for (const action of ['server-off', 'leave-server', 'erase-server', 'feature-off']) {
    assert.ok((await botAction(owner, action, all[action])).error, `${action} without a yes`);
  }
  assert.ok((await botAction({ ...owner, recent: false }, 'erase-server', { id: 'erie', confirmed: true })).error);
  assert.equal(erie.leave.mock.callCount(), 0);
  assert.deepEqual([state.serversOff, state.offEverywhere], [{}, { commands: [], posts: [] }]);
  assert.ok(state.guilds.erie);
  // and an admin is never told why one is off, or what every server picks
  await does('server-off', { id: 'erie', reason: 'Private note' });
  const seen = await adminSnapshot(admin);
  assert.doesNotMatch(JSON.stringify(seen), /Private note/);
  assert.equal(seen.popular, undefined);
});

test('a command group switched off everywhere stops in every server, and only staff can still try it', async (t) => {
  assert.match((await does('feature-off', { kind: 'commands', name: 'status' })).said, /in every server/);
  await does('feature-off', { kind: 'commands', name: 'status' });
  assert.deepEqual(state.offEverywhere.commands, ['status']);
  assert.match(await run('sama-status'), /switched off everywhere/);
  const posted = { name: 'sama-status', values: {}, discord: true };
  assert.match((await asOwner('home', 'command', posted)).error, /switched off everywhere/, 'nobody posts it in Discord');
  assert.ok((await asOwner('home', 'command', { ...posted, discord: false })).messages);
  const manager = { ...owner, id: MEMBER, owner: false };
  server.members.cache.get(MEMBER).permissions = { has: () => true };
  assert.match((await serverAction(manager, 'home', 'command', { ...posted, discord: false })).error, /switched off everywhere/);
  assert.match((await does('feature-on', { kind: 'commands', name: 'status' })).said, /works again/);
  assert.match((await does('feature-on', { kind: 'commands', name: 'status' })).error, /isn't switched off anymore/);
  for (const [kind, name] of [['commands', 'constructor'], ['__proto__', 'toString'], ['posts', 'status']]) {
    assert.match((await does('feature-off', { kind, name })).error, /doesn't have that feature/);
  }
  // mentions and DMs have no command to refuse
  await does('feature-off', { kind: 'commands', name: 'ask' });
  const message = { guildId: 'home', author: { id: 'someone' }, mentions: { has: () => true }, content: '<@1> hi', channelId: BOT_CHANNEL };
  assert.equal(await inGuildContext('home', () => handleMention(message, client)), false);
  await does('feature-off', { kind: 'commands', name: 'pings' });
  forGuild('home').startDmPings = [MEMBER];
  const asked = t.mock.fn();
  await inGuildContext('home', () => postDmReminders({ client: { users: { fetch: asked } }, guild: server }));
  assert.equal(asked.mock.callCount(), 0);
});

test('a post switched off everywhere stays on in each server\'s own settings', async () => {
  await does('feature-off', { kind: 'posts', name: 'sets' });
  inGuildContext('home', () => {
    assert.equal(messageEnabled('sets'), false);
    assert.equal(messageEnabled('streams'), true);
  });
  assert.equal(state.guilds.home.messages?.sets, undefined);
  assert.match((await asOwner('home', 'force', { type: 'sets' })).error, /switched off everywhere/);
  const page = await openPage('/servers/home/features');
  assert.match(page.view(), /Off in every server for now/);
});

test('the owner sees what every server has on, picks and uses, and what nobody does', async () => {
  forGuild('erie').messages = { commandsOff: ['stats'], statReplies: 'private', sets: false };
  const used = (guildId, name, failed = false) => countRun({ client, guildId, userId: 'someone', name, ms: 5, failed });
  for (const name of ['stats', 'stats', 'stats button', '@mention', 'h2h']) used('home', name);
  used('erie', 'stats', true);
  inGuildContext('home', () => { countPost('sets'); countPost('sets'); });
  inGuildContext('erie', () => countPost('sets'));
  const { popular } = await adminSees();
  assert.equal(popular.servers, 2);
  assert.deepEqual(popular.commands[0], { name: 'stats', runs: 3, failed: 1, servers: 2 });
  assert.ok(popular.unused.includes('help') && !popular.unused.includes('stats'));
  const [top] = popular.groups;
  assert.deepEqual([top.name, top.on, top.used], ['stats', 1, 5], 'a report\'s buttons count with it');
  assert.equal(popular.groups.find(({ name }) => name === 'ask').used, 1);
  assert.deepEqual([popular.posts[0].name, popular.posts[0].on, popular.posts[0].used], ['sets', 1, 3]);
  const picked = popular.picks.find(({ key }) => key === 'statReplies').values;
  assert.deepEqual(picked.map(([, count]) => count), [1, 1]);
  assert.doesNotMatch(JSON.stringify(popular), /someone|Erie|Buffalo Smash/, 'totals only');
  assert.deepEqual(postCounts(state.guilds.erie.usage), { sets: 1 });

  const page = await openPage('/admin/features');
  assert.match(page.view(), /1 of 2/);
  assert.match(page.view(), /Always private/);
  await page.visit('/admin/usage');
  assert.match(page.view(), /Commands a day\. The most was 6, on /);
  assert.match(page.view(), /<title>[^<]*: 6 commands<\/title>/);
  assert.match(page.view(), /Not used once[\s\S]*<code>\/help<\/code>/);
  await page.visit('/servers/home/usage');
  assert.match(page.view(), /Automatic post[\s\S]*Set results[\s\S]*2/);

  // before anyone uses it, and with no server at all
  client.guilds.cache.clear();
  state.guilds = {};
  await page.visit('/admin/features');
  assert.doesNotMatch(page.view(), /How many servers have each/);
  await page.visit('/admin/usage');
  assert.match(page.view(), /Nothing run yet/);
  assert.doesNotMatch(page.view(), /Commands a day\./);
});

test('a single-server bot has the same numbers and no server to take it out of', async () => {
  delete process.env.MULTI_GUILD;
  state.guilds = {};
  countPost('calls');
  const { popular } = await adminSees();
  assert.deepEqual([popular.servers >= 1, popular.posts[0].name, popular.posts[0].used], [true, 'calls', 1]);
  assert.match((await does('server-off', { id: 'home' })).error, /isn't in the list/);
  const page = await openPage('/admin/servers');
  assert.equal(page.all('[data-act="server-off"]').length, 0);
});

test('posts only count for a bot with a website', (t) => {
  t.after(() => Object.assign(process.env, { MASTER_KEY: KEY, DISCORD_CLIENT_SECRET: 'client-secret' }));
  delete process.env.MASTER_KEY;
  delete process.env.DISCORD_CLIENT_SECRET;
  inGuildContext('home', () => countPost('sets'));
  assert.deepEqual(postCounts(state.guilds.home.usage), {});
});

test('the owner\'s pages switch a server and a feature off and back on', async () => {
  const page = await openPage('/admin/servers');
  page.labelled('Switch off: Erie Smash').click();
  await page.settle();
  page.find('[data-field="reason"]').value = 'Testing';
  await page.click('[data-confirmed="yes"]');
  assert.match(page.view(), /Switched off by Sammy on [^<]*: Testing/);
  await page.visit('/servers/erie');
  assert.match(page.$('notices').innerHTML, /switched it off in this server[\s\S]*href="\/admin\/servers">Switch it back on/);
  assert.match(page.view(), /switched it off here/);
  await page.visit('/admin/servers');
  await page.press('Switch back on: Erie Smash');
  assert.deepEqual(state.serversOff, {});

  await page.visit('/admin/features');
  page.labelled('Switch off: Set results').click();
  await page.settle();
  await page.click('[data-confirmed="yes"]');
  assert.deepEqual(state.offEverywhere.posts, ['sets']);
  assert.match(page.view(), /Off in every server/);
  await page.press('Switch back on: Set results');
  assert.deepEqual(state.offEverywhere.posts, []);

  // a bot admin gets neither the controls nor the numbers
  const cookie = logIn(MEMBER, { name: 'Crew' });
  state.users[MEMBER].admin = true;
  await does('server-off', { id: 'erie', reason: 'Private note' });
  const asAdmin = await openPage('/admin/servers', { cookie });
  assert.match(asAdmin.view(), /Switched off by Sammy/);
  assert.doesNotMatch(asAdmin.view(), /Private note|data-act="(server|leave|erase)-/);
  assert.doesNotMatch(asAdmin.$('nav').innerHTML, /admin\/features/);
});
