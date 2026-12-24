// who plays which characters and how they do against each other, from games with a character reported
import { hasScore, isDoubles } from './entrants.mjs';

// not a character: a random pick from the roster, so its "matchups" say nothing
export const NOT_CHARACTERS = new Set(['Random Character', 'Random']);

// both sides of every singles game that named a character. a mirror match is 2 of these with 1 win
const sidesOf = (games) => games.filter((game) => !isDoubles(game)).flatMap((game) => [
  { character: game.wChar, players: game.wPlayers ?? [], won: true },
  { character: game.lChar, players: game.lPlayers ?? [], won: false },
]).filter((side) => side.character);

export function charStats(games) {
  const characters = {};
  for (const { character, won } of sidesOf(games)) {
    characters[character] ??= { games: 0, wins: 0 };
    characters[character].games++;
    if (won) characters[character].wins++;
  }
  return Object.entries(characters)
    .map(([name, { games: played, wins }]) => ({ name, games: played, wins, winrate: wins / played }))
    .sort((a, b) => b.games - a.games);
}

// distinct players per character
export function charUsers(games) {
  const users = {};
  for (const { character, players } of sidesOf(games)) for (const player of players) {
    if (player.id != null) (users[character] ??= new Set()).add(String(player.id));
  }
  return Object.fromEntries(Object.entries(users).map(([character, ids]) => [character, ids.size]));
}

// each player id's most-used character
export function mostUsedChars(games) {
  const played = {};
  for (const { character, players } of sidesOf(games)) for (const player of players) {
    if (player.id == null) continue;
    const counts = played[player.id] ??= {};
    counts[character] = (counts[character] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(played).map(([id, counts]) => {
    const [name, most] = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    return [id, { name, games: most }];
  }));
}

// character matchups. rows and columns are the most played, the top `limit` or everyone with { minGames }. a cell is the row
// character's record against the column's. a mirror counts both sides, so it's always 50% and the page shows a dash
export function matchupMatrix(games, limit) {
  const reported = games.filter((game) => !isDoubles(game) && game.wChar && game.lChar);
  const { minGames = 0 } = limit;
  const chars = charStats(reported).filter((each) => !NOT_CHARACTERS.has(each.name) && each.games >= minGames)
    .slice(0, typeof limit === 'number' ? limit : undefined).map((each) => each.name);
  const listed = new Set(chars);
  const cells = {};
  const count = (row, column, won) => {
    const cell = (cells[row] ??= {})[column] ??= { games: 0, wins: 0 };
    cell.games++;
    if (won) cell.wins++;
  };
  for (const { wChar, lChar } of reported.filter((game) => listed.has(game.wChar) && listed.has(game.lChar))) {
    count(wChar, lChar, true);
    count(lChar, wChar, false);
  }
  for (const row of Object.values(cells)) for (const cell of Object.values(row)) cell.winrate = cell.wins / cell.games;
  return { chars, cells };
}

// 95% wilson score interval for a winrate, so a 3-0 reads as the guess it is instead of 100%
export function wilson(wins, n) {
  if (!n) return { low: 0, high: 0 };
  const z = 1.96;
  const z2 = z * z;
  const rate = wins / n;
  const centre = rate + z2 / (2 * n);
  const margin = z * Math.sqrt((rate * (1 - rate)) / n + z2 / (4 * n * n));
  return { low: Math.max(0, (centre - margin) / (1 + z2 / n)), high: Math.min(1, (centre + margin) / (1 + z2 / n)) };
}

// how much of what was played has its characters reported. game totals need scores; set totals include unscored sets too
export function characterCoverage(rows) {
  const total = { games: 0, reportedGames: 0, sampleGames: 0, sets: 0, fullSets: 0 };
  for (const row of rows.filter((each) => !isDoubles(each))) {
    const reported = (row.games ?? []).filter((game) => !game.dq && game.wChar && game.lChar);
    total.sampleGames += row.games ? reported.length : row.gamesReported ?? 0;
    if (!row.sets) {
      // old aggregates cannot tie character games to scored sets, so none of them can be called full
      total.sets += row.totalSets ?? 0;
      continue;
    }
    const gamesOf = Map.groupBy(reported.filter((game) => game.setId != null), (game) => String(game.setId));
    for (const set of row.sets.filter((each) => !each.dq && !isDoubles(each))) {
      total.sets++;
      // without a score nobody knows how many games a set had, so it can't be called full
      if (!hasScore(set)) continue;
      const played = set.wScore + set.lScore;
      const withCharacters = gamesOf.get(String(set.id))?.length ?? 0;
      total.games += played;
      total.reportedGames += Math.min(withCharacters, played);
      if (played && withCharacters >= played) total.fullSets++;
    }
  }
  return {
    ...total,
    gamePercent: total.games ? total.reportedGames / total.games * 100 : null,
    setPercent: total.sets ? total.fullSets / total.sets * 100 : null,
  };
}
