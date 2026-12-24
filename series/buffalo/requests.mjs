// what the archive asks start.gg for: Buffalo's tournaments, their events and a whole bracket
import { allPages, fitPage, pagesOf, query } from '../../src/startgg/queue.js';
import { inRegion } from './region.mjs';

const PER_PAGE = 40;
// a set carries its games and their characters, so far fewer fit
const SETS_PER_PAGE = 10;
// someone with this many tournaments here is a local organizer, so what they run online counts too
const LOCAL_ORGANIZER = 3;

const TOURNAMENT_PAGE = `pageInfo { totalPages }
  nodes { id name slug city addrState venueName venueAddress numAttendees startAt endAt isOnline lat lng owner { id } }`;
const NEARBY_Q = `query ($page: Int!, $perPage: Int!) {
  tournaments(query: { page: $page, perPage: $perPage, sortBy: "startAt",
    filter: { past: true, addrState: "NY", location: { distanceFrom: "42.8864,-78.8784", distance: "100mi" } } }) { ${TOURNAMENT_PAGE} } }`;
const OWNED_Q = `query ($id: ID!, $page: Int!, $perPage: Int!) { user(id: $id) {
  tournaments(query: { page: $page, perPage: $perPage, filter: { past: true, tournamentView: "admin" } }) { ${TOURNAMENT_PAGE} } } }`;
const PARTICIPANTS = 'participants { player { id gamerTag } user { slug } }';
const ENTRANTS_Q = `query ($id: ID!, $page: Int!, $perPage: Int!) { event(id: $id) {
  entrants(query: { page: $page, perPage: $perPage }) { pageInfo { totalPages } nodes { name ${PARTICIPANTS} } } } }`;
const STANDINGS_Q = `query ($id: ID!, $page: Int!, $perPage: Int!) { event(id: $id) {
  standings(query: { page: $page, perPage: $perPage }) {
    pageInfo { totalPages } nodes { placement entrant { name ${PARTICIPANTS} } } } } }`;

const EVENTS_Q = 'query ($id: ID!) { tournament(id: $id) { events { id name slug numEntrants videogame { id displayName } } } }';
const SETS_Q = `query ($id: ID!, $page: Int!, $perPage: Int!) { event(id: $id) {
  sets(page: $page, perPage: $perPage, sortType: RECENT, filters: { state: [3], showByes: false }) {
    pageInfo { totalPages }
    nodes { id winnerId slots { entrant { id participants { player { id gamerTag } } } standing { stats { score { value } } } }
      games { winnerId selections { entrant { id } character { name } } } } } } }`;

export const ONLINE_LOCAL = 'local organizer online';

// a clear error instead of start.gg's 401 when the token isn't loaded
function needToken() {
  if (!process.env.STARTGG_TOKEN) throw new Error('missing STARTGG_TOKEN, run it with --env-file=.env');
}

// every page of a list. one start.gg calls too complex gets asked for again as smaller pages
async function askAll(text, variables, perPage, pick) {
  needToken();
  const getPage = pagesOf(text, variables, pick);
  const pages = await allPages((page) => fitPage(getPage, page, perPage));
  return pages.flatMap((page) => page.nodes);
}

async function events(tournamentId) {
  needToken();
  const data = await query(EVENTS_Q, { id: tournamentId });
  return data?.tournament?.events ?? [];
}

async function discover() {
  const nearby = (await askAll(NEARBY_Q, {}, PER_PAGE, (data) => data.tournaments)).filter(inRegion);
  const byOwner = Map.groupBy(nearby.filter((tournament) => tournament.owner?.id), (tournament) => tournament.owner.id);
  const found = [...nearby];
  for (const [id, held] of byOwner) {
    if (held.length < LOCAL_ORGANIZER) continue;
    const managed = await askAll(OWNED_Q, { id }, PER_PAGE, (data) => data.user?.tournaments);
    // helping admin someone else's isn't running it
    const owned = managed.filter((tournament) => tournament.isOnline && String(tournament.owner?.id) === String(id));
    found.push(...owned.map((tournament) => ({ ...tournament, foundBy: ONLINE_LOCAL })));
  }
  return found;
}

const playersOf = (entrant) => (entrant?.participants ?? [])
  .map(({ player, user }) => ({ id: player?.id, tag: player?.gamerTag, slug: user?.slug ?? null }))
  .filter((player) => player.id != null);

// each entrant's players in these sets, by entrant id
function entrantPlayers(sets) {
  const players = new Map();
  for (const entrant of sets.flatMap((set) => (set.slots ?? []).map((slot) => slot?.entrant))) {
    if (!entrant?.id || players.has(String(entrant.id))) continue;
    players.set(String(entrant.id), (entrant.participants ?? []).map((each) => ({ id: each?.player?.id, tag: each?.player?.gamerTag })));
  }
  return players;
}

// the games a side won, when the TO entered a score. -1 is a DQ, and a missing score stays null
function scoreOf(slot) {
  const value = slot.standing?.stats?.score?.value;
  return typeof value === 'number' ? value : null;
}

// a finished set as its winner, loser and score, or null for one missing a side
function setResult({ id, winnerId, slots }, players) {
  const entered = (slots ?? []).filter((slot) => slot?.entrant?.id != null);
  const winner = entered.find((slot) => String(slot.entrant.id) === String(winnerId));
  const loser = entered.find((slot) => String(slot.entrant.id) !== String(winnerId));
  if (!winner || !loser) return null;
  const wScore = scoreOf(winner), lScore = scoreOf(loser);
  const playersIn = (slot) => players.get(String(slot.entrant.id));
  return { id: String(id), wPlayers: playersIn(winner), lPlayers: playersIn(loser), wScore, lScore, dq: wScore === -1 || lScore === -1 };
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

async function bracket(id) {
  const entrants = await askAll(ENTRANTS_Q, { id }, PER_PAGE, (data) => data.event?.entrants);
  const standings = await askAll(STANDINGS_Q, { id }, PER_PAGE, (data) => data.event?.standings);
  const sets = await askAll(SETS_Q, { id }, SETS_PER_PAGE, (data) => data.event?.sets);
  const players = entrantPlayers(sets);
  return {
    entrants: entrants.map((entrant) => ({ name: entrant.name, players: playersOf(entrant) })),
    standings: standings.map(({ placement, entrant }) => ({ placement, name: entrant?.name, players: playersOf(entrant) })),
    sets: sets.map((set) => setResult(set, players)).filter(Boolean),
    games: sets.flatMap((set) => (set.games ?? []).map((game) => gameResult(set, game, players))).filter(Boolean),
  };
}

export const LIVE = { discover, events, bracket };
