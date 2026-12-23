// two players' record against each other
import { hasScore, isDoubles } from './entrants.mjs';

// who won and lost a singles set, or null when it can't count: a DQ, a team or someone with no id
function opponents(set) {
  if (set.dq || isDoubles(set) || set.wPlayers?.length !== 1 || set.lPlayers?.length !== 1) return null;
  const winner = set.wPlayers[0], loser = set.lPlayers[0];
  if (winner.id == null || loser.id == null || String(winner.id) === String(loser.id)) return null;
  return { winner: String(winner.id), loser: String(loser.id), tags: { [winner.id]: winner.tag, [loser.id]: loser.tag } };
}

// adds one set to its pair's record
function addSet(pairs, set, { winner, loser, tags }) {
  const ids = Object.keys(tags).sort();
  const key = ids.join('|');
  if (!pairs.has(key)) {
    const none = () => ({ [ids[0]]: 0, [ids[1]]: 0 });
    pairs.set(key, { ids, tags: {}, sets: 0, wins: none(), games: none(), scored: 0, first: null, last: null });
  }
  const pair = pairs.get(key);
  pair.sets++;
  pair.wins[winner]++;
  if (hasScore(set)) {
    pair.scored++;
    pair.games[winner] += set.wScore;
    pair.games[loser] += set.lScore;
  }
  const { startAt } = set;
  // the newest tag each player used against the other
  const newest = startAt != null && (pair.last == null || startAt >= pair.last);
  for (const id of ids) if (newest || pair.tags[id] == null) pair.tags[id] = tags[id] ?? pair.tags[id];
  if (startAt == null) return;
  pair.first = Math.min(pair.first ?? startAt, startAt);
  pair.last = Math.max(pair.last ?? startAt, startAt);
}

// the pairs who've met most first, and in each the player ahead: more sets, then more games, then by tag
function ranked(pairs) {
  return [...pairs.values()].map((pair) => {
    const { ids: [x, y], tags, wins, games } = pair;
    const ahead = wins[y] - wins[x] || games[y] - games[x] || String(tags[x]).localeCompare(String(tags[y]));
    const [a, b] = ahead > 0 ? [y, x] : [x, y];
    return {
      a: { id: a, tag: tags[a] }, b: { id: b, tag: tags[b] },
      sets: pair.sets, aSets: wins[a], bSets: wins[b], aGames: games[a], bGames: games[b],
      scoredSets: pair.scored, first: pair.first, last: pair.last,
    };
  }).sort((x, y) => y.sets - x.sets || (y.aGames + y.bGames) - (x.aGames + x.bGames) || (y.last ?? 0) - (x.last ?? 0));
}

// complete singles records from one winner and loser per set: [{ wPlayers, lPlayers, wScore?, lScore?, dq?, startAt? }]. DQs
// are left out because no match was played. games come from the set score, so a set the TO reported without one still counts
// as a set but adds no games, and scoredSets says how many had one
export function headToHead(sets) {
  const pairs = new Map();
  for (const set of sets) {
    const sides = opponents(set);
    if (sides) addSet(pairs, set, sides);
  }
  return ranked(pairs);
}
