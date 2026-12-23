// the sets a lower rated player won. ratings come from the start.gg histories saved for both players, and only from sets
// finished before the one being rated. they're this list's own, not the bot's prediction model or an official rank
import { namedGame } from '../../src/startgg/sets.js';
import { predict } from '../../src/stats/predict.js';
import { isDq, personFinder } from './entrants.mjs';

const INITIAL_RATING = 1500;
const K = 32;
const SCALE = 400;
// the list shows up to 10 by pregame prediction, which orders them differently from this rating, so it picks from more
const UPSET_POOL = 60;

// goes out with the numbers, so someone reading the file knows what they are
const METHOD = {
  id: 'cached-global-elo-v1',
  label: 'Upsets by pre-set cached start.gg form',
  scope: 'Completed, non-DQ singles in the cached start.gg result graph; not an official rank or all of start.gg.',
  ranking: 'The 60 lowest pre-set Elo win probabilities; only winners rated below their opponents, with prior sets for both. '
    + 'The page orders them by pregame prediction.',
  elo: { initialRating: INITIAL_RATING, k: K, scale: SCALE, decay: 'none', games: 'separate ratings' },
  timing: 'Only completedAt strictly before the target; equal-second results update together. No night-date fallback.',
  prediction: 'Unmodified src/stats/predict.js on pre-set game-matched history: H2H, softened common opponents and historical seeds. '
    + 'Diagnostic only, not blended into Elo.',
  limits: [
    'Elo probabilities are model estimates, not calibrated historical odds or subjective reputation.',
    'Opponents start at 1500; their strength is learned only from cached edges. Uncached opponents are not recursively fetched.',
    'All pages means all API-accessible pages in a saved snapshot, not proof of every set ever played.',
    'Historical seeds are the values currently returned for old sets; start.gg does not provide seed revision history.',
    'Partial candidate pools and incomplete cache coverage are reported explicitly. Small records remain provisional.',
  ],
};

const winChance = (rating, opponent) => 1 / (1 + 10 ** ((opponent - rating) / SCALE));
const folding = (aliases) => personFinder(new Map(Object.entries(aliases)));

const GAME_IDS = { Ultimate: 1386, Melee: 1 };
function gameOf(game, name = '') {
  const videogame = typeof game === 'string' ? { id: GAME_IDS[game] ?? null, displayName: game } : game;
  const matched = namedGame({ name, videogame })?.videogame;
  return Object.keys(GAME_IDS).find((each) => GAME_IDS[each] === matched?.id) ?? matched?.displayName ?? null;
}

// every finished singles set a series saved, once, with the players' merged ids
export function collectLocalCandidates(localRows, aliases = {}) {
  const personOf = folding(aliases);
  const candidates = new Map();
  const excluded = { dq: 0, teams: 0, invalid: 0, duplicate: 0 };
  let localSets = 0;
  const problemWith = (set, game) => {
    if (isDq(set)) return 'dq';
    if (set.wPlayers?.length !== 1 || set.lPlayers?.length !== 1) return 'teams';
    const winner = set.wPlayers[0].id, loser = set.lPlayers[0].id;
    if (set.id == null || winner == null || loser == null || personOf(winner) === personOf(loser)) return 'invalid';
    if (!game || (set.state ?? 3) !== 3) return 'invalid';
    return candidates.has(String(set.id)) ? 'duplicate' : null;
  };
  const sideOf = ({ id, tag }) => ({ playerId: personOf(id), tag: tag ?? String(id) });
  for (const row of localRows) {
    const game = gameOf(row.game, row.eventName);
    for (const set of row.sets ?? []) {
      localSets++;
      const problem = problemWith(set, game);
      if (problem) {
        excluded[problem]++;
        continue;
      }
      candidates.set(String(set.id), {
        setId: String(set.id), game, eventId: row.eventId, tournamentId: row.tournamentId,
        tournamentName: row.tournamentName, eventName: row.eventName, startAt: row.startAt,
        completedAt: set.completedAt > 0 ? set.completedAt : null,
        winner: sideOf(set.wPlayers[0]), loser: sideOf(set.lPlayers[0]),
        score: { winner: set.wScore ?? null, loser: set.lScore ?? null },
      });
    }
  }
  return { candidates: [...candidates.values()], localSets, excluded };
}

// how much of someone's history is saved. ids are every start.gg player they were
function historyOf(ids, players) {
  const sourcePlayerIds = ids.toSorted((a, b) => Number(a) - Number(b));
  return {
    sourcePlayerIds,
    complete: sourcePlayerIds.every((id) => players[id]?.complete),
    missingPlayerIds: sourcePlayerIds.filter((id) => !players[id]),
    incompletePlayerIds: sourcePlayerIds.filter((id) => players[id] && !players[id].complete),
    snapshots: sourcePlayerIds.map((id) => ({
      playerId: id, totalPages: players[id]?.totalPages ?? null,
      pagesFetched: players[id]?.pagesFetched?.length ?? null, fetchedAt: players[id]?.fetchedAt ?? null,
    })),
  };
}

// each person's history, by the id they merge into. a guest merged by name has none of its own to wait on, so it can't hold
// back the person it joined
function savedHistories(players, { aliases, guessed, personOf }) {
  const certain = Object.keys(aliases).filter((id) => !guessed.has(id));
  const known = [...Object.keys(players), ...certain];
  const ids = new Set([...known, ...known.map(personOf)]);
  return new Map([...Map.groupBy(ids, personOf)].map(([person, theirs]) => [person, historyOf(theirs, players)]));
}

// a finished singles set between two people, with their merged ids, or null for anything else
function singlesSet(set, personOf) {
  const game = gameOf(set.event?.videogame, set.event?.name);
  const isFinished = set.id != null && (set.state ?? 3) === 3 && set.completedAt > 0 && set.winnerId != null;
  const isOnePerson = (side) => side.id != null && side.playerIds?.length === 1 && side.playerIds[0] != null;
  if (!game || !isFinished || set.sides?.length !== 2) return null;
  if (!set.sides.every((side) => isOnePerson(side) && side.score !== -1)) return null;

  const winnerId = String(set.winnerId);
  const sides = set.sides.map((side) => ({ ...side, id: String(side.id), playerIds: [personOf(side.playerIds[0])] }));
  const [a, b] = sides;
  if (a.id === b.id || a.playerIds[0] === b.playerIds[0] || ![a.id, b.id].includes(winnerId)) return null;
  return {
    ...set, id: String(set.id), winnerId, sides,
    event: { ...set.event, videogame: { ...set.event.videogame, displayName: game } },
  };
}

const gameOfSet = (set) => set.event.videogame.displayName;
const winnerOf = (set) => set.sides.find((side) => side.id === set.winnerId).playerIds[0];
const loserOf = (set) => set.sides.find((side) => side.id !== set.winnerId).playerIds[0];
const signature = (set) => [set.completedAt, gameOfSet(set), winnerOf(set), loserOf(set)].join(':');

// every singles set in the saved histories, by id. two snapshots that disagree about one leave it out
function savedResults(players, personOf) {
  const sets = new Map(), conflicts = new Set();
  let invalid = 0;
  for (const raw of Object.values(players).flatMap((entry) => entry.sets)) {
    const set = singlesSet(raw, personOf);
    if (!set) invalid++;
    else if (sets.has(set.id) && signature(sets.get(set.id)) !== signature(set)) conflicts.add(set.id);
    else sets.set(set.id, set);
  }
  for (const id of conflicts) sets.delete(id);
  return { sets, conflicts, invalid };
}

const agree = (saved, candidate) => winnerOf(saved) === candidate.winner.playerId && loserOf(saved) === candidate.loser.playerId
  && gameOfSet(saved) === candidate.game && (!candidate.completedAt || candidate.completedAt === saved.completedAt);

// everyone's rating, sets and head-to-heads as sets get added in the order they were played. each game is its own
function ratingBook() {
  const players = new Map(), meetings = new Map(), added = new Map();
  const get = (game, id) => {
    const key = JSON.stringify([game, id]);
    if (!players.has(key)) players.set(key, { rating: INITIAL_RATING, wins: 0, losses: 0, opponents: new Set(), sets: [] });
    return players.get(key);
  };
  const pairKey = (game, a, b) => JSON.stringify([game, ...[a, b].sort()]);
  return {
    get, added,
    winsOver: (game, id, opponent) => meetings.get(pairKey(game, id, opponent))?.[id] ?? 0,
    // sets finished in the same second all go by the ratings from before it
    addMoment(sets) {
      const changes = new Map();
      for (const set of sets) {
        const game = gameOfSet(set), winnerId = winnerOf(set), loserId = loserOf(set);
        const winner = get(game, winnerId), loser = get(game, loserId);
        const change = K * (1 - winChance(winner.rating, loser.rating));
        changes.set(winner, (changes.get(winner) ?? 0) + change);
        changes.set(loser, (changes.get(loser) ?? 0) - change);
        winner.wins++;
        loser.losses++;
        winner.opponents.add(loserId);
        loser.opponents.add(winnerId);
        winner.sets.push(set);
        loser.sets.push(set);
        const key = pairKey(game, winnerId, loserId);
        const wins = meetings.get(key) ?? {};
        meetings.set(key, { ...wins, [winnerId]: (wins[winnerId] ?? 0) + 1 });
        added.set(game, (added.get(game) ?? 0) + 1);
      }
      for (const [player, change] of changes) player.rating += change;
    },
  };
}

// the bot's own model on what was known before the set
function pregame({ game, winner, loser, completedAt }, book) {
  const setsBefore = ({ playerId, record }) => book.get(game, playerId).sets.slice(0, record.total).reverse();
  const prediction = predict(
    { playerId: winner.playerId }, { playerId: loser.playerId }, setsBefore(winner), setsBefore(loser), { game, now: completedAt },
  );
  if (!prediction) return null;
  const { chance, h2h, common, seeding, seededSets, factors, prior } = prediction;
  return {
    probability: chance, h2h,
    commonOpponents: { total: common.total, better: common.better, worse: common.worse },
    seeding: { sharedBrackets: seeding.total, ratio: seeding.ratio, seededSets },
    factors, priorShare: prior,
  };
}

// the sets both players have a whole history for, oldest first, and how many got left out for what
function readyToRate(candidates, players, histories, { sets, conflicts }) {
  const skipped = { missingHistory: 0, incompleteHistory: 0, missingCompletionTime: 0, conflictingTarget: 0, noPriorHistory: 0 };
  const withHistory = (side) => ({ ...side, history: histories.get(side.playerId) ?? historyOf([side.playerId], players) });
  const ready = [];
  for (const candidate of candidates) {
    const saved = sets.get(candidate.setId);
    const completedAt = saved?.completedAt ?? candidate.completedAt;
    const winner = withHistory(candidate.winner), loser = withHistory(candidate.loser);
    const either = (field) => winner.history[field].length || loser.history[field].length;
    if (either('missingPlayerIds')) skipped.missingHistory++;
    else if (either('incompletePlayerIds')) skipped.incompleteHistory++;
    else if (conflicts.has(candidate.setId) || (saved && !agree(saved, candidate))) skipped.conflictingTarget++;
    else if (!completedAt) skipped.missingCompletionTime++;
    else ready.push({ ...candidate, completedAt, winner, loser });
  }
  ready.sort((a, b) => a.completedAt - b.completedAt || a.setId.localeCompare(b.setId));
  return { ready, skipped };
}

// a set as it looked just before it was played, or null when either player had no earlier one
function rate(candidate, book) {
  const { game } = candidate;
  const winnerId = candidate.winner.playerId, loserId = candidate.loser.playerId;
  const winner = book.get(game, winnerId), loser = book.get(game, loserId);
  if (!winner.sets.length || !loser.sets.length) return null;
  const formOf = ({ rating, wins, losses }) => ({ rating, record: { wins, losses, total: wins + losses } });
  const wins = book.winsOver(game, winnerId, loserId), losses = book.winsOver(game, loserId, winnerId);
  return {
    ...candidate, probability: winChance(winner.rating, loser.rating),
    winner: { ...candidate.winner, ...formOf(winner) }, loser: { ...candidate.loser, ...formOf(loser) },
    h2h: { wins, losses, total: wins + losses },
    evidence: {
      cachedGraphSetsBefore: [...book.added.values()].reduce((sum, n) => sum + n, 0), cachedGameSetsBefore: book.added.get(game),
      winnerOpponents: winner.opponents.size, loserOpponents: loser.opponents.size,
    },
  };
}

// players is the saved histories by start.gg player, aliases the ids that merge and guessed the ones merged by name alone
export function rankGlobalUpsets(localRows, { players = {}, aliases = {}, guessed = [] }) {
  const personOf = folding(aliases);
  const { candidates, localSets, excluded } = collectLocalCandidates(localRows, aliases);
  const histories = savedHistories(players, { aliases, guessed: new Set(guessed), personOf });
  const results = savedResults(players, personOf);
  const { ready, skipped } = readyToRate(candidates, players, histories, results);

  const book = ratingBook();
  const oldestFirst = [...results.sets.values()].sort((a, b) => a.completedAt - b.completedAt || a.id.localeCompare(b.id));
  const moments = [...Map.groupBy(oldestFirst, (set) => set.completedAt)];
  const rated = [];
  let nextMoment = 0;
  for (const candidate of ready) {
    while (moments[nextMoment]?.[0] < candidate.completedAt) book.addMoment(moments[nextMoment++][1]);
    const set = rate(candidate, book);
    if (set) rated.push(set);
    else skipped.noPriorHistory++;
  }
  const upsets = rated.filter((set) => set.probability < 0.5)
    .sort((a, b) => a.probability - b.probability || a.completedAt - b.completedAt || a.setId.localeCompare(b.setId));
  const everyHistory = [...histories.values()];
  return {
    schemaVersion: 1, method: METHOD,
    coverage: {
      localSets, candidateSets: candidates.length, excluded,
      historyPlayers: everyHistory.filter((history) => !history.missingPlayerIds.length).length,
      completeHistoryPlayers: everyHistory.filter((history) => history.complete).length,
      globalSets: results.sets.size, globalPlayers: new Set(oldestFirst.flatMap((set) => [winnerOf(set), loserOf(set)])).size,
      invalidHistorySets: results.invalid, conflictingSetIds: [...results.conflicts].sort(),
      evaluated: rated.length, upsets: upsets.length, skipped,
    },
    // only the sets the list could show need the bot's model, which is slower
    top: upsets.slice(0, UPSET_POOL).map((upset) => ({ ...upset, botPrediction: pregame(upset, book) })),
  };
}
