import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { crewPlayer, tracked, event, node } from '../helpers/fixtures.js';
import { postCounts } from '../helpers/post-counts.js';
import { mockApi } from '../helpers/startgg.js';
import { state } from '../../src/store.js';
import * as embeds from '../../src/embeds/index.js';
import * as tracker from '../../src/tracker/index.js';
import { autoTrack } from '../../src/tracker/index.js';
import * as startgg from '../../src/startgg/index.js';

test('tournament roll calls and placements disable mentions', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.messages = { starting: true, placements: true };
  state.players = Object.fromEntries([1, 2, 3].map((userId) => [userId, {
    userId, playerId: userId * 10, tag: `Player ${userId}`, slug: `user/player-${userId}`,
  }]));
  const entries = [1, 2, 3].map((userId) => ({
    userId, event: 'Singles', eventSlug: event.slug, entrants: 32, started: true, placement: userId, final: true,
  }));
  const sent = [];
  const channel = { send: async (payload) => sent.push(payload) };

  await tracker.postRollCall({ name: 'Local', slug: 'tournament/local', startAt: now + 1800, entries }, channel);
  await tracker.postResults({ name: 'Local', slug: 'tournament/local', startAt: now - 14 * 3600, endAt: now - 13 * 3600, entries }, channel);

  assert.equal(sent.length, 2);
  assert.deepEqual(sent.map(({ allowedMentions }) => allowedMentions), [{ parse: [] }, { parse: [] }]);
  assert.equal(sent[0].embeds[0].data.title, 'Tournament starting · Local');
  assert.equal(sent[1].embeds[0].data.title, "Tracked players' results from Local");
});

test('results list notable upset wins, including tracked vs tracked, and skip losses and small ones', () => {
  const players = {
    1: { userId: 1, playerId: 10, tag: 'Active', slug: 'user/active' },
    2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival' },
  };
  const entries = [
    { userId: 1, event: 'Singles', eventSlug: event.slug, entrants: 32, started: true, placement: 5, final: true },
    { userId: 2, event: 'Singles', eventSlug: event.slug, entrants: 32, started: true, placement: 9, final: true },
  ];
  const upset = (setId, winnerUserId, loserUserId, winnerSeed, loserSeed) => ({
    setId, winnerUserId, winnerName: players[winnerUserId].tag, winnerSeed,
    loserUserId, loserName: players[loserUserId].tag, loserSeed,
    winnerScore: 3, loserScore: 1, eventSlug: event.slug, round: 'Winners round 1', factor: 7,
  });
  // tracked vs tracked still shows as the winner's upset
  const [card] = embeds.results({ name: 'Local', slug: 'tournament/local', entries, notableUpsets: [upset('s1', 1, 2, 17, 2)] }, players);
  assert.match(card.data.description, /\*\*Notable upset:\*\*.*Active.*Rival.*seed 2.*3-1.*seed 17/);
  // nothing saved means no upset line at all
  const [plain] = embeds.results({ name: 'Local', slug: 'tournament/local', entries }, players);
  assert.doesNotMatch(plain.data.description, /Notable upset/);
});

test('the set check saves notable upset wins per tournament, and skips losses, small ones, doubles and DQs', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.players = {
    1: { ...crewPlayer, lastCheck: now - 120 },
    2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', lastCheck: now - 120 },
  };
  state.tournaments = { 5: { id: 5, name: 'Local', slug: 'tournament/local', startAt: now - 3600, endAt: now + 3600, entries: [] } };
  state.messages = {};
  state.posted = [];
  state.dqs = [];
  const major = { ...node('major-win', now - 60), state: 3 };
  major.slots[0].entrant.initialSeedNum = 17;
  major.slots[1].entrant.initialSeedNum = 2;
  // slot 0 (Active) beats slot 1, factor 7
  const small = { ...node('small-win', now - 60), state: 3 };
  // Active seeded 2 loses to seed 17: major the other way, but a loss so it stays out
  const lost = { ...node('major-loss', now - 60), state: 3, winnerId: 99 };
  lost.slots[0].entrant.initialSeedNum = 2;
  lost.slots[1].entrant.initialSeedNum = 17;
  const doubles = { ...node('doubles-win', now - 60), state: 3 };
  doubles.slots[0].entrant.initialSeedNum = 17;
  doubles.slots[0].entrant.participants.push({ player: { id: 20 } });
  doubles.slots[0].playerIds = [10, 20];
  const dq = { ...node('dq-win', now - 60), state: 3 };
  dq.slots[0].entrant.initialSeedNum = 17;
  dq.slots[0].standing.stats.score.value = -1;
  for (const set of [major, small, lost, doubles, dq]) {
    set.event = { ...event, tournament: { name: 'Local', slug: 'tournament/local' } };
  }
  mockApi(() => ({ p10: { sets: { nodes: [major, small, lost, doubles, dq] } }, p20: { sets: { nodes: [] } } }));
  await tracker.postNewSets({ send: async () => ({}) });
  const saved = state.tournaments[5].notableUpsets ?? [];
  assert.deepEqual(saved.map((upset) => upset.setId), ['major-win']);
  assert.equal(saved[0].winnerUserId, 1);
  const [card] = embeds.results(
    { name: 'Local', slug: 'tournament/local', entries: [{ userId: 1, event: 'Singles', eventSlug: event.slug, placement: 1, final: true }], notableUpsets: saved },
    state.players,
  );
  assert.match(card.data.description, /Notable upset/);
});

test('roll calls link the streams on the tournament page, and post without them if that fails', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.messages = {};
  state.players = Object.fromEntries([1, 2, 3].map((userId) => [userId, {
    userId, playerId: userId * 10, tag: `Player ${userId}`, slug: `user/player-${userId}`,
  }]));
  const entries = [1, 2, 3].map((userId) => ({ userId, event: 'Singles', eventSlug: event.slug, entrants: 32 }));
  const tournament = () => ({ id: 4, name: 'Local', slug: 'tournament/local', startAt: now + 1800, entries });
  let asked = 0;
  mockApi(({ query }) => {
    asked++;
    assert.match(query, /t4: tournament\(id: 4\) \{ streams/);
    return { t4: { streams: [{ streamName: 'localstream', streamSource: 'TWITCH' }, { streamName: 'backup', streamSource: 'YOUTUBE' }] } };
  });
  state.usage = {};
  const sent = [];
  const channel = { send: async (payload) => sent.push(payload) };
  await tracker.postRollCall(tournament(), channel);
  assert.equal(asked, 1);
  assert.match(sent[0].embeds[0].data.description, /\*\*Streams:\*\* \[twitch\.tv\/localstream\]\(https:\/\/twitch\.tv\/localstream\) · backup \(Youtube\)/);

  // start.gg failing leaves the streams out, not the roll call
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ message: 'down' }) });
  const logged = console.error;
  console.error = () => {};
  try {
    await tracker.postRollCall(tournament(), channel);
  } finally {
    console.error = logged;
  }
  assert.equal(sent.length, 2);
  assert.equal(sent[1].embeds[0].data.title, 'Tournament starting · Local');
  assert.doesNotMatch(sent[1].embeds[0].data.description, /Streams/);

  // turned off, it doesn't ask
  state.messages = { starting: false };
  asked = 0;
  mockApi(() => { asked++; return {}; });
  await tracker.postRollCall(tournament(), channel);
  assert.equal(asked, 0);
  assert.equal(sent.length, 2);
  assert.deepEqual(postCounts(), { starting: 2 });
  state.messages = {};
});

test('a stream the TO adds or takes off start.gg later gets edited into the Tournament starting post', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.messages = {};
  state.players = Object.fromEntries([1, 2, 3].map((userId) => [userId, {
    userId, playerId: userId * 10, tag: `Player ${userId}`, slug: `user/player-${userId}`,
  }]));
  const entries = [1, 2, 3].map((userId) => ({ userId, event: 'Singles', eventSlug: event.slug, entrants: 32 }));
  const tournament = { id: 4, name: 'Local', slug: 'tournament/local', startAt: now + 1800, endAt: now + 5 * 3600, entries };
  state.tournaments = { 4: tournament };
  const twitch = (...names) => names.map((streamName) => ({ streamName, streamSource: 'TWITCH' }));
  let streams = twitch('binghamton');
  let asked = 0;
  mockApi(() => { asked++; return { t4: { streams } }; });
  // a fake channel that keeps what it posted, so the edit can be read back
  const posted = new Map();
  const channel = {
    send: async (payload) => {
      const id = `m${posted.size + 1}`;
      posted.set(id, { embeds: payload.embeds.map((embed) => embed.toJSON()) });
      return { id, channelId: 'c1' };
    },
    client: { channels: { fetch: async () => ({ messages: {
      fetch: async (id) => {
        if (!posted.has(id)) throw Object.assign(new Error('Unknown Message'), { code: 10008 });
        return posted.get(id);
      },
      edit: async (id, payload) => {
        if (!posted.has(id)) throw Object.assign(new Error('Unknown Message'), { code: 10008 });
        posted.set(id, { embeds: payload.embeds.map((embed) => embed.toJSON?.() ?? embed) });
      },
    } }) } },
  };
  const lines = () => posted.get('m1').embeds[0].description.split('\n');
  await tracker.postRollCall(tournament, channel);
  assert.match(lines()[3], /^\*\*Streams:\*\* \[twitch\.tv\/binghamton\]/);

  // nothing new, so nothing edited
  await tracker.updateStartingStreams(channel);
  assert.equal(asked, 2);
  assert.match(lines()[3], /binghamton\)$/);

  // added once it's going
  tournament.startAt = now - 600;
  streams = twitch('binghamton', 'iamdoomslug');
  await tracker.updateStartingStreams(channel);
  assert.equal(lines()[3], '**Streams:** [twitch.tv/binghamton](https://twitch.tv/binghamton) · [twitch.tv/iamdoomslug](https://twitch.tv/iamdoomslug)');
  assert.equal(lines().filter((line) => line.startsWith('**Streams:**')).length, 1);
  assert.match(lines()[5], /Singles/);

  // all taken off, so the line goes
  streams = [];
  await tracker.updateStartingStreams(channel);
  assert.equal(lines()[3], '');
  assert.ok(!lines().some((line) => line.startsWith('**Streams:**')));

  // a deleted post stops being kept up
  posted.delete('m1');
  streams = twitch('binghamton');
  await tracker.updateStartingStreams(channel);
  assert.equal(tournament.startingPost, undefined);

  // over, so start.gg isn't asked
  tournament.startingPost = { ref: { channelId: 'c1', messageId: 'm1' }, streams: [] };
  tournament.endAt = now - 7 * 3600;
  tournament.startAt = now - 8 * 3600;
  asked = 0;
  await tracker.updateStartingStreams(channel);
  assert.equal(asked, 0);
  state.tournaments = {};
});

test('top 8s only come from tracked tournaments, every event with everyone in it', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.players = { 1: { ...crewPlayer }, 2: { userId: 2, playerId: 20, tag: 'Second', slug: 'user/second' } };
  const doubles = { eventId: 502, event: 'Doubles', eventSlug: 'tournament/local/event/doubles', entrants: 12, started: true, placement: 4, final: true };
  const entries = [
    { userId: 1, eventId: 501, event: 'Singles', eventSlug: event.slug, entrants: 32, started: true, placement: 5, final: true },
    { userId: 2, eventId: 501, event: 'Singles', eventSlug: event.slug, entrants: 32, started: true, placement: 9, final: true },
    { userId: 1, ...doubles },
  ];
  const finished = () => ({ name: 'Local', slug: 'tournament/local', tracked, startAt: now - 14 * 3600, endAt: now - 13 * 3600, entries });
  const standing = (placement, name, isFinal = true) => ({ placement, isFinal, entrant: { name } });
  const asked = [];
  mockApi(({ query }) => {
    asked.push(query);
    return {
      e501: { state: 'COMPLETED', standings: { nodes: [standing(1, 'Champ'), standing(2, 'Runner'), standing(3, 'Third'), standing(4, 'Fourth'),
        standing(5, 'Active'), standing(5, 'Stranger'), standing(7, 'Seventh'), standing(7, 'Also_Seventh')] } },
      e502: { state: 'ACTIVE', standings: { nodes: [standing(1, 'Team A'), standing(2, 'Team B', false)] } },
    };
  });
  const sent = [];
  const channel = { send: async (payload) => sent.push(payload) };

  // the crew's tournament that nobody tracked gets placements and no top 8
  state.messages = {};
  const untracked = { ...finished(), tracked: undefined };
  await tracker.postResults(untracked, channel);
  assert.equal(asked.length, 0);
  assert.equal(sent.length, 1);
  assert.equal(untracked.resultsPosted, true);
  assert.equal(untracked.top8Posted, true);

  for (const [messages, top8] of [[{ top8: false }, undefined]]) {
    state.messages = messages;
    sent.length = 0;
    const quiet = { ...finished(), tracked: { ...tracked, posts: { top8 } } };
    await tracker.postResults(quiet, channel);
    assert.equal(asked.length, 0);
    assert.equal(sent.length, 1);
    assert.equal(quiet.top8Posted, true);
  }

  state.messages = {};
  sent.length = 0;
  const posted = finished();
  await tracker.postResults(posted, channel);
  // one lookup for both events, and the singles event only once even with two of the crew in it
  assert.equal(asked.length, 1);
  assert.equal(asked[0].match(/e501: event/g).length, 1);
  assert.equal(sent.length, 2);
  const cards = sent[1].embeds.map((card) => card.toJSON());
  assert.deepEqual(cards.map((card) => card.author.name), ['Top 8 · Singles · 32 entrants', 'Top 8 · Doubles · 12 entrants']);
  assert.deepEqual(cards.map((card) => card.title), ['Top 8 from Local', 'Top 8 from Local']);
  assert.equal(cards[0].url, 'https://www.start.gg/tournament/local/event/singles/standings');
  assert.equal(cards[0].description, ['🥇 1st Champ', '🥈 2nd Runner', '🥉 3rd Third', '4th Fourth', '5th Active', '5th Stranger', '7th Seventh', '7th Also\\_Seventh'].join('\n'));
  assert.match(cards[1].description, /^🥇 1st Team A\n2nd Team B \(projected\)\n-# The bracket wasn't finished/);
  assert.deepEqual(sent[1].allowedMentions, { parse: [] });
  assert.equal(posted.resultsPosted, true);

  // start.gg failing posts nothing, so the next check sends both instead of repeating the placements
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ message: 'down' }) });
  sent.length = 0;
  const failed = finished();
  await assert.rejects(tracker.postResults(failed, channel), /start\.gg: down/);
  assert.equal(sent.length, 0);
  assert.equal(failed.resultsPosted, undefined);

  // 12 hours of that and the placements stop waiting on it
  const stuck = { ...finished(), startAt: now - 27 * 3600, endAt: now - 26 * 3600 };
  await tracker.postResults(stuck, channel);
  assert.equal(sent.length, 1);
  assert.match(sent[0].embeds[0].toJSON().author.name, /^Results · /);
  assert.equal(stuck.resultsPosted, true);

  // discord turning down the top 8 doesn't put the placements up a second time
  mockApi(() => ({ e501: { state: 'COMPLETED', standings: { nodes: [standing(1, 'Champ')] } } }));
  const picky = { send: async (payload) => {
    if (payload.embeds.some((card) => card.toJSON().author.name.startsWith('Top 8'))) throw new Error('Missing Permissions');
    sent.push(payload);
  } };
  sent.length = 0;
  const rejected = finished();
  await tracker.postResults(rejected, picky);
  assert.equal(sent.length, 1);
  assert.equal(rejected.resultsPosted, true);
});

test('results and the top 8 go out together as soon as the bracket is finished', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.players = { 1: { ...crewPlayer } };
  const entry = (done) => ({ userId: 1, eventId: 501, event: 'Singles', eventSlug: event.slug, entrants: 32,
    started: true, done, placement: 5, final: true });
  const standing = (placement, name) => ({ placement, isFinal: true, entrant: { name } });
  const asked = [];
  mockApi(({ query }) => {
    asked.push(query);
    return { e501: { state: 'COMPLETED', standings: { nodes: [standing(1, 'Champ'), standing(2, 'Runner')] } } };
  });
  const sent = [];
  const channel = { send: async (payload) => sent.push(payload) };

  // bracket done but the tournament hasn't ended: results and top 8 still go together
  state.messages = { top8: true };
  const live = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 2 * 3600, endAt: now + 2 * 3600, entries: [entry(true)] };
  await tracker.postResults(live, channel);
  assert.equal(sent.length, 2);
  assert.match(sent[0].embeds[0].toJSON().author.name, /^Results/);
  assert.match(sent[1].embeds[0].toJSON().author.name, /^Top 8/);
  assert.equal(live.resultsPosted, true);
  assert.equal(live.top8Posted, true);

  // the next check doesn't post it again
  await tracker.postResults(live, channel);
  assert.equal(sent.length, 2);

  // once the old placements deadline passes, neither goes out again
  sent.length = 0;
  live.startAt = now - 14 * 3600;
  live.endAt = now - 13 * 3600;
  await tracker.postResults(live, channel);
  assert.equal(sent.length, 0);
  assert.equal(live.resultsPosted, true);

  // top 8 switched off still posts results on the same bracket-finished trigger
  state.messages = { top8: false };
  asked.length = 0;
  sent.length = 0;
  const quiet = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 2 * 3600, endAt: now + 2 * 3600, entries: [entry(true)] };
  await tracker.postResults(quiet, channel);
  assert.equal(asked.length, 0);
  assert.equal(sent.length, 1);
  assert.match(sent[0].embeds[0].toJSON().author.name, /^Results/);
  assert.equal(quiet.top8Posted, true);
  assert.equal(quiet.resultsPosted, true);

  // a bracket still running checks whether its standings are actually final, but posts nothing
  state.messages = { top8: true };
  asked.length = 0;
  const running = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 2 * 3600, endAt: now + 2 * 3600, entries: [entry(false)] };
  await tracker.postResults(running, channel);
  assert.equal(asked.length, 1);
  assert.equal(sent.length, 1);
  assert.equal(running.top8Posted, undefined);

  // finished entries but an unfinished event on start.gg waits too
  mockApi(() => ({ e501: { state: 'ACTIVE', standings: { nodes: [standing(1, 'Champ')] } } }));
  const undecided = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 2 * 3600, endAt: now + 2 * 3600, entries: [entry(true)] };
  await tracker.postResults(undecided, channel);
  assert.equal(sent.length, 1);
  assert.equal(undecided.top8Posted, undefined);
});

test('final standings finish a tracked tournament after one hour without start.gg marking the event complete', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.players = { 1: { ...crewPlayer } };
  state.messages = { top8: true };
  const standing = (placement, name, isFinal = true) => ({ placement, isFinal, entrant: { name } });
  let final = true;
  mockApi(() => ({ e501: {
    state: 'ACTIVE', standings: { nodes: [standing(1, 'Champ', final), standing(2, 'Runner', final)] },
  } }));
  const sent = [];
  const channel = { send: async (payload) => sent.push(payload) };
  const tournament = {
    name: 'Smash Royale #49', slug: 'tournament/smash-royale-49', tracked,
    startAt: now - 4 * 3600, endAt: now + 4 * 3600,
    entries: [{ userId: 1, eventId: 501, event: 'Singles', eventSlug: event.slug, entrants: 32,
      started: true, done: false, placement: 5, final: true }],
  };

  await tracker.postResults(tournament, channel);
  assert.equal(sent.length, 0);
  assert.ok(tournament.fullyReportedAt);
  assert.equal(tournament.resultsPosted, undefined);

  tournament.fullyReportedAt = now - 3600;
  await tracker.postResults(tournament, channel);
  assert.equal(sent.length, 2);
  assert.equal(tournament.resultsPosted, true);
  assert.equal(tournament.top8Posted, true);

  const catchUp = { ...tournament, resultsPosted: undefined, top8Posted: undefined, fullyReportedAt: undefined, checkedAt: now - 2 * 3600 };
  sent.length = 0;
  await tracker.postResults(catchUp, channel);
  assert.equal(sent.length, 2);
  assert.equal(catchUp.resultsPosted, true);

  const running = { ...tournament, resultsPosted: undefined, top8Posted: undefined, fullyReportedAt: now - 3600 };
  final = false;
  sent.length = 0;
  await tracker.postResults(running, channel);
  assert.equal(sent.length, 0);
  assert.equal(running.fullyReportedAt, undefined);
});

test('a top 8 that fails to send is retried by the fail-safe instead of being lost', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.players = { 1: { ...crewPlayer } };
  const entries = [{ userId: 1, eventId: 501, event: 'Singles', eventSlug: event.slug, entrants: 32,
    started: true, done: true, placement: 5, final: true }];
  const standing = (placement, name) => ({ placement, isFinal: true, entrant: { name } });
  mockApi(() => ({ e501: { state: 'COMPLETED', standings: { nodes: [standing(1, 'Champ'), standing(2, 'Runner')] } } }));
  state.messages = { top8: true };
  const sent = [];
  let rejectTopEight = true;
  const channel = { send: async (payload) => {
    if (rejectTopEight && payload.embeds.some((card) => card.toJSON().author.name.startsWith('Top 8'))) throw new Error('Missing Permissions');
    sent.push(payload);
    return { id: `m${sent.length}`, channelId: 'c1' };
  } };

  // placements due but the top 8 fails on discord: placements still go out, marked for retry
  const tournament = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 14 * 3600, endAt: now - 13 * 3600, entries };
  await tracker.postResults(tournament, channel);
  assert.equal(sent.length, 1);
  assert.match(sent[0].embeds[0].toJSON().author.name, /^Results/);
  assert.equal(tournament.resultsPosted, true);
  assert.equal(tournament.top8Posted, undefined);
  assert.equal(tournament.top8Failed, true);

  // the fail-safe sends the missing top 8 once discord accepts it, without reposting placements
  rejectTopEight = false;
  sent.length = 0;
  await tracker.verifyTopEight(tournament, channel);
  assert.equal(sent.length, 1);
  assert.match(sent[0].embeds[0].toJSON().author.name, /^Top 8/);
  assert.equal(tournament.top8Posted, true);
  assert.equal(tournament.top8Failed, undefined);

  // and stays quiet afterwards
  mockApi(() => { throw new Error('already verified'); });
  sent.length = 0;
  await tracker.verifyTopEight(tournament, channel);
  assert.equal(sent.length, 0);

  // switched off it waits instead of sending, keeping the marker
  const muted = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 14 * 3600, endAt: now - 13 * 3600,
    entries, resultsPosted: true, top8Failed: true, top8FailedAt: now };
  state.messages = { top8: false };
  sent.length = 0;
  await tracker.verifyTopEight(muted, channel);
  assert.equal(sent.length, 0);
  assert.equal(muted.top8Failed, true);

  // a start.gg failure waits an hour before trying again. the one lookup is 3 requests, since a 5xx gets 2 retries
  state.messages = { top8: true };
  let fetches = 0;
  globalThis.fetch = async () => {
    fetches++;
    return { ok: false, status: 500, json: async () => ({ message: 'down' }) };
  };
  const flaky = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 14 * 3600, endAt: now - 13 * 3600,
    entries, resultsPosted: true, top8Failed: true, top8FailedAt: now };
  await assert.rejects(tracker.verifyTopEight(flaky, channel));
  assert.equal(flaky.top8Failed, true);
  await tracker.verifyTopEight(flaky, channel);
  assert.equal(fetches, 3);

  // after 3 days it gives up without sending
  const stale = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 14 * 3600, endAt: now - 13 * 3600,
    entries, resultsPosted: true, top8Failed: true, top8FailedAt: now - 4 * 86400 };
  mockApi(() => { throw new Error('should have given up'); });
  sent.length = 0;
  await tracker.verifyTopEight(stale, channel);
  assert.equal(sent.length, 0);
  assert.equal(stale.top8Failed, undefined);

  // tournaments from before the marker existed never get a second top 8
  const legacy = { name: 'Local', slug: 'tournament/local', startAt: now - 14 * 3600, endAt: now - 13 * 3600,
    entries, resultsPosted: true };
  mockApi(() => { throw new Error('legacy must not be fetched'); });
  await tracker.verifyTopEight(legacy, channel);
  assert.equal(sent.length, 0);
  assert.equal(legacy.top8Posted, undefined);
});

test('placements and the top 8 go out at 12 hours even when the TO is still reporting', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.players = { 1: { ...crewPlayer } };
  state.messages = { top8: true };
  const entries = [{ userId: 1, eventId: 501, event: 'Singles', eventSlug: event.slug, entrants: 32,
    started: true, done: false, placement: 5, final: false }];
  const standing = (placement, name, isFinal) => ({ placement, isFinal, entrant: { name } });
  mockApi(() => ({ e501: { state: 'ACTIVE', standings: { nodes: [standing(1, 'Champ', true), standing(5, 'Active', false)] } } }));
  const sent = [];
  const channel = { send: async (payload) => { sent.push(payload); return { id: `m${sent.length}`, channelId: 'c1' }; } };

  // 13 hours after the end with the bracket unfinished: no waiting for 24 hours
  const tournament = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 14 * 3600, endAt: now - 13 * 3600, entries };
  await tracker.postResults(tournament, channel);
  assert.equal(sent.length, 2);
  assert.match(sent[0].embeds[0].toJSON().author.name, /^Results/);
  assert.match(sent[0].embeds[0].toJSON().description, /\(projected\)/);
  assert.match(sent[1].embeds[0].toJSON().author.name, /^Top 8/);
  assert.match(sent[1].embeds[0].toJSON().description, /\(projected\)/);
  assert.equal(tournament.resultsPosted, true);
  assert.equal(tournament.top8Posted, true);
  assert.ok(tournament.projected);
});

test('a top 8 with nothing reported at 12 hours goes out as a new message once the event completes', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.players = { 1: { ...crewPlayer } };
  state.messages = { top8: true };
  const entries = [{ userId: 1, eventId: 501, event: 'Singles', eventSlug: event.slug, entrants: 32,
    started: true, done: false, placement: 5, final: true }];
  // start.gg keeps erroring on the top 8, so placements go out without it
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ message: 'down' }) });
  const sent = [];
  const channel = { send: async (payload) => { sent.push(payload); return { id: `m${sent.length}`, channelId: 'c1' }; } };
  const tournament = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 27 * 3600, endAt: now - 26 * 3600, entries };
  await tracker.postResults(tournament, channel);
  assert.equal(sent.length, 1);
  assert.match(sent[0].embeds[0].toJSON().author.name, /^Results/);
  assert.equal(tournament.resultsPosted, true);
  assert.equal(tournament.top8Posted, undefined);
  assert.ok(tournament.projected);

  // the TO completes the event later: the final top 8 goes out on its own
  const standing = (placement, name) => ({ placement, isFinal: true, entrant: { name } });
  mockApi(() => ({ e501: { state: 'COMPLETED', standings: { nodes: [standing(1, 'Champ'), standing(5, 'Active')] } } }));
  tournament.projected.checkedAt = now - 3601;
  sent.length = 0;
  await tracker.correctPlacements(tournament, channel);
  assert.equal(sent.length, 1);
  assert.match(sent[0].embeds[0].toJSON().author.name, /^Top 8/);
  assert.doesNotMatch(sent[0].embeds[0].toJSON().description, /projected/);
  assert.equal(tournament.top8Posted, true);
  assert.equal(tournament.projected, undefined);
});

test('a tracked tournament\'s top 8 covers every event, and waits for one that hasn\'t started until the end time', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.players = {};
  state.messages = {};
  const standing = (placement, name) => ({ placement, isFinal: true, entrant: { name } });
  const asked = [];
  mockApi(({ query }) => {
    asked.push(query);
    return Object.fromEntries([...query.matchAll(/\be(\d+): event/g)].map(([, id]) => [`e${id}`, { state: 'COMPLETED', standings: { nodes: [standing(1, `Champ ${id}`)] } }]));
  });
  const sent = [];
  const channel = { send: async (payload) => sent.push(payload) };
  // nobody from the crew entered, and doubles runs after singles
  const events = (doubles) => [
    { id: 601, name: 'Singles', slug: 'tournament/local/event/singles', state: 'COMPLETED', numEntrants: 40 },
    { id: 602, name: 'Doubles', slug: 'tournament/local/event/doubles', state: doubles, numEntrants: 12 },
  ];
  const tournament = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 4 * 3600, endAt: now + 3600, entries: [], events: events('CREATED') };
  await tracker.postResults(tournament, channel);
  assert.equal(asked.length, 0);
  assert.equal(sent.length, 0);
  assert.equal(tournament.doneAt, undefined);

  tournament.events = events('COMPLETED');
  await tracker.postResults(tournament, channel);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].embeds.map((card) => card.toJSON().author.name), ['Top 8 · Singles · 40 entrants', 'Top 8 · Doubles · 12 entrants']);
  assert.ok(tournament.doneAt);
  assert.equal(tournament.top8Posted, true);

  // one that never started, like a raffle, stops holding it back once the end time passes
  sent.length = 0;
  const raffle = { name: 'Local', slug: 'tournament/local', tracked, startAt: now - 4 * 3600, endAt: now - 60, entries: [], events: events('CREATED') };
  await tracker.postResults(raffle, channel);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].embeds.map((card) => card.toJSON().author.name), ['Top 8 · Singles · 40 entrants']);
});

test('a tracked tournament\'s crew counts registered server members but not linked-only players', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.players = { 1: { ...crewPlayer, discordId: 'active-discord' } };
  state.links = { 'linked-discord': { userId: 7, playerId: 70, tag: 'Linked', slug: 'user/linked' } };
  state.accounts = {};
  const local = { id: 5, name: 'Local', slug: 'tournament/local', startAt: now + 1800, endAt: now + 7200, entries: [], userIds: [], tracked };
  const participant = (tag, id, discordId) => ({ gamerTag: tag, user: { id, slug: `user/${tag.toLowerCase()}`, authorizations: discordId ? [{ externalId: discordId }] : [] } });
  mockApi(() => ({ tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: [
    participant('Active', 1, 'active-discord'), participant('Linked', 7), participant('Member', 8, 'member-discord'), participant('Other', 10, 'other-discord'),
    participant('Visitor', 9, 'visitor-discord'), { gamerTag: 'Added by the TO', user: null },
  ] } } }));
  const guild = { members: { fetch: async ({ user: ids }) => new Map(ids.filter((id) => ['member-discord', 'other-discord'].includes(id)).map((id) => [id, {}])) } };
  await tracker.refreshCrew(local, guild);
  // tracked players go by userIds, the rest are saved to be named
  assert.deepEqual(local.userIds, [1]);
  assert.deepEqual(local.crew, { 8: { userId: 8, slug: 'user/member', tag: 'Member' }, 10: { userId: 10, slug: 'user/other', tag: 'Other' } });

  // one tracked player, but three of the crew, so the roll call goes out and names them all
  local.entries = [1, 8, 10].map((userId) => ({ userId, event: 'Singles', eventSlug: 'tournament/local/event/singles', entrants: 32 }));
  state.messages = {};
  const sent = [];
  await tracker.postRollCall(local, { send: async (payload) => sent.push(payload) });
  assert.equal(sent.length, 1);
  assert.match(sent[0].embeds[0].data.description, /\[Active\]\(https:\/\/www\.start\.gg\/user\/active\)\n\[Member\].*\n\[Other\]/s);
  assert.doesNotMatch(sent[0].embeds[0].data.description, /Linked/);

  // start.gg failing keeps the crew it had
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ message: 'down' }) });
  const logged = console.error;
  console.error = () => {};
  try {
    await tracker.refreshCrew(local, guild);
  } finally {
    console.error = logged;
  }
  assert.deepEqual(Object.keys(local.crew), ['8', '10']);
  state.links = {};
});

test('Tournament starting lists everyone entered, server members who entered or tracked players, and skips past its limit', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Active', slug: 'user/active' } };
  const entry = (userId) => ({ userId, event: 'Singles', eventSlug: event.slug, entrants: 4 });
  // the tracked player plus two server members who registered. Visitor entered but isn't in the server
  const crew = { 8: { userId: 8, slug: 'user/member', tag: 'Member' }, 9: { userId: 9, slug: 'user/second', tag: 'Second' } };
  const local = () => ({ id: 5, name: 'Local', slug: 'tournament/local', startAt: now + 1800, entries: [1, 8, 9].map(entry), crew, tracked });
  const participant = (tag, id) => ({ gamerTag: tag, user: { id, slug: `user/${tag.toLowerCase()}`, authorizations: [] } });
  const asked = [];
  mockApi(({ query }) => {
    if (query.includes('participants(query')) {
      asked.push('participants');
      return { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: [
        participant('Active', 1), participant('Member', 8), participant('Second', 9), participant('Visitor', 20), { gamerTag: 'Added by the TO', user: null },
      ] } } };
    }
    if (query.includes('userEntrant')) {
      asked.push('entries');
      const found = Object.fromEntries([1, 8, 9, 20].filter((id) => query.includes(`u${id}:`)).map((id) => [`u${id}`, { id, isDisqualified: false, standing: null }]));
      return { tournament: { name: 'Local', events: [{ id: 50, name: 'Singles', slug: event.slug, state: 'CREATED', numEntrants: 4, ...found }] } };
    }
    return {};
  });
  const sent = [];
  const channel = { send: async (payload) => sent.push(payload) };
  const names = () => sent.at(-1).embeds[0].data.description;

  // server members who entered is the default: the tracked player and both members, and no extra lookups
  state.messages = {};
  const members = local();
  await tracker.postRollCall(members, channel);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].embeds[0].data.title, 'Tournament starting · Local');
  assert.match(names(), /^\*\*The tournament is about to start\.\*\*\n/);
  assert.match(names(), /Active.*Member.*Second/s);
  assert.doesNotMatch(names(), /Visitor/);
  assert.deepEqual(asked, []);
  assert.equal(members.rollCallPosted, true);

  // tracked players only leaves one, under the 3 it needs, so it waits in case more sign up
  state.messages = { startingList: 'tracked' };
  const trackedOnly = local();
  await tracker.postRollCall(trackedOnly, channel);
  assert.equal(sent.length, 1);
  assert.equal(trackedOnly.rollCallPosted, undefined);

  // everyone entered reads the entrant list, then each of their events
  state.messages = { startingList: 'everyone' };
  await tracker.postRollCall(local(), channel);
  assert.equal(sent.length, 2);
  assert.match(names(), /Active.*Member.*Second.*Visitor/s);
  assert.deepEqual(asked, ['participants', 'entries']);

  // 4 people past a limit of 3 skips it without asking for their events, until the limit goes up
  asked.length = 0;
  state.messages = { startingList: 'everyone', startingMax: 3 };
  const big = local();
  const logged = console.log;
  console.log = () => {};
  try {
    await tracker.postRollCall(big, channel);
  } finally {
    console.log = logged;
  }
  assert.equal(sent.length, 2);
  assert.equal(big.rollCallPosted, undefined);
  assert.deepEqual(asked, ['participants']);
  state.messages.startingMax = 4;
  await tracker.postRollCall(big, channel);
  assert.equal(sent.length, 3);
  assert.equal(big.rollCallPosted, true);

  // the limit counts the server members list the same way
  state.messages = { startingMax: 3 };
  await tracker.postRollCall(local(), channel);
  assert.equal(sent.length, 4);
  state.messages = { startingMax: 3, startingList: 'everyone' };
  // at a tournament nobody tracked, the bot only knows the tracked players, so every list is them
  const untracked = { ...local(), tracked: undefined, crew: undefined };
  await tracker.postRollCall(untracked, channel);
  assert.equal(sent.length, 4);
  assert.equal(untracked.rollCallPosted, undefined);
  state.messages = {};
});

test('auto-track by player count goes by who entered, not who helps run it or dropped out', () => {
  const now = Math.floor(Date.now() / 1000);
  const { messages, players, tournaments } = state;
  state.messages = { autoTrackPlayers: 2 };
  state.players = { 1: { userId: 1 }, 2: { userId: 2 } };
  const make = (entries) => ({ id: 7, name: 'Local', startAt: now + 3600, endAt: now + 7200, userIds: [1, 2], entries, events: [] });
  const entered = (userId, eventId) => ({ userId, eventId });
  assert.equal(autoTrack(make([])), false);
  assert.equal(autoTrack(make([entered(1, 1), entered(1, 2), entered(3, 1)])), false);
  assert.equal(autoTrack(make([entered(1, 1), entered(2, 1)])), true);
  Object.assign(state, { messages, players, tournaments });
});
