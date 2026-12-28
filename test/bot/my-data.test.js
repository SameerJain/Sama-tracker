// what someone can download and delete of what the bot saved about them, and that it doesn't come back by itself
import { MEMBER, OWNER, asOwner, crew, logIn, owner, request, roster, signInToBuffalo, trackedCrew } from '../helpers/website.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { beforeEach } from 'node:test';
import { stateDir } from '../helpers/bot.js';
import { fakeInteraction } from '../helpers/interaction.js';
import { mockApi } from '../helpers/startgg.js';
import { forgetParticipants, isOptedOut, rememberAccounts } from '../../src/accounts.js';
import { handleCommand } from '../../src/commands/index.js';
import { asActor } from '../../src/master/activity.js';
import { accountAction, accountSnapshot } from '../../src/master/account.js';
import { deleteMyData, myData } from '../../src/master/my-data.js';
import { forgetOldHistories } from '../../src/master/server-data.js';
import { personCode } from '../../src/master/usage.js';
import { rememberUser } from '../../src/master/users.js';
import { forGuild, save, serverKeys, state } from '../../src/store.js';
import * as tracker from '../../src/tracker/index.js';
import { updateProfiles } from '../../src/tracker/profiles.js';
import { DAY, secondsNow } from '../../src/time.js';

// someone else in all the same places, whose data nobody but them should get or lose
const OTHER = '300000000000000009';
const other = { userId: 2, playerId: 20, tag: 'Other', slug: 'user/other', discordId: OTHER };

// the server keys with nobody in them. a new one has to go here, or in src/master/my-data.js when it has a discord id in it
const NOBODY = [
  'billsPosted', 'billsSent', 'buttons', 'called', 'channelId', 'channels', 'deployNotice', 'discordEvents', 'dqs', 'left', 'matchmaking',
  'matchmakingChannels', 'messages', 'nextPosted', 'perks', 'posted', 'regRole', 'resultPosts', 'sabresPosted', 'sabresSent', 'savedList',
  'savedWeekly', 'slippiSkipped', 'slippiWrapped', 'socials', 'streamed', 'threads', 'weeklyRecap', 'weeklyResults', 'weeklyUpcoming',
];

// puts both of them everywhere a server saves a person
function fill(server) {
  const both = [MEMBER, OTHER];
  const each = (entry) => both.map((id) => entry(id));
  const byPerson = (value) => Object.fromEntries(both.map((id) => [id, value(id)]));
  const tos = (id) => ({ area: 'tos', key: id, from: null, to: true });
  Object.assign(server, structuredClone({
    players: { 1: trackedCrew, 2: other },
    links: { [MEMBER]: trackedCrew, [OTHER]: other },
    accounts: { [MEMBER]: 1, [OTHER]: 2 },
    slippi: { a: { uid: 'a', code: 'CREW#1', discordId: MEMBER }, b: { uid: 'b', code: 'CREW#2', userId: 1, discordId: MEMBER }, c: { uid: 'c', code: 'OTHR#1', discordId: OTHER }, d: { uid: 'd', code: 'BOTH#1', userId: 1, discordId: OTHER } },
    toRole: { id: 'role', members: both },
    recentPicks: byPerson(() => ['2', '3']),
    askHistory: each((by) => ({ at: 1, by, name: by, kind: 'ask-me', question: 'q', answer: 'a' })),
    feedback: each((by) => ({ id: `f-${by}`, at: 1, by, name: by, type: 'bug', message: 'm', status: 'open' })),
    regWarned: [{ tournamentId: 7, discordId: MEMBER, by: OTHER, at: 1 }, { tournamentId: 8, discordId: OTHER, by: MEMBER, at: 2 }, { tournamentId: 9, discordId: OTHER, by: OTHER, at: 3 }],
    activity: [
      { id: '1', at: 1, by: MEMBER, name: 'Crew', what: '/t-o role add', changes: [tos(OTHER), { area: 'settings', key: 'sets', from: true, to: false }] },
      { id: '2', at: 2, by: OTHER, name: 'Other', what: '/t-o role add', changes: [tos(MEMBER)] },
    ],
    tournaments: {
      7: { id: 7, name: 'Local', tracked: { by: MEMBER, at: 1 }, crew: { 1: { userId: 1, slug: 'user/crew', tag: 'Crew' }, 2: { userId: 2, slug: 'user/other', tag: 'Other' } } },
      8: { id: 8, name: 'Not tracked' },
    },
    callPosts: [{ setId: '1', calledAt: 1, discordIds: both, text: 'You\'re up' }],
    nextPosts: [{ setId: '2', at: 1, discordIds: both, text: 'Next' }],
    streamPinged: [{ setId: '3', discordIds: both }],
    matchmakingExpiry: { [`${MEMBER}:ult`]: 100, [`${OTHER}:ult`]: 200 },
    usage: { '2026-12-20': { commands: {}, within: {}, people: both.map(personCode) } },
    ...Object.fromEntries(['regPings', 'streamPings', 'callPings', 'regDmPings', 'startDmPings', 'nextPings'].map((list) => [list, both])),
  }));
}

function fillEverything(t) {
  t.after(() => { delete process.env.MULTI_GUILD; });
  process.env.MULTI_GUILD = 'true';
  for (const server of [state, forGuild('home'), forGuild('away')]) fill(server);
  state.dmsSent = [`${MEMBER}:7:reg:1`, `${OTHER}:7:reg:1`];
  state.audit = [{ at: 1, by: MEMBER, name: 'Crew', what: 'Logged in' }, { at: 1, by: OWNER, name: 'Sammy', what: 'Logged in' }];
  for (const id of [MEMBER, OTHER]) logIn(id, { name: 'Crew' });
}

const viewer = { ...owner, id: MEMBER, name: 'Crew', owner: false, sessionId: 'crew' };
const everythingSaved = () => JSON.stringify({ ...state });
// where someone's id or code is still saved, past the lists that have to keep it
const KEEPS_IT = ['optedOut', 'audit', 'regWarned'];
function leftOf(id, saved = JSON.parse(everythingSaved())) {
  const rest = JSON.stringify(saved, (key, value) => (KEEPS_IT.includes(key) ? undefined : value));
  return [id, personCode(id)].filter((each) => rest.includes(each));
}

let server;
beforeEach(() => {
  ({ server } = signInToBuffalo());
  forgetParticipants();
});

test('a download has everything saved about someone, in every server, and nobody else\'s id', (t) => {
  fillEverything(t);
  const data = myData(MEMBER);
  assert.deepEqual(data.servers.map(({ server }) => server), ['Saved before the bot was in more than one server', 'Buffalo Smash', 'away']);
  assert.doesNotMatch(JSON.stringify(data), new RegExp(OTHER));
  for (const { server: _, ...found } of data.servers) {
    assert.deepEqual(Object.keys(found).sort(), serverKeys().filter((key) => !NOBODY.includes(key)).sort());
  }
  assert.deepEqual(Object.keys(data.bot), ['users', 'webSessions', 'dmsSent', 'audit']);

  const [, home] = data.servers;
  assert.deepEqual(home.players, [trackedCrew]);
  assert.deepEqual(home.recentPicks, ['2', '3']);
  assert.deepEqual(home.slippi.map(({ code }) => code), ['CREW#1', 'CREW#2', 'BOTH#1']);
  assert.deepEqual(home.regWarned, [{ tournamentId: 7, at: 1, sentByYou: false }, { tournamentId: 8, at: 2, sentByYou: true }]);
  assert.deepEqual(home.activity.map(({ madeByYou, changes }) => [madeByYou, changes.map(({ area }) => area)]), [[true, ['settings']], [false, ['tos']]]);
  assert.deepEqual(home.tournaments, [{ tournament: 'Local', userId: 1, slug: 'user/crew', tag: 'Crew' }]);
  assert.deepEqual(home.callPosts, [{ setId: '1', calledAt: 1, text: 'You\'re up' }]);
  assert.deepEqual(home.matchmakingExpiry, [{ game: 'ult', until: 100 }]);
  assert.deepEqual(home.usage, ['2026-12-20']);
  assert.deepEqual(myData('300000000000000404'), { discordId: '300000000000000404', bot: {}, servers: [] });
});

test('deleting takes someone out of every server, the bot and the backup, and leaves everyone else alone', (t) => {
  fillEverything(t);
  const before = myData(OTHER);
  deleteMyData(MEMBER);

  assert.deepEqual(leftOf(MEMBER), []);
  for (const file of ['state.json', 'state.json.bak']) assert.deepEqual(leftOf(MEMBER, JSON.parse(readFileSync(`${stateDir}/${file}`, 'utf8'))), [], file);
  const { bot, servers } = myData(MEMBER);
  assert.deepEqual([bot, servers.map((each) => Object.keys(each))], [{ audit: [state.audit[0]] }, Array(3).fill(['server', 'regWarned'])]);
  assert.deepEqual(state.optedOut, [MEMBER]);

  // what goes along is what they did to the deleted person, making them a TO
  for (const each of before.servers) each.activity = each.activity.filter(({ madeByYou }) => !madeByYou);
  assert.deepEqual(myData(OTHER), before);

  const { home } = state.guilds;
  const { discordId: _, ...stillTracked } = trackedCrew;
  assert.deepEqual(home.players[1], stillTracked);
  assert.deepEqual(Object.values(home.slippi).map(({ code }) => code), ['CREW#2', 'OTHR#1', 'BOTH#1'], 'a tracked player\'s code stays, and someone else\'s');
  assert.equal(home.tournaments[7].tracked.by, 'manual');
  assert.deepEqual(home.activity.map(({ by, name, changes }) => [by, name, changes.length]), [[null, 'Someone who deleted their data', 2]]);
});

test('deleting while someone else changes a setting isn\'t logged as theirs', async () => {
  state.toRole.members = [MEMBER];
  let goOn;
  const changing = asActor({ by: OTHER, name: 'Other', what: '/t-o socials add' }, async () => {
    await new Promise((resolve) => { goOn = resolve; });
    state.socials = [{ name: 'Site', url: 'https://example.com' }];
    save();
  });
  deleteMyData(MEMBER);
  goOn();
  await changing;
  assert.deepEqual(state.activity.map(({ changes }) => changes.map(({ area }) => area)), [['socials']]);
});

test('someone blocked stays blocked', () => {
  logIn(MEMBER);
  state.users[MEMBER].blocked = { at: 1, by: 'Sammy', reason: null };
  deleteMyData(MEMBER);
  assert.deepEqual(rememberUser({ id: MEMBER, name: 'Crew', avatar: null, twoFactor: true }), { problem: 'blocked' });
  assert.deepEqual(state.optedOut, [MEMBER]);
});

test('their page counts what\'s saved, and hands over a copy of it', async () => {
  fill(state);
  const cookie = logIn(MEMBER);
  const { data, stays } = (await request('/api/account', { cookie })).json();
  assert.deepEqual(data.slice(0, 5), [
    { label: 'Places your start.gg account is saved', count: 2 },
    { label: "Track lists you're on", count: 1 },
    { label: 'Your Slippi code', count: 3 },
    { label: 'Pings and DMs you turned on', count: 6 },
    { label: "TO lists you're on", count: 1 },
  ]);
  assert.match(stays.join(' '), /keeps tracking your start\.gg account.*Your Discord ID goes on a list.*stay in sam\.ai's own log/);

  const post = (action, params) => request('/api/account', { method: 'POST', cookie, body: { action, params } });
  const copy = (await post('download-data')).json();
  assert.match(copy.file, /^sama-tracker-my-data-\d{4}-\d\d-\d\d\.json$/);
  assert.deepEqual([copy.data.discordId, copy.data.servers[0].server], [MEMBER, 'Buffalo Smash']);

  assert.deepEqual((await post('delete-data')).json(), { error: 'Refresh the page and confirm this one.' });
  assert.ok(leftOf(MEMBER).length, 'nothing went yet');
  const answer = (await post('delete-data', { confirmed: true })).json();
  assert.match(answer.said, /^Your data is deleted.*Your Discord ID goes on a list/);
  assert.deepEqual(leftOf(MEMBER), []);
  assert.equal((await request('/api/account', { cookie })).status, 401);
});

test('deleting takes the reminder role off in discord too, and says where it couldn\'t', async () => {
  const REMINDERS = '200000000000000009';
  server.roles.cache.set(REMINDERS, { id: REMINDERS, name: 'Reg Reminders', mentionable: true });
  const member = await server.members.fetch(MEMBER);
  const deleteAll = async () => {
    member.roles.cache.add(REMINDERS);
    state.regPings = [MEMBER];
    const { said, kept } = await accountAction(viewer, 'delete-data', { confirmed: true });
    assert.deepEqual([state.regPings, kept], [[], /still on you/.test(said)]);
    return said;
  };
  assert.doesNotMatch(await deleteAll(), /reminder role is still on you/);
  assert.equal(member.roles.cache.has(REMINDERS), false);
  member.roles.remove = async () => { throw Object.assign(new Error('Missing Permissions'), { code: 50013 }); };
  assert.match(await deleteAll(), /reminder role is still on you in Buffalo Smash, so ask a mod there/);
  // leaving a server takes its roles off already
  server.members.fetch = async () => { throw Object.assign(new Error('Unknown Member'), { code: 10007 }); };
  assert.doesNotMatch(await deleteAll(), /reminder role is still on you/);
});

test('Undo right after someone deleted their data doesn\'t bring their discord back', async () => {
  state.players = { 1: trackedCrew };
  const pressed = async ({ messages }) => asOwner('home', 'button', { customId: messages.at(-1).buttons[0].customId });
  const removed = await pressed(await asOwner('home', 'command', { name: 'player-track remove', values: { player: '1' }, discord: false }));
  deleteMyData(MEMBER);
  await pressed(removed);
  assert.deepEqual([state.players[1].tag, state.players[1].discordId], ['Crew', undefined]);
});

test('deleting needs a login from the last 15 minutes, and the recovery key has nothing to delete', async () => {
  const params = { confirmed: true };
  assert.deepEqual(Object.keys(await accountAction({ ...viewer, recent: false }, 'delete-data', params)), ['status', 'error', 'again']);
  const recovery = { ...owner, id: null, recovery: true };
  assert.deepEqual(accountSnapshot(recovery).data, []);
  for (const action of ['download-data', 'delete-data']) assert.match((await accountAction(recovery, action, params)).error, /isn't a person/);
  assert.deepEqual(state.optedOut, []);
});

test('the bot doesn\'t save someone\'s discord again by itself', async () => {
  const guild = { members: { fetch: async ({ user }) => new Map(user.map((id) => [id, {}])) } };
  deleteMyData(MEMBER);
  mockApi(({ query }) => (query.includes('participants(') ? roster([{ gamerTag: 'Crew', user: crew }]) : { u1: crew }));

  rememberAccounts([{ discordId: MEMBER, userId: 1 }, { discordId: OTHER, userId: 2 }]);
  assert.deepEqual(state.accounts, { [OTHER]: 2 });

  const local = { id: 7, name: 'Local', userIds: [], tracked: { by: 'manual', at: 0 } };
  await tracker.refreshCrew(local, guild);
  assert.deepEqual(local.crew, {});

  // a TO can still track them, by their public start.gg
  assert.equal(tracker.newTracked(trackedCrew).discordId, undefined);
  state.players = { 1: { ...trackedCrew, tag: 'Old tag', discordId: undefined } };
  await updateProfiles();
  assert.deepEqual([state.players[1].tag, state.players[1].discordId], ['Crew', undefined]);
});

test('logging in, /profile and tracking yourself each let the bot know you again', async () => {
  mockApi(({ query }) => (query.includes('user(slug:') ? { user: crew } : { u1: crew }));
  const run = (command, player, user = MEMBER) => handleCommand(fakeInteraction(command, { values: player, user, manager: false, member: {} }));

  deleteMyData(MEMBER);
  await run('profile', { player: 'user/crew' }, OTHER);
  assert.equal(isOptedOut(MEMBER), true, 'someone else looking them up is nothing');
  await run('profile', { player: 'user/crew' });
  assert.equal(isOptedOut(MEMBER), false);
  assert.equal(state.links[MEMBER].tag, 'Crew');

  deleteMyData(MEMBER);
  await run('player-track add', { profile: 'user/crew' });
  assert.equal(isOptedOut(MEMBER), false);
  assert.equal(state.players[1].discordId, MEMBER);
  // it looks for their tournaments without waiting
  await tracker.checkTournaments();

  deleteMyData(MEMBER);
  logIn(MEMBER);
  assert.equal(isOptedOut(MEMBER), false);
});

test('questions, setup changes and resolved feedback go after 90 days, warnings after one and counts after 35, in every server', (t) => {
  t.after(() => { delete process.env.MULTI_GUILD; });
  process.env.MULTI_GUILD = 'true';
  const now = secondsNow();
  const day = (ago) => new Date((now - ago * DAY) * 1000).toISOString().slice(0, 10);
  const entries = (rest) => [{ at: now - 91 * DAY, ...rest }, { at: now - 89 * DAY, ...rest }];
  for (const server of [state, forGuild('home')]) {
    Object.assign(server, { askHistory: entries(), activity: entries(), feedback: [...entries({ status: 'resolved' }), ...entries({ status: 'open' })] });
    Object.assign(server, { regWarned: [{ at: now - DAY }, { at: now - DAY + 60 }], usage: { [day(40)]: {}, [day(30)]: {} } });
  }
  forgetOldHistories(now);
  for (const server of [state, state.guilds.home]) {
    assert.deepEqual([server.askHistory.length, server.activity.length, server.regWarned.length], [1, 1, 1]);
    assert.deepEqual(Object.keys(server.usage), [day(30)]);
    assert.deepEqual(server.feedback.map(({ status }) => status), ['resolved', 'open', 'open']);
  }
});
