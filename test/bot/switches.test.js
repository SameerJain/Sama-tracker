import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import test, { beforeEach } from 'node:test';
import { fakeInteraction } from '../helpers/interaction.js';
import '../helpers/bot.js';
import { state } from '../../src/store.js';
import { messageEnabled, MESSAGE_TYPES } from '../../src/message-settings.js';
import { posting, trackTournament } from '../../src/tracker/saved-tournament.js';

// tournament switches: the server setting is the default, a tournament's own override beats it
beforeEach(() => { state.messages = {}; state.tournaments = {}; });

test('a tournament with no override follows the server switch, live', () => {
  const tournament = { tracked: { by: 'manual', at: 0, posts: {} } };
  state.messages = {};
  assert.equal(posting(tournament, 'streams'), true);
  state.messages = { streams: false };
  assert.equal(posting(tournament, 'streams'), false);
});

test('next opponents and match calls start on server-wide', () => {
  state.messages = {};
  assert.equal(messageEnabled('next'), true);
  assert.equal(messageEnabled('calls'), true);
});

test('an untracked tournament posts nothing, and the kinds are in order', () => {
  assert.equal(posting({}, 'sets'), false);
  assert.equal(MESSAGE_TYPES.next, 'Next opponents');
  assert.deepEqual(Object.keys(MESSAGE_TYPES).slice(0, 4), ['sets', 'streams', 'calls', 'next']);
});

test('tracking a tournament saves no switches', () => {
  const tournament = trackTournament({ id: 9 }, 'manual', 50);
  assert.deepEqual(tournament.tracked, { by: 'manual', at: 50 });
});

// every existing post goes by the resolver
const { mockApi } = await import('../helpers/startgg.js');
const { crewPlayer, event } = await import('../helpers/fixtures.js');
const tracker = await import('../../src/tracker/index.js');
const startgg = await import('../../src/startgg/index.js');
startgg.setRequestGap(0);
const clock = () => Math.floor(Date.now() / 1000);
const local = { name: 'Weekly', slug: 'tournament/weekly' };
const live = (now, posts = {}) => ({
  7: {
    id: 7, name: 'Weekly', slug: 'tournament/weekly', startAt: now - 3600, endAt: now + 3600, entries: [], userIds: [],
    events: [{ id: 70, name: 'Singles', slug: 'tournament/weekly/event/singles', state: 'ACTIVE' }],
    tracked: { by: 'manual', at: now - 3600, posts }, lastCheck: now - 120,
  },
});
const setIn = (id, state, now) => ({
  id, state, completedAt: state === 3 ? now - 5 : null, updatedAt: now - 3600, winnerId: state === 3 ? 10 : null, fullRoundText: 'Winners round 1',
  stream: state === 3 ? null : { streamName: 'example', streamSource: 'TWITCH' },
  event: { ...event, tournament: local },
  slots: [10, 99].map((entrant, i) => ({
    entrant: { id: entrant, name: i ? 'Opponent' : 'Active', initialSeedNum: i + 1, participants: [{ player: { id: entrant } }] },
    standing: { stats: { score: { value: state === 3 ? (i ? 1 : 2) : null } } },
  })),
});
const collect = () => {
  const sent = [];
  return { sent, channel: { send: async (payload) => sent.push(payload) } };
};

test('disabled stream alerts make no requests, then pick up a set already on stream when enabled', async () => {
  const now = clock();
  state.messages = { streams: false };
  state.players = { 1: crewPlayer };
  let requests = 0;
  state.streamed = [];
  state.tournaments = live(now);
  mockApi(({ query }) => {
    requests++;
    return query.includes('streamQueue')
      ? { tournament: { streamQueue: [{ stream: { streamName: 'example', streamSource: 'TWITCH' }, sets: [setIn('s1', 2, now)] }] } }
      : { p10: { sets: { nodes: [] } } };
  });
  const { sent, channel } = collect();
  await tracker.postStreamAlerts(channel, 0);
  assert.equal(requests, 0);
  state.messages = { streams: true, enabledAt: { streams: now } };
  await tracker.postStreamAlerts(channel, 0);
  assert.equal(sent.length, 1);
  assert.match(sent[0].embeds[0].data.title, /Stream alert/);
});

test('a tracked tournament posts every called set by default', async () => {
  const now = clock();
  state.messages = {};
  state.players = {};
  state.callPings = [];
  state.called = [];
  state.callPosts = [];
  state.tournaments = live(now);
  mockApi(({ query }) => {
    if (query.includes('event(id:')) return { e70: { sets: { pageInfo: { totalPages: 1 }, nodes: [{ ...setIn('c1', 6, now), updatedAt: now - 60 }] } } };
    throw new Error(`no fake for ${query.slice(0, 60)}`);
  });
  const { sent, channel } = collect();
  await tracker.postMatchCalls(channel);
  assert.equal(sent.length, 1);
  assert.match(sent[0].embeds[0].data.title, /Match call/);
});

// the TO commands
const { handleAutocomplete } = await import('../../src/commands/autocomplete.js');
const { handleButton } = await import('../../src/commands/buttons.js');
const { handleCommand } = await import('../../src/commands/index.js');
const { cleanState } = await import('../../src/store.js');
const said = (calls) => calls.findLast(([kind]) => kind !== 'defer')[1].content;
const to = 'to-discord';
// site is how much they can do on the website, when they run it there
async function run(commandName, user, { group, subcommand, values, manage = true, site, guild = { id: 'guild' } } = {}) {
  const interaction = fakeInteraction([commandName, group, subcommand].filter(Boolean).join(' '), {
    values, user, manager: manage, site, master: site === 'owner', guild, member: { id: user, roles: { cache: new Map() } },
    client: { user: { displayAvatarURL: () => 'https://cdn.example/avatar.png' } },
  });
  await handleCommand(interaction);
  return interaction.calls;
}
const now = clock();
const trackedLocal = () => {
  state.toRole = { id: null, members: [] };
  state.tournaments = {
    7: { id: 7, name: 'Local', slug: 'tournament/local', startAt: now + 3600, endAt: now + 7200, entries: [], userIds: [], tracked: { by: 'manual', at: now - 60, posts: {} }, reminder: {} },
  };
};

test('Tournament starting has its own switch, who it lists and its limit in /t-o auto-posts', async () => {
  trackedLocal();
  state.messages = {};
  const shown = async (values) => (await run('t-o', to, { subcommand: 'auto-posts', values })).filter(([kind]) => kind !== 'defer').map(([, result]) => result.content).join('\n');
  // server members who entered, and 32 people, until a TO changes them
  assert.match(await shown({}), /\*\*Tournament starting lists:\*\* Server members who entered, skipped past 32 people/);
  assert.match(await shown({ starting_list: 'everyone', starting_max: 16 }), /\*\*Tournament starting lists:\*\* Everyone entered, skipped past 16 people/);
  assert.equal(state.messages.startingList, 'everyone');
  assert.equal(state.messages.startingMax, 16);
  assert.match(await shown({ starting_max: 2 }), /can list 3 to 100 people/);
  assert.match(await shown({ starting_list: 'nobody' }), /Pick everyone entered, server members who entered or tracked players only/);
  assert.equal(state.messages.startingMax, 16);
  await shown({ starting: false });
  assert.equal(state.messages.starting, false);
  // someone who isn't a TO can look but not change it
  const denied = said(await run('t-o', 'someone', { subcommand: 'auto-posts', values: { starting_list: 'tracked' }, manage: false }));
  assert.match(denied, /Only TOs can change server settings/);
  assert.equal(state.messages.startingList, 'everyone');
});

test('the roll call switch saved under its old name moves to Tournament starting', () => {
  const saved = cleanState({ messages: { rollcall: false, enabledAt: { rollcall: 500, sets: 9 } }, guilds: { other: { messages: { rollcall: true } } } });
  assert.deepEqual(saved.messages, { starting: false, enabledAt: { starting: 500, sets: 9 } });
  assert.deepEqual(saved.guilds.other.messages, { starting: true });
  // results is placements now, so it can't be mistaken for set results
  const placements = cleanState({ messages: { results: false, enabledAt: { results: 700 } }, guilds: { other: { messages: { results: true } } } });
  assert.deepEqual(placements.messages, { placements: false, enabledAt: { placements: 700 } });
  assert.deepEqual(placements.guilds.other.messages, { placements: true });
});

test('/t-o feature-select turns a group of commands off and on, and anyone can look', async () => {
  trackedLocal();
  state.messages = {};
  const list = said(await run('t-o', 'someone', { subcommand: 'feature-select', manage: false }));
  assert.match(list, /\*\*Fun commands:\*\* on · `\/64` `\/melee` `\/brawl` `\/sm4sh` `\/ult` `\/pplus`\n\*\*Profile picture:\*\* on · `\/view_pfp`/);
  assert.match(list, /\*\*Stat lookups:\*\* on · `\/my-stats` `\/stats`.* H2H with me Scout them/);
  assert.match(list, /\*\*Socials:\*\* on · `\/socials` `\/t-o socials`/);
  for (const language of ['en', 'es']) {
    state.messages = { language };
    assert.ok(said(await run('t-o', to, { subcommand: 'feature-select', values: { group: 'tournament_tracking', on: false } })).length <= 2000, language);
    assert.ok(said(await run('t-o', to, { subcommand: 'feature-select' })).length <= 2000, language);
  }
  state.messages = {};
  assert.match(said(await run('t-o', 'someone', { subcommand: 'feature-select', values: { group: 'fun', on: false }, manage: false })), /Only TOs can turn commands on or off/);
  assert.deepEqual(state.messages.commandsOff, undefined);

  assert.match(said(await run('t-o', to, { subcommand: 'feature-select', values: { group: 'fun', on: false } })), /^Turned off \*\*Fun commands\*\*\.\n\n\*\*Fun commands:\*\* off/);
  assert.match(said(await run('t-o', to, { subcommand: 'feature-select', values: { group: 'stats', on: false } })), /\*\*Stat lookups:\*\* off/);
  assert.deepEqual(state.messages.commandsOff, ['fun', 'stats']);
  // a group picked without on only shows them, and on needs a group
  assert.match(said(await run('t-o', to, { subcommand: 'feature-select', values: { group: 'fun' } })), /\*\*Fun commands:\*\* off/);
  assert.match(said(await run('t-o', to, { subcommand: 'feature-select', values: { on: true } })), /Pick a `group` to turn on or off/);

  await run('t-o', to, { subcommand: 'feature-select', values: { group: 'fun', on: true } });
  assert.deepEqual(state.messages.commandsOff, ['stats']);

  // a flip registers the server's commands again, so the picker changes right away
  const registered = [];
  const guild = { id: 'guild', commands: { set: async (list) => registered.push(list.map((command) => command.name)) } };
  let calls = await run('t-o', to, { subcommand: 'feature-select', values: { group: 'fun', on: false }, guild });
  assert.equal(registered.length, 1);
  assert.ok(!registered[0].includes('melee') && !registered[0].includes('stats') && registered[0].includes('help'));
  assert.ok(!calls.some(([kind]) => kind === 'followUp'));
  // discord turning the list down, like past its daily limit, still saves and says the picker didn't change
  guild.commands.set = async () => { throw new Error('Max number of daily application command creates has been reached (200)'); };
  calls = await run('t-o', to, { subcommand: 'feature-select', values: { group: 'fun', on: true }, guild });
  assert.deepEqual(state.messages.commandsOff, ['stats']);
  const [, note] = calls.find(([kind]) => kind === 'followUp');
  assert.equal(note.flags, MessageFlags.Ephemeral);
  assert.match(note.content, /^Saved, but Discord didn't take the new command list/);
});

test('only the website switches the setup commands, and with them off no message sends anyone to one', async (t) => {
  t.after(() => { delete process.env.MASTER_KEY; });
  process.env.MASTER_KEY = 'test-key';
  state.messages = {};
  const flip = (on, options) => run('t-o', to, { subcommand: 'feature-select', values: { group: 'setup', on }, ...options });
  assert.match(said(await flip(false)), /Someone with Manage Server can switch the setup commands, on the bot's website/);
  assert.match(said(await flip(false, { site: 'to' })), /Someone with Manage Server can switch the setup commands/);
  assert.equal(state.messages.commandsOff, undefined);
  assert.match(said(await flip(false, { site: 'manager' })), /^Turned off \*\*TO setup\*\*/);

  state.messages.commandsOff.push('fun');
  assert.equal(said(await run('melee', to)), "That's turned off in this server (**Fun commands**).");
  assert.match(said(await run('t-o', to, { subcommand: 'auto-posts' })), /turned off in this server \(\*\*TO setup\*\*\)\.$/);
  // with no website they're the only way to change anything, so the switch counts for nothing
  delete process.env.MASTER_KEY;
  assert.match(said(await run('melee', to)), /A TO can turn it back on with `\/t-o feature-select`/);
  assert.doesNotMatch(said(await run('t-o', to, { subcommand: 'auto-posts' })), /turned off in this server/);
});

test('website-only controls take the TO controls out of Discord, and only while the website exists', async (t) => {
  t.after(() => { delete process.env.MASTER_KEY; });
  process.env.MASTER_KEY = 'test-key';
  state.messages = { webOnly: true };
  const { registeredCommands } = await import('../../src/commands/definitions.js');
  const names = [];
  const walk = (path, items) => items.forEach((item) => { names.push([...path, item.name].join(' ')); if (item.options) walk([...path, item.name], item.options); });
  walk([], registeredCommands());
  for (const gone of ['t-o auto-posts', 't-o tournament add', 't-o role add', 't-o saved-list settings', 'matchmaking channel']) assert.ok(!names.includes(gone), gone);
  for (const kept of ['t-o pause', 't-o tournament list', 't-o saved-list show', 'player-track add', 'help']) assert.ok(names.includes(kept), kept);
  assert.match(said(await run('t-o', to, { subcommand: 'auto-posts' })), /only changes on the bot's website/);
  assert.doesNotMatch(said(await run('t-o', to, { subcommand: 'auto-posts', site: 'to' })), /only changes on the bot's website/);
  // with no website to change them on, the mode counts for nothing
  delete process.env.MASTER_KEY;
  assert.doesNotMatch(said(await run('t-o', to, { subcommand: 'auto-posts' })), /only changes on the bot's website/);
});

test('with website-only controls on, no reply left in Discord names a command that mode hides', async (t) => {
  t.after(() => { delete process.env.MASTER_KEY; });
  const { webOnlyCommand } = await import('../../src/commands/groups.js');
  const soon = Math.floor(Date.now() / 1000) + 3600;
  // only in there because a tracked player entered it
  const untracked = { 1: { id: 1, name: 'Local', slug: 'tournament/local', startAt: soon, userIds: [1] } };
  Object.assign(state, { players: { 1: crewPlayer }, socials: [] });
  const shown = async (messages, tournaments, savedList) => {
    Object.assign(state, { messages, tournaments, savedList });
    const replies = [];
    for (const [name, options] of [
      ['t-o', { group: 'saved-list', subcommand: 'show' }], ['t-o', { group: 'tournament', subcommand: 'list' }],
      ['player-track', { subcommand: 'list' }], ['socials'], ['sama-status'], ['help'],
    ]) replies.push(JSON.stringify(await run(name, to, options)));
    return replies.join('\n');
  };
  const hidden = (text) => [...text.matchAll(/\/(t-o [a-z -]+|matchmaking [a-z]+)/g)].map(([, name]) => name.trim()).filter((name) => webOnlyCommand(name));
  const empty = { name: null, userIds: [], posts: [] };
  process.env.MASTER_KEY = 'test-key';
  const here = await shown({ webOnly: true }, untracked, empty);
  assert.deepEqual(hidden(here), []);
  assert.match(here, /Nobody on it yet\. A TO puts tracked players on it on the bot's website\./);
  assert.match(here, /No posts are narrowed to it yet\. A TO picks which ones on the bot's website\./);
  assert.match(here, /None yet\. A TO can track one on the bot's website\./);
  assert.match(here, /Nothing yet\. A TO can add a link on the bot's website\./);
  const spanish = await shown({ webOnly: true, language: 'es' }, untracked, { ...empty, posts: ['sets'] });
  assert.deepEqual(hidden(spanish), []);
  assert.match(spanish, /Todavía no hay nadie\. Un TO agrega jugadores seguidos en el sitio web del bot\./);
  // with no website to point to they name the commands again
  delete process.env.MASTER_KEY;
  const names = hidden(await shown({ webOnly: true }, untracked, empty));
  for (const name of ['t-o saved-list add', 't-o saved-list settings', 't-o standings', 't-o tournament add', 't-o socials add']) assert.ok(names.includes(name), name);
});

test('a killed bot answers commands with stopped, except the owner on the website, whose status card says so', async (t) => {
  const before = state.emergency;
  t.after(() => { state.emergency = before; });
  state.emergency = { killed: true, awaiting: null, at: null };
  assert.match(said(await run('help', to)), /stopped by its owner right now\./);
  assert.doesNotMatch(JSON.stringify(await run('help', to, { site: 'owner' })), /stopped by its owner/);
  assert.match(said(await run('help', to, { site: 'manager' })), /stopped by its owner/);
  assert.match(JSON.stringify(await run('sama-status', to, { site: 'owner' })), /Stopped:.*killed the bot from the emergency section/);
  state.emergency = { killed: false, awaiting: null, at: null };
  assert.doesNotMatch(JSON.stringify(await run('sama-status', to, { site: 'owner' })), /Stopped:/);
});

test('a command or button from a group that\'s off answers privately that it\'s off', async () => {
  trackedLocal();
  state.messages = { commandsOff: ['fun', 'pfp', 'stats'] };
  for (const name of ['melee', 'view_pfp', 'stats', 'H2H with me']) {
    const calls = await run(name, to);
    assert.equal(calls.length, 1, name);
    assert.equal(calls[0][1].flags, MessageFlags.Ephemeral, name);
    assert.match(calls[0][1].content, /That's turned off in this server \(\*\*(Fun commands|Profile picture|Stat lookups)\*\*\)\. A TO can turn it back on with `\/t-o feature-select`\./, name);
  }
  const choices = [];
  await handleAutocomplete({ commandName: 'stats', options: { getSubcommand: () => null }, respond: (result) => choices.push(result) });
  assert.deepEqual(choices, [[]]);
  // a head to head button on a match call from before stats went off
  const pressed = [];
  await handleButton({
    customId: 'private:h2h:crew:rival::::', user: { id: to }, message: { flags: { has: () => false } },
    reply: async (result) => pressed.push(result),
  });
  assert.match(pressed[0].content, /\(\*\*Stat lookups\*\*\)/);
  // setup and the groups still on keep working
  const help = await run('help', to);
  assert.doesNotMatch(JSON.stringify(help), /turned off/);
  state.messages = {};
});

test('one part of /t-o can be off while setup stays on, and it still runs on the website', async () => {
  trackedLocal();
  state.messages = { commandsOff: ['tournament_tracking', 'tracking'] };
  const list = { group: 'tournament', subcommand: 'list' };
  assert.match(said(await run('t-o', to, list)), /turned off in this server \(\*\*Tournament tracking\*\*\)/);
  assert.doesNotMatch(JSON.stringify(await run('t-o', to, { subcommand: 'auto-posts' })), /turned off/);
  assert.doesNotMatch(JSON.stringify(await run('t-o', to, { ...list, site: 'to' })), /turned off/);

  // an Are you sure from before the switch went off doesn't go ahead, but Cancel still clears it
  state.players = { 7: { userId: 7, tag: 'Samatron' } };
  const press = async (choice) => {
    const calls = [];
    await handleButton({
      customId: `${choice}:untrack:7:${to}`, user: { id: to },
      reply: async (result) => calls.push(['reply', result]), update: async (result) => calls.push(['update', result]),
    });
    return calls;
  };
  const [[kind, refused]] = await press('confirm');
  assert.equal(kind, 'reply');
  assert.match(refused.content, /turned off in this server \(\*\*Player tracking\*\*\)/);
  assert.ok(state.players[7]);
  assert.match((await press('cancel'))[0][1].content, /Still tracking Samatron/);
  state.messages = {};
  state.players = {};
});

test('a post has no Head to head button while stat lookups are off', async () => {
  const { h2hRow } = await import('../../src/tracker/pings.js');
  const set = { sides: [{ playerIds: [1], name: 'Samatron' }, { playerIds: [2], name: 'Rival' }] };
  state.messages = {};
  assert.equal(h2hRow(set, { playerId: 1 }).length, 1);
  state.messages = { commandsOff: ['stats'] };
  assert.deepEqual(h2hRow(set, { playerId: 1 }), []);
});

test('every tournament follows /t-o auto-posts, even one with its own setting saved from before', async () => {
  const { commands } = await import('../../src/commands/definitions.js');
  const to = commands.find((command) => command.name === 't-o');
  const describe = (name) => to.options.find((option) => option.name === 'auto-posts').options.find((option) => option.name === name).description;
  assert.equal(describe('streams'), 'A set going on stream, pinging its players who turned on stream pings');
  // each switch says what it posts, so set results and placements don't read as the same thing
  assert.equal(describe('sets'), 'Every finished set at a tracked tournament, and tracked players\' sets anywhere');
  assert.equal(describe('placements'), 'How tracked players placed at the end of a tournament');
  // no /t-o tournament posts, and /t-o tournament add has no settings of its own
  const tournament = to.options.find((option) => option.name === 'tournament');
  assert.deepEqual(tournament.options.map((option) => option.name), ['add', 'remove', 'event', 'list']);
  assert.deepEqual(tournament.options[0].options.map((option) => option.name), ['tournament', 'add_event']);
  // sets off and calls on saved for one tournament don't count anymore, even after a restart
  const saved = { tracked: { by: 'manual', at: 0, posts: { sets: false, calls: true }, schedule: [48] } };
  state.messages = { calls: false };
  assert.equal(posting(saved, 'sets'), true);
  assert.equal(posting(saved, 'calls'), false);
});

test('auto-track picks up tournaments by name or by how many tracked players registered, never a 128+ one or one a TO stopped', async () => {
  const { autoTrack } = tracker;
  state.toRole = { id: null, members: [] };
  state.players = { 1: { userId: 1, tag: 'Crew' }, 2: { userId: 2, tag: 'Rival' } };
  const upcoming = (id, more = {}) => ({ id, name: `Weekly ${id}`, slug: `tournament/weekly-${id}`, startAt: now + 3600, endAt: now + 7200, entries: [], userIds: [], events: [], ...more });
  state.tournaments = { 1: upcoming(1, { name: 'JRock 4' }), 2: upcoming(2, { entries: [{ userId: 1 }, { userId: 2 }] }), 3: upcoming(3, { userIds: [1] }) };

  // off until a TO sets it
  assert.equal(autoTrack(state.tournaments[1]), false);
  const shown = async (values) => (await run('t-o', to, { subcommand: 'auto-posts', values })).filter(([kind]) => kind !== 'defer').map(([, result]) => result.content).join('\n');
  assert.match(await shown({}), /\*\*Auto-track:\*\* off/);

  // setting it tracks what's already there right away, and says so
  const set = await shown({ auto_track: ' jrock , Monday Night, jrock', auto_track_players: 2 });
  assert.deepEqual(state.messages.autoTrackNames, ['jrock', 'Monday Night']);
  assert.equal(state.messages.autoTrackPlayers, 2);
  assert.match(set, /\*\*Auto-track:\*\* names with jrock, Monday Night · 2\+ tracked players registered/);
  assert.match(set, /Tracking now: JRock 4 and Weekly 2\./);
  assert.deepEqual(state.tournaments[1].tracked.because, { name: 'jrock' });
  assert.deepEqual(state.tournaments[2].tracked.because, { players: 2 });
  assert.equal(state.tournaments[2].tracked.by, 'auto');
  assert.equal(state.tournaments[3].tracked, undefined, 'one tracked player is short of 2');

  // the list says why each one is tracked
  const list = JSON.stringify(await run('t-o', to, { group: 'tournament', subcommand: 'list' }));
  assert.match(list, /tracked on its own, its name has jrock.*tracked on its own, 2 tracked players registered/);
  // and the one with too few tracked players is under Not tracked, where only their sets post
  assert.match(list, /\*\*Not tracked\*\*.*Weekly 3/);

  // a major or regional never, one a TO stopped tracking stays stopped, and one that's over is left alone
  assert.equal(autoTrack(upcoming(4, { name: 'JRock Major', events: [{ numEntrants: 128 }] })), false);
  assert.equal(autoTrack(upcoming(5, { name: 'JRock 5', autoSkip: true })), false);
  assert.equal(autoTrack(upcoming(6, { name: 'JRock 6', endAt: now - 60 })), false);
  assert.equal(autoTrack(upcoming(7, { name: 'JRock 7', events: [{ numEntrants: 127 }, {}] })), true);

  // too many names, a name too long, or too many players get turned down without saving
  assert.match(await shown({ auto_track: Array.from({ length: 11 }, (_, i) => `n${i}`).join(',') }), /Auto-track takes up to 10 names of up to 40 characters/);
  assert.match(await shown({ auto_track: 'x'.repeat(41) }), /Auto-track takes up to 10 names/);
  assert.match(await shown({ auto_track_players: 21 }), /Auto-track by players is 0 to 20 tracked players/);
  assert.deepEqual(state.messages.autoTrackNames, ['jrock', 'Monday Night']);
  // none clears the names, 0 turns off the players rule
  assert.match(await shown({ auto_track: 'none', auto_track_players: 0 }), /\*\*Auto-track:\*\* off/);
  assert.deepEqual(state.messages.autoTrackNames, []);
  state.players = {};
});
