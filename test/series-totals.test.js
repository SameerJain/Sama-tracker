import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hubBundle } from '../web/build.mjs';
import { loadSeriesPlayers } from '../series/shared/player-data.mjs';
import { peopleSums, totalsOf, wholeSeries } from '../series/shared/totals.mjs';

const dayOf = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
const at = (date) => Date.parse(`${date}T23:00:00Z`) / 1000;
const entrant = (id, tag = `P${id}`) => ({ name: tag, players: [{ id, tag }] });
const night = (id, date, events = []) => ({ id, name: `Night ${id}`, slug: `tournament/night-${id}`, startAt: at(date), numAttendees: 10, events });
const bracket = (id, name, numEntrants = 4) => ({ id, name, numEntrants, slug: `tournament/x/event/${id}` });
const set = (id) => ({ id, wPlayers: [{ id: 1, tag: 'P1' }], lPlayers: [{ id: 2, tag: 'P2' }], wScore: 2, lScore: 0 });
const chars = (eventId, tournamentId, date, game, sets, gamesPlayed) => ({ eventId, tournamentId, startAt: at(date), game, eventName: `${game} Singles`, sets, games: [], gamesPlayed });

function fixture(t, files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'totals-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [file, rows] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), file.endsWith('.jsonl') ? rows.map((row) => JSON.stringify(row)).join('\n') : JSON.stringify(rows));
  }
  return dir;
}

// one club night and an old one, a melee night on the club night's date and another on its own, a casual night, and a
// misc bracket at the club night naming someone no entrant list has
const series = {
  'tournaments-events.json': [night(1, '2024-02-01', [bracket(11, 'Ultimate Singles'), bracket(12, 'Melee Singles'), bracket(13, 'Empty', 1), bracket(14, 'NASB Singles')])],
  'pre-rebrand/tournaments-events.json': [night(2, '2021-02-01', [bracket(21, 'Ultimate Singles')])],
  'melee/tournaments-events.json': [night(3, '2024-02-01', [bracket(31, 'Melee Singles')]), night(4, '2024-03-01', [bracket(41, 'Melee Singles')])],
  'one-offs/tournaments-events.json': [night(5, '2024-04-01', [bracket(51, 'Ultimate Singles')])],
  'attendance-ultimate.json': [{ tournamentId: 1, eventId: 11, entrants: [entrant(1), entrant(2)] }],
  'pre-rebrand/attendance-ultimate.json': [{ tournamentId: 2, eventId: 21, entrants: [entrant(1), entrant(3)] }],
  'melee/attendance-melee.json': [{ tournamentId: 3, eventId: 31, entrants: [entrant(2), entrant(4)] }, { tournamentId: 4, eventId: 41, entrants: [entrant(4), entrant(5)] }],
  'one-offs/attendance-ultimate.json': [{ tournamentId: 5, eventId: 51, entrants: [entrant(1), entrant(6)] }],
  'misc-standings.json': [{ eventId: 14, eventName: 'NASB Singles', startAt: at('2024-02-01'), standings: [{ placement: 1, name: 'P7', players: [{ id: 7, tag: 'P7' }] }, { placement: 2, name: 'P1', players: [{ id: 1, tag: 'P1' }] }] }],
  'chars-by-event.jsonl': [chars(11, 1, '2024-02-01', 'Ultimate', [set('a'), set('b')], 4), chars(12, 1, '2024-02-01', 'Melee', [set('c')], 2)],
  'pre-rebrand/chars-by-event.jsonl': [chars(21, 2, '2021-02-01', 'Ultimate', [set('d'), { ...set('e'), dq: true }], 2)],
  'melee/chars-by-event.jsonl': [chars(31, 3, '2024-02-01', 'Melee', [set('f')], 3), chars(41, 4, '2024-03-01', 'Melee', [set('g')], 2)],
  'one-offs/chars-by-event.jsonl': [chars(51, 5, '2024-04-01', 'Ultimate', [set('h')], 3)],
};

test('player sums show what each game adds and how many ids became one person', () => {
  const list = (game, ...ids) => ({ game, entrants: ids.map((id) => entrant(id)) });
  const sums = peopleSums([list('Ultimate', 1, 2, 3, 4, 5), list('Melee', 1, 6), list('NASB', 7, 2), list('Melee', 8)], {
    // 2 and 3 are one account, 4 is a guest with the name of 5, and 7 is a guest with the name of 1
    folded: new Map([['3', '2'], ['4', '5'], ['7', '1']]), guessed: new Map([['4', '5'], ['7', '1']]), profiles: { 1: 'user/a', 2: 'user/b', 3: 'user/b', 4: null, 5: 'user/c', 6: null, 7: null, 8: null },
  });
  assert.deepEqual(sums.byGame, [{ game: 'Ultimate', people: 3, adds: 3 }, { game: 'Melee', people: 3, adds: 2 }, { game: 'NASB', people: 2, adds: 0 }]);
  assert.equal(sums.total, 5);
  assert.equal(sums.byGame.reduce((sum, g) => sum + g.adds, 0), sums.total);
  assert.equal(sums.ids - sums.sameAccount - sums.guessedGuests, sums.total);
  assert.deepEqual([sums.ids, sums.sameAccount, sums.guessedGuests], [8, 1, 2]);
  assert.equal(sums.withAccount, 3);
});

test('the sums add to the same people as the count on a whole series, and a side bracket adds its people', (t) => {
  const withSide = { ...series, 'attendance-side.json': [{ tournamentId: 1, eventId: 15, eventName: 'Redemption Bracket', entrants: [entrant(1), entrant(8)] }] };
  const whole = wholeSeries(fixture(t, withSide), { dayOf });
  assert.equal(whole.totals.uniqueEntrants, 8);
  assert.equal(whole.sums.total, 8);
  assert.deepEqual(whole.sums.byGame.map((g) => g.game), ['Ultimate', 'Melee', 'NASB']);
  assert.equal(whole.sums.byGame.reduce((sum, g) => sum + g.adds, 0), 8);
  // it isn't a second night for someone already on that night's list, and it is a night for someone who wasn't
  assert.equal(whole.everyone.find((p) => p.id === '1').events, wholeSeries(fixture(t, series), { dayOf }).everyone.find((p) => p.id === '1').events);
  assert.equal(whole.everyone.find((p) => p.id === '8').events, 1);
});

test('the whole of a series counts each date, bracket, set and person once', (t) => {
  const whole = wholeSeries(fixture(t, series), { dayOf });
  assert.equal(whole.nights.length, 5);
  // the melee night on the club night's date is the same event
  assert.equal(whole.totals.nights, 4);
  // the bracket with one entrant never ran
  assert.equal(whole.totals.brackets, 7);
  // the DQ was never played
  assert.equal(whole.totals.sets, 7);
  assert.equal(whole.totals.games, 16);
  assert.equal(whole.totals.uniqueEntrants, 7);
  assert.deepEqual(whole.everyone.map((p) => p.id).sort(), ['1', '2', '3', '4', '5', '6', '7']);
  const player1 = whole.everyone.find((p) => p.id === '1');
  // the club night, the old night and the casual night, with the misc bracket on the club night's date adding nothing
  assert.equal(player1.events, 3);
});

test('a page\'s parts add up to its whole, each only what the ones before it did not have', (t) => {
  const { parts, totals } = wholeSeries(fixture(t, series), { dayOf });
  assert.deepEqual(parts.map((part) => part.label), ['on and off weeks', 'Melee-only events', 'Misc. Events']);
  for (const key of ['nights', 'brackets', 'sets', 'games', 'uniqueEntrants']) assert.equal(parts.reduce((sum, part) => sum + part[key], 0), totals[key], key);
  assert.deepEqual(parts.map((part) => part.nights), [2, 1, 1]);
  assert.deepEqual(parts.map((part) => part.uniqueEntrants), [3, 2, 2]);
});

test('the same tournament, bracket or set source saved twice still counts once', (t) => {
  const repeated = wholeSeries(fixture(t, {
    ...series,
    'offweek-tournaments.json': series['tournaments-events.json'],
    'one-offs/tournaments-events.json': [...series['one-offs/tournaments-events.json'], night(4, '2024-03-01', [bracket(41, 'Melee Singles')])],
    'one-offs/chars-by-event.jsonl': [...series['one-offs/chars-by-event.jsonl'], chars(41, 4, '2024-03-01', 'Melee', [set('g')], 2)],
    'one-offs/attendance-melee.json': [{ tournamentId: 4, eventId: 41, entrants: [entrant(4), entrant(5)] }],
  }), { dayOf });
  const plain = wholeSeries(fixture(t, series), { dayOf });
  assert.deepEqual(repeated.totals, plain.totals);
  assert.equal(repeated.nights.length, plain.nights.length);
});

test('merged accounts and guests are one person across folders', (t) => {
  const whole = wholeSeries(fixture(t, series), { dayOf, folded: new Map([['4', '2'], ['6', '1']]) });
  assert.equal(whole.totals.uniqueEntrants, 5);
  assert.deepEqual(whole.everyone.map((p) => p.id).sort(), ['1', '2', '3', '5', '7']);
});

test('totals read the same sources a running count does, whatever order they come in', (t) => {
  const { sources, totals } = wholeSeries(fixture(t, series), { dayOf });
  const backwards = { ...sources, tournaments: sources.tournaments.toReversed(), rows: sources.rows.toReversed(), charRows: sources.charRows.toReversed(), brackets: sources.brackets.toReversed() };
  assert.equal(totalsOf(backwards).sets, totals.sets);
  assert.equal(totalsOf(backwards).uniqueEntrants, totals.uniqueEntrants);
});

test('the hub\'s headline numbers match the whole of each series, with a person on both counted once', (t) => {
  const one = fixture(t, series);
  const two = fixture(t, {
    'tournaments-events.json': [night(9, '2024-05-01', [bracket(91, 'Ultimate Singles')])],
    'attendance-ultimate.json': [{ tournamentId: 9, eventId: 91, entrants: [entrant(1), entrant(8)] }],
  });
  const load = (slug, dir) => ({ slug, reg: { name: slug }, data: { ...loadSeriesPlayers(dir), whole: wholeSeries(dir, { dayOf }) } });
  const bundle = hubBundle([load('one', one), load('two', two)]);
  const [first, second] = bundle.series;
  assert.deepEqual([first.tournaments, first.nights, first.distinctPlayers], [5, 4, 7]);
  assert.deepEqual([second.tournaments, second.nights, second.distinctPlayers], [1, 1, 2]);
  // 7 + 2, less the one person on both
  assert.equal(bundle.players.length, 8);
  // a melee-only night and a misc-only person are on the hub too, with somewhere to link
  assert.equal(bundle.tmap[4].u, 'https://www.start.gg/tournament/night-4');
  assert.ok(bundle.players.some((p) => p.id === '7'));
  assert.ok(bundle.players.find((p) => p.id === '5').tids.includes('4'));
  // results stay with the competitive nights
  assert.deepEqual(bundle.players.find((p) => p.id === '6').placements, []);
});
