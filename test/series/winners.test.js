// who wins, how surprising it was, and two players' record against each other
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDoubles } from '../../series/stats/entrants.mjs';
import { headToHead } from '../../series/stats/head-to-head.mjs';
import {
  favourites, firstTournamentWins, hasTop8, streaksFromStandings, top8Rates, top8Trend, winnersFromStandings, winSpread,
} from '../../series/stats/winners.mjs';

const person = (id) => ({ id, tag: `P${id}` });
const placed = (id, placement) => ({ name: `P${id}`, placement, players: [person(id)] });
// a bracket these ids placed in, best first
const bracket = (eventId, startAt, ids = [1, 2], more = {}) => ({
  eventId, tournamentId: eventId, eventName: 'Ultimate Singles', startAt, standings: ids.map((id, i) => placed(id, i + 1)), ...more,
});
const entrantsOf = ({ eventId, tournamentId, standings }, ...others) => ({
  eventId, tournamentId, entrants: [...standings, ...others.map((id) => placed(id))].map(({ name, players }) => ({ name, players })),
});
// every one of these is a doubles bracket, two by name and one only by who's in it
const teams = bracket(13, 200);
teams.standings[1].players.push(person(3));
const DOUBLES = [
  bracket(11, 50, [2, 1], { eventName: 'Ultimate DOUBLES' }), bracket(12, 60, [2, 1], { eventName: 'Ultimate dubs' }),
  teams,
];

test('winners count each place up to 8th, whatever places a bracket gave out', () => {
  const row = bracket(1, 100);
  row.standings = [1, 2, 3, 4, 5, 5, 7, 7, 9, 6, 8].map((place, i) => placed(i + 1, place));
  const players = Object.fromEntries(winnersFromStandings([row]).map((player) => [player.id, player]));
  assert.deepEqual(
    [players[1].wins, players[2].seconds, players[3].thirds, players[4].fourths, players[5].fifths, players[7].sevenths],
    [1, 1, 1, 1, 1, 1],
  );
  assert.deepEqual([players[9].top8, players[10].top8, players[11].top8], [0, 1, 1]);
});

test('a win streak tied with the 5th longest stays on the list, but 2 in a row only fills it', () => {
  const lengths = (...winners) => streaksFromStandings(winners.map((id, i) => bracket(i, i, [id]))).map((run) => run.n);
  // 9 wins once between each run
  assert.deepEqual(lengths(1, 1, 1, 9, 2, 2, 2, 9, 3, 3, 3, 9, 4, 4, 4, 9, 5, 5, 5, 9, 6, 6, 6), [3, 3, 3, 3, 3, 3]);
  assert.deepEqual(lengths(1, 1, 9, 2, 2, 9, 3, 3, 9, 4, 4, 9, 5, 5, 9, 6, 6), [2, 2, 2, 2, 2]);
  assert.deepEqual(lengths(2, 2, 9, 1, 1, 1, 1), [4, 2]);
});

test('a first tournament win is the first main bracket someone won, never a redemption bracket', () => {
  const rows = firstTournamentWins([
    bracket(1, 10, [1], { eventName: 'Redemption' }), bracket(2, 20, [2]), bracket(3, 30, [1]),
    bracket(4, 40, [1], { eventName: 'Redemption Bracket' }), bracket(5, 50, [1]),
  ]);
  assert.deepEqual(rows.map((row) => [row.id, row.startAt, row.wins]), [['1', 30, 2], ['2', 20, 1]]);
});

test('top 8 rates are out of everything someone entered, by period too', () => {
  const standings = [bracket(1, 100), bracket(2, 200, [2])];
  const rows = [entrantsOf(standings[0]), entrantsOf(standings[1], 1, 3)];
  assert.deepEqual(
    top8Rates(standings, rows).map((each) => [each.tag, each.entered, each.top8, each.wins]),
    [['P2', 2, 2, 1], ['P1', 2, 1, 1], ['P3', 1, 0, 0]],
  );
  const { periods, players } = top8Trend(standings, rows, (at) => at);
  assert.deepEqual(periods, [100, 200]);
  assert.deepEqual(players.find((each) => each.tag === 'P1').per, {
    100: { entered: 1, top8: 1, wins: 1, top8Rate: 1 }, 200: { entered: 1, top8: 0, wins: 0, top8Rate: 0 },
  });
});

test('the favourite is whoever there won most in the year before, and each year adds up how they did', () => {
  const standings = [bracket(1, 100, [1]), bracket(2, 200, [2, 1]), bracket(3, 300, [1, 2]), bracket(4, 400, [1, 2]), bracket(5, 500, [3])];
  const results = favourites(standings, standings.slice(0, 4).map((row) => entrantsOf(row)));
  // nobody has won anything yet, 2 beat a past winner, they were level, 1 was ahead, and the last has no entrant list
  assert.deepEqual(results.map((row) => row.outcome), ['open', 'upset', 'favourite', 'favourite', 'unknown']);
  assert.deepEqual(results.map((row) => row.firstWin), [true, true, false, false, true]);
  const [year] = winSpread(results, () => 2026);
  assert.deepEqual([year.nights, year.champions, year.firstWins, year.favourite, year.upset, year.top.tag], [5, 3, 3, 2, 1, 'P1']);
});

test('doubles never reach a singles stat, whether the name says so or only who was in it', () => {
  const solo = [bracket(1, 100), bracket(2, 300), bracket(3, 500, [2, 1])];
  const all = [...DOUBLES, ...solo];
  const rows = all.map((row) => entrantsOf(row));
  assert.ok(DOUBLES.every((row) => isDoubles(row) && !hasTop8(row)));
  assert.deepEqual(winnersFromStandings(all), winnersFromStandings(solo));
  assert.deepEqual(firstTournamentWins(all), firstTournamentWins(solo));
  assert.deepEqual(streaksFromStandings(all), streaksFromStandings(solo));
  assert.deepEqual(favourites(all, rows), favourites(solo, rows));
  assert.deepEqual(top8Rates(all, rows), top8Rates(solo, rows));
  // here only the entrant list gives it away
  const [row] = solo;
  const list = entrantsOf(row);
  list.entrants[1].players.push(person(3));
  assert.deepEqual([top8Rates([row], [list]), top8Trend([row], [list], (at) => at).players, favourites([row], [list])], [[], [], []]);
});

test('a record counts every singles set once, with games from its score and nothing from a DQ or doubles', () => {
  const [ann, bo] = [{ id: 1, tag: 'Ann' }, { id: 2, tag: 'Bo' }];
  const pairs = headToHead([
    { startAt: 100, wPlayers: [ann], lPlayers: [bo], wScore: 2, lScore: 0 },
    { startAt: 200, wPlayers: [bo], lPlayers: [ann], wScore: 3, lScore: 2 },
    // no score is still a set, with no games
    { startAt: 250, wPlayers: [ann], lPlayers: [bo], wScore: null, lScore: null },
    { startAt: 300, wPlayers: [ann], lPlayers: [bo], wScore: 0, lScore: -1, dq: true },
    { startAt: 400, wPlayers: [ann, person(3)], lPlayers: [bo], wScore: 2, lScore: 1 },
    { startAt: 400, wPlayers: [ann], lPlayers: [bo], wScore: 2, lScore: 1, name: 'Ultimate Doubles' },
    // the newest tag either one played under is the one shown
    { startAt: 500, wPlayers: [{ id: 2, tag: 'Bo2' }], lPlayers: [{ id: 3, tag: 'Cy' }], wScore: 2, lScore: 1 },
    { startAt: 50, wPlayers: [{ id: 3, tag: 'OldCy' }], lPlayers: [{ id: 2, tag: 'OldBo' }], wScore: 2, lScore: 1 },
  ]);
  assert.deepEqual(pairs.map((p) => [p.a.tag, p.b.tag, p.sets, p.aSets, p.bSets, p.aGames, p.bGames, p.scoredSets, p.first, p.last]), [
    ['Ann', 'Bo', 3, 2, 1, 4, 3, 2, 100, 250],
    // level on sets and games, so it goes by tag
    ['Bo2', 'Cy', 2, 1, 1, 3, 3, 2, 50, 500],
  ]);
});
