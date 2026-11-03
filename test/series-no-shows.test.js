import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { doublesAttendance } from '../series/shared/doubles.mjs';
import { dqOnlyNights, loadDqNights, NO_SHOW_CHECKS } from '../series/shared/no-shows.mjs';
import { loadSeriesPlayers } from '../series/shared/player-data.mjs';
import { peopleSums, wholeSeries } from '../series/shared/totals.mjs';
import { backfillNoShows } from '../series/backfill-no-shows.mjs';

const DAY = 86400;
const player = (id) => ({ id, tag: `P${id}` });
const entrant = (id) => ({ name: `P${id}`, players: [player(id)] });
const list = (tournamentId, ...ids) => ({ tournamentId, eventId: tournamentId * 10, entrants: ids.map(entrant) });
const set = (winner, loser, dq = false) => ({ wPlayers: [player(winner)], lPlayers: [player(loser)], dq });
const setRow = (tournamentId, ...sets) => ({ tournamentId, eventId: tournamentId * 10, sets });
// each night its own date, in the middle of the day so the date can't slip
const night = (id, startAt = id * DAY + DAY / 2) => ({ id, name: `Night ${id}`, slug: `tournament/${id}`, startAt, numAttendees: 4, events: [] });
const dayOf = (at) => String(Math.floor(at / DAY));
const dates = (map, person) => [...(map.get(person) ?? [])];

test('a night goes only when a DQ is all someone did that date', () => {
  const nights = dqOnlyNights({
    nights: [night(1), night(2), night(3)], dayOf,
    lists: [list(1, 1, 2, 3, 4, 5), list(2, 1, 2, 4), list(3, 2)],
    setRows: [setRow(1, set(1, 2), set(1, 3, true), set(4, 5, true)), setRow(2, set(9, 1, true), set(9, 2, true))],
    standings: [{ tournamentId: 1, standings: [{ placement: 7, players: [player(5)] }, { placement: 33, players: [player(3)] }] }],
  });
  // 1 played on night 1 and only got DQed on night 2, so night 2 goes and night 1 stays
  assert.deepEqual(dates(nights, '1'), ['2']);
  // 2 has a real set, a DQ, and a night with no set either way, which isn't a DQ
  assert.deepEqual(dates(nights, '2'), ['2']);
  // only a DQ, and 33rd isn't a top 8
  assert.deepEqual(dates(nights, '3'), ['1']);
  // winning by DQ is still only a DQ
  assert.deepEqual(dates(nights, '4'), ['1']);
  // a top 8 that night keeps it, since the winners cards name them
  assert.equal(nights.has('5'), false);
});

test('a date is one evening, so a real set at the other tournament that date keeps the night', () => {
  const sameDay = { ...night(2), startAt: night(1).startAt + 60 };
  const nights = dqOnlyNights({ nights: [night(1), sameDay], lists: [list(1, 1), list(2, 1)], setRows: [setRow(1, set(9, 1, true)), setRow(2, set(1, 9))], dayOf });
  assert.equal(nights.has('1'), false);
});

test('one account only getting DQed never takes away a person who played on another', () => {
  // 2 and 3 are accounts of 1. 2 played on its night, and 1 and 3 only got DQed on theirs
  const personOf = (id) => (['2', '3'].includes(String(id)) ? '1' : String(id));
  const nights = dqOnlyNights({ nights: [night(1), night(2), night(3)], dayOf, lists: [list(1, 1), list(2, 2), list(3, 3)], setRows: [setRow(1, set(9, 1, true)), setRow(2, set(2, 9)), setRow(3, set(9, 3, true))], personOf });
  // they lose the nights they didn't play, and keep the person
  assert.deepEqual(dates(nights, '1').sort(), ['1', '3']);
  assert.equal(nights.has('2'), false);
});

test('a real set no list has still means they played, so they keep their nights', () => {
  const nights = dqOnlyNights({ nights: [night(1), night(2)], dayOf, lists: [list(1, 1)], setRows: [setRow(1, set(9, 1, true)), setRow(2, set(1, 9))] });
  assert.equal(nights.has('1'), false);
});

function fixture(t, files) {
  const root = mkdtempSync(path.join(tmpdir(), 'no-shows-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (file, value) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), file.endsWith('.jsonl') ? value.map((row) => JSON.stringify(row)).join('\n') : JSON.stringify(value));
  };
  write('series/series.json', { one: { researchDir: 'research/one' }, two: { researchDir: 'research/two' } });
  write('series/player-aliases.json', {});
  for (const [file, value] of Object.entries(files)) write(file, value);
  return root;
}

test('it looks across every series and at the sets only the checks know about', (t) => {
  const root = fixture(t, {
    'research/one/tournaments-events.json': [night(1), night(3)],
    'research/one/attendance-ultimate.json': [list(1, 1, 2, 3), list(3, 4)],
    'research/one/chars-by-event.jsonl': [setRow(1, set(3, 1, true), set(3, 2, true)), setRow(3, set(9, 4, true))],
    'research/two/tournaments-events.json': [night(2)],
    'research/two/attendance-ultimate.json': [list(2, 2, 3)],
    'research/two/chars-by-event.jsonl': [setRow(2, set(2, 3))],
    // 4 played a bracket that night nobody saved the sets of
    [NO_SHOW_CHECKS]: { checkedEvents: [31], setRows: [{ eventId: 31, tournamentId: 3, sets: [set(4, 9)] }] },
  });
  const nights = loadDqNights(root, ['research/one', 'research/two'].map((dir) => path.join(root, dir)));
  // 1 only got DQed. 2 and 3 only got DQed in this series, and played in the other one on a different night
  assert.deepEqual([...nights.keys()].sort(), ['1', '2', '3']);
  for (const person of ['1', '2', '3']) assert.equal(dates(nights, person).length, 1, person);
  assert.equal(nights.has('4'), false);
});

test('the checks ask about each unsaved bracket once, and wait on a night that can still change', async (t) => {
  const withEvents = (id, startAt, ...events) => ({ ...night(id, startAt), events });
  const root = fixture(t, {
    'research/one/tournaments-events.json': [
      withEvents(1, 1000, { id: 10, numEntrants: 8 }, { id: 11, numEntrants: 8 }, { id: 12, numEntrants: 1 }),
      withEvents(3, 999000, { id: 30, numEntrants: 8 }),
    ],
    'research/one/offweek-tournaments.json': [night(2, 2000)],
    'research/one/attendance-offweek.json': [{ tournamentId: 2, eventIds: [20, 21], entrants: [entrant(1)] }],
    'research/one/chars-by-event.jsonl': [{ tournamentId: 1, eventId: 10, sets: [set(1, 2)] }, { tournamentId: 2, eventId: 21, sets: [set(1, 2)] }],
  });
  const asked = [];
  const api = { getSetResults: async (id) => { asked.push(id); return id === 11 ? [{ wPlayers: [{ id: 1, tag: 'P1' }], lPlayers: [{ id: 7, tag: 'P7' }], wScore: 2, lScore: 0, dq: false }] : []; } };
  assert.equal(await backfillNoShows(root, { api, now: 1000000 }), 2);
  // 10 and 21 have their sets saved, 12 had nobody to play, and night 3 is too recent. an off week's list names its brackets
  assert.deepEqual(asked.sort(), [11, 20]);
  const saved = JSON.parse(readFileSync(path.join(root, NO_SHOW_CHECKS), 'utf8'));
  assert.deepEqual(saved.checkedEvents.sort(), [11, 20]);
  // only ids, and a bracket with no sets only gets marked as asked
  assert.deepEqual(saved.setRows, [{ eventId: 11, tournamentId: 1, sets: [{ wPlayers: [{ id: 1 }], lPlayers: [{ id: 7 }], dq: false }] }]);
  assert.equal(await backfillNoShows(root, { api, now: 1000000 }), 0);
  assert.equal(asked.length, 2);
});

test('a DQ-only night is off someone\'s events, and the sums still add up', (t) => {
  const dqNights = new Map([['1', new Set(['1'])], ['3', new Set(['1', '2'])]]);
  const one = night(1).startAt, two = night(2).startAt;
  const rows = doublesAttendance([], [{ tournamentId: 1, startAt: one, entrants: [entrant(1), entrant(2), entrant(3)] }, { tournamentId: 2, startAt: two, entrants: [entrant(1), entrant(3)] }], { dayOf, leaveOut: dqNights });
  assert.deepEqual(rows.map((row) => row.entrants.map((e) => e.players[0].id)), [['2'], ['1']]);

  const sums = peopleSums([
    { game: 'Ultimate', startAt: one, entrants: [entrant(1), entrant(2), entrant(3)] },
    { game: 'Melee', startAt: two, entrants: [entrant(1), entrant(3), entrant(4)] },
  ], { dqNights, dayOf, folded: new Map([['4', '2']]) });
  // 1 stays for night 2, and 3 is gone from both
  assert.equal(sums.total, 2);
  assert.equal(sums.dqOnly, 1);
  assert.deepEqual(sums.byGame, [{ game: 'Melee', people: 2, adds: 2 }, { game: 'Ultimate', people: 1, adds: 0 }]);
  assert.equal(sums.ids - sums.sameAccount - sums.guessedGuests - sums.dqOnly, sums.total);

  const root = fixture(t, {
    'research/one/tournaments-events.json': [night(1), night(2)],
    'research/one/attendance-ultimate.json': [list(1, 1, 2, 3), list(2, 1, 3)],
    'research/one/standings.json': [],
  });
  const dir = path.join(root, 'research/one');
  const whole = wholeSeries(dir, { dqNights, dayOf });
  assert.equal(whole.totals.uniqueEntrants, 2);
  assert.equal(whole.sums.total, 2);
  assert.deepEqual(whole.everyone.map((p) => [p.id, p.events]).sort(), [['1', 1], ['2', 1]]);
  // this one reads dates in Buffalo, which the middle of a utc day is the same date as
  const buffalo = new Date(one * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const players = loadSeriesPlayers(dir, { dqNights: new Map([['1', new Set([buffalo])]]) });
  assert.deepEqual(players.attendance.map((p) => [p.id, p.eventsEntered]).sort(), [['1', 1], ['2', 1], ['3', 2]]);
  assert.equal(loadSeriesPlayers(dir).attendance.find((p) => p.id === '1').eventsEntered, 2);
});

test('someone kept for playing on another account keeps that night, and only loses the one they got DQed on', (t) => {
  const root = fixture(t, {
    'research/one/tournaments-events.json': [night(1), night(2)],
    'research/one/attendance-ultimate.json': [list(1, 1, 9), list(2, 2, 9)],
    'research/one/chars-by-event.jsonl': [setRow(1, set(9, 1, true)), setRow(2, set(2, 9))],
  });
  const dir = path.join(root, 'research/one');
  const folded = new Map([['2', '1']]);
  const dqNights = loadDqNights(root, [dir], folded);
  const whole = wholeSeries(dir, { folded, dqNights, dayOf: (at) => new Date(at * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) });
  assert.equal(whole.everyone.find((p) => p.id === '1').events, 1);
  assert.equal(whole.sums.total, 2);
  assert.equal(whole.sums.dqOnly, 0);
  assert.equal(whole.sums.sameAccount, 1);
});
