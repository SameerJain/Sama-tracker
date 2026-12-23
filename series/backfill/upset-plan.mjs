// which saved sets the upset list rates, and whose start.gg histories that still needs
import { REQUEST_GAP } from '../scrape/lookups.mjs';
import { readFolders } from '../shared/files.mjs';
import { isDoubles } from '../stats/entrants.mjs';
import { collectLocalCandidates } from '../stats/global-upsets.mjs';

const PAGE_SIZE = 40;

// the rows buildSite ranks. melee and one-offs are separate datasets, not silently included in the competitive ultimate view
export function loadLocalRows(dir, game = 'Ultimate') {
  if (game === 'Melee') {
    return readFolders(dir, ['chars-by-event.jsonl'], ['', 'melee']).filter((row) => row.game === game && row.games && !isDoubles(row));
  }
  return readFolders(dir, ['chars-by-event.jsonl', 'offweek-chars-by-event.jsonl'], ['', 'pre-rebrand']).filter((row) => row.game === game);
}

const playersIn = (sets) => sets.flatMap((set) => [set.winner.playerId, set.loser.playerId]);
function appearancesIn(sets) {
  const appearances = new Map();
  for (const id of playersIn(sets)) appearances.set(id, (appearances.get(id) ?? 0) + 1);
  return appearances;
}

// how many pages these players' histories still have to go, and who start.gg hasn't given a page count for yet
export function pagesLeft(ids, players) {
  const isKnown = (id) => players[id]?.totalPages != null;
  const known = ids.filter(isKnown).map((id) => Math.max(0, Math.max(1, players[id].totalPages) - players[id].pagesFetched.length));
  return { known: known.reduce((sum, pages) => sum + pages, 0), unknownIds: ids.filter((id) => !isKnown(id)) };
}

export function makePlan(localRows, { aliases = {}, guessed = [], players = {} } = {}, options = {}) {
  const { candidates: limit = Infinity, game = 'Ultimate' } = options;
  const { candidates } = collectLocalCandidates(localRows, aliases);
  const appearances = appearancesIn(candidates);
  // the most common players' sets first, since their histories get used the most. it says nothing about how good they are
  const reuse = (set) => Math.min(appearances.get(set.winner.playerId), appearances.get(set.loser.playerId));
  candidates.sort((a, b) => reuse(b) - reuse(a) || (b.startAt ?? 0) - (a.startAt ?? 0) || a.setId.localeCompare(b.setId));
  const selected = candidates.slice(0, limit), remaining = candidates.slice(limit);

  // a guest merged by name has no history of its own to wait on, the same as in rankGlobalUpsets
  const isGuess = new Set(guessed);
  const certain = Object.entries(aliases).filter(([id]) => !isGuess.has(id));
  const isStarted = (id) => players[id] && !players[id].complete;
  const uses = (id) => appearances.get(String(aliases[id] ?? id)) ?? 0;
  const everyIdIn = (sets) => {
    const people = new Set(playersIn(sets));
    const merged = certain.filter(([, person]) => people.has(String(person))).map(([id]) => id);
    return [...new Set([...people, ...merged])]
      .sort((a, b) => Boolean(isStarted(b)) - Boolean(isStarted(a)) || uses(b) - uses(a) || Number(a) - Number(b));
  };
  const allPlayerIds = everyIdIn(candidates), selectedPlayerIds = everyIdIn(selected);
  const isWaiting = (id) => !players[id]?.complete;
  const pendingPlayerIds = selectedPlayerIds.filter(isWaiting);

  const { known, unknownIds } = pagesLeft(pendingPlayerIds, players);
  // sets saved here are only a floor. nobody's global page count can be inferred from them
  const savedUnder = appearancesIn(collectLocalCandidates(localRows).candidates);
  const pagesOfSaved = unknownIds.map((id) => Math.max(1, Math.ceil((savedUnder.get(id) ?? 0) / PAGE_SIZE)));
  const floor = known + pagesOfSaved.reduce((sum, pages) => sum + pages, 0);
  return {
    totalCandidateSets: candidates.length,
    selectedSetIds: selected.map((set) => set.setId), remainingSetIds: remaining.map((set) => set.setId),
    selection: `All saved completed non-DQ ${game} singles by default. With --candidates N: first N sets by the smaller participant `
      + 'appearance count (descending), then newest night, then set id. Appearances prioritize cache reuse, not upset strength.',
    sample: remaining.length > 0,
    allPlayerIds, selectedPlayerIds, pendingPlayerIds,
    remainingPlayerIds: allPlayerIds.filter((id) => !selectedPlayerIds.includes(id) && isWaiting(id)),
    cost: {
      pageSize: PAGE_SIZE, requestGapMs: REQUEST_GAP, knownRemainingPages: known, unknownPlayerHistories: unknownIds.length,
      minimumRequests: known + unknownIds.length, localSetPageFloor: floor, localSetPageFloorMinutes: floor * REQUEST_GAP / 60000,
      note: 'Not a total-time estimate. The local-set workload floor assumes saved sets remain API-accessible. Uncached global page '
        + 'counts are unknown. Complexity splits, retries and network time add requests; no history page limit is imposed.',
    },
  };
}
