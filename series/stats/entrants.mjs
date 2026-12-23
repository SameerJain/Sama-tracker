// who a saved row names, and whether it's a team bracket

const isTeam = (row) => [row.players, row.wPlayers, row.lPlayers].some((players) => players?.length > 1);

// a mislabeled bracket can still reveal its teams in the entrants or set sides
export function isDoubles(row) {
  return /\b(?:doubles|dubs)\b/i.test(row.eventName ?? row.name ?? '')
    || isTeam(row)
    || [row.entrants, row.standings, row.sets, row.games].some((list) => list?.some(isTeam));
}

// someone a TO typed in without an id goes by their name
const personId = (player, name) => (player?.id != null ? String(player.id) : `name:${name}`);

export const standingId = (standing) => personId(standing.players?.[0], standing.name);
export const standingTag = (standing) => standing.players?.[0]?.tag ?? standing.name;
export const winnerOf = (row) => row.standings.find((standing) => standing.placement === 1);
export const inTop8 = (standing) => standing.placement >= 1 && standing.placement <= 8;

// every player id on one entrant list, with the tag they entered under
export function entrantIds(row) {
  const ids = new Map();
  for (const entrant of row.entrants ?? []) for (const player of entrant.players ?? []) {
    const id = personId(player, entrant.name ?? player.tag);
    if (!ids.has(id)) ids.set(id, player.tag ?? entrant.name);
  }
  return ids;
}

// every player with an id on some saved lists, with the row and the entry that name them
export function* listedPlayers(rows, entriesOf = (row) => row.entrants ?? row.standings) {
  for (const row of rows) for (const entry of entriesOf(row) ?? []) for (const player of entry.players ?? []) {
    if (player.id != null) yield { row, entry, player };
  }
}

// a set nobody showed up for has a score of -1
export const isDq = (set) => Boolean(set.dq) || set.wScore === -1 || set.lScore === -1;

export const hasScore = (set) => [set.wScore, set.lScore].every((score) => Number.isInteger(score) && score >= 0);

// all of a person's accounts answer to one id. folded maps an id to the one it was merged into, which can have been merged
// itself, and a loop in it stops where it started
export const personFinder = (folded = new Map()) => (id) => {
  const visited = new Set();
  let person = String(id);
  while (folded.has(person) && !visited.has(person)) {
    visited.add(person);
    person = String(folded.get(person));
  }
  return person;
};
