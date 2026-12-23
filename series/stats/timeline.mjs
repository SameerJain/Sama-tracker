// what a series had added up to by each of some moments: events, brackets, people, sets, games and tournament wins
import { entrantIds, isDoubles } from './entrants.mjs';

const BOARD_GAMES = ['Ultimate', 'Melee'];

// who's won the most tournaments so far, by game. a bracket saved twice only counts once
function winnersBoard() {
  const won = new Set();
  const winners = new Map();
  return {
    add({ eventId, eventName, game, standings }) {
      if (/redemption/i.test(eventName ?? '') || !BOARD_GAMES.includes(game)) return;
      const champions = entrantIds({ entrants: standings.filter(({ placement }) => placement === 1) });
      if (won.has(String(eventId)) || !champions.size) return;
      won.add(String(eventId));
      for (const [id, tag] of champions) {
        const key = `${game} ${id}`;
        winners.set(key, { id, game, tag, wins: (winners.get(key)?.wins ?? 0) + 1 });
      }
    },
    list: () => [...winners.values()].sort((a, b) =>
      b.wins - a.wins || a.tag.localeCompare(b.tag) || a.game.localeCompare(b.game) || a.id.localeCompare(b.id)),
  };
}

// everything's counted once however many files name it: a night by its date, a person by id, a bracket by event
function runningCount(dayOf) {
  const [nights, brackets, people] = [new Set(), new Set(), new Set()];
  const [setsFrom, doublesFrom] = [new Set(), new Set()];
  const board = winnersBoard();
  let sets = 0;
  let games = 0;
  const firstTime = (seen, eventId) => {
    if (seen.has(String(eventId))) return false;
    seen.add(String(eventId));
    return true;
  };
  return {
    addNight: ({ startAt }) => nights.add(dayOf(startAt)),
    // doubles sets ride on their own rows, not with the singles
    addBracket({ eventId, recordedSets }) {
      brackets.add(String(eventId));
      if (recordedSets && firstTime(doublesFrom, eventId)) sets += recordedSets;
    },
    // the same ids attendanceRanking counts by, so the tally and the tiles can never disagree
    addPeople(row) {
      for (const id of entrantIds(row).keys()) people.add(id);
    },
    // one with no placements never finished
    addStandings(row) {
      if (row.standings.length) brackets.add(String(row.eventId));
      board.add(row);
    },
    addWinners: board.add,
    // a DQ was never played, so it counts the way the page's other set numbers do. character picks are only a subset of
    // the scored games, not a substitute for scores
    addSets(row) {
      if (!firstTime(setsFrom, row.eventId)) return;
      sets += row.sets.filter((set) => !set.dq && !isDoubles(set)).length;
      games += row.gamesPlayed ?? 0;
    },
    soFar: () => ({
      brackets: brackets.size, nights: nights.size, uniqueEntrants: people.size, sets, games, winners: board.list(),
    }),
  };
}

// one count for each moment, in the order they came. boardOnly standings reach the winners board and no count, for a
// chart showing more than its page counts
export function cumulativeSnapshots({
  moments, dayOf, startAtOf = (row) => row.startAt,
  tournaments = [], brackets = [], rows = [], standings = [], boardOnly = [], charRows = [],
}) {
  const count = runningCount(dayOf);
  const changesFrom = (list, add, atOf = (row) => row.startAt) => list
    .map((row) => ({ at: atOf(row), apply: () => add(row) }))
    .filter(({ at }) => Number.isFinite(at));
  const singles = (list) => list.filter((row) => !isDoubles(row));
  const changes = [
    ...changesFrom(tournaments, count.addNight),
    ...changesFrom(brackets, count.addBracket),
    ...changesFrom(rows, count.addPeople, startAtOf),
    ...changesFrom(singles(standings), count.addStandings),
    ...changesFrom(singles(boardOnly), count.addWinners),
    ...changesFrom(singles(charRows), count.addSets),
  ].sort((a, b) => a.at - b.at);

  const snapshots = [];
  let next = 0;
  for (const [i, moment] of [...moments.entries()].sort((a, b) => a[1] - b[1])) {
    for (; changes[next]?.at <= moment; next++) changes[next].apply();
    snapshots[i] = count.soFar();
  }
  return snapshots;
}
