// the long view: each year's events, home and characters, and which numbered series a night belongs to
import assert from 'node:assert/strict';
import test from 'node:test';
import { VIEWER } from '../../series/configs.mjs';
import { homeOf, movers, numberedRuns, overTime } from '../../series/page/history.mjs';

const when = (year) => Date.UTC(year, 9, 15, 23) / 1000;
const night = (id, name, year, numAttendees = 10) => ({ id, name, startAt: when(year) + id, numAttendees });

test('each year has its events, average and usual home, and characters only with enough games reported', () => {
  const [union, commons] = ['Student Union, Buffalo', '45 Lee Rd, Amherst'];
  const tournaments = [
    [2020, 10, union], [2020, 20, union], [2020, 30, union], [2023, 40, commons], [2023, 50, commons], [2023, 60, commons, true],
  ].map(([year, crowd, venueAddress, isOnline], id) => ({ ...night(id, 'Night', year, crowd), venueAddress, isOnline }));
  const games = (year, name, count) => ({
    startAt: when(year),
    games: Array.from({ length: count }, () => ({ wChar: name, lChar: 'Mario' })),
  });
  // 2021 has a few games reported and no night
  const { years, counted, characters } = overTime({
    tournaments, charRows: [games(2020, 'Fox', 60), games(2021, 'Fox', 3), games(2023, 'Sora', 60)],
    periodOf: (startAt) => new Date(startAt * 1000).getUTCFullYear(), homeNames: { '45 Lee Rd': 'The Commons' },
  });
  assert.deepEqual(years.map((year) => [year.period, year.nights, year.avgAttendance, year.home]), [
    [2020, 3, 20, 'Student Union'], [2021, 0, 0, null], [2023, 3, 50, 'The Commons'],
  ]);
  assert.deepEqual(counted, [2020, 2023]);
  assert.deepEqual(characters.map((each) => [each.name, each.shares]), [
    ['Mario', { 2020: 0.5, 2023: 0.5 }], ['Fox', { 2020: 0.5, 2023: 0 }], ['Sora', { 2020: 0, 2023: 0.5 }],
  ]);
});

test('a night\'s home is its building when someone named the address, and N/A for a bare zip', () => {
  const { homeNames } = VIEWER['ub-smash-royale'];
  const homes = ['150 Mary Talbert Way', 'Mary Talbert Way #150', 'Buffalo, NY 14260, USA'].map((venueAddress) =>
    homeOf({ venueAddress }, homeNames),
  );
  assert.deepEqual(homes, ['Student Union', 'Student Union', 'N/A']);
  assert.deepEqual([homeOf({ isOnline: true }), homeOf({ venueName: 'The Hall' }), homeOf({})], ['Online', 'The Hall', 'Unknown']);
});

test('the shares chart starts on characters that peaked in the middle, then ones that held steady', () => {
  const characters = Object.entries({
    Rise: [0.1, 0.5, 0.1], Flat: [0.2, 0.2, 0.2], Gone: [0.3, 0.1, 0], 'Random Character': [0.1, 0.9, 0.1],
  }).map(([name, shares]) => ({ name, shares: Object.fromEntries(shares.map((share, i) => [2020 + i, share])) }));
  assert.deepEqual(movers(characters, [2020, 2021, 2022]), ['Rise', 'Flat']);
  assert.deepEqual(movers(characters, [2020, 2021]), []);
});

test('a night joins the first series its name fits, one with no number is one past the last, and a new series makes itself', () => {
  const runs = numberedRuns(
    [
      night(1, 'Club #5', 2020), night(2, 'Club Finale', 2021, 20), night(3, 'Royale #1', 2022, 30),
      night(4, 'Unrelated', 2022), night(5, 'Week 2 of Things', 2023), night(6, 'New Weekly #1', 2027),
      night(7, 'New Weekly #2', 2027), night(8, 'Lonely #9', 2027),
    ],
    [
      { name: 'Club', season: 'A', re: /club/i },
      { name: 'Royale', season: 'B', re: /royale/i },
      { name: 'Empty', season: 'C', re: /nothing/i },
      { name: 'Things', season: 'D', re: /things/i, from: '2023-01-01' },
    ],
  );
  assert.deepEqual(runs.map((run) => [run.name, run.season, run.nights.map((each) => each.number), run.avgAttendance]), [
    ['Club', 'A', [5, 6], 15], ['Royale', 'B', [1], 30], ['Things', 'D', [2], 10], ['New Weekly', '2027', [1, 2], 10],
  ]);
});

test('a game\'s name or a pot bonus in a title isn\'t the night\'s number', () => {
  // SF6 once read as #6, which dropped the MNSB chart for a night
  const titles = [
    'Monday Night Smashball @ Heart of The Game 66', 'Monday Night Smashball @ Heart of The Game ft. Ult, SF6',
    'Monday Night Smashball @Heart of The Game 68 ft. Ult,Melee,SF6', 'Monday Night SmashBall @HOTG #85 ft. Ult&SF6',
    'SmashBall 146 Holiday Party $250 pot bonus!!!!', 'Monday Night SmashBall $100 pot bonus', 'Monday Night Smash Ball ft. SF6 148',
  ];
  const [run] = numberedRuns(titles.map((title, id) => night(id, title, 2024)), VIEWER['monday-night-smashball'].numberedSeries);
  assert.deepEqual(run.nights.map((each) => each.number), [66, 67, 68, 85, 146, 147, 148]);
});
