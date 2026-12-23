// who wins, how often, and how surprising it was
import { DAY } from '../../src/time.js';
import { byPeriod, byStart } from './dates.mjs';
import { entrantIds, inTop8, isDoubles, standingId, standingTag, winnerOf } from './entrants.mjs';

const PLACE_COUNTS = { 1: 'wins', 2: 'seconds', 3: 'thirds', 4: 'fourths', 5: 'fifths', 7: 'sevenths' };

// singles wins and top 8s from standings rows, merged by start.gg player id
export function winnersFromStandings(rows) {
  const players = {};
  for (const row of rows.filter((each) => !isDoubles(each))) for (const standing of row.standings) {
    for (const entrant of standing.players?.length ? standing.players : [null]) {
      const id = standingId({ players: [entrant], name: standing.name });
      const tag = entrant?.tag || standing.name;
      const player = players[id] ??= {
        id, tag, wins: 0, seconds: 0, thirds: 0, fourths: 0, fifths: 0, sevenths: 0, top8: 0,
        names: new Set(), firstDate: row.startAt, lastDate: row.startAt,
      };
      if (tag.length > player.tag.length) player.tag = tag;
      player.names.add(standing.name);
      if (PLACE_COUNTS[standing.placement]) player[PLACE_COUNTS[standing.placement]]++;
      if (inTop8(standing)) player.top8++;
      player.firstDate = Math.min(player.firstDate, row.startAt);
      player.lastDate = Math.max(player.lastDate, row.startAt);
    }
  }
  return Object.values(players)
    .map((player) => ({ ...player, names: [...player.names] }))
    .sort((a, b) => b.wins - a.wins || b.top8 - a.top8);
}

// longest runs of consecutive-edition wins. a winner nobody can name breaks a run
export function streaksFromStandings(rows) {
  const runs = [];
  let run = null;
  for (const row of rows.filter((each) => !isDoubles(each)).sort(byStart)) {
    const winner = winnerOf(row)?.players[0];
    if (winner?.id == null) run = null;
    else if (run?.pid === String(winner.id)) {
      run.n++;
      run.to = row.startAt;
    } else {
      run = { pid: String(winner.id), tag: standingTag(winnerOf(row)), n: 1, from: row.startAt, to: row.startAt };
      runs.push(run);
    }
  }
  const ranked = runs.filter((each) => each.n >= 2).sort((a, b) => b.n - a.n);
  // a run tied with the 5th stays, or someone's real 3-win streak goes missing. 2 in a row is too common to list every one
  const shortest = Math.max(3, ranked[4]?.n ?? 3);
  return ranked.filter((each, i) => i < 5 || each.n >= shortest);
}

// everyone who's won a singles tournament, newest first win first
export function firstTournamentWins(standings) {
  const wins = new Map();
  const singles = standings.filter((row) => !isDoubles(row) && !/redemption/i.test(row.eventName));
  for (const row of singles.sort(byStart)) {
    const winner = winnerOf(row);
    if (!winner) continue;
    const [player = { id: standingId(winner), tag: winner.name }] = winner.players ?? [];
    const id = String(player.id);
    if (!wins.has(id)) wins.set(id, { id, tag: player.tag, startAt: row.startAt, wins: 0 });
    wins.get(id).wins++;
  }
  return [...wins.values()].sort((a, b) => b.startAt - a.startAt);
}

export const hasTop8 = (row) => !isDoubles(row) && row.standings.some(inTop8);
const listsByEvent = (rows) => new Map(rows.map((row) => [row.eventId, row]));

// everyone at an event. someone who placed but is missing from its entrant list still entered
function everyoneAt(list, standings) {
  const ids = entrantIds(list);
  for (const standing of standings) if (!ids.has(standingId(standing))) ids.set(standingId(standing), standingTag(standing));
  return ids;
}

// top-8 and win rates over the main events each player entered. an event without an entrant list or a top 8 yet can't
// count toward anyone's events, so it's left out
export function top8Rates(standings, rows) {
  const listOf = listsByEvent(rows);
  const players = {};
  for (const row of standings) {
    const list = listOf.get(row.eventId);
    if (!list || isDoubles(list) || !hasTop8(row)) continue;
    const top8 = row.standings.filter(inTop8);
    for (const [id, tag] of everyoneAt(list, top8)) {
      players[id] ??= { id, tag, entered: 0, wins: 0, top8: 0 };
      players[id].entered++;
    }
    const placed = new Set();
    for (const standing of top8) {
      const id = standingId(standing);
      if (placed.has(id)) continue;
      placed.add(id);
      players[id].top8++;
      if (standing.placement === 1) players[id].wins++;
    }
  }
  return Object.values(players)
    .map((player) => ({ ...player, top8Rate: player.top8 / player.entered, winRate: player.wins / player.entered }))
    .sort((a, b) => b.top8Rate - a.top8Rate || b.entered - a.entered || a.tag.localeCompare(b.tag));
}

// top8Rates split by period, with an entry for each period someone entered in
export function top8Trend(standings, rows, periodOf) {
  const listOf = listsByEvent(rows);
  const counted = standings.filter((row) => hasTop8(row) && !isDoubles(listOf.get(row.eventId) ?? {}));
  const periods = byPeriod(counted, (row) => periodOf(row.startAt));
  const players = {};
  for (const [period, events] of periods) for (const { id, tag, entered, top8, wins, top8Rate } of top8Rates(events, rows)) {
    players[id] ??= { id, tag, per: {} };
    players[id].per[period] = { entered, top8, wins, top8Rate };
  }
  return { periods: periods.map(([period]) => period), players: Object.values(players) };
}

const YEAR = 365 * DAY;

// the favourite each night is whoever entered with the most tournament wins in the year before it, ties all counting. the
// outcome is favourite, upset, open when no recent champion entered, or unknown with no entrant list. firstWin marks
// someone's first tournament win here
export function favourites(standings, rows) {
  const listOf = listsByEvent(rows);
  const pastWins = [];
  const singles = standings.filter((row) => !isDoubles(row) && !isDoubles(listOf.get(row.eventId) ?? {}) && winnerOf(row));
  return singles.sort(byStart).map((row) => {
    const winner = { id: standingId(winnerOf(row)), tag: standingTag(winnerOf(row)) };
    const recentWins = {};
    for (const { id, startAt } of pastWins) {
      if (startAt >= row.startAt - YEAR && startAt < row.startAt) recentWins[id] = (recentWins[id] ?? 0) + 1;
    }
    const firstWin = !pastWins.some((win) => win.id === winner.id);
    pastWins.push({ id: winner.id, startAt: row.startAt });
    return {
      eventId: row.eventId, tournamentId: row.tournamentId ?? null, startAt: row.startAt,
      winner, winnerWins: recentWins[winner.id] ?? 0, ...favouritesAt(row, listOf.get(row.eventId), recentWins, winner), firstWin,
    };
  });
}

function favouritesAt(row, list, recentWins, winner) {
  if (!list) return { favourites: [], favouriteWins: 0, favouritePlace: null, outcome: 'unknown' };
  const entered = [...everyoneAt(list, row.standings)].map(([id, tag]) => ({ id, tag }));
  const most = Math.max(0, ...entered.map(({ id }) => recentWins[id] ?? 0));
  const best = most ? entered.filter(({ id }) => recentWins[id] === most) : [];
  const isFavourite = (id) => best.some((each) => each.id === id);
  const places = row.standings.filter((standing) => isFavourite(standingId(standing))).map((standing) => standing.placement);
  const against = isFavourite(winner.id) ? 'favourite' : 'upset';
  return {
    favourites: best, favouriteWins: most, favouritePlace: places.length ? Math.min(...places) : null,
    outcome: best.length ? against : 'open',
  };
}

// how spread out the tournament wins were per period, from favourites() rows. topShare is the most wins one player took
// over the period's nights
export function winSpread(results, periodOf) {
  return byPeriod(results, (row) => periodOf(row.startAt)).map(([period, nights]) => {
    const winsByPlayer = Object.values(Object.groupBy(nights, (row) => row.winner.id));
    const [mostWins] = winsByPlayer.toSorted((a, b) => b.length - a.length);
    const favourite = nights.filter((row) => row.outcome === 'favourite').length;
    const upset = nights.filter((row) => row.outcome === 'upset').length;
    return {
      period, nights: nights.length, champions: winsByPlayer.length, firstWins: nights.filter((row) => row.firstWin).length,
      top: { ...mostWins[0].winner, wins: mostWins.length }, topShare: mostWins.length / nights.length,
      favourite, upset, favouriteRate: favourite + upset ? favourite / (favourite + upset) : null,
    };
  });
}
