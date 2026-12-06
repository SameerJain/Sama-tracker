import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MessageFlags } from 'discord.js';

const directory = mkdtempSync(join(tmpdir(), 'sama-registration-'));
process.env.STATE_DIR = directory;
// the fun posts would call Claude on import
delete process.env.ANTHROPIC_API_KEY;
const { state } = await import('../src/store.js');
const { handleAutocomplete, handleCommand } = await import('../src/commands/index.js');
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);
const { queueLength } = startgg;
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });

const now = Math.floor(Date.now() / 1000);
const tournament = (closesAt = now + 3600) => ({
  id: 5, name: 'Local', slug: 'tournament/local', startAt: now + 86400, endAt: now + 90000,
  registrationClosesAt: closesAt, isRegistrationOpen: true, images: [], events: [],
});
const participants = [
  { gamerTag: 'Here', player: { id: 10, gamerTag: 'Here' }, user: { id: 1, slug: 'user/here', images: [], authorizations: [{ externalId: 'in-server' }] } },
  { gamerTag: 'Elsewhere', player: { id: 20, gamerTag: 'Elsewhere' }, user: { id: 2, slug: 'user/elsewhere', images: [], authorizations: [{ externalId: 'not-in-server' }] } },
  { gamerTag: 'No Discord', player: { id: 30, gamerTag: 'No Discord' }, user: { id: 3, slug: 'user/no-discord', images: [], authorizations: [] } },
  { gamerTag: 'Added by the TO', player: null, user: null },
];

// hidden is a TO hiding who's registered: no participants and no count
let lastFetch = 0;
function mockStartgg(closesAt, { hidden = false } = {}) {
  globalThis.fetch = async (_url, options) => {
    lastFetch = Date.now();
    const { query } = JSON.parse(options.body);
    let data;
    if (query.includes('registrationClosesAt')) data = { tournament: { ...tournament(closesAt), numAttendees: hidden ? null : participants.length } };
    else if (query.includes('participants(')) {
      data = { tournament: { participants: hidden ? { pageInfo: { totalPages: 0 }, nodes: [] } : { pageInfo: { totalPages: 1 }, nodes: participants } } };
    }
    else if (query.includes('tournaments(query:')) {
      data = Object.fromEntries([...query.matchAll(/\bu(\d+): user/g)].map(([, id]) => [`u${id}`, { tournaments: { nodes: [] } }]));
    }
    // a tracked tournament nobody from the crew is in yet gets asked about with no users
    else if (query.includes('tournament(id: $id)')) {
      data = { tournament: { ...tournament(closesAt), events: [
        { id: 50, name: 'Ultimate Singles', slug: 'tournament/local/event/singles', state: 'CREATED', numEntrants: 40, u1: { id: 9, standing: null } },
        { id: 51, name: 'Melee Singles', slug: 'tournament/local/event/melee', state: 'CREATED', numEntrants: 12, u1: null },
      ] } };
    }
    return { ok: true, json: async () => ({ data }) };
  };
}

// records every reply, edit, delete, follow-up and channel message in order. manager is Manage Server, and to
// whether they have the TO role, which only counts once the server has one
function interaction(commandName, values, user, send = async () => ({}), { group = null, subcommand = null, manager = true, to = null } = {}) {
  const calls = [];
  const roles = new Map(to === null ? [] : [['to-role', { id: 'to-role', name: 'TO' }]]);
  return {
    calls,
    commandName,
    // whoever ran it. user is who an option picked
    user: { id: 'runner' },
    guild: {
      members: { fetch: async ({ user: ids }) => new Map(ids.filter(id => id === 'in-server').map(id => [id, { displayName: 'Herb' }])) },
      roles: { cache: Object.assign(roles, { find: (fn) => [...roles.values()].find(fn) }) },
    },
    member: { roles: { cache: new Set(to ? ['to-role'] : []) } },
    channel: { send: async r => { calls.push(['send', r]); return send(r); } },
    memberPermissions: { has: () => manager },
    options: {
      getSubcommandGroup: () => group, getSubcommand: () => subcommand, getString: name => values[name] ?? null, getBoolean: name => values[name] ?? null,
      getUser: () => user, getMember: () => user && { displayName: user.displayName },
    },
    reply: async r => calls.push(['reply', r]),
    deferReply: async r => calls.push(['defer', r]),
    editReply: async r => calls.push(['edit', r]),
    deleteReply: async () => calls.push(['delete']),
    followUp: async r => calls.push(['followUp', r]),
  };
}

test('participants come from every page, including ones with no account', async () => {
  const pagesAsked = [];
  globalThis.fetch = async (_url, options) => {
    const { variables } = JSON.parse(options.body);
    pagesAsked.push(variables.page);
    const nodes = variables.page === 1 ? participants.slice(0, 2) : participants.slice(2);
    return { ok: true, json: async () => ({ data: { tournament: { participants: { pageInfo: { totalPages: 2 }, nodes } } } }) };
  };
  const { getParticipants } = await import('../src/startgg.js');
  assert.deepEqual(await getParticipants(5), [
    { tag: 'Here', userId: 1, slug: 'user/here', discordId: 'in-server' },
    { tag: 'Elsewhere', userId: 2, slug: 'user/elsewhere', discordId: 'not-in-server' },
    { tag: 'No Discord', userId: 3, slug: 'user/no-discord', discordId: undefined },
    { tag: 'Added by the TO', userId: undefined, slug: undefined, discordId: undefined },
  ]);
  assert.deepEqual(pagesAsked.sort(), [1, 2]);
});

test('registered lists only server members by name, with their events, and mentions nobody', async () => {
  state.players = {};
  mockStartgg();
  const run = interaction('who-registered', { tournament: 'https://www.start.gg/tournament/local/details' });
  await handleCommand(run);
  const [, reply] = run.calls.at(-1);
  const text = reply.embeds.map(e => e.data.description).join('\n');
  assert.match(text, /^\*\*Here\*\* \(Herb\)\n- Ultimate Singles$/m);
  assert.doesNotMatch(JSON.stringify(reply), /<@/);
  assert.doesNotMatch(text, /Elsewhere|No Discord|Added by the TO/);
  assert.doesNotMatch(text, /of the \d+ registered/);
  assert.match(reply.embeds[0].data.author.name, /Registered from this server · 1/);
  // everyone with discord connected, in the server or not, for /profile
  assert.deepEqual(state.accounts, { 'in-server': 1, 'not-in-server': 2 });
});

test('registered puts a gap between people, names in bold and their events under them', async () => {
  const { registered } = await import('../src/embeds/index.js');
  const entries = [
    { userId: 1, event: 'Ultimate Singles' }, { userId: 1, event: 'Doubles *pot bonus*' },
    { userId: 2, event: 'Melee Singles' },
  ];
  const members = [{ tag: 'Zed', userId: 2, name: 'zed' }, { tag: 'Amy', userId: 1, name: 'Amelia' }, { tag: 'Spectator', userId: 3 }];
  const [card] = registered({ ...tournament(), entries }, members);
  assert.equal(card.data.description.split('\n').slice(2).join('\n'), [
    '',
    '**Amy** (Amelia)', '- Ultimate Singles', '- Doubles \\*pot bonus\\*',
    '',
    '**Spectator**',
    '',
    '**Zed**', '- Melee Singles',
  ].join('\n'));
  assert.match(registered(tournament(), [])[0].data.description, /\n\nNobody from this server yet\.$/);
});

test('registered by_event lists the event with the most people first, then anyone in no event', async () => {
  const { registered } = await import('../src/embeds/index.js');
  const entries = [
    { userId: 1, event: 'Melee *Singles*', eventSlug: 'melee', entrants: 12 },
    { userId: 1, event: 'Ultimate Singles', eventSlug: 'ult', entrants: 40 },
    { userId: 2, event: 'Ultimate Singles', eventSlug: 'ult', entrants: 40 },
    { userId: 2, event: 'Raffle', eventSlug: 'raffle' },
  ];
  const members = [{ tag: 'Zed', userId: 2 }, { tag: 'Amy', userId: 1, name: 'Amelia' }, { tag: 'Spectator', userId: 3 }];
  const [card] = registered({ ...tournament(), entries }, members, { byEvent: true });
  assert.equal(card.data.description.split('\n').slice(2).join('\n'), [
    '',
    '**Ultimate Singles** · 2 of 40 entrants', '- Amy (Amelia)', '- Zed',
    '',
    '**Melee \\*Singles\\*** · 1 of 12 entrants', '- Amy (Amelia)',
    '',
    '**Raffle** · 1', '- Zed',
    '',
    '**Not in an event**', '- Spectator',
  ].join('\n'));
  assert.equal(card.data.author.name, 'Registered from this server · 3');
});

test('registered by_event goes through the command too', async () => {
  mockStartgg();
  const run = interaction('who-registered', { tournament: 'start.gg/tournament/local', by_event: true });
  await handleCommand(run);
  const [, reply] = run.calls.at(-1);
  assert.match(reply.embeds[0].data.description, /\*\*Ultimate Singles\*\* · 1 of 40 entrants\n- Here \(Herb\)$/);
});

test('registered says when start.gg hides who is registered, instead of an empty list', async () => {
  mockStartgg(undefined, { hidden: true });
  const run = interaction('who-registered', { tournament: 'start.gg/tournament/local' });
  await handleCommand(run);
  assert.deepEqual(run.calls.map(([kind]) => kind), ['defer', 'edit']);
  assert.match(run.calls[1][1].content, /hides who's registered for Local/);
});

test('registration-warn says already registered without a mention or a ping', async () => {
  mockStartgg();
  const run = interaction('registration-warn', { tournament: 'start.gg/tournament/local' }, { id: 'in-server', displayName: 'Here' });
  await handleCommand(run);
  assert.deepEqual(run.calls.map(([kind]) => kind), ['defer', 'edit']);
  const [, { content }] = run.calls[1];
  assert.match(content, /^Already registered\./);
  assert.doesNotMatch(content, /<@/);
  assert.ok(run.calls[0][1].flags & MessageFlags.Ephemeral, 'only whoever ran it sees it');
});

test('registration-warn pings someone who is not registered in a channel message, not a follow-up', async () => {
  mockStartgg();
  state.regWarned = [];
  const run = interaction('registration-warn', { tournament: 'start.gg/tournament/local' }, { id: 'slacker', displayName: 'Slacker' });
  await handleCommand(run);
  // a follow-up would show "Original message was deleted" above it
  assert.deepEqual(run.calls.map(([kind]) => kind), ['defer', 'send', 'delete']);
  const [, warning] = run.calls[1];
  assert.equal(warning.content, '<@slacker>');
  assert.deepEqual(warning.allowedMentions, { users: ['slacker'] });
  assert.equal(warning.embeds[0].data.title, 'Local');
  assert.match(warning.embeds[0].data.description, /^\*\*NOT REGISTERED YET!!!!\*\* Registration closes <t:\d+:R>\./);
  assert.match(warning.embeds[0].data.description, /start\.gg\/tournament\/local\/register/);
  assert.doesNotMatch(warning.embeds[0].data.description, /Connect Discord/);
});

test('registration-warn rotates through a wide set of top lines', async () => {
  const { regWarning } = await import('../src/embeds/index.js');
  const realRandom = Math.random;
  try {
    // step through every random bucket so each top line shows at least once
    const seen = new Set();
    for (let i = 0; i < 100; i++) {
      Math.random = () => i / 100;
      seen.add(regWarning(tournament(), now + 3600).data.author.name);
    }
    assert.ok(seen.size >= 12, `only ${seen.size} top lines: ${[...seen].join(' | ')}`);
    assert.ok(seen.has("Registration won't wait for you"));
    assert.ok(!seen.has("Registration isn't waiting for you"), 'deleted line still in rotation');
    assert.ok(!seen.has('Last call to get registered'), 'deleted line still in rotation');
    for (const line of ["Don't be that guy", 'Bruh wya', "You don't have top player privilege to reg late", "reg now and you won't be seeded against steve", 'reg u fool']) {
      assert.ok(seen.has(line), `missing top line: ${line}`);
    }
    for (const line of seen) assert.ok(line.length <= 100, `top line too long: ${line}`);
  } finally {
    Math.random = realRandom;
  }
});

test('a reminder out after the deadline reads closed, not closes', async () => {
  const { regReminder } = await import('../src/embeds/index.js');
  const late = regReminder(tournament(now - 3600), now - 3600, true).data.description;
  assert.match(late, /## Registration closed <t:\d+:R>/);
  assert.match(late, /\*\*Closed:\*\* <t:\d+:F>/);
  assert.doesNotMatch(late, /closes|Closes/);

  const upcoming = regReminder(tournament(now + 3600), now + 3600, true).data.description;
  assert.match(upcoming, /## Registration closes <t:\d+:R>/);
  assert.match(upcoming, /\*\*Closes:\*\* <t:\d+:F>/);
  assert.doesNotMatch(upcoming, /closed|Closed/);
});

test('registration-warn sends nothing when start.gg hides who is registered', async () => {
  mockStartgg(undefined, { hidden: true });
  const run = interaction('registration-warn', { tournament: 'local' }, { id: 'in-server', displayName: 'Here' });
  await handleCommand(run);
  assert.deepEqual(run.calls.map(([kind]) => kind), ['defer', 'edit']);
  const [, { content }] = run.calls[1];
  assert.match(content, /hides who's registered for Local.*No warning sent/);
  assert.doesNotMatch(content, /<@/);
  assert.ok(run.calls[0][1].flags & MessageFlags.Ephemeral, 'only whoever ran it sees it');
});

test('a second registration-warn for the same person and tournament within 12 hours sends nothing, and tells only whoever ran it', async () => {
  mockStartgg();
  state.regWarned = [];
  const first = interaction('registration-warn', { tournament: 'local' }, { id: 'slacker', displayName: 'Slacker' });
  await handleCommand(first);
  assert.ok(first.calls.some(([kind]) => kind === 'send'));

  const again = interaction('registration-warn', { tournament: 'local' }, { id: 'slacker', displayName: 'Slacker' });
  await handleCommand(again);
  assert.ok(!again.calls.some(([kind]) => kind === 'send'), 'warned twice');
  const [, told] = again.calls.at(-1);
  assert.match(told.content, /^Slacker was already warned about Local <t:\d+:R>\. They can be warned again <t:\d+:R>\.$/);
  assert.ok(told.flags, 'the cooldown reply is ephemeral');

  // someone else, or the same person 12 hours on, still gets warned
  const other = interaction('registration-warn', { tournament: 'local' }, { id: 'other', displayName: 'Other' });
  await handleCommand(other);
  assert.ok(other.calls.some(([kind]) => kind === 'send'));
  state.regWarned = state.regWarned.map((each) => ({ ...each, at: each.at - 12 * 3600 - 1 }));
  const later = interaction('registration-warn', { tournament: 'local' }, { id: 'slacker', displayName: 'Slacker' });
  await handleCommand(later);
  assert.ok(later.calls.some(([kind]) => kind === 'send'));
});

test('someone who isn\'t a TO can send 10 warnings a day, and the 11th asks start.gg nothing', async () => {
  mockStartgg();
  const sent = (run) => run.calls.some(([kind]) => kind === 'send');
  const warn = (target, manager = false) => interaction('registration-warn', { tournament: 'local' }, { id: target, displayName: target }, undefined, { manager });
  const day = 24 * 3600;
  state.regWarned = Array.from({ length: 10 }, (_, i) => ({ tournamentId: 5, discordId: `friend-${i}`, by: 'runner', at: now - 3600 + i }));

  lastFetch = 0;
  const capped = warn('slacker');
  await handleCommand(capped);
  assert.deepEqual(capped.calls.map(([kind]) => kind), ['reply']);
  assert.equal(capped.calls[0][1].content, `You've sent 10 registration warnings in the last day, the most anyone but a TO can. You can send another <t:${now - 3600 + day}:R>.`);
  assert.ok(capped.calls[0][1].flags & MessageFlags.Ephemeral);
  assert.equal(lastFetch, 0, 'asked start.gg anyway');

  // a day after the oldest, one more goes through, and then it's full again
  state.regWarned[0].at = now - day - 1;
  const next = warn('slacker');
  await handleCommand(next);
  assert.ok(sent(next));
  assert.equal(state.regWarned.find((each) => each.discordId === 'slacker').by, 'runner');
  const full = warn('other');
  await handleCommand(full);
  assert.ok(!sent(full));

  // a TO isn't held to it
  const to = warn('other', true);
  await handleCommand(to);
  assert.ok(sent(to));
});

test('registration-warn falls back to a follow-up when it cannot post in the channel', async () => {
  mockStartgg();
  state.regWarned = [];
  const missingAccess = async () => { throw new Error('Missing Permissions'); };
  const run = interaction('registration-warn', { tournament: 'local' }, { id: 'slacker', displayName: 'Slacker' }, missingAccess);
  await handleCommand(run);
  assert.deepEqual(run.calls.map(([kind]) => kind), ['defer', 'send', 'delete', 'followUp']);
  const [, warning] = run.calls[3];
  assert.equal(warning.content, '<@slacker>');
  assert.deepEqual(warning.allowedMentions, { users: ['slacker'] });
});

test('registration-warn does not ping once registration closed, or for bots', async () => {
  mockStartgg(now - 60);
  state.regWarned = [];
  const closed = interaction('registration-warn', { tournament: 'local' }, { id: 'slacker', displayName: 'Slacker' });
  await handleCommand(closed);
  assert.deepEqual(closed.calls.map(([kind]) => kind), ['defer', 'edit']);
  assert.match(closed.calls[1][1].content, /already closed/);

  globalThis.fetch = async () => assert.fail('no start.gg lookup for a bot');
  const bot = interaction('registration-warn', { tournament: 'local' }, { id: 'bot', bot: true });
  await handleCommand(bot);
  assert.deepEqual(bot.calls.map(([kind]) => kind), ['reply']);
});

test('/t-o tournament add tracks the tournament following /t-o auto-posts, with its reminders set, tracking nobody', async () => {
  state.players = {};
  state.tournaments = {};
  // the reminder's own send is covered elsewhere, here it would post to no channel
  state.messages = { registration: false };
  mockStartgg();
  // opt-out off: registration: 'on' here was the tournament's own reg reminders, which follow /t-o auto-posts for now
  const run = interaction('t-o', { tournament: 'start.gg/tournament/local' }, undefined, undefined, { group: 'tournament', subcommand: 'add' });
  await handleCommand(run);
  assert.deepEqual(state.players, {});
  const tracked = state.tournaments[5];
  assert.equal(tracked.name, 'Local');
  assert.deepEqual({ ...tracked.tracked, at: undefined }, { by: 'manual', at: undefined, posts: {} });
  // sets from before it was tracked stay out of its thread
  assert.ok(tracked.lastCheck >= now);
  // closes in an hour, so the last call is all that's left
  assert.equal(tracked.reminder.deadline, now + 3600);
  assert.ok(tracked.reminder.next >= 3);
  const edit = run.calls.find(([kind]) => kind === 'edit');
  // reg reminders are off in /t-o auto-posts here, so it says so instead of sending the last call
  assert.match(edit[1].content, /^Tracking Local\.\n-# Every set, stream alert, match call, next opponent, top 8 and reg reminder that `\/t-o auto-posts` has on posts from it\.\nNo reg reminders\./);
  assert.deepEqual(edit[1].allowedMentions, { parse: [] });

  // a second time just says so
  const again = interaction('t-o', { tournament: 'local' }, undefined, undefined, { group: 'tournament', subcommand: 'add' });
  await handleCommand(again);
  assert.match(again.calls.find(([kind]) => kind === 'edit')[1].content, /Local is already tracked\. `\/t-o auto-posts` changes what every tournament posts\./);
});

// opt-out off: a tournament's own registration setting is off for now, so this can't happen
// test('turning registration on for one tournament inside the last 6 hours still sends the last call it promises', async () => {
//   const { postRegReminders } = await import('../src/tracker.js');
//   const lastCall = async (setUp) => {
//     state.tournaments = {};
//     Object.assign(state, { messages: { registration: false }, regPings: ['fan'] });
//     mockStartgg();
//     await setUp();
//     const sent = [];
//     await postRegReminders({ guild: null, send: async (payload) => { sent.push(payload); return {}; } });
//     return { sent, tracked: state.tournaments[5] };
//   };
//
//   // tracked with registration:on while the server has it off, registration closing in an hour
//   const added = await lastCall(() => handleCommand(interaction('t-o', { tournament: 'local', registration: 'on' }, undefined, undefined, { group: 'tournament', subcommand: 'add' })));
//   assert.equal(added.sent.length, 1);
//   assert.equal(added.sent[0].content, '<@fan> last call');
//   assert.equal(added.tracked.reminder.next, 4);
//
//   // tracked off, then turned on with /t-o tournament posts
//   const turnedOn = await lastCall(async () => {
//     await handleCommand(interaction('t-o', { tournament: 'local', registration: 'off' }, undefined, undefined, { group: 'tournament', subcommand: 'add' }));
//     await handleCommand(interaction('t-o', { tournament: 'local', registration: 'on' }, undefined, undefined, { group: 'tournament', subcommand: 'posts' }));
//   });
//   assert.equal(turnedOn.tracked.tracked.onAt?.registration, undefined);
//   assert.equal(turnedOn.sent.length, 1);
//   assert.equal(turnedOn.sent[0].content, '<@fan> last call');
//   state.regPings = [];
// });

test('/t-o tournament add with reminders off or registration closed still tracks it, without reminders', async () => {
  state.tournaments = {};
  state.messages = { registration: false };
  mockStartgg();
  const off = interaction('t-o', { tournament: 'local' }, undefined, undefined, { group: 'tournament', subcommand: 'add' });
  await handleCommand(off);
  assert.match(off.calls.find(([kind]) => kind === 'edit')[1].content, /\nNo reg reminders\./);

  state.tournaments = {};
  state.messages = {};
  mockStartgg(now - 60);
  const closed = interaction('t-o', { tournament: 'local' }, undefined, undefined, { group: 'tournament', subcommand: 'add' });
  await handleCommand(closed);
  assert.ok(state.tournaments[5].tracked);
  assert.match(closed.calls.find(([kind]) => kind === 'edit')[1].content, /Registration is closed, so no reg reminders\./);
});

// opt-out off: a tournament's own reminder times are off for now
// test('/t-o tournament add takes a custom reminder schedule, and rejects a bad one', async () => {
//   state.tournaments = {};
//   state.messages = { registration: false };
//   mockStartgg();
//   const run = interaction('t-o', { tournament: 'start.gg/tournament/local', schedule: '7d, 12h', registration: 'on' }, undefined, undefined, { group: 'tournament', subcommand: 'add' });
//   await handleCommand(run);
//   assert.deepEqual(state.tournaments[5].tracked.schedule, [168, 12]);
//   // closes in an hour, so only the last call is left and it goes now
//   assert.deepEqual(state.tournaments[5].reminder, { deadline: now + 3600, next: 1 });
//   assert.match(run.calls.find(([kind]) => kind === 'edit')[1].content, /sending the last call now/);
//
//   state.tournaments = {};
//   const bad = interaction('t-o', { tournament: 'start.gg/tournament/local', schedule: 'soon' }, undefined, undefined, { group: 'tournament', subcommand: 'add' });
//   await handleCommand(bad);
//   assert.deepEqual(bad.calls.map(([kind]) => kind), ['reply']);
//   assert.match(bad.calls[0][1].content, /Couldn't read `soon` as a reminder time/);
//   assert.deepEqual(state.tournaments, {});
// });

// opt-out off: /t-o tournament posts is off for now
// test('/t-o tournament posts sets, shows and clears a custom reminder schedule', async () => {
//   state.tournaments = { 5: { id: 5, name: 'Local', slug: 'tournament/local', startAt: now + 86400, tracked: { by: 'manual', at: 0, posts: { registration: true } }, reminder: { deadline: now + 3600, next: 3 } } };
//   const run = interaction('t-o', { tournament: 'local', schedule: '2d,6h' }, undefined, undefined, { group: 'tournament', subcommand: 'posts' });
//   await handleCommand(run);
//   assert.deepEqual(state.tournaments[5].tracked.schedule, [48, 6]);
//   // the new schedule starts from its next one still to come
//   assert.equal(state.tournaments[5].reminder.next, undefined);
//   const [, reply] = run.calls.at(-1);
//   assert.match(reply.content, /\*\*Reg reminders:\*\* on \(default is off\) · reminders 2d, 6h/);
//   assert.match(reply.content, /Reg reminders go out 2 days and 6 hours before registration ends/);
//
//   // with nothing to change it says what's on, schedule included
//   const status = interaction('t-o', { tournament: 'local' }, undefined, undefined, { group: 'tournament', subcommand: 'posts' });
//   await handleCommand(status);
//   assert.match(status.calls.at(-1)[1].content, /\*\*Reg reminders:\*\* on \(default is off\) · reminders 2d, 6h/);
//
//   const reset = interaction('t-o', { tournament: 'local', schedule: 'default' }, undefined, undefined, { group: 'tournament', subcommand: 'posts' });
//   await handleCommand(reset);
//   assert.equal(state.tournaments[5].tracked.schedule, undefined);
//   assert.match(reset.calls.at(-1)[1].content, /Reg reminders:\*\* on \(default is off\)\n/);
//   assert.match(reset.calls.at(-1)[1].content, /usual 7 days, 3 days, 1 day and 6 hours/);
//
//   const bad = interaction('t-o', { tournament: 'local', schedule: '100d' }, undefined, undefined, { group: 'tournament', subcommand: 'posts' });
//   await handleCommand(bad);
//   assert.deepEqual(bad.calls.map(([kind]) => kind), ['reply']);
//   assert.match(bad.calls[0][1].content, /Reminders run 1 hour to 30 days out/);
//   assert.deepEqual(state.tournaments[5].tracked.schedule, undefined);
// });

test('reminder schedules read hours and days, most first, and reject nonsense', async () => {
  const { parseSchedule } = await import('../src/commands/tournaments.js');
  const { shortSchedule } = await import('../src/embeds/shared.js');
  assert.deepEqual(parseSchedule('7d,3d,1d,6h'), [168, 72, 24, 6]);
  assert.deepEqual(parseSchedule('6h, 7d'), [168, 6]);
  assert.deepEqual(parseSchedule('48'), [48]);
  assert.deepEqual(parseSchedule('7d,7d,168h'), [168]);
  assert.equal(parseSchedule(null), null);
  assert.equal(shortSchedule([168, 72, 24, 6]), '7d, 3d, 1d, 6h');
  assert.match(parseSchedule('soon').error, /Couldn't read `soon` as a reminder time/);
  assert.match(parseSchedule('1h,2h,3h,4h,5h,6h,7h,8h,9h,10h,11h').error, /up to 10/);
  assert.match(parseSchedule('100d').error, /1 hour to 30 days out/);
  assert.match(parseSchedule('0h').error, /Couldn't read `0h`/);
});

test('/t-o tournament commands go by the TO role once the server has one, and Manage Server only before then', async () => {
  mockStartgg();
  state.messages = { registration: false };
  state.toRole = { id: null, members: [], seeded: false };
  state.tournaments = {};
  const run = interaction('t-o', { tournament: 'local' }, undefined, undefined, { group: 'tournament', subcommand: 'add', manager: false, to: true });
  await handleCommand(run);
  assert.ok(state.tournaments[5].tracked);

  // a manager without the role, now that there is one, and someone with neither before there was
  state.tournaments = {};
  for (const options of [{ manager: true, to: false }, { manager: false }]) {
    const refused = interaction('t-o', { tournament: 'local' }, undefined, undefined, { group: 'tournament', subcommand: 'add', ...options });
    await handleCommand(refused);
    assert.deepEqual(refused.calls, [['reply', { content: 'Only TOs can track tournaments. `/t-o role list` shows who they are.', flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } }]]);
  }
  assert.deepEqual(state.tournaments, {});
  // the role's saved, so renaming it in server settings keeps it
  assert.equal(state.toRole.id, 'to-role');
});

async function autocomplete(commandName, typed, subcommand = null, group = null) {
  let choices;
  await handleAutocomplete({ commandName, options: { getSubcommandGroup: () => group, getSubcommand: () => subcommand, getFocused: () => typed }, respond: async (result) => { choices = result; } });
  return choices;
}

test('tournament options offer tracked ones and tracked players\' tournaments, soonest first, without finished ones', async () => {
  const day = 86400;
  state.tournaments = {
    5: { id: 5, slug: 'tournament/local', name: 'Local', startAt: now + day, endAt: now + day + 3600, tracked: { by: 'manual' } },
    6: { id: 6, slug: 'tournament/live', name: 'Live Now', startAt: now - 3600, endAt: now + 3600 },
    7: { id: 7, slug: 'tournament/last-week', name: 'Last Week', startAt: now - 8 * day, endAt: now - 7 * day, tracked: { by: 'manual' } },
    // one saved without dates, from a tournament admin before the TO role
    8: { id: 8, slug: 'tournament/admin-weekly', name: 'Admin Weekly', tracked: { by: 'admin' } },
    9: { id: 9, slug: 'tournament/next-month', name: 'Next Month', startAt: now + 30 * day, endAt: now + 30 * day + 3600 },
  };
  const names = async (commandName, typed, subcommand) => (await autocomplete(commandName, typed, subcommand)).map(({ name }) => name);
  assert.deepEqual(await autocomplete('who-registered', ''), [
    { name: 'Live Now', value: 'tournament/live' }, { name: 'Local', value: 'tournament/local' },
    { name: 'Next Month', value: 'tournament/next-month' }, { name: 'Admin Weekly', value: 'tournament/admin-weekly' },
  ]);
  assert.deepEqual(await names('registration-warn', 'LOC'), ['Local']);
  // a pasted link to one it knows shows its name
  assert.deepEqual(await names('who-registered', 'https://www.start.gg/tournament/live/details'), ['Live Now']);
  // tracking one offers only the ones that aren't tracked or over
  assert.deepEqual((await autocomplete('t-o', '', 'add', 'tournament')).map(({ name }) => name), ['Live Now', 'Next Month']);
  // and untracking or changing one only the tracked ones, over or not
  assert.deepEqual((await autocomplete('t-o', '', 'remove', 'tournament')).map(({ name }) => name), ['Last Week', 'Local', 'Admin Weekly']);
  assert.deepEqual((await autocomplete('t-o', 'week', 'posts', 'tournament')).map(({ name }) => name), ['Last Week', 'Admin Weekly']);
  // making a discord event lists only upcoming ones, since discord events have to start in the future
  assert.deepEqual((await autocomplete('t-o', '', 'event', 'tournament')).map(({ name }) => name), ['Local', 'Next Month', 'Admin Weekly']);
  assert.deepEqual((await autocomplete('t-o', 'week', 'event', 'tournament')).map(({ name }) => name), ['Admin Weekly']);
  // a tournament saved twice still lists once
  state.tournaments[10] = { id: 10, slug: 'tournament/local', name: 'Local', startAt: now + day, endAt: now + day + 3600 };
  assert.deepEqual((await autocomplete('t-o', '', 'event', 'tournament')).map(({ name }) => name), ['Local', 'Next Month', 'Admin Weekly']);
  delete state.tournaments[10];

  // anything else typed comes back as it is, so a pasted link still goes through
  assert.deepEqual(await autocomplete('who-registered', ' start.gg/tournament/genesis-x '), [{ name: 'start.gg/tournament/genesis-x', value: 'start.gg/tournament/genesis-x' }]);
  state.tournaments = {};
  assert.deepEqual(await autocomplete('t-o', '', 'add', 'tournament'), [{ name: 'No tournaments to pick yet, paste a start.gg link', value: 'none' }]);
  assert.deepEqual(await autocomplete('t-o', '', 'posts', 'tournament'), [{ name: 'No tracked tournaments yet, /t-o tournament add one', value: 'none' }]);
});

test('a picked tournament goes to start.gg by its slug, the same as a pasted link', async () => {
  state.players = {};
  state.tournaments = {};
  mockStartgg();
  // start.gg only knows it as local here. a reminder check from the tests above can still be asking in the background
  const answer = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const { query, variables } = JSON.parse(options.body);
    if (query.includes('registrationClosesAt') && variables.slug !== 'local') return { ok: true, json: async () => ({ data: { tournament: null } }) };
    return answer(url, options);
  };
  const picked = interaction('who-registered', { tournament: 'tournament/local' });
  await handleCommand(picked);
  const pasted = interaction('who-registered', { tournament: 'https://www.start.gg/tournament/local/details' });
  await handleCommand(pasted);
  assert.match(picked.calls.at(-1)[1].embeds[0].data.author.name, /Registered from this server · 1/);
  assert.equal(JSON.stringify(picked.calls.at(-1)), JSON.stringify(pasted.calls.at(-1)));
});

// the reminder and tournament checks above run in the background, let them finish
// while the fake is still answering so nothing reaches the real start.gg
test('background checks finish before the fake goes away', async () => {
  while (queueLength() || Date.now() - lastFetch < 2000) await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(queueLength(), 0);
});

// /stream_link with these tournaments going on and start.gg answering streams. records each answer
async function streamLink({ tournaments = {}, streams = () => [] } = {}) {
  state.tournaments = tournaments;
  const asked = [];
  globalThis.fetch = async (_url, options) => {
    const { query } = JSON.parse(options.body);
    const ids = [...query.matchAll(/\bt(\d+): tournament/g)].map(([, id]) => Number(id));
    asked.push(ids);
    if (streams === 'down') return { ok: false, status: 500, json: async () => ({ message: 'down' }) };
    return { ok: true, json: async () => ({ data: Object.fromEntries(ids.map((id) => [`t${id}`, { streams: streams(id) }])) }) };
  };
  const calls = [];
  const run = {
    commandName: 'stream_link', user: { id: 'anyone' }, options: { getSubcommand: () => null },
    reply: async (result) => calls.push(['reply', result]),
    deferReply: async () => { calls.push(['defer']); run.deferred = true; },
    editReply: async (result) => calls.push(['edit', result]),
  };
  await handleCommand(run);
  return { calls, asked };
}

const going = (id, name, extra = {}) => ({ id, name, slug: `tournament/${name.toLowerCase()}`, startAt: now - 3600, endAt: now + 3600, images: [], ...extra });

test('stream_link links each going-on tournament\'s streams, tracked or with tracked players in it', async () => {
  const { calls, asked } = await streamLink({
    tournaments: { 5: going(5, 'Local', { entries: [], tracked: { by: 'manual' } }), 6: going(6, 'Weekly', { entries: [] }), 7: going(7, 'Over', { resultsPosted: true }) },
    streams: (id) => (id === 5 ? [{ streamName: 'localstream', streamSource: 'TWITCH' }, { streamName: 'LocalTube', streamSource: 'YOUTUBE' }] : []),
  });
  // one request for the lot, and finished ones aren't asked about
  assert.deepEqual(asked, [[5, 6]]);
  const cards = calls.at(-1)[1].embeds.map((embed) => embed.data);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].title, 'Local');
  assert.match(cards[0].description, /\[twitch\.tv\/localstream\]\(https:\/\/twitch\.tv\/localstream\)/);
  assert.match(cards[0].description, /LocalTube \(Youtube\)/);
});

test('stream_link says to ask a TO when nothing is going on, nothing has a stream, or start.gg is down', async () => {
  const quiet = await streamLink({ tournaments: { 8: going(8, 'Later', { startAt: now + 86400, endAt: now + 90000 }) } });
  assert.deepEqual(quiet.asked, []);
  assert.match(quiet.calls[0][1], /^No tracked tournaments are going on right now\. If you were expecting a stream, ask a TO in another channel\./);

  const none = await streamLink({ tournaments: { 5: going(5, 'Local') } });
  assert.equal(none.calls.at(-1)[1].content, 'No stream links on start.gg for Local. If you were expecting a stream, ask a TO in another channel. `/socials` has the server\'s saved streams.');
  assert.deepEqual(none.calls.at(-1)[1].allowedMentions, { parse: [] });

  const logged = console.error;
  console.error = () => {};
  try {
    const down = await streamLink({ tournaments: { 5: going(5, 'Local') }, streams: 'down' });
    assert.match(down.calls.at(-1)[1], /^Couldn't get stream links from start\.gg right now\. If you were expecting a stream, ask a TO/);
  } finally {
    console.error = logged;
  }
});

test('a reg reminder start.gg won\'t answer for is logged, and the rest still go', async (t) => {
  const { postRegReminders } = await import('../src/tracker.js');
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  Object.assign(state, { messages: {}, regPings: [] });
  state.tournaments = { 5: { ...tournament(), entries: [], userIds: [], tracked: { by: 'manual', at: 0, posts: {} }, reminder: { deadline: now + 3600, next: 0 } } };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ errors: [{ message: 'start.gg says no' }] }) });
  const sent = [];
  await postRegReminders({ guild: null, send: async (payload) => { sent.push(payload); return {}; } });
  assert.deepEqual(sent, []);
  assert.match(said.join('\n'), /reg reminder for Local failed/);
  state.tournaments = {};
});
