// start.gg requests for the series scrapes, through the bot's own queue in src/startgg/queue.js: the same rate limit, retries,
// outage tracking and page splitting. the scrapes share the token with the deployed bot, so they ask a little slower than its
// 800ms
import { allPages, fitPage, pagesOf, query, setRequestGap } from '../../src/startgg/queue.js';
import { byStart } from '../stats/dates.mjs';

setRequestGap(900);

// a clear error instead of start.gg's 401 when the token isn't loaded
function needToken() {
  if (!process.env.STARTGG_TOKEN) throw new Error('missing STARTGG_TOKEN, run it with --env-file=.env');
}

async function ask(text, variables) {
  needToken();
  return query(text, variables);
}

// every page of a list. one start.gg calls too complex gets asked for again as smaller pages
export async function askAll(text, variables, perPage, pick) {
  needToken();
  const getPage = pagesOf(text, variables, pick);
  const pages = await allPages((page) => fitPage(getPage, page, perPage));
  return pages.flatMap((page) => page.nodes);
}

const playersOf = (entrant) => (entrant?.participants ?? []).map((each) => ({ id: each?.player?.id, tag: each?.player?.gamerTag }));

const TOURNAMENTS_Q = `query ($page: Int!, $perPage: Int!, $filter: TournamentPageFilter) {
  tournaments(query: { page: $page, perPage: $perPage, filter: $filter, sortBy: "startAt" }) {
    pageInfo { totalPages }
    nodes { id name slug city addrState venueName venueAddress numAttendees startAt endAt isOnline owner { id slug } }
  }
}`;

// no list at all isn't an empty one. taking it as one would call the search done until the next scheduled day
function tournamentList(data) {
  if (!data?.tournaments) throw new Error('start.gg sent no tournament list');
  return data.tournaments;
}

// all tournaments in a state within [after, before]. a null state with a name finds ones saved with no state, like online events
export async function searchTournaments({ state = 'NY', name, after, before }) {
  const filter = { ...(state && { addrState: state }), ...(name && { name }), afterDate: after, beforeDate: before };
  const found = await askAll(TOURNAMENTS_Q, { filter }, 100, tournamentList);
  const byId = new Map(found.map((tournament) => [tournament.id, tournament]));
  return [...byId.values()].sort(byStart);
}

const EVENT_FIELDS = 'id name slug numEntrants videogame { id displayName }';
const EVENTS_Q = `query ($id: ID!) { tournament(id: $id) { events { ${EVENT_FIELDS} } } }`;
export async function getEvents(tournamentId) {
  const data = await ask(EVENTS_Q, { id: tournamentId });
  return data?.tournament?.events ?? [];
}

// one tournament as start.gg has it now, with its events. the scan can save a night before registration closes, so the recheck
// asks again for its counts and events. null once start.gg doesn't have it
const TOURNAMENT_Q = `query ($id: ID!) { tournament(id: $id) {
  id name slug city addrState venueName venueAddress numAttendees startAt endAt isOnline events { ${EVENT_FIELDS} } } }`;
export async function getTournament(tournamentId) {
  const data = await ask(TOURNAMENT_Q, { id: tournamentId });
  return data?.tournament ?? null;
}

const STANDINGS_Q = `query ($id: ID!) { event(id: $id) {
  standings(query: { perPage: 8, page: 1 }) { nodes { placement entrant { name participants { player { id gamerTag } } } } } } }`;
export async function getTop8(eventId) {
  const data = await ask(STANDINGS_Q, { id: eventId });
  const standings = data?.event?.standings?.nodes ?? [];
  return standings.map(({ placement, entrant }) => ({ placement, name: entrant?.name, players: playersOf(entrant) }));
}

const ENTRANTS_Q = `query ($id: ID!, $page: Int!, $perPage: Int!) { event(id: $id) {
  entrants(query: { page: $page, perPage: $perPage }) {
    pageInfo { totalPages }
    nodes { id name participants { player { id gamerTag } } } } } }`;
export async function getEntrants(eventId) {
  const entrants = await askAll(ENTRANTS_Q, { id: eventId }, 50, (data) => data?.event?.entrants);
  // saved as null when start.gg has no player there, which is how the entrant lists have always kept it
  return entrants.map((entrant) => ({ name: entrant.name, players: playersOf(entrant).map(({ id = null, tag = null }) => ({ id, tag })) }));
}

const SET_FIELDS = 'id winnerId slots { entrant { id participants { player { id gamerTag } } } standing { stats { score { value } } } }';
const setsQuery = (fields) => `query ($id: ID!, $page: Int!, $perPage: Int!) { event(id: $id) {
  sets(page: $page, perPage: $perPage, sortType: RECENT, filters: { state: [3], showByes: false }) {
    pageInfo { totalPages }
    nodes { ${fields} } } } }`;
const SETS_Q = setsQuery(`${SET_FIELDS} games { winnerId selections { entrant { id } character { name } } }`);
// results only, no games, so a page holds 4 times as many sets
const RESULTS_Q = setsQuery(SET_FIELDS);

const finishedSets = (text, eventId, perPage) => askAll(text, { id: eventId }, perPage, (data) => data.event?.sets);

// each entrant's players, by entrant id
function entrantPlayers(sets) {
  const players = new Map();
  for (const entrant of sets.flatMap((set) => (set.slots ?? []).map((slot) => slot?.entrant))) {
    if (entrant?.id && !players.has(String(entrant.id))) players.set(String(entrant.id), playersOf(entrant));
  }
  return players;
}

// the games a side won, when the TO entered a score. -1 is a DQ, and a missing score stays null
function scoreOf(slot) {
  const value = slot?.standing?.stats?.score?.value;
  return typeof value === 'number' ? value : null;
}

// one winner and loser per finished set
export function setResults(sets, players = entrantPlayers(sets)) {
  return sets.flatMap(({ id, winnerId, slots }) => {
    const entered = (slots ?? []).filter((slot) => slot?.entrant?.id != null);
    const winner = entered.find((slot) => String(slot.entrant.id) === String(winnerId));
    const loser = entered.find((slot) => String(slot.entrant.id) !== String(winnerId));
    if (!winner || !loser) return [];
    const wScore = scoreOf(winner), lScore = scoreOf(loser);
    const playersIn = (slot) => players.get(String(slot.entrant.id)) ?? [];
    return [{
      id: String(id), wPlayers: playersIn(winner), lPlayers: playersIn(loser), wScore, lScore, dq: wScore === -1 || lScore === -1,
    }];
  });
}

// every finished set in an event as winner, loser and score, without the games. what the set backfill uses
export async function getSetResults(eventId, perPage = 40) {
  return setResults(await finishedSets(RESULTS_Q, eventId, perPage));
}

// a reported game as who won it with which character, or null when someone's character wasn't reported
function gameResult(set, { winnerId, selections }, players) {
  const winner = (selections ?? []).find((pick) => String(pick?.entrant?.id) === String(winnerId));
  const loser = (selections ?? []).find((pick) => String(pick?.entrant?.id) !== String(winnerId));
  if (!winner?.character?.name || !loser?.character?.name) return null;
  const wEntrant = String(winnerId), lEntrant = String(loser.entrant.id);
  return {
    wChar: winner.character.name, lChar: loser.character.name, wEntrant, lEntrant,
    wPlayers: players.get(wEntrant) ?? [], lPlayers: players.get(lEntrant) ?? [], setId: String(set.id),
  };
}

// games a set's score says were played. a DQ or a missing score played none that count
function gamesInScore(set) {
  const scores = (set.slots ?? []).map(scoreOf);
  return scores.length >= 2 && scores.every((score) => score !== null && score >= 0) ? scores.reduce((a, b) => a + b, 0) : 0;
}

// every finished set in an event with its games' characters and both sides' players
export async function getCharGames(eventId, perPage = 10) {
  const nodes = await finishedSets(SETS_Q, eventId, perPage);
  const players = entrantPlayers(nodes);
  const reported = nodes.flatMap((set) => (set.games ?? []).map((game) => gameResult(set, game, players)));
  const games = reported.filter(Boolean);
  return {
    totalSets: nodes.length,
    sets: setResults(nodes, players),
    games,
    gamesTotal: reported.length,
    setsWithChars: new Set(games.map((game) => game.setId)).size,
    gamesPlayed: nodes.reduce((sum, set) => sum + gamesInScore(set), 0),
  };
}
