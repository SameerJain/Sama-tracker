import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { Collection } from 'discord.js';
import '../helpers/startgg.js';

// the tournament check goes through every saved tournament, so one that fails or has gone stale can't stop the rest
process.env.CHANNEL_ID = 'posts';
const { state } = await import('../../src/store.js');
const tracker = await import('../../src/tracker/index.js');
const { updateTournaments } = await import('../../src/tracker/tournaments.js');
const { setChannel } = await import('../../src/tracker/shared.js');
const { ensureDiscordEvent, syncDiscordEvents } = await import('../../src/discord-events.js');
const startgg = await import('../../src/startgg/index.js');

const now = () => Math.floor(Date.now() / 1000);
const DAY = 86400;

// respond gets the request body and gives back the reply's data. throwing reads as start.gg saying no
function startggSays(respond) {
  startgg.forgetMisses();
  globalThis.fetch = async (_url, options) => {
    try {
      const data = respond(JSON.parse(options.body));
      return { ok: true, status: 200, json: async () => ({ data }) };
    } catch (err) {
      return { ok: true, status: 200, json: async () => ({ errors: [{ message: err.message }] }) };
    }
  };
}
const nothingGoes = () => { throw new Error('start.gg says no'); };

function logs(t) {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  return said;
}

function fakeChannel() {
  const channel = {
    id: 'posts', sent: [], edits: [], guild: null, client: { user: { id: 'bot' }, channels: { fetch: async () => ({ messages: { edit: async (id, body) => { channel.edits.push([id, body]); return {}; } } }) } },
    permissionsFor: () => ({ has: () => true }),
    send: async (message) => { channel.sent.push(message); return { id: `m${channel.sent.length}`, channelId: 'posts' }; },
  };
  return channel;
}

const eventEntry = (more = {}) => ({ userId: 1, eventId: 501, event: 'Singles', eventSlug: 'tournament/local/event/singles', entrants: 32, started: true, done: true, placement: 5, final: true, ...more });
const saved = (id, more = {}) => ({ id, name: `T${id}`, slug: `tournament/t${id}`, startAt: now() - 3600, endAt: now() + 3600, entries: [], userIds: [], ...more });

beforeEach(() => {
  Object.assign(state, { players: {}, links: {}, tournaments: {}, messages: {}, threads: {}, discordEvents: {}, buttons: [] });
  setChannel(fakeChannel());
});

test('a new tournament on someone\'s upcoming list gets looked at, and one with bad old dates stays out', async (t) => {
  logs(t);
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Active', slug: 'user/active' } };
  const fresh = { id: 31, name: 'Fresh', slug: 'tournament/fresh', startAt: now() + 3 * DAY, endAt: now() + 3 * DAY + 3600 };
  const stale = { id: 30, name: 'Bad dates', slug: 'tournament/bad', startAt: now() - 30 * DAY, endAt: now() - 29 * DAY };
  startggSays(({ query }) => {
    if (query.includes('tournaments(query:')) return { u1: { tournaments: { nodes: [stale, fresh] } } };
    return { tournament: { ...fresh, events: [] } };
  });
  await updateTournaments();
  assert.equal(state.tournaments[30], undefined);
  assert.deepEqual(state.tournaments[31].userIds, [1]);
  assert.ok(state.tournaments[31].checkedAt >= now() - 5);

  // already there and seen a moment ago, so far off it isn't looked at again
  const checkedAt = state.tournaments[31].checkedAt - 10;
  state.tournaments[31].checkedAt = checkedAt;
  await updateTournaments();
  assert.equal(state.tournaments[31].checkedAt, checkedAt);
});

test('the check carries on past start.gg being out, for the upcoming list and each tournament', async (t) => {
  const said = logs(t);
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Active', slug: 'user/active' } };
  state.tournaments = { 5: saved(5, { userIds: [1] }) };
  startggSays(nothingGoes);
  await updateTournaments();
  const log = said.join('\n');
  assert.match(log, /finding tournaments failed/);
  assert.match(log, /updating T5 failed/);
  assert.ok(state.tournaments[5]);
  assert.ok(tracker.health.tournamentCheck >= now() - 5);
});

test('results that can\'t post yet are logged and left for the next check', async (t) => {
  const said = logs(t);
  // over long enough for results, with a top 8 start.gg won't give, and not past the time it gives up on it
  const over = saved(6, { startAt: now() - 15 * 3600, endAt: now() - 14 * 3600, checkedAt: now() - 2 * 3600, entries: [eventEntry({ done: false, final: false })] });
  state.tournaments = { 6: over };
  state.messages = { top8: true };
  const channel = fakeChannel();
  setChannel(channel);
  startggSays(nothingGoes);
  over.tracked = { by: 'manual', at: 0, posts: {} };
  await updateTournaments();
  assert.match(said.join('\n'), /posting results for T6 failed/);
  assert.notEqual(state.tournaments[6].resultsPosted, true);
  assert.deepEqual(channel.sent, []);
});

test('a tournament whose results went out a week ago, or that nobody tracks long after it ended, is dropped', async (t) => {
  logs(t);
  state.tournaments = {
    7: saved(7, { resultsPosted: true, startAt: now() - 9 * DAY, endAt: now() - 8 * DAY }),
    8: saved(8, { startAt: now() - 400 * DAY, endAt: now() - 400 * DAY }),
  };
  startggSays(() => ({}));
  await updateTournaments();
  assert.deepEqual(Object.keys(state.tournaments), []);
});

test('an archived tournament is left alone, and forgotten a month past its end like any untracked one', async (t) => {
  logs(t);
  state.tournaments = {
    14: saved(14, { archivedAt: now(), userIds: [1] }),
    15: saved(15, { archivedAt: now(), startAt: now() - 400 * DAY, endAt: now() - 400 * DAY }),
  };
  startggSays(() => ({}));
  await updateTournaments();
  assert.deepEqual(Object.keys(state.tournaments), ['14']);
});

test('fixing posted results is still tried while the results are kept, and failing is logged', async (t) => {
  const said = logs(t);
  state.tournaments = {
    9: saved(9, {
      resultsPosted: true, top8Posted: true, startAt: now() - 2 * DAY, endAt: now() - DAY,
      projected: { at: now() - 3600 * 5, checkedAt: now() - 7200, results: [{ channelId: 'posts', messageId: 'm' }], top8: [] },
    }),
    10: saved(10, { resultsPosted: true, startAt: now() - 2 * DAY, endAt: now() - DAY, top8Failed: true, top8FailedAt: now() - 3600, entries: [eventEntry()], tracked: { by: 'manual', at: 0, posts: {} } }),
  };
  state.messages = { top8: true };
  startggSays(nothingGoes);
  await updateTournaments();
  const log = said.join('\n');
  assert.match(log, /correcting placements for T9 failed/);
  assert.match(log, /retrying the top 8 for T10 failed/);
  assert.ok(state.tournaments[9] && state.tournaments[10]);
});

test('a finished tracked tournament whose top 8 start.gg won\'t give yet holds its results too', async (t) => {
  const said = logs(t);
  const tournament = saved(11, { tracked: { by: 'manual', at: 0, posts: {} }, startAt: now() - 3600, endAt: now() + 3600, entries: [eventEntry()] });
  state.messages = { top8: true };
  const channel = fakeChannel();
  startggSays(nothingGoes);
  await tracker.postResults(tournament, channel);
  assert.match(said.join('\n'), /early top 8 for T11 failed/);
  assert.notEqual(tournament.resultsPosted, true);
  assert.deepEqual(channel.sent, []);
});

const reported = (id, standings) => ({ [`e${id}`]: { state: 'COMPLETED', standings: { nodes: standings } } });
const champ = { placement: 1, isFinal: true, entrant: { name: 'Champ' } };

test('a projected top 8 is edited to the final one once its events finish', async (t) => {
  logs(t);
  const channel = fakeChannel();
  const tournament = saved(12, {
    resultsPosted: true, top8Posted: true, entries: [eventEntry()], tracked: { by: 'manual', at: 0, posts: {} },
    projected: { at: now() - 7200, checkedAt: now() - 7200, results: [], top8: [{ channelId: 'posts', messageId: 'projected-top8' }] },
  });
  startggSays(() => reported(501, [champ]));
  await tracker.correctPlacements(tournament, channel);
  assert.equal(channel.edits.length, 1);
  assert.equal(channel.edits[0][0], 'projected-top8');
  assert.equal(tournament.projected, undefined);
});

test('a final version that splits differently goes out on its own under a line saying what it is', async (t) => {
  logs(t);
  const channel = fakeChannel();
  const refs = [{ channelId: 'posts', messageId: 'part-1' }, { channelId: 'posts', messageId: 'part-2' }];
  const tournament = saved(13, {
    resultsPosted: true, top8Posted: true, entries: [eventEntry()], tracked: { by: 'manual', at: 0, posts: {} },
    projected: { at: now() - 7200, checkedAt: now() - 7200, results: [], top8: refs },
  });
  startggSays(() => reported(501, [champ]));
  await tracker.correctPlacements(tournament, channel);
  assert.deepEqual(channel.edits, []);
  assert.equal(channel.sent.length, 1);
  assert.match(channel.sent[0].content, /Final top 8/);
});

// a server's scheduled events. each thing that can go wrong is what a test gives it
function eventGuild({ fetch = async () => new Map(), create = async (options) => ({ id: 'made', ...options }), edit = async () => {} } = {}) {
  return { id: 'guild', members: { me: { permissions: { has: () => true } } }, roles: { cache: new Map() }, scheduledEvents: { fetch, create, edit } };
}
const soon = { id: 6, name: 'Soon', slug: 'tournament/soon', startAt: 0, endAt: 0, registrationClosesAt: 0, isRegistrationOpen: true, images: [], events: [] };
const soonNow = () => ({ ...soon, startAt: now() + DAY, endAt: now() + DAY + 3600, registrationClosesAt: now() + DAY - 3600 });

test('a discord event for a tracked tournament isn\'t made while start.gg won\'t say about it', async (t) => {
  const said = logs(t);
  state.messages = { events: true };
  state.tournaments = { 6: saved(6, { startAt: now() + DAY, tracked: { by: 'manual', at: 0, posts: {} } }) };
  startggSays(nothingGoes);
  await tracker.makeTournamentEvents(eventGuild());
  assert.match(said.join('\n'), /discord event for T6 failed/);
  assert.deepEqual(state.discordEvents, {});
});

test('a list of events discord won\'t give doesn\'t stop one being made, and only a missing permission reads as one', async (t) => {
  const said = logs(t);
  const made = await ensureDiscordEvent(soonNow(), eventGuild({ fetch: async () => { throw new Error('Discord is out'); } }));
  assert.match(said.join('\n'), /checking discord events for Soon failed/);
  assert.equal(made.isNew, true);
  assert.equal(state.discordEvents[6].eventId, 'made');

  delete state.discordEvents[6];
  const refused = await ensureDiscordEvent(soonNow(), eventGuild({ create: async () => { throw Object.assign(new Error('Missing Permissions'), { code: 50013 }); } }));
  assert.match(refused.error, /Create Events/);
  await assert.rejects(
    ensureDiscordEvent(soonNow(), eventGuild({ create: async () => { throw new Error('Discord is out'); } })),
    /Discord is out/,
  );
  assert.equal(state.discordEvents[6], undefined);
});

test('the event sync keeps what it pruned when discord won\'t list events, and logs one start.gg won\'t answer about', async (t) => {
  const said = logs(t);
  const later = now() + DAY;
  state.discordEvents = {
    1: { eventId: 'old', slug: 'tournament/old', startAt: now() - 30 * DAY, synced: null },
    2: { eventId: 'next', slug: 'tournament/next', startAt: later, synced: null },
  };
  await syncDiscordEvents(eventGuild({ fetch: async () => { throw new Error('Discord is out'); } }));
  assert.match(said.join('\n'), /listing discord events failed/);
  assert.deepEqual(Object.keys(state.discordEvents), ['2']);

  // nothing pruned this time, and the sync still gets left for later
  said.length = 0;
  await syncDiscordEvents(eventGuild({ fetch: async () => { throw new Error('Discord is out'); } }));
  assert.match(said.join('\n'), /listing discord events failed/);

  said.length = 0;
  startggSays(nothingGoes);
  await syncDiscordEvents(eventGuild({ fetch: async () => new Map([['next', { id: 'next', status: 1 }]]) }));
  assert.match(said.join('\n'), /syncing the discord event for tournament 2 failed/);
  assert.equal(state.discordEvents[2].synced, null);
});

// registration DMs and reminders
const openReg = (more = {}) => ({ id: 21, name: 'Weekly', slug: 'tournament/weekly', startAt: now() + 3 * 3600, endAt: now() + 5 * 3600, registrationClosesAt: now() + 1800, isRegistrationOpen: true, images: [], events: [], ...more });
const participantsOf = (nodes = []) => ({ tournament: { participants: { pageInfo: { totalPages: 1 }, nodes } } });
const regAnswers = (reg) => ({ query }) => (query.includes('participants(') ? participantsOf() : { tournament: reg });
const trackedReg = (reg) => ({ ...saved(21), ...reg, reminder: {}, tracked: { by: 'manual', at: 0, posts: {} } });

function dmServer({ members = async ({ user: ids }) => new Map(ids.map((id) => [id, {}])), dm = async () => ({ send: async () => ({}) }) } = {}) {
  return { client: { users: { fetch: dm } }, guild: { members: { fetch: members } }, send: async () => ({}) };
}

test('a reminder with the reg role but nobody wanting it posts the card without a ping', async (t) => {
  logs(t);
  const reg = openReg();
  state.regPings = [];
  state.tournaments = { 21: trackedReg(reg) };
  startggSays(regAnswers(reg));
  const sent = [];
  await tracker.postRegReminders({
    guild: { roles: { cache: new Collection([['role', { id: 'role', name: 'Reg Reminders' }]]) } },
    send: async (message) => { sent.push(message); return { id: 'm' }; },
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].content, undefined);
  assert.deepEqual(sent[0].allowedMentions, { parse: [] });
});

test('a DM check that start.gg or discord can\'t finish is logged and sends nothing', async (t) => {
  const said = logs(t);
  const reg = openReg();
  state.regDmPings = ['fan'];
  state.startDmPings = [];
  state.dmsSent = [];
  state.tournaments = { 21: trackedReg(reg) };
  startggSays(nothingGoes);
  await tracker.postDmReminders(dmServer());
  assert.match(said.join('\n'), /DM reminders for Weekly failed/);

  // start.gg's fine and discord can't say who's in the server
  said.length = 0;
  startggSays(regAnswers(reg));
  await tracker.postDmReminders(dmServer({ members: async () => { throw new Error('Discord is out'); } }));
  assert.match(said.join('\n'), /registration DMs for Weekly failed/);
  assert.equal(state.tournaments[21].dmRegSentFor, undefined);
});

test('one person\'s closed DMs are logged and the rest still get theirs', async (t) => {
  const said = logs(t);
  const reg = openReg();
  state.regDmPings = ['closed', 'open'];
  state.startDmPings = [];
  state.dmsSent = [];
  state.tournaments = { 21: trackedReg(reg) };
  startggSays(regAnswers(reg));
  const reached = [];
  await tracker.postDmReminders(dmServer({
    dm: async (id) => {
      if (id === 'closed') throw new Error('Cannot send messages to this user');
      return { send: async () => { reached.push(id); return {}; } };
    },
  }));
  assert.match(said.join('\n'), /DM to closed failed/);
  assert.deepEqual(reached, ['open']);
});
