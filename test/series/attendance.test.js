// who came, how often and who came back, from entrant lists
import assert from 'node:assert/strict';
import test from 'node:test';
import { ACADEMIC } from '../../series/page/periods.mjs';
import {
  attendanceFlow, attendanceHistogram, attendanceNights, attendanceRanking, crossSeries, cumulativePlayers, histogramBuckets,
  nightsAttended, periodRetention, returnRates, seasonality,
} from '../../series/stats/attendance.mjs';
import { dstr, monthOf, yearOf } from '../../series/stats/dates.mjs';

const player = (id) => ({ id, tag: `P${id}` });
const entrant = (...ids) => ({ name: ids.map((id) => `P${id}`).join(' / '), players: ids.map(player) });
const night = (tournamentId, startAt, ids) => ({ tournamentId, startAt, entrants: ids.map((id) => entrant(id)) });
const startAtOf = (row) => row.startAt;

test('each night splits into first, second and later visits, in date order whatever order the nights come in', () => {
  const { perEvent, perYear, counts } = attendanceFlow([night(3, 300, [1, 2]), night(1, 100, [1, 2]), night(2, 200, [1, 3])], startAtOf);
  assert.deepEqual(perEvent.map((row) => [row.first, row.second, row.returning]), [[2, 0, 0], [1, 1, 0], [0, 1, 1]]);
  assert.deepEqual(counts, { 1: 3, 2: 2, 3: 1 });
  assert.deepEqual(perYear.map((year) => [year.entrants, year.first, year.second, year.returning]), [[6, 3, 2, 1]]);
  assert.deepEqual(cumulativePlayers(perEvent).map((row) => [row.newPlayers, row.total]), [[2, 2], [1, 3], [0, 3]]);
});

test('someone in several of a night\'s brackets came once', () => {
  // an off week's row holds its singles, doubles and squad strike together
  const rows = [{ tournamentId: 1, entrants: [entrant(1), entrant(1, 2), entrant(3)] }, { tournamentId: 2, entrants: [entrant(1)] }];
  assert.deepEqual(
    attendanceRanking(rows, { 1: 2 }).map((each) => [each.tag, each.events, each.wins]),
    [['P1', 2, 2], ['P2', 1, 0], ['P3', 1, 0]],
  );
  const { perEvent } = attendanceFlow(rows, (row) => row.tournamentId);
  assert.deepEqual(perEvent.map((row) => [row.entrants, row.first, row.second]), [[3, 3, 0], [1, 0, 1]]);
});

test('melee players count toward a night once, and only on nights that count', () => {
  const bracket = [{ tournamentId: 1, eventId: 10, entrants: [entrant(1)] }, { tournamentId: 2, entrants: [entrant(1)] }];
  const nights = nightsAttended(bracket, [
    { tournamentId: 1, entrants: [entrant(1), entrant(2)] },
    { tournamentId: 2, entrants: [entrant(3)] },
    // a club night with nothing but melee isn't a night of the series
    { tournamentId: 3, entrants: [entrant(1), entrant(2), entrant(3)] },
  ]);
  assert.deepEqual(attendanceRanking(nights).map((each) => [each.tag, each.events]), [['P1', 2], ['P2', 1], ['P3', 1]]);
  // the bracket rows stay as they were, for the stats about who entered the ultimate bracket
  assert.deepEqual(bracket[0].entrants, [entrant(1)]);
});

test('two tournaments on one evening are one night, and someone at both counts once', () => {
  const DAY = 86400;
  const dayOf = (startAt) => Math.floor(startAt / DAY);
  const tournaments = [
    { id: 1, name: 'Club', startAt: 100 * DAY, numAttendees: 5 },
    { id: 2, name: 'Melee next door', startAt: 100 * DAY + 60, numAttendees: 3 },
    { id: 3, name: 'Next week', startAt: 107 * DAY, numAttendees: 2 },
  ];
  const rows = [night(1, 100 * DAY, [1, 2, 3]), night(2, 100 * DAY, [1, 4]), night(3, 107 * DAY, [1])];
  assert.equal(nightsAttended(rows, [], (id) => dayOf(tournaments[id - 1].startAt)).length, 2);
  const crowds = attendanceNights(tournaments, rows, dayOf);
  // the biggest stands for the night, and one tournament alone keeps start.gg's own number
  assert.deepEqual(crowds.map((each) => [each.id, each.numAttendees, each.name]), [[1, 7, 'Club + Melee next door'], [3, 2, 'Next week']]);
});

test('the first return rate is a share of entries, and each later one a share of the stage before', () => {
  const rates = returnRates({ a: 1, b: 2, c: 3, d: 5 });
  assert.deepEqual([rates.distinct, rates.totalEntries, rates.firstTimeRate], [4, 11, 4 / 11]);
  assert.deepEqual(
    rates.stages.map((each) => [each.stage, each.players, each.conversion]),
    [[1, 4, null], [2, 3, 3 / 4], [3, 2, 2 / 3], [5, 1, 1 / 2]],
  );
  // it goes as far as the most devoted player has
  assert.deepEqual(returnRates({ a: 1, b: 25, c: 41 }).stages.map((each) => each.stage), [1, 2, 3, 5, 10, 20, 30, 40]);
  assert.equal(returnRates({}).firstTimeRate, 0);
});

test('the attendance histogram has every player once, its last section ends at the most anyone came, and nobody has a tier', () => {
  const sections = attendanceHistogram([1, 2, 5, 9, 10, 19, 20, 55].map((events) => ({ events })));
  assert.deepEqual(
    sections.map((each) => [each.label, each.players]),
    [['1', 1], ['2', 1], ['5', 1], ['6–9', 1], ['10–14', 1], ['15–19', 1], ['20–29', 1], ['50–55', 1]],
  );
  // the downloads go out with these rows as they are
  assert.deepEqual(Object.keys(sections[0]), ['label', 'min', 'max', 'players']);
  assert.deepEqual(histogramBuckets(3).map((each) => each.label), ['1', '2', '3']);
  // a bigger attendance widens the sections instead of piling up bars
  assert.deepEqual([48, 250, 450].map((most) => histogramBuckets(most).at(-1).label), ['40–48', '240–250', '420–450']);
  assert.deepEqual(attendanceHistogram([]), []);
});

test('a date is the one in Buffalo, not utc, for the day, the month and the school year', () => {
  const at = (...date) => Date.UTC(...date) / 1000;
  // wednesday night at 7pm, already thursday in utc
  assert.equal(dstr(at(2023, 10, 9)), '2023-11-08');
  // new year's eve stays in its year, and july 31st in the school year just ended
  assert.deepEqual([yearOf(at(2024, 0, 1, 2)), monthOf(at(2024, 0, 1, 2))], [2023, 11]);
  assert.deepEqual([ACADEMIC.of(at(2024, 7, 1, 2)), ACADEMIC.of(at(2024, 7, 1, 12))], [2023, 2024]);
});

test('attendance by month pools every year, and a month nothing ran in comes back empty', () => {
  const nights = [
    [2023, 0, 10], [2024, 0, 20], [2024, 8, 40],
  ].map(([year, month, numAttendees]) => ({ startAt: Date.UTC(year, month, 15) / 1000, numAttendees }));
  const months = seasonality(nights);
  assert.deepEqual(months[0], { month: 0, name: 'January', short: 'Jan', tournaments: 2, totalAttendees: 30, avgAttendees: 15 });
  assert.deepEqual(months.filter((each) => each.avgAttendees === null).length, 10);
});

test('each period says who was new, came back, returned after a gap or stopped coming', () => {
  const rows = [night(1, 100, [1, 2]), night(2, 200, [1, 3]), night(3, 300, [2, 3])];
  const periods = periodRetention(rows, startAtOf, (at) => at / 100);
  assert.deepEqual(
    periods.map((row) => [row.period, row.active, row.new, row.retained, row.back, row.lapsed]),
    [[1, 2, 2, 0, 0, 0], [2, 2, 1, 1, 0, 1], [3, 2, 0, 1, 1, 1]],
  );
});

test('the both-series list is only people in every series, matched by account and never by name', () => {
  const series = [
    {
      slug: 'a',
      winners: [{ id: '1', tag: 'Ann', wins: 2, top8: 5 }],
      entered: [{ id: '1', tag: 'Ann', events: 10 }, { id: '2', tag: 'Bo', events: 3 }, { id: 'name:X', tag: 'X', events: 9 }],
    },
    {
      slug: 'b', winners: [],
      entered: [{ id: '1', tag: 'Ann!', events: 4 }, { id: '3', tag: 'Bo', events: 7 }, { id: 'name:X', tag: 'X', events: 1 }],
    },
  ];
  assert.deepEqual(crossSeries(series), [{
    id: '1', tag: 'Ann!', names: ['Ann', 'Ann!'], series: 2, totalEvents: 14, totalWins: 2, totalTop8: 5,
    per: { a: { events: 10, wins: 2, top8: 5 }, b: { events: 4, wins: 0, top8: 0 } },
  }]);
});
