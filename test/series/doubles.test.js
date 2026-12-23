import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { doublesTeams } from '../../series/stats/doubles-teams.mjs';
import { extractDoubles, doublesAttendance, loadSeriesDoubles, readDoublesSources } from '../../series/stats/doubles.mjs';
import { doublesCard } from '../../series/page/cards/doubles.mjs';
import { backfillDoubles, backfillPlan } from '../../series/backfill/doubles.mjs';
import { putFiles, tempFolder } from '../helpers/temp-folder.js';

const players = (...ids) => ids.map((id) => ({ id, tag: `Player ${id}` }));
const event = (id, extra = {}) => ({ id, name: 'Doubles', slug: `tournament/club/event/doubles-${id}`, videogame: { id: 1386 }, ...extra });
const night = (events, extra = {}) => ({ id: 100, name: 'Club', slug: 'tournament/club', startAt: 1600000000, events, ...extra });
const standing = (placement, ids, name = ids.join(' / ')) => ({ placement, name, players: players(...ids) });
const result = (id, winner = [1, 2], loser = [3, 4], extra = {}) => ({
  id, wPlayers: players(...winner), lPlayers: players(...loser), wScore: 2, lScore: 1, ...extra,
});

test('finds doubles by all names and team evidence, uses game ids, dedupes and orders without mutation', () => {
  const tournaments = [night([
    event(3, { name: 'Dubs', startAt: 300 }), event(2, { name: '2v2', startAt: 200 }),
    event(1, { name: 'Doubles', startAt: 100, videogame: { id: '1', displayName: 'Ultimate' } }),
    event(4, { name: 'Side bracket' }), event(5, { name: 'Ultimate Singles' }),
    event(6, { videogame: { id: 39281 } }), event(7, { videogame: null }), event(null),
  ]), night([event('3')])];
  const standings = [{ eventId: 4, standings: [standing(1, [1, 2])] }];
  const before = structuredClone({ tournaments, standings });
  const rows = extractDoubles({ tournaments, standings });
  assert.deepEqual(rows.map((r) => String(r.eventId)), ['1', '2', '3', '4']);
  assert.equal(rows[0].game, 'Melee');
  assert.equal(rows[1].game, 'Ultimate');
  assert.deepEqual({ tournaments, standings }, before);
});

test('team aliases consolidate by canonical sorted ids while partner changes and games stay separate', () => {
  const tournaments = [night([event(1), event(2), event(3), event(4, { videogame: { id: 1 } })])];
  const standings = [
    { eventId: 1, standings: [standing(1, [2, 1], 'Old name')] },
    { eventId: 2, standings: [standing(1, [10, 2], 'New name')] },
    { eventId: 3, standings: [standing(1, [1, 3], 'New partner')] },
    { eventId: 4, standings: [standing(1, [1, 2], 'Melee team')] },
  ];
  const rows = extractDoubles({ tournaments, standings }, new Map([['10', '1']]));
  const teams = doublesTeams(rows);
  assert.equal(teams.length, 3);
  assert.equal(teams[0].id, '1386:1+2');
  assert.equal(teams[0].wins, 2);
  assert.equal(teams[0].name, 'Old name');
  assert.equal(teams.find((r) => r.id === '1:1+2').wins, 1);
  assert.equal(teams.find((r) => r.id === '1386:1+3').wins, 1);
  assert.ok(teams.every((r) => r.id.includes(':') && r.id.includes('+')));
});

test('team entrants and saved sets identify generically named doubles events', () => {
  const rows = extractDoubles({
    tournaments: [night([event(1, { name: 'Side bracket' }), event(2, { name: 'Teams' })])],
    sets: [{ eventId: 1, sets: [result('s')] }],
    entrants: [{ eventId: 2, entrants: [{ name: 'Team A', players: players(1, 2) }] }],
  });
  assert.deepEqual(rows.map((row) => row.eventId), [1, 2]);
  assert.equal(rows[0].recordedSets, 1);
  assert.equal(rows[1].entrants.length, 1);
});

test('records only saved team results, excludes DQs from W–L and dedupes sets', () => {
  const rows = extractDoubles({ tournaments: [night([event(1)])], sets: [
    { eventId: 1, sets: [result('a'), result('b', [3, 4], [1, 2]), result('dq', [1, 2], [3, 4], { dq: true, lScore: -1 })] },
    { eventId: '1', sets: [result('a'), result('not-doubles', [1], [2])] },
  ] });
  assert.equal(rows[0].recordedSets, 3);
  assert.deepEqual(rows[0].winners, []);
  for (const team of doublesTeams(rows)) {
    assert.equal(team.setWins, 1);
    assert.equal(team.setLosses, 1);
    assert.equal(team.recordedSets, 3);
    assert.equal(team.wins, 0);
  }
});

test('merges saved doubles metadata without requiring a tournament snapshot or assigning individual wins', () => {
  const rows = extractDoubles({ saved: [{
    eventId: 7, eventName: 'Melee dubs', gameId: 1, tournamentId: 70, tournamentName: 'Old club',
    tournamentSlug: 'tournament/old', eventSlug: 'tournament/old/event/dubs', startAt: 100,
    standings: [standing(1, [1, 2])], entrants: [{ players: players(1, 2) }], sets: [result('s')],
  }] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].game, 'Melee');
  assert.equal(rows[0].winners[0].id, '1:1+2');
  assert.equal(rows[0].eventSlug, 'tournament/old/event/dubs');
  assert.equal(doublesTeams(rows)[0].wins, 1);
});

test('missing results, unknown dates, zero entrants and projected standings stay honest', () => {
  const rows = extractDoubles({
    tournaments: [night([event(1, { state: 3, numEntrants: 0 }), event(2), event(3)], { startAt: null })],
    standings: [
      { eventId: 2, projected: true, standings: [standing(1, [1, 2])] },
      { eventId: 3, standings: [standing(1, [1, 2]), standing(1, [3, 4])] },
    ],
  });
  assert.ok(rows.every((r) => r.winners.length === 0));
  assert.equal(rows[0].numEntrants, 0);
  assert.deepEqual(doublesTeams(rows).map((r) => r.wins), [0, 0]);
  const html = doublesCard(rows);
  assert.match(html, /Date not listed/);
  assert.match(html, /Winner not saved/);
  assert.match(html, /Not collected/);
  // a phone keeps the date, tournament and winners, and the tournament link has the rest
  assert.match(html, /<table class="tx-2 lo-3 tx-4 lo-5 lo-6"/);
  assert.doesNotMatch(html, /1970-01-01|completed|unplayed/i);
});

test('renders escaped linked events, dates, games, ordered top 8 and team totals', () => {
  const rows = extractDoubles({
    tournaments: [night([event(1, { name: 'Dubs <friends>', slug: 'tournament/club/event/dubs?a=1&b=2' })], { name: 'Club <A>' })],
    standings: [{ eventId: 1, standings: [
      standing(9, [9, 10], 'Outside'), standing(7, [7, 8], 'Seventh'), standing(1, [1, 2], 'Team <A>'), standing(2, [3, 4], 'Second'),
    ] }],
    sets: [{ eventId: 1, sets: [result('s')] }],
  });
  const html = doublesCard(rows);
  assert.match(html, /id="doubles"/);
  assert.match(html, /href="https:\/\/www.start.gg\/tournament\/club\/event\/dubs\?a=1&amp;b=2">Dubs &lt;friends&gt;/);
  assert.match(html, /href="https:\/\/www.start.gg\/tournament\/club">Club &lt;A&gt;/);
  assert.match(html, /2020-09-13/);
  assert.match(html, /Ultimate/);
  assert.ok(html.indexOf('1. Team &lt;A&gt;') < html.indexOf('2. Second'));
  assert.ok(html.indexOf('2. Second') < html.indexOf('7. Seventh'));
  assert.doesNotMatch(html, /9\. Outside/);
  assert.match(html, /Team wins and set records/);
  assert.match(html, /Recorded sets/);
  // a phone drops the counts and keeps the teams, so the tables fit without scrolling sideways
  assert.match(html, /<th class="lo">Recorded sets<\/th>/);
  assert.match(html, /<th class="lo">Events recorded<\/th>/);
  assert.match(doublesCard([]), /No saved doubles events listed/);
  assert.match(html, /<p>Team records leave out DQs, but the set counts include them\./);
  assert.doesNotMatch(html, /Only brackets with saved results|actually ran/);
});

test('each game gets its own tables, with no game column to tell them apart', () => {
  const rows = extractDoubles({ tournaments: [night([event(1), event(2, { videogame: { id: 1 }, name: 'Melee Doubles' })])], standings: [
    { eventId: 1, standings: [standing(1, [1, 2], 'Ult team')] },
    { eventId: 2, standings: [standing(1, [3, 4], 'Melee team')] },
  ] });
  const html = doublesCard(rows);
  const ultimate = html.slice(html.indexOf('<h3>Ultimate doubles</h3>'), html.indexOf('<h3>Melee doubles</h3>'));
  const melee = html.slice(html.indexOf('<h3>Melee doubles</h3>'));
  assert.match(ultimate, /Ult team/);
  assert.doesNotMatch(ultimate, /Melee team/);
  assert.match(melee, /Melee team/);
  assert.doesNotMatch(melee, /Ult team/);
  assert.doesNotMatch(html, />Game<\/th>/);
  // one game's page says only its own
  assert.doesNotMatch(doublesCard(rows.filter((r) => r.game === 'Ultimate')), /Melee doubles/);
});

test('unnamed-id teams display placements but do not merge by a shared team name', () => {
  const rows = extractDoubles({ tournaments: [night([event(1), event(2)])], standings: [1, 2].map((eventId) => ({
    eventId, standings: [{ placement: 1, name: 'Same team name', players: [{ id: null, tag: 'A' }, { id: null, tag: 'B' }] }],
  })) });
  assert.equal(rows[0].winners[0].name, 'Same team name');
  assert.deepEqual(doublesTeams(rows), []);
  assert.match(doublesCard(rows), /1\. Same team name/);
});

test('attendance unions both games with singles once per canonical person and local date', () => {
  const ts = 1600000000;
  const rows = extractDoubles({ tournaments: [night([event(1), event(2, { videogame: { id: 1 } })])], entrants: [
    { eventId: 1, entrants: [{ players: players(1, 2) }] },
    { eventId: 2, entrants: [{ players: players(10, 3) }] },
  ] });
  const others = [{ eventId: 99, tournamentId: 101, startAt: ts + 3600, entrants: [{ players: players(1, 4) }] },
    { eventId: 100, tournamentId: 102, startAt: ts + 86400, entrants: [{ players: players(1) }] }];
  const attendance = doublesAttendance(rows, others, { folded: new Map([['10', '1']]) });
  assert.equal(attendance.length, 2);
  assert.deepEqual(attendance[0].entrants.flatMap((e) => e.players.map((p) => p.id)).sort(), ['1', '2', '3', '4']);
  assert.equal(attendance[1].entrants.length, 1);
  assert.equal(attendance[0].standings, undefined);
  assert.deepEqual(doublesAttendance(extractDoubles({ tournaments: [night([event(3)])] }), []), []);
  const finished = { tournaments: [night([event(1)])], standings: [{ eventId: 1, standings: [standing(1, [1, 2])] }] };
  assert.deepEqual(doublesAttendance(extractDoubles(finished), []), []);
  const [counted] = doublesAttendance(
    extractDoubles({ ...finished, entrants: [{ eventId: 1, entrants: [{ players: players(1, 2) }] }] }),
    [],
  );
  assert.equal(counted.standings, undefined);
  assert.equal(counted.winners, undefined);
});

test('loader includes every research folder, reuses event-level attendance and avoids pooled attribution', (t) => {
  const dir = tempFolder(t);
  for (const [i, folder] of ['', 'pre-rebrand', 'melee', 'one-offs'].entries()) {
    const target = path.join(dir, folder);
    putFiles(target, { 'tournaments-events.json': [night([event(i + 1, { videogame: { id: i === 2 ? 1 : 1386 } })], { id: i + 10 })] });
  }
  putFiles(dir, { 'attendance-offweek.json': [
    { tournamentId: 10, eventIds: [1, 9], entrants: [{ players: players(20, 21) }] },
    { tournamentId: 11, eventIds: [2], entrants: [{ players: players(1, 2) }] },
  ] });
  putFiles(dir, {
    'doubles.json': { tournaments: [night([event(5)], { id: 15 })], events: [{ eventId: 5, standings: [standing(1, [1, 2])] }] },
  });
  const rows = loadSeriesDoubles(dir);
  assert.deepEqual(rows.map((r) => r.eventId), [1, 2, 3, 4, 5]);
  assert.equal(rows[0].entrantsCollected, false);
  assert.equal(rows[1].entrantsCollected, true);
  assert.equal(rows[2].game, 'Melee');
  assert.equal(rows[4].winners.length, 1);
});

test('backfill reuses results, discovers missing metadata, fetches only missing fields and resumes', async (t) => {
  const dir = tempFolder(t);
  putFiles(dir, { 'tournaments-events.json': [night([event(1)])] });
  putFiles(dir, { 'offweek-tournaments.json': [{ id: 200, name: 'Off week', startAt: 100 }] });
  putFiles(dir, { 'standings.json': [{ eventId: 1, standings: [standing(1, [1, 2])] }] });
  putFiles(dir, { 'attendance-melee.json': [{ eventId: 1, entrants: [{ players: players(1, 2) }] }] });
  putFiles(dir, { 'chars-by-event.jsonl': [{ eventId: 1, sets: [result('saved')] }] });
  const calls = [];
  const api = {
    getEvents: async (id) => { calls.push(['events', id]); return [event(2, { videogame: { id: 1 } })]; },
    getTop8: async (id) => { calls.push(['standings', id]); return [standing(1, [3, 4])]; },
    getSetResults: async (id) => { calls.push(['sets', id]); throw new Error('interrupted'); },
    getEntrants: async (id) => { calls.push(['entrants', id]); return [{ players: players(3, 4) }]; },
  };
  const plan = backfillPlan(dir);
  assert.equal(plan.metadata, 1);
  assert.deepEqual(plan.missing, { standings: 0, sets: 0, entrants: 0 });
  await assert.rejects(backfillDoubles(dir, { api }), /interrupted/);
  const partial = JSON.parse(readFileSync(path.join(dir, 'doubles.json'), 'utf8'));
  assert.equal(partial.tournaments.find((r) => r.id === 200).events[0].id, 2);
  assert.equal(partial.events.find((r) => r.eventId === 2).standings.length, 1);
  api.getSetResults = async (id) => { calls.push(['sets', id]); return [result('new')]; };
  await backfillDoubles(dir, { api });
  assert.deepEqual(calls, [['events', 200], ['standings', 2], ['sets', 2], ['sets', 2], ['entrants', 2]]);
  const count = calls.length;
  await backfillDoubles(dir, { api });
  assert.equal(calls.length, count);
  assert.equal(loadSeriesDoubles(dir).length, 2);
  assert.equal(backfillPlan(dir).minimumRequests, 0);
});

test('checked empty results are resumable and do not imply a completed bracket', async (t) => {
  const dir = tempFolder(t);
  putFiles(dir, { 'tournaments-events.json': [night([event(1)], { startAt: 100, endAt: 200 })] });
  const calls = [];
  const api = Object.fromEntries(
    ['getTop8', 'getSetResults', 'getEntrants'].map((method) => [
      method,
      async () => {
        calls.push(method);
        return [];
      },
    ]),
  );
  await backfillDoubles(dir, { api, now: () => 300 });
  await backfillDoubles(dir, { api, now: () => 400 });
  assert.equal(calls.length, 3);
  const row = loadSeriesDoubles(dir)[0];
  assert.equal(row.setsCollected, true);
  assert.equal(row.recordedSets, 0);
  assert.deepEqual(row.winners, []);
});

test('empty pre-event results are checked again after the tournament', async (t) => {
  const dir = tempFolder(t);
  putFiles(dir, { 'tournaments-events.json': [night([event(1)], { startAt: 100, endAt: 200 })] });
  let calls = 0;
  const api = Object.fromEntries(
    ['getTop8', 'getSetResults', 'getEntrants'].map((method) => [
      method,
      async () => {
        calls++;
        return [];
      },
    ]),
  );
  await backfillDoubles(dir, { api, now: () => 50 });
  await backfillDoubles(dir, { api, now: () => 300 });
  await backfillDoubles(dir, { api, now: () => 400 });
  assert.equal(calls, 6);
});

test('projected standings need fetching and doubles set pages use the smaller team page size', async (t) => {
  const dir = tempFolder(t);
  putFiles(dir, { 'tournaments-events.json': [night([event(1)])] });
  putFiles(dir, { 'standings.json': [{ eventId: 1, projected: true, standings: [standing(1, [1, 2])] }] });
  const calls = [];
  await backfillDoubles(dir, { api: {
    getTop8: async (id) => { calls.push(['top', id]); return [standing(1, [3, 4])]; },
    getSetResults: async (id, perPage) => { calls.push(['sets', id, perPage]); return []; },
    getEntrants: async () => [],
  } });
  assert.deepEqual(calls, [['top', 1], ['sets', 1, 30]]);
  assert.equal(loadSeriesDoubles(dir)[0].winners[0].id, '1386:3+4');
});

test('saved MNSB and UB metadata include every named Ultimate and Melee doubles event', () => {
  for (const slug of ['monday-night-smashball', 'ub-smash-royale']) {
    const dir = `series/data/${slug}`;
    const sources = readDoublesSources(dir);
    const rows = extractDoubles(sources);
    const ids = new Set(rows.map((row) => String(row.eventId)));
    assert.equal(ids.size, rows.length);
    assert.ok(rows.every((row) => [1, 1386].includes(row.gameId)));
    for (const tournament of sources.tournaments) for (const bracket of tournament.events ?? []) {
      if (['1', '1386'].includes(String(bracket.videogame?.id)) && /doubles|dubs|2v2/i.test(bracket.name)) {
        assert.ok(ids.has(String(bracket.id)), `${slug}: missing event ${bracket.id}`);
      }
    }
  }
});
