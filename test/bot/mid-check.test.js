import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { beforeEach, mock } from 'node:test';
import { Collection } from 'discord.js';
import { stateDir } from '../helpers/bot.js';
import { settle } from '../helpers/fixtures.js';
import { mockApi } from '../helpers/startgg.js';
import { ensureDiscordEvent } from '../../src/discord-events.js';
import { flushSave, state } from '../../src/store.js';
import * as tracker from '../../src/tracker/index.js';
import { trackTournament, trackedLive } from '../../src/tracker/saved-tournament.js';

// something changes while a check is partway through: a TO stops a tournament, the owner stops the bot, a send or an edit
// fails, or the same thing gets asked for twice

const now = () => Math.floor(Date.now() / 1000);
const HOUR = 3600;
const tracked = () => ({ by: 'manual', at: 0 });
const singles = { id: 501, name: 'Singles', slug: 'tournament/local/event/singles', state: 'COMPLETED', numEntrants: 32 };
const doubles = { id: 502, name: 'Doubles', slug: 'tournament/local/event/doubles', state: 'ACTIVE', numEntrants: 12 };
const entry = (userId, more = {}) => ({
  userId, eventId: 501, event: 'Singles', eventSlug: singles.slug, entrants: 32, started: true, done: true, placement: 5, final: true, ...more,
});
const local = (more = {}) => ({ id: 5, name: 'Local', slug: 'tournament/local', startAt: now() - 2 * HOUR, endAt: now() + HOUR, entries: [], userIds: [], ...more });
const registration = (more = {}) => ({
  id: 5, name: 'Local', slug: 'tournament/local', startAt: now() + 24 * HOUR, endAt: now() + 30 * HOUR, isRegistrationOpen: true, images: [], events: [], ...more,
});
const topEight = () => ({ e501: { state: 'COMPLETED', standings: { nodes: [{ placement: 1, isFinal: true, entrant: { name: 'Champ' } }] } } });

// fails says which send, counting from 1, or which edited message discord turns down
function fakeChannel({ fails = () => false } = {}) {
  const channel = { tries: 0, sent: [], edits: [] };
  channel.send = async (payload) => {
    channel.tries += 1;
    if (fails(channel.tries)) throw new Error('discord hiccup');
    channel.sent.push(payload);
    return { id: `m${channel.sent.length}`, channelId: 'c1' };
  };
  const messages = {
    fetch: async (id) => ({ id, embeds: [{ data: {}, toJSON: () => ({ title: 'Tournament starting' }) }] }),
    edit: async (id, payload) => {
      if (fails(id)) throw Object.assign(new Error('Missing Access'), { code: 50001 });
      channel.edits.push([id, payload]);
    },
  };
  channel.client = { channels: { fetch: async () => ({ messages }) } };
  return channel;
}

const onDisk = () => JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8'));

beforeEach((t) => {
  t.mock?.method(console, 'error', () => {});
  Object.assign(state, {
    players: { 1: { userId: 1, playerId: 10, tag: 'Active', slug: 'user/active' } },
    tournaments: {}, messages: {}, accounts: {}, resultPosts: [], callPosts: [], called: [], callPings: [], discordEvents: {},
    regPings: [], regDmPings: [], startDmPings: [], dmsSent: [], emergency: { killed: false, awaiting: null, at: null },
  });
});

test('a tournament tracked after the only event a tracked player entered is over still gets its other events\' posts', async () => {
  mockApi(() => ({}));
  const tournament = local({ entries: [entry(1)], userIds: [1] });
  state.tournaments[5] = tournament;
  const channel = fakeChannel();
  await tracker.postResults(tournament, channel);
  assert.ok(tournament.doneAt, 'over as far as the one player goes');

  trackTournament(tournament, 'manual');
  tournament.events = [singles, doubles];
  await tracker.postResults(tournament, channel);
  assert.equal(tournament.doneAt, undefined, 'doubles is still going');
  for (const kind of ['sets', 'calls', 'next']) assert.deepEqual(trackedLive(kind), [tournament], kind);

  tournament.lastCheck = now();
  doubles.state = 'COMPLETED';
  state.messages = { top8: false };
  await tracker.postResults(tournament, channel);
  doubles.state = 'ACTIVE';
  assert.ok(tournament.doneAt && tournament.resultsPosted);
});

test('a tournament a TO stops while start.gg answers posts, pings and DMs nothing', async () => {
  const dms = [];
  const members = { fetch: async ({ user }) => new Map(user.map((id) => [id, {}])) };
  const channel = fakeChannel();
  channel.guild = { members };
  channel.client.users = { fetch: async (id) => ({ send: async () => { dms.push(id); return {}; } }) };
  const stop = (tournament) => { delete tournament.tracked; delete tournament.reminder; delete tournament.crew; };

  // its results
  const over = local({ tracked: tracked(), events: [singles], entries: [entry(1)] });
  mockApi(() => { stop(over); return topEight(); });
  await tracker.postResults(over, channel);
  assert.deepEqual([channel.sent.length, over.resultsPosted], [0, undefined]);

  // its registration reminder, then the DMs
  state.regPings = ['fan'];
  const closing = state.tournaments[5] = local({ startAt: now() + 5 * HOUR, endAt: now() + 9 * HOUR, tracked: tracked(), reminder: { next: 3 } });
  mockApi(({ query }) => {
    if (query.includes('participants(')) return { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: [] } } };
    stop(closing);
    return { tournament: registration({ startAt: closing.startAt }) };
  });
  await tracker.postRegReminders(channel);
  assert.equal(channel.sent.length, 0);

  state.regDmPings = ['fan'];
  state.startDmPings = ['fan'];
  for (const times of [{ startAt: now() + HOUR / 2 }, { startAt: now() + 3 * HOUR, registrationClosesAt: now() + HOUR / 2 }]) {
    const tournament = state.tournaments[5] = local({ ...times, tracked: tracked(), reminder: { deadline: times.registrationClosesAt } });
    mockApi(({ query }) => {
      if (query.includes('participants(')) return { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: [] } } };
      stop(tournament);
      return { tournament: registration(times) };
    });
    await tracker.postDmReminders(channel);
    assert.deepEqual([dms, state.dmsSent], [[], []]);
  }

  // and its crew doesn't come back, or they'd be in results nobody asked for
  const crewed = local({ tracked: tracked() });
  mockApi(() => {
    stop(crewed);
    return { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: [{ gamerTag: 'B', user: { id: 2, slug: 'user/b', authorizations: [{ externalId: 'b' }] } }] } } };
  });
  await tracker.refreshCrew(crewed, { members });
  assert.equal(crewed.crew, undefined);
});

test('stopping the bot partway through a check keeps what didn\'t go out for when it starts again', async (t) => {
  t.mock.method(console, 'error', () => {});
  mockApi(topEight);
  const channel = fakeChannel();
  const over = local({ tracked: tracked(), events: [singles], entries: [entry(1)] });
  const soon = local({ id: 6, startAt: now() + HOUR / 2, entries: [1, 2, 3].map((id) => entry(id)), crew: { 2: { userId: 2, tag: 'B', slug: 'user/b' }, 3: { userId: 3, tag: 'C', slug: 'user/c' } }, tracked: tracked() });
  state.emergency.killed = true;
  await tracker.postResults(over, channel).catch(() => {});
  await tracker.postRollCall(soon, channel).catch(() => {});
  assert.deepEqual([channel.sent.length, over.resultsPosted, over.top8Posted, soon.rollCallPosted], [0, undefined, undefined, undefined]);

  state.emergency.killed = false;
  await tracker.postResults(over, channel);
  await tracker.postRollCall(soon, channel);
  assert.deepEqual([channel.sent.length, over.resultsPosted, over.top8Posted, soon.rollCallPosted], [3, true, true, true]);
});

test('one post discord won\'t let the bot edit doesn\'t hold up fixing the others', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  const channel = fakeChannel({ fails: (which) => which === 'locked' });
  const watched = (more) => ['locked', 'open'].map((messageId, i) => ({ setId: String(701 + i), channelId: 'c1', messageId, ...more }));

  state.resultPosts = watched({ at: now(), outcome: '1:2:1', reset: false });
  mockApi(() => ({ s701: null, s702: null }));
  await tracker.fixCorrectedResults(channel);
  assert.deepEqual(channel.edits.map(([id]) => id), ['open']);
  assert.deepEqual(state.resultPosts.map(({ reset }) => reset), [false, true], 'the locked one goes again next check');

  channel.edits.length = 0;
  state.called = ['701', '702'];
  state.callPosts = watched({ calledAt: now(), discordIds: [], text: 'You\'re up' });
  mockApi(() => ({ s701: { state: 1 }, s702: { state: 1 } }));
  await tracker.followCalls(channel);
  assert.deepEqual(channel.edits.map(([id]) => id), ['open']);
  assert.deepEqual([state.called, state.callPosts.map(({ messageId }) => messageId)], [[], ['locked']]);

  channel.edits.length = 0;
  for (const [id, messageId] of [[5, 'locked'], [6, 'open']]) {
    state.tournaments[id] = local({ id, startingPost: { ref: { channelId: 'c1', messageId }, streams: [] } });
  }
  mockApi(() => Object.fromEntries([5, 6].map((id) => [`t${id}`, { streams: [{ streamName: 'local', streamSource: 'TWITCH' }] }])));
  await tracker.updateStartingStreams(channel);
  assert.deepEqual(channel.edits.map(([id]) => id), ['open']);
  assert.equal(said.filter((line) => /Missing Access/.test(line)).length, 3);
});

test('a post in more than one message that fails partway carries on from there instead of starting over', async (t) => {
  t.mock.method(console, 'error', () => {});
  // enough people with long names to need a few messages
  const ids = Array.from({ length: 400 }, (_, i) => i + 1);
  state.players = Object.fromEntries(ids.map((id) => [id, { userId: id, playerId: id, tag: `Player ${id} ${'x'.repeat(40)}`, slug: `user/${id}` }]));
  state.messages = { top8: false };
  mockApi(() => ({}));
  const make = () => local({ tracked: tracked(), events: [singles], entries: ids.map((id) => entry(id)) });
  const whole = fakeChannel();
  await tracker.postResults(make(), whole);
  assert.ok(whole.sent.length > 1);

  const flaky = fakeChannel({ fails: (n) => n === 2 });
  const tournament = make();
  await assert.rejects(tracker.postResults(tournament, flaky), /hiccup/);
  assert.equal(tournament.resultsPosted, undefined);
  await tracker.postResults(tournament, flaky);
  assert.equal(tournament.resultsPosted, true);
  const cards = (channel) => channel.sent.map(({ embeds }) => embeds.map((card) => card.toJSON().description));
  assert.deepEqual(cards(flaky), cards(whole));

  // a result changed in what already went out, so the whole post goes again
  const changed = make();
  const again = fakeChannel({ fails: (n) => n === 2 });
  await assert.rejects(tracker.postResults(changed, again), /hiccup/);
  for (const each of changed.entries) each.placement = 9;
  await tracker.postResults(changed, again);
  assert.equal(again.sent.length, whole.sent.length + 1);
});

test('two asks for the same tournament\'s Discord event at once make one', async () => {
  mockApi(() => ({}));
  const events = new Collection();
  const guild = {
    id: 'g1',
    scheduledEvents: {
      fetch: async () => new Collection(events),
      create: async (options) => {
        await new Promise((resolve) => { setTimeout(resolve, 5); });
        const event = { id: `event-${events.size + 1}`, ...options };
        events.set(event.id, event);
        return event;
      },
    },
  };
  const made = await Promise.all([1, 2, 3].map(() => ensureDiscordEvent(registration(), guild)));
  assert.equal(events.size, 1);
  assert.deepEqual(made.map(({ isNew }) => isNew), [true, false, false]);

  // one that fails lets the next try
  events.clear();
  state.discordEvents = {};
  const { create } = guild.scheduledEvents;
  guild.scheduledEvents.create = async () => { guild.scheduledEvents.create = create; throw new Error('down'); };
  const [first, second] = await Promise.allSettled([1, 2].map(() => ensureDiscordEvent(registration(), guild)));
  assert.deepEqual([first.status, second.value.isNew, events.size], ['rejected', true, 1]);
});

test('stopping the bot partway through a long post keeps the rest for when it starts again', async () => {
  const ids = Array.from({ length: 400 }, (_, i) => i + 1);
  state.players = Object.fromEntries(ids.map((id) => [id, { userId: id, playerId: id, tag: `Player ${id} ${'x'.repeat(40)}`, slug: `user/${id}` }]));
  state.messages = { top8: false };
  mockApi(() => ({}));
  const make = () => local({ tracked: tracked(), events: [singles], entries: ids.map((id) => entry(id)) });
  const whole = fakeChannel();
  await tracker.postResults(make(), whole);

  const channel = fakeChannel();
  const { send } = channel;
  channel.send = (payload) => {
    state.emergency.killed = true;
    return send(payload);
  };
  const tournament = make();
  await assert.rejects(tracker.postResults(tournament, channel), /stopped/);
  assert.equal(channel.sent.length, 1);
  assert.equal(tournament.resultsPosted, undefined);

  state.emergency.killed = false;
  channel.send = send;
  await tracker.postResults(tournament, channel);
  assert.equal(channel.sent.length, whole.sent.length);
});

test('sets get one more look after the results went out, so the last one isn\'t lost', () => {
  const over = now() - 10;
  const tournament = local({ tracked: tracked(), doneAt: over, lastCheck: over - 20, resultsPosted: true });
  state.tournaments[5] = tournament;
  assert.deepEqual(trackedLive('sets'), [tournament]);
  for (const kind of ['calls', 'next']) assert.deepEqual(trackedLive(kind), [], kind);
  tournament.lastCheck = now();
  assert.deepEqual(trackedLive('sets'), []);
});

test('an event the bot already made isn\'t made twice when discord won\'t list them', async () => {
  state.discordEvents = { 5: { eventId: 'old', slug: 'tournament/local', startAt: now() + 24 * HOUR } };
  let made = 0;
  const guild = {
    id: 'g', members: { me: { permissions: { has: () => true } } },
    scheduledEvents: { fetch: async () => { throw new Error('503'); }, create: async () => ({ id: `new${made += 1}` }) },
  };
  assert.match((await ensureDiscordEvent(registration(), guild)).error, /Try again/);
  assert.equal(made, 0);
  assert.equal(state.discordEvents[5].eventId, 'old');
  state.discordEvents = {};
  assert.equal((await ensureDiscordEvent(registration(), guild)).isNew, true);
});

test('a match call is still watched after start.gg fails to say how its set is going', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  state.called = ['701'];
  state.callPosts = [{ setId: '701', channelId: 'c1', messageId: 'm1', calledAt: now(), discordIds: [], text: 'You\'re up' }];
  mockApi(() => { throw new Error('start.gg is down'); });
  await tracker.followCalls(fakeChannel());
  assert.deepEqual([state.called, state.callPosts.length], [['701'], 1]);
  assert.match(said.join('\n'), /following up match calls failed/);
});

// last in the file: its clock runs minutes ahead, and start.gg's line would wait for real time to catch up
test('a Tournament starting post and results are saved right after they go out, so a crash can\'t post them again', async (t) => {
  mockApi(topEight);
  const people = [1, 2, 3].map((id) => entry(id));
  const crew = { 2: { userId: 2, tag: 'B', slug: 'user/b' }, 3: { userId: 3, tag: 'C', slug: 'user/c' } };
  const soon = state.tournaments[6] = local({ id: 6, startAt: now() + HOUR / 2, entries: people, crew, tracked: tracked() });
  const over = state.tournaments[5] = local({ tracked: tracked(), events: [singles], entries: [entry(1)] });
  const late = state.tournaments[7] = local({ id: 7, startAt: now() - 20 * HOUR, endAt: now() - 14 * HOUR, entries: [entry(1, { done: false })] });
  const retried = state.tournaments[8] = local({ id: 8, tracked: tracked(), events: [singles], resultsPosted: true, top8Failed: true });
  // the last write is long enough ago for a save to write at once
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  t.after(() => mock.timers.reset());
  const saved = async (run, id, key) => {
    flushSave();
    mock.timers.tick(60_000);
    await settle(run());
    mock.timers.tick(60_000);
    assert.equal(onDisk().tournaments[id][key], true, `${id} ${key}`);
  };
  await saved(() => tracker.postRollCall(soon, fakeChannel()), 6, 'rollCallPosted');
  await saved(() => tracker.postResults(over, fakeChannel()), 5, 'resultsPosted');
  await saved(() => tracker.postResults(late, fakeChannel()), 7, 'resultsPosted');
  await saved(() => tracker.verifyTopEight(retried, fakeChannel()), 8, 'top8Posted');
});
