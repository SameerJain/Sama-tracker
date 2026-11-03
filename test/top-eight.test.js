import assert from 'node:assert/strict';
import test from 'node:test';
import {
  characterCoverage, crossSeries, favourites, firstTournamentWins,
  hasTop8, headToHead, headToHeadSets, isDoubles, top8Rates, top8Trend,
  streaksFromStandings, winnersFromStandings,
} from '../series/shared/compute.mjs';
import { hubBundle } from '../web/build.mjs';

const person = (id) => ({ id, tag: 'Player ' + id });
const standing = (id, placement) => ({ name: 'Player ' + id, placement, players: [person(id)] });

test('a win streak tied with the 5th longest stays on the list, but 2 in a row only fills it', () => {
  const nights = (winners) => winners.map((id, i) => ({ eventId: i, tournamentId: i, startAt: i * 100, eventName: 'Ultimate Singles', standings: [standing(id, 1)] }));
  // six runs of 3, split up by someone who only won once
  const threes = [1, 1, 1, 9, 2, 2, 2, 9, 3, 3, 3, 9, 4, 4, 4, 9, 5, 5, 5, 9, 6, 6, 6];
  assert.equal(streaksFromStandings(nights(threes)).length, 6);
  const twos = [1, 1, 9, 2, 2, 9, 3, 3, 9, 4, 4, 9, 5, 5, 9, 6, 6];
  assert.equal(streaksFromStandings(nights(twos)).length, 5);
  // a long one still comes first, and a 2 doesn't push anything out
  assert.deepEqual(streaksFromStandings(nights([1, 1, 1, 1, 9, 2, 2])).map((r) => r.n), [4, 2]);
});
const result = (eventId, startAt, ids = [1, 2]) => ({
  eventId, tournamentId: eventId, eventName: 'Ultimate Singles', game: 'Ultimate', startAt,
  standings: ids.map((id, i) => standing(id, i + 1)),
});
const entrants = (s) => ({ eventId: s.eventId, tournamentId: s.tournamentId, entrants: s.standings.map((p) => ({ name: p.name, players: p.players })) });
const set = (id, w = 1, l = 2, extra = {}) => ({ id, wPlayers: [person(w)], lPlayers: [person(l)], wScore: 2, lScore: 1, ...extra });
const game = (setId, extra = {}) => ({ setId, wChar: 'Fox', lChar: 'Mario', wPlayers: [person(1)], lPlayers: [person(2)], ...extra });

test('winners count top 8 including fifths, sevenths and non-double-elimination sixth/eighth places', () => {
  const row = result(1, 100);
  row.standings = [1, 2, 3, 4, 5, 5, 7, 7, 9, 6, 8].map((place, i) => standing(i + 1, place));
  const before = structuredClone(row);
  const players = winnersFromStandings([row]);
  const p = (id) => players.find((p) => p.id === String(id));
  assert.equal(players.reduce((n, p) => n + p.top8, 0), 10);
  assert.deepEqual([p(1).wins, p(2).seconds, p(3).thirds, p(4).fourths, p(5).fifths, p(7).sevenths], [1, 1, 1, 1, 1, 1]);
  assert.equal(p(9).top8, 0);
  assert.equal(p(10).top8, 1);
  assert.equal(p(11).top8, 1);
  assert.ok(players.every((p) => !('podiums' in p)));
  assert.deepEqual(row, before);
});

test('top 8 propagates to cross-series totals and per-series records without old top-four totals', () => {
  const winners = winnersFromStandings([{ ...result(1, 100), standings: [standing(1, 5)] }]);
  const series = ['a', 'b'].map((slug) => ({ slug, entered: [{ id: '1', tag: 'One', events: 1 }], winners }));
  const [player] = crossSeries(series);
  assert.equal(player.totalTop8, 2);
  assert.deepEqual(player.per, { a: { events: 1, wins: 0, top8: 1 }, b: { events: 1, wins: 0, top8: 1 } });
  assert.ok(!('totalPodiums' in player));
});

test('doubles labels and any multi-player entrant exclude the entire bracket from singles standings', () => {
  const singles = result(1, 100);
  const named = { ...result(2, 200), eventName: 'Ultimate DOUBLES' };
  const dubs = { ...result(3, 300), eventName: 'Ultimate dubs' };
  const hidden = result(4, 400);
  hidden.standings[1].players.push(person(3));
  for (const row of [named, dubs, hidden]) assert.equal(isDoubles(row), true);
  assert.equal(isDoubles(singles), false);
  assert.deepEqual(winnersFromStandings([singles, named, dubs, hidden]), winnersFromStandings([singles]));
  assert.ok([named, dubs, hidden].every((s) => !hasTop8(s)));
});

test('doubles never affect first wins, streaks, favourites, top-8 rates or trends', () => {
  const solo = [result(1, 100), result(2, 300), result(3, 500, [2, 1])];
  const dubs = { ...result(10, 50, [2, 1]), eventName: 'Ultimate Dubs' };
  const hidden = result(11, 200);
  hidden.standings[1].players.push(person(3));
  const all = [dubs, solo[0], hidden, ...solo.slice(1)];
  const rows = all.map(entrants);
  assert.deepEqual(firstTournamentWins(all), firstTournamentWins(solo));
  assert.deepEqual(streaksFromStandings(all), streaksFromStandings(solo));
  assert.deepEqual(favourites(all, rows), favourites(solo, rows));
  assert.deepEqual(top8Rates(all, rows), top8Rates(solo, rows));
  assert.deepEqual(top8Trend(all, rows, (at) => at), top8Trend(solo, rows, (at) => at));
});

test('doubles detectable only in the entrant list still stay out of singles rates and favourites', () => {
  const s = result(1, 100);
  const r = entrants(s);
  r.entrants[1].players.push(person(3));
  assert.deepEqual(top8Rates([s], [r]), []);
  assert.deepEqual(top8Trend([s], [r], (at) => at), { periods: [], players: [] });
  assert.deepEqual(favourites([s], [r]), []);
});

test('rivalries reject labeled doubles and multi-player sides, in full and character-only samples', () => {
  const singles = set(1);
  const doubles = [set(2, 1, 2, { eventName: 'Dubs' }), set(3, 1, 2, { wPlayers: [person(1), person(3)] }), set(4, 1, 2, { name: 'Ultimate Doubles' })];
  assert.deepEqual(headToHeadSets([singles, ...doubles]), headToHeadSets([singles]));
  const games = doubles.map((s) => ({ ...game(s.id), ...s, setId: s.id }));
  assert.deepEqual(headToHead([game(1), ...games]), headToHead([game(1)]));
});

test('character game coverage uses only the same scored non-DQ sets, with raw sample separate', () => {
  const games = [game(1), game(1), game(2), game(2), game(2), game(3), game(3), game(99)];
  const row = { gamesPlayed: 999, gamesReported: 999, totalSets: 999, setsWithChars: 999,
    sets: [set(1), set(2, 1, 2, { wScore: null, lScore: null }), set(3, 1, 2, { dq: true, wScore: 0, lScore: -1 }), set(4)], games };
  const coverage = characterCoverage([row]);
  assert.deepEqual(coverage, { games: 6, reportedGames: 2, sampleGames: 8, sets: 3, fullSets: 0, gamePercent: 2 / 6 * 100, setPercent: 0 });
});

test('a set is only full with every scored game reported, so a missing score never counts as one', () => {
  const full = characterCoverage([{ sets: [set(1, 1, 2, { wScore: 2, lScore: 1 }), set(2, 1, 2, { wScore: 2, lScore: 1 })], games: [game(1), game(1), game(1), game(2), game(2)] }]);
  assert.deepEqual([full.sets, full.fullSets, full.setPercent], [2, 1, 50]);
});

test('missing scores give a null game percentage, never game guesses', () => {
  const coverage = characterCoverage([{ sets: [set(1, 1, 2, { wScore: null, lScore: null })], games: [game(1), game(1)] }]);
  assert.deepEqual(coverage, { games: 0, reportedGames: 0, sampleGames: 2, sets: 1, fullSets: 0, gamePercent: null, setPercent: 0 });
  const legacy = characterCoverage([{ totalSets: 2, setsWithChars: 1, games: [game(1)] }]);
  assert.deepEqual(legacy, { games: 0, reportedGames: 0, sampleGames: 1, sets: 2, fullSets: 0, gamePercent: null, setPercent: 0 });
  assert.equal(characterCoverage([]).gamePercent, null);
});

test('overreported games cannot exceed a set score and unpaired character picks do not count', () => {
  const coverage = characterCoverage([{ sets: [set(1)], games: [game(1), game(1), game(1), game(1), game(1, { lChar: null })] }]);
  assert.deepEqual([coverage.games, coverage.reportedGames, coverage.sampleGames, coverage.gamePercent], [3, 3, 4, 100]);
});

test('hub and series game coverage use the same scored non-DQ population', () => {
  const row = { eventId: 1, startAt: 100, sets: [set(1), set(2, 1, 2, { wScore: null, lScore: null }), set(3, 1, 2, { dq: true })],
    games: [game(1), game(2), game(2), game(3)] };
  const data = { tournaments: [], tournamentRows: [], attendance: [{ id: '1', tag: 'One', eventsEntered: 1 }], retention: { distinctPlayers: 1 }, winners: [], standings: [], charRows: [row] };
  const [p] = hubBundle([{ slug: 'club', reg: { name: 'Club' }, data }]).players;
  const coverage = characterCoverage([row]);
  assert.equal(p.characterCoverage.games, coverage.games);
  assert.equal(p.characterCoverage.reportedGames, coverage.reportedGames);
  assert.equal(p.characterCoverage.sets, coverage.sets);
  assert.equal(p.characterCoverage.fullSets, coverage.fullSets);
  assert.equal(p.characterCoverage.sampleGames, 3);
});
