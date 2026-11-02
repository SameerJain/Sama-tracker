import { predict } from '../../src/predict.js';
import { namedGame } from '../../src/startgg/sets.js';

// these describe this offline rating, not the bot's prediction constants or an official start.gg rank
const INITIAL_RATING = 1500;
const K = 32;
const SCALE = 400;
const probability = (a, b) => 1 / (1 + 10 ** ((b - a) / SCALE));
// the list shows up to 25 by pregame prediction, which orders them differently from this rating, so it picks from more
const UPSET_POOL = 60;

export const GLOBAL_UPSETS_METHOD = {
  id: 'cached-global-elo-v1',
  label: 'Upsets by pre-set cached start.gg form',
  scope: 'Completed, non-DQ singles in the cached start.gg result graph; not an official rank or all of start.gg.',
  ranking: 'The 60 lowest pre-set Elo win probabilities; only winners rated below their opponents, with prior sets for both. The page orders them by pregame prediction.',
  elo: { initialRating: INITIAL_RATING, k: K, scale: SCALE, decay: 'none', games: 'separate ratings' },
  timing: 'Only completedAt strictly before the target; equal-second results update together. No night-date fallback.',
  prediction: 'Unmodified src/predict.js on pre-set game-matched history: H2H, softened common opponents and historical seeds. Diagnostic only, not blended into Elo.',
  limits: [
    'Elo probabilities are model estimates, not calibrated historical odds or subjective reputation.',
    'Opponents start at 1500; their strength is learned only from cached edges. Uncached opponents are not recursively fetched.',
    'All pages means all API-accessible pages in a saved snapshot, not proof of every set ever played.',
    'Historical seeds are the values currently returned for old sets; start.gg does not provide seed revision history.',
    'Partial candidate pools and incomplete cache coverage are reported explicitly. Small records remain provisional.',
  ],
};

function folder(aliases = {}) {
  const map = aliases instanceof Map ? aliases : new Map(Object.entries(aliases));
  return (value) => {
    let id = String(value);
    const seen = new Set();
    while (map.has(id) && !seen.has(id)) {
      seen.add(id);
      id = String(map.get(id));
    }
    return id;
  };
}

function gameOf(game, name = '') {
  const videogame = typeof game === 'string'
    ? { id: game === 'Ultimate' ? 1386 : game === 'Melee' ? 1 : null, displayName: game }
    : game;
  const matched = namedGame({ name, videogame })?.videogame;
  return matched?.id === 1386 ? 'Ultimate' : matched?.id === 1 ? 'Melee' : matched?.displayName ?? null;
}

export function collectLocalCandidates(localRows, aliases = {}) {
  const fold = folder(aliases);
  const candidates = new Map();
  const excluded = { dq: 0, teams: 0, invalid: 0, duplicate: 0 };
  let localSets = 0;
  for (const row of localRows) {
    for (const set of row.sets ?? []) {
      localSets++;
      if (set.dq || set.wScore === -1 || set.lScore === -1) { excluded.dq++; continue; }
      if (set.wPlayers?.length !== 1 || set.lPlayers?.length !== 1) { excluded.teams++; continue; }
      const w = set.wPlayers[0], l = set.lPlayers[0];
      const game = gameOf(row.game, row.eventName);
      if (set.id == null || w.id == null || l.id == null || fold(w.id) === fold(l.id) || !game || (set.state != null && set.state !== 3)) {
        excluded.invalid++;
        continue;
      }
      const setId = String(set.id);
      if (candidates.has(setId)) { excluded.duplicate++; continue; }
      candidates.set(setId, {
        setId, game, eventId: row.eventId, tournamentId: row.tournamentId,
        tournamentName: row.tournamentName, eventName: row.eventName, startAt: row.startAt,
        completedAt: Number.isFinite(set.completedAt) && set.completedAt > 0 ? set.completedAt : null,
        winner: { playerId: fold(w.id), tag: w.tag ?? String(w.id) },
        loser: { playerId: fold(l.id), tag: l.tag ?? String(l.id) },
        score: { winner: set.wScore ?? null, loser: set.lScore ?? null },
      });
    }
  }
  return { candidates: [...candidates.values()], localSets, excluded };
}

function normalizedSet(set, fold) {
  if (!set || set.id == null || (set.state != null && set.state !== 3) || !Number.isFinite(set.completedAt) || set.completedAt <= 0) return null;
  if (set.winnerId == null || set.sides?.length !== 2 || set.sides.some((side) => side.id == null || side.playerIds?.length !== 1 || side.playerIds[0] == null || side.score === -1)) return null;
  const game = gameOf(set.event?.videogame, set.event?.name);
  if (!game) return null;
  const sides = set.sides.map((side) => ({ ...side, id: String(side.id), playerIds: [fold(side.playerIds[0])] }));
  if (sides[0].id === sides[1].id || sides[0].playerIds[0] === sides[1].playerIds[0] || !sides.some((side) => side.id === String(set.winnerId))) return null;
  return {
    ...set, id: String(set.id), winnerId: String(set.winnerId), sides,
    event: { ...set.event, videogame: { ...set.event.videogame, displayName: game } },
  };
}

const winnerOf = (set) => set.sides.find((side) => side.id === set.winnerId).playerIds[0];
const loserOf = (set) => set.sides.find((side) => side.id !== set.winnerId).playerIds[0];
const signature = (set) => [set.completedAt, set.event.videogame.displayName, winnerOf(set), loserOf(set)].join(':');
const pairKey = (game, a, b) => JSON.stringify([game, ...[a, b].sort()]);

// no state, clock, filesystem or network access; callers supply a frozen API snapshot
export function rankGlobalUpsets(localRows, playerHistories = {}) {
  const entries = playerHistories.players ?? playerHistories;
  const aliases = playerHistories.aliases ?? {};
  const fold = folder(aliases);
  const local = collectLocalCandidates(localRows, aliases);
  const sources = new Map();
  // a guest merged by name has no history of its own to wait on, so it can't hold back the person it joined
  const guessed = new Set(playerHistories.guessed ?? []);
  const aliasIds = (aliases instanceof Map ? [...aliases.keys()] : Object.keys(aliases)).filter((id) => !guessed.has(id));
  const sourceIds = new Set([...Object.keys(entries).filter((key) => key !== 'aliases'), ...aliasIds]);
  for (const id of [...sourceIds]) sourceIds.add(fold(id));
  for (const id of sourceIds) {
    const root = fold(id);
    if (!sources.has(root)) sources.set(root, []);
    sources.get(root).push(id);
  }
  const historyCoverage = (id) => {
    const ids = (sources.get(id) ?? [id]).toSorted((a, b) => Number(a) - Number(b));
    return {
      sourcePlayerIds: ids,
      complete: ids.every((source) => entries[source]?.complete === true),
      missingPlayerIds: ids.filter((source) => entries[source] == null),
      incompletePlayerIds: ids.filter((source) => entries[source] != null && !Array.isArray(entries[source]) && entries[source].complete !== true),
      snapshots: ids.map((source) => ({
        playerId: source, totalPages: entries[source]?.totalPages ?? null,
        pagesFetched: entries[source]?.pagesFetched?.length ?? null, fetchedAt: entries[source]?.fetchedAt ?? null,
      })),
    };
  };
  const sets = new Map(), conflicts = new Set();
  let invalidHistorySets = 0;
  for (const entry of Object.values(entries)) {
    for (const raw of Array.isArray(entry) ? entry : entry?.sets ?? []) {
      const set = normalizedSet(raw, fold);
      if (!set) { invalidHistorySets++; continue; }
      if (sets.has(set.id) && signature(sets.get(set.id)) !== signature(set)) conflicts.add(set.id);
      else sets.set(set.id, set);
    }
  }
  for (const id of conflicts) sets.delete(id);
  const graph = [...sets.values()].sort((a, b) => a.completedAt - b.completedAt || a.id.localeCompare(b.id));
  const graphPlayers = new Set(graph.flatMap((set) => set.sides.map((side) => side.playerIds[0])));
  const coverage = {
    localSets: local.localSets, candidateSets: local.candidates.length, excluded: local.excluded,
    historyPlayers: [...sources.keys()].filter((id) => historyCoverage(id).missingPlayerIds.length === 0).length,
    completeHistoryPlayers: [...sources.keys()].filter((id) => historyCoverage(id).complete).length,
    globalSets: graph.length, globalPlayers: graphPlayers.size, invalidHistorySets, conflictingSetIds: [...conflicts].sort(),
    evaluated: 0, upsets: 0,
    skipped: { missingHistory: 0, incompleteHistory: 0, missingCompletionTime: 0, conflictingTarget: 0, noPriorHistory: 0 },
  };
  const candidates = [];
  for (const candidate of local.candidates) {
    const w = historyCoverage(candidate.winner.playerId), l = historyCoverage(candidate.loser.playerId);
    if (w.missingPlayerIds.length || l.missingPlayerIds.length) { coverage.skipped.missingHistory++; continue; }
    if (w.incompletePlayerIds.length || l.incompletePlayerIds.length) { coverage.skipped.incompleteHistory++; continue; }
    const saved = sets.get(candidate.setId);
    if (conflicts.has(candidate.setId) || (saved && (winnerOf(saved) !== candidate.winner.playerId || loserOf(saved) !== candidate.loser.playerId || saved.event.videogame.displayName !== candidate.game || (candidate.completedAt && candidate.completedAt !== saved.completedAt)))) {
      coverage.skipped.conflictingTarget++;
      continue;
    }
    const completedAt = saved?.completedAt ?? candidate.completedAt;
    if (!completedAt) { coverage.skipped.missingCompletionTime++; continue; }
    candidates.push({ ...candidate, completedAt, winner: { ...candidate.winner, history: w }, loser: { ...candidate.loser, history: l } });
  }
  candidates.sort((a, b) => a.completedAt - b.completedAt || a.setId.localeCompare(b.setId));
  const stats = new Map(), meetings = new Map();
  const get = (game, id) => {
    const key = JSON.stringify([game, id]);
    if (!stats.has(key)) stats.set(key, { rating: INITIAL_RATING, wins: 0, losses: 0, opponents: new Set(), sets: [] });
    return stats.get(key);
  };
  let index = 0, trained = 0;
  const trainedByGame = new Map();
  const top = [];
  for (const candidate of candidates) {
    while (index < graph.length && graph[index].completedAt < candidate.completedAt) {
      const at = graph[index].completedAt;
      const deltas = new Map();
      while (index < graph.length && graph[index].completedAt === at) {
        const set = graph[index++], game = set.event.videogame.displayName;
        const wId = winnerOf(set), lId = loserOf(set), w = get(game, wId), l = get(game, lId);
        const delta = K * (1 - probability(w.rating, l.rating));
        deltas.set(w, (deltas.get(w) ?? 0) + delta);
        deltas.set(l, (deltas.get(l) ?? 0) - delta);
        w.wins++; l.losses++;
        w.opponents.add(lId); l.opponents.add(wId);
        w.sets.push(set); l.sets.push(set);
        const key = pairKey(game, wId, lId);
        const record = meetings.get(key) ?? {};
        record[wId] = (record[wId] ?? 0) + 1;
        meetings.set(key, record);
        trained++;
        trainedByGame.set(game, (trainedByGame.get(game) ?? 0) + 1);
      }
      for (const [player, delta] of deltas) player.rating += delta;
    }
    const w = get(candidate.game, candidate.winner.playerId), l = get(candidate.game, candidate.loser.playerId);
    if (!w.sets.length || !l.sets.length) { coverage.skipped.noPriorHistory++; continue; }
    coverage.evaluated++;
    const chance = probability(w.rating, l.rating);
    if (chance >= 0.5) continue;
    coverage.upsets++;
    const head = meetings.get(pairKey(candidate.game, candidate.winner.playerId, candidate.loser.playerId)) ?? {};
    const wins = head[candidate.winner.playerId] ?? 0, losses = head[candidate.loser.playerId] ?? 0;
    const player = (side, stat) => ({
      ...side, rating: stat.rating, record: { wins: stat.wins, losses: stat.losses, total: stat.sets.length },
    });
    top.push({
      ...candidate, probability: chance, winner: player(candidate.winner, w), loser: player(candidate.loser, l),
      h2h: { wins, losses, total: wins + losses },
      evidence: { cachedGraphSetsBefore: trained, cachedGameSetsBefore: trainedByGame.get(candidate.game) ?? 0, winnerOpponents: w.opponents.size, loserOpponents: l.opponents.size },
      histories: { w: w.sets, l: l.sets, wLength: w.sets.length, lLength: l.sets.length },
    });
    top.sort((a, b) => a.probability - b.probability || a.completedAt - b.completedAt || a.setId.localeCompare(b.setId));
    if (top.length > UPSET_POOL) top.pop();
  }
  // only the sets the list could show need the more expensive bot model
  for (const upset of top) {
    const { w, l, wLength, lLength } = upset.histories;
    const prediction = predict(
      { playerId: upset.winner.playerId }, { playerId: upset.loser.playerId },
      w.slice(0, wLength).reverse(), l.slice(0, lLength).reverse(), { game: upset.game, now: upset.completedAt },
    );
    upset.botPrediction = prediction ? {
      probability: prediction.chance, h2h: prediction.h2h,
      commonOpponents: { total: prediction.common.total, better: prediction.common.better, worse: prediction.common.worse },
      seeding: { sharedBrackets: prediction.seeding.total, ratio: prediction.seeding.ratio, seededSets: prediction.seededSets },
      factors: prediction.factors, priorShare: prediction.prior,
    } : null;
    delete upset.histories;
  }
  return { schemaVersion: 1, method: GLOBAL_UPSETS_METHOD, coverage, top };
}
