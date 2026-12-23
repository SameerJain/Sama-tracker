import { singles } from '../startgg/index.js';
import { rankOf } from '../slippi/shared.js';
import { DAY } from '../time.js';
import {
  commonOpponentsPart, formVsSeeding, headToHeadPart, seedGap, seedWeight, seeded, seedingPart, usualSeed, weigh,
} from './odds.js';

// slippi ranked needs this many sets in the season to count, the same as a rank
const SLIPPI_MIN_UPDATES = 5;
// slippi ratings are elo, so a gap in rating points turns into log odds this way. netplay form
// carries over to offline only so far, which is the noise, and a rating from few sets is noisier
// still, with the extra variance falling as each player's update count grows
const SLIPPI_SCALE = Math.LN10 / 400;
const SLIPPI_NOISE = 1;
const SLIPPI_UPDATE_SCALE = 5;

// a set from a year ago counts half as much as one today
const HALF_LIFE_DAYS = 365;

// the game they've both played the most singles sets in. DQs don't count, or a game someone only got
// DQ'd out of could win and leave nothing to predict with
function sharedGame(a, b, historyA, historyB) {
  const count = (history, player) => {
    const games = new Map();
    for (const { set } of singles(history, player)) {
      const game = set.event.videogame?.displayName;
      if (game) games.set(game, (games.get(game) ?? 0) + 1);
    }
    return games;
  };
  const gamesB = count(historyB, b);

  let best;
  let bestCount = 0;
  for (const [game, n] of count(historyA, a)) {
    const shared = Math.min(n, gamesB.get(game) ?? 0);
    if (shared > bestCount) [best, bestCount] = [game, shared];
  }
  return best;
}

const recency = (at, now) => 0.5 ** (Math.max(0, now - at) / (HALF_LIFE_DAYS * DAY));

// the singles sets they played in this game, from their side. /predict names whoever has none
export function gameSets(history, player, game) {
  return singles(history.filter((set) => set.event.videogame?.displayName === game), player);
}

function results(history, player, game, now) {
  return gameSets(history, player, game)
    .map((result) => ({ ...result, opponent: result.them.playerIds[0], weight: recency(result.set.completedAt, now) }));
}

// each bracket in the game they had a seed in, by event slug. their event history has every finished event and
// its size, so that goes first. without it the seeds come from their sets, which don't say how big it was
function bracketsOf(list, events, game, now) {
  const brackets = events
    ? events.filter(({ event, seed }) => seed > 0 && event.videogame?.displayName === game && event.startAt <= now)
      .map(({ event, seed }) => ({ slug: event.slug, name: event.tournament.name, seed, entrants: event.numEntrants, weight: recency(event.startAt, now) }))
    : list.filter(({ me }) => me.seed > 0)
      .map(({ set, me, weight }) => ({ slug: set.event.slug, name: set.event.tournament.name, seed: me.seed, weight }));
  return new Map(brackets.map((bracket) => [bracket.slug, bracket]));
}

function recordsByOpponent(list, skip) {
  const records = new Map();
  for (const { opponent, them, won, weight } of list) {
    // no id when the opponent doesn't have a start.gg account
    if (!opponent || skip.includes(opponent)) continue;
    // newest first, so it's the name they entered with last
    const record = records.get(opponent) ?? { name: them.name, wins: 0, total: 0, sets: [] };
    record.total++;
    if (won) record.wins++;
    record.sets.push({ sign: won ? 1 : -1, weight });
    records.set(opponent, record);
  }
  return records;
}

// a ranked slippi profile, with a rating that can count. pending and unranked stay out, and so
// does anything without a rating, like a watchlist entry from a failed lookup
function rankedSlippi(profile) {
  if (!profile || profile.rating == null) return null;
  if ((profile.updates ?? 0) < SLIPPI_MIN_UPDATES) return null;
  return profile;
}

// their slippi rating gap in log odds, for melee only. null unless both are ranked
function slippiGap(game, slippiA, slippiB) {
  if (game !== 'Melee') return null;
  const rankedA = rankedSlippi(slippiA);
  const rankedB = rankedSlippi(slippiB);
  if (!rankedA || !rankedB) return null;
  const diff = rankedA.rating - rankedB.rating;
  const mean = SLIPPI_SCALE * diff;
  const variance = SLIPPI_NOISE ** 2 + SLIPPI_UPDATE_SCALE / rankedA.updates + SLIPPI_UPDATE_SCALE / rankedB.updates;
  return {
    mean, variance, diff,
    aRating: rankedA.rating, bRating: rankedB.rating,
    aRank: rankOf(rankedA).name, bRank: rankOf(rankedB).name,
  };
}


// every set between them, once each, from a's side. meetings is all of them from getHeadToHead, and the histories
// count too in case that wasn't looked up
function setsBetween(a, b, listA, listB, meetings) {
  const met = new Map();
  const add = (list, them, sign) => {
    for (const { set, opponent, won, weight } of list) {
      if (opponent === them.playerId) met.set(set.id, { sign: won ? sign : -sign, weight });
    }
  };
  add(meetings, b, 1);
  add(listA, b, 1);
  add(listB, a, -1);
  return [...met.values()];
}

// who did better against each player they've both faced. ties count as half
function commonOpponents(listA, listB, skip) {
  const vsB = recordsByOpponent(listB, skip);
  const common = { better: 0, worse: 0, total: 0, opponents: [] };
  for (const [opponent, x] of recordsByOpponent(listA, skip)) {
    const y = vsB.get(opponent);
    if (!y) continue;
    common.total++;
    const diff = x.wins / x.total - y.wins / y.total;
    if (diff > 0) common.better++;
    if (diff < 0) common.worse++;
    common.opponents.push({ name: x.name, a: x, b: y });
  }
  return common;
}

// the brackets they were both seeded in, newest first for the list in verbose, and who was usually higher
function sharedBrackets(bracketsA, bracketsB) {
  const brackets = [...bracketsA.values()].filter(({ slug }) => bracketsB.has(slug))
    .map(({ slug, name, seed, weight }) => ({ slug, name, a: seed, b: bracketsB.get(slug).seed, weight }))
    .sort((x, y) => y.weight - x.weight);
  const totalWeight = brackets.reduce((sum, { weight }) => sum + weight, 0);
  const logRatio = brackets.reduce((sum, { a, b, weight }) => sum + weight * Math.log(b / a), 0);
  return {
    higher: brackets.filter(({ a, b }) => a < b).length,
    lower: brackets.filter(({ a, b }) => a > b).length,
    total: brackets.length,
    // how many times higher a was seeded, on average, weighting newer brackets more
    ratio: brackets.length ? Math.exp(logRatio / totalWeight) : 1,
    brackets,
  };
}

const NOTHING = { n: 0, part: () => [0, 0] };

function seedingEvidence(seeding, level, form, { k, variance: kVariance }) {
  const gap = seedGap(seeding.brackets, level.a, level.b);
  if (!gap) return NOTHING;
  const mean = k * gap.mean + form.a.edge - form.b.edge;
  const variance = k ** 2 * gap.variance + gap.mean ** 2 * kVariance + form.a.variance + form.b.variance;
  return { n: seeding.total || Math.min(level.a.brackets, level.b.brackets), part: seedingPart(mean, variance) };
}

// a's odds of beating b in their shared game, or the one picked. events are their event histories, which
// make seeding count for more. meetings is every set between them from getHeadToHead, which goes back past
// where the histories stop. now is when the odds are for, which only changes how much older sets count.
// slippiA and slippiB are their slippi profiles, which count when both are ranked and the game is melee.
// with no sets on start.gg but both ranked, the odds come from slippi alone. null if there's nothing to go on
export function predict(a, b, historyA, historyB, options = {}) {
  const { now = Date.now() / 1000, eventsA, eventsB, meetings = [], slippiA = null, slippiB = null } = options;
  let { game = sharedGame(a, b, historyA, historyB) } = options;
  // slippi is melee-only, so two ranked profiles are a melee matchup even with nothing on start.gg
  if (!game && slippiGap('Melee', slippiA, slippiB)) game = 'Melee';
  if (!game) return null;
  const listA = results(historyA, a, game, now);
  const listB = results(historyB, b, game, now);
  const slippi = slippiGap(game, slippiA, slippiB);
  const onlySlippi = slippi && !listA.length && !listB.length;
  if (!onlySlippi && !(listA.length && listB.length)) return null;

  const met = setsBetween(a, b, listA, listB, results(meetings, a, game, now));
  const common = commonOpponents(listA, listB, [a.playerId, b.playerId]);

  // every seeded set either of them played, once each, says how much a seed gap is worth in this game
  const seededSets = new Map([...listA, ...listB].filter(seeded).map((result) => [result.set.id, result]));
  const seedWorth = seedWeight([...seededSets.values()]);
  const notAgainst = (list, other) => list.filter(({ opponent }) => opponent !== other.playerId);
  const form = { a: formVsSeeding(notAgainst(listA, b), seedWorth.k), b: formVsSeeding(notAgainst(listB, a), seedWorth.k) };
  const bracketsA = bracketsOf(listA, eventsA, game, now);
  const bracketsB = bracketsOf(listB, eventsB, game, now);
  const seeding = sharedBrackets(bracketsA, bracketsB);
  const level = { a: usualSeed(bracketsA), b: usualSeed(bracketsB) };

  const answer = weigh([
    { key: 'h2h', n: met.length, part: headToHeadPart(met) },
    { key: 'common', n: common.total, part: commonOpponentsPart(common.opponents.map((each) => ({ a: each.a.sets, b: each.b.sets }))) },
    { key: 'seeding', ...seedingEvidence(seeding, level, form, seedWorth) },
    { key: 'slippi', ...(slippi ? { n: 1, part: seedingPart(slippi.mean, slippi.variance) } : NOTHING) },
  ]);
  return {
    game, ...answer, common, seeding, level, form, slippi,
    h2h: { wins: met.filter(({ sign }) => sign > 0).length, total: met.length },
    seedEdge: seedWorth.twiceAsHigh, seededSets: seededSets.size,
  };
}
