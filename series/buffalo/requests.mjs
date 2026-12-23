// what the archive asks start.gg for: Buffalo's tournaments, their events and a whole bracket
import { askAll, getCharGames, getEvents } from '../scrape/scrape.mjs';
import { inRegion } from './region.mjs';

const PER_PAGE = 40;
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

export const ONLINE_LOCAL = 'local organizer online';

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

async function bracket(id) {
  const entrants = await askAll(ENTRANTS_Q, { id }, PER_PAGE, (data) => data.event?.entrants);
  const standings = await askAll(STANDINGS_Q, { id }, PER_PAGE, (data) => data.event?.standings);
  const { sets, games } = await getCharGames(id);
  return {
    entrants: entrants.map((entrant) => ({ name: entrant.name, players: playersOf(entrant) })),
    standings: standings.map(({ placement, entrant }) => ({ placement, name: entrant?.name, players: playersOf(entrant) })),
    sets,
    games,
  };
}

export const LIVE = { discover, events: getEvents, bracket };
