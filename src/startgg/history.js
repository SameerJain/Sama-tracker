import { aliases, allPages, cleanId, connectionPage, fitPage, lookupMany, pagesOf, query } from './queue.js';
import { SET_SLOTS, namedGame, singles, toSets, uniqueSets } from './sets.js';

// what someone has played: their finished sets, and how they did in each event

export const playerSetsQuery = (fields) => `
  query ($id: ID!, $page: Int!, $perPage: Int!, $opponentId: ID, $filters: SetFilters) {
    player(id: $id) {
      sets(perPage: $perPage, page: $page, opponentId: $opponentId, filters: $filters) {
        pageInfo { totalPages }
        nodes { ${fields} }
      }
    }
  }
`;

// start.gg can only filter by when a set changed, and an old one can be edited today, so reports check completedAt too
export const dateFilter = (since) => since ? { updatedAfter: since - 1 } : {};

export const singlesFilters = (since) => ({ state: [3], entrantSize: [1], ...dateFilter(since) });

const newestFirst = (sets) => sets.sort((a, b) => b.completedAt - a.completedAt);

// { placement, seed, dq, event } for an event they entered. null until it's over, and without a tournament, since
// placement lines link it
function finish({ userEntrant, state, ...event }) {
  const placement = userEntrant?.standing?.placement;
  if (state !== 'COMPLETED' || !placement || !event.tournament) return null;
  return { placement, seed: userEntrant.initialSeedNum, dq: userEntrant.isDisqualified, event: namedGame(event) };
}

const HISTORY_QUERY = playerSetsQuery(`
  id
  completedAt
  fullRoundText
  winnerId
  vodUrl
  event { name slug videogame { id displayName } tournament { name isOnline } }
  ${SET_SLOTS}
`);

// for history/predict and opponent-filtered h2h. no games or characters, so 40 sets come to about 960
// objects. adding numEntrants put a page at 1003, so bracket sizes come from getEventHistory.
// opponent lookups can include teams, so 30 leaves room for their extra participants. a top player's
// page can still go over, which fitPage splits
// pages can come back short or empty in the middle, so totalPages is the only way to know it's the end
export async function getSetHistory(playerId, page, { opponentId, ...filters } = {}) {
  // start.gg rejects entrantSize with opponentId, so getHeadToHead checks for singles itself
  const setFilters = opponentId ? { state: [3], ...filters } : { state: [3], entrantSize: [1], ...filters };
  const getPage = pagesOf(HISTORY_QUERY, { id: playerId, opponentId, filters: setFilters }, (data) => data.player?.sets);
  const { totalPages, nodes } = await fitPage(getPage, page, opponentId ? 30 : 40);
  return { totalPages, sets: toSets(nodes) };
}

// every singles meeting, newest first, DQs left out. usually one opponent-filtered page is enough
export async function getHeadToHead(playerId, opponentId, since) {
  const pages = await allPages((page) => getSetHistory(playerId, page, { opponentId, ...dateFilter(since) }));
  const sets = pages.flatMap((page) => page.sets).filter((set) => set.sides.every((side) => side.playerIds.length === 1));
  const played = singles(sets, { playerId }).filter(({ them }) => them.playerIds.includes(opponentId));
  return newestFirst(uniqueSets(played.map(({ set }) => set)));
}

// sets completed in [since, until), newest first. updatedAfter also brings back old sets that got
// edited, so every page gets read before going by completion time
export async function getPeriodHistory(playerId, since, until) {
  const pages = await allPages((page) => getSetHistory(playerId, page, { updatedAfter: since - 1 }));
  const sets = pages.flatMap((page) => page.sets).filter((set) => set.completedAt >= since && set.completedAt < until);
  return newestFirst(uniqueSets(sets));
}

const DOUBLES_QUERY = playerSetsQuery(`
  id
  completedAt
  fullRoundText
  winnerId
  vodUrl
  event { id name slug videogame { id displayName } tournament { name } }
  slots {
    entrant { id name initialSeedNum participants { player { id gamerTag } } }
    standing { stats { score { value } } }
  }
`);

// for /doubles, 2v2 sets only. a team's slot has 2 more participant objects than singles, the same
// room opponent lookups leave for teams, so 30 a page. gamerTag isn't an object, so naming partners
// costs nothing. event id is for getDoublesEvents
export async function getDoublesHistory(playerId, page) {
  const getPage = pagesOf(DOUBLES_QUERY, { id: playerId, filters: { state: [3], entrantSize: [2] } }, (data) => data.player?.sets);
  const { totalPages, nodes } = await fitPage(getPage, page, 30);
  return { totalPages, sets: toSets(nodes) };
}

// Map of event id to finish() plus partners for the doubles events their sets came
// from. a set doesn't say where the team finished, and user.events has no documented doubles filter,
// so each event gets looked up with their entrant. ~9 objects an event, so 40 a request
export async function getDoublesEvents(player, eventIds) {
  const data = await lookupMany(eventIds, (group) => `{
    ${aliases(group, 'e', 'event', `
      id name slug startAt numEntrants state videogame { id displayName } tournament { name }
      userEntrant(userId: ${cleanId(player.userId)}) {
        initialSeedNum isDisqualified standing { placement } participants { player { id gamerTag } }
      }
    `)}
  }`, undefined, 40);

  const events = new Map();
  for (const id of eventIds) {
    const finished = finish(data[`e${id}`] ?? {});
    if (!finished) continue;
    const partners = (data[`e${id}`].userEntrant.participants ?? []).map((participant) => participant.player)
      .filter((each) => each && String(each.id) !== String(player.playerId))
      .map((each) => ({ id: each.id, tag: each.gamerTag }));
    events.set(id, { ...finished, partners });
  }
  return events;
}

const EVENT_HISTORY_QUERY = `
  query ($id: ID!, $page: Int!, $perPage: Int!) {
    user(id: $id) {
      events(query: { page: $page, perPage: $perPage, filter: { eventType: 1 } }) {
        pageInfo { totalPages }
        nodes {
          name
          slug
          startAt
          numEntrants
          state
          videogame { id displayName }
          tournament { name isOnline }
          userEntrant(userId: $id) { initialSeedNum isDisqualified standing { placement } }
        }
      }
    }
  }
`;

// every finished singles event they entered, newest first. an event is ~7 objects, so 120 a page. start.gg lists
// the newest first too, so recent:true reads one page, plenty for what someone played this week
export async function getEventHistory(userId, { recent = false, since } = {}) {
  const ask = pagesOf(EVENT_HISTORY_QUERY, { id: userId }, (data) => data.user?.events);
  const getPage = (page) => fitPage(ask, page, 120);
  const pages = recent || since ? [await getPage(1)] : await allPages(getPage);
  if (since && !recent) {
    while (pages.length < pages[0].totalPages && !pages.at(-1).nodes.some((event) => event.startAt != null && event.startAt < since)) {
      pages.push(await getPage(pages.length + 1));
    }
  }

  const events = pages.flatMap((page) => page.nodes).map(finish).filter(Boolean);
  return events.sort((a, b) => b.event.startAt - a.event.startAt);
}

const STATS_QUERY = `
  query ($id: ID!, $videogameId: ID, $page: Int!, $perPage: Int!, $standings: Boolean!, $filters: SetFilters) {
    player(id: $id) {
      recentStandings(limit: 15, videogameId: $videogameId) @include(if: $standings) {
        placement
        isFinal
        entrant {
          initialSeedNum
          isDisqualified
          event { name slug numEntrants startAt videogame { id } tournament { name slug isOnline } }
        }
      }
      sets(perPage: $perPage, page: $page, filters: $filters) {
        pageInfo { totalPages }
        nodes {
          id
          completedAt
          winnerId
          vodUrl
          event { name slug videogame { id displayName } tournament { name isOnline } }
          ${SET_SLOTS}
        }
      }
    }
  }
`;

// 30 sets keeps this under the object limit. since is unix seconds, venue offline or online,
// and the window fills from further pages the way a game filter does. a page that goes over gets split
// by fitPage, and its first part still has the standings because it's still page 1
export async function getStats(playerId, { videogameId, since, venue } = {}) {
  const inScope = (set) => (!videogameId || set.event.videogame?.id === videogameId)
    && (!since || (set.completedAt ?? 0) >= since)
    && (!venue || (set.event.tournament?.isOnline ?? null) === (venue === 'online'));
  const getPage = (page) => fitPage(async (page, perPage) => {
    const filters = singlesFilters(since);
    const { player } = await query(STATS_QUERY, { id: playerId, videogameId, page, perPage, standings: page === 1, filters });
    return { ...connectionPage(player?.sets), standings: player?.recentStandings };
  }, page, 30);

  const first = await getPage(1);
  // start.gg filters standings by the game the TO tagged, so one named for the other game comes out here
  const standings = (first.standings ?? [])
    .filter((standing) => standing.isFinal && standing.placement && standing.entrant?.event)
    .map(({ placement, entrant }) => ({
      placement, seed: entrant.initialSeedNum, dq: entrant.isDisqualified, event: namedGame(entrant.event),
    }))
    .filter(({ event }) => !videogameId || event.videogame?.id === videogameId);
  const sets = toSets(first.nodes);
  if (!videogameId && !since && !venue) return { standings, sets };

  // Player.sets has no filter for these, so keep reading until the recent window is full for them
  const matching = sets.filter(inScope);
  for (let page = 2; page <= first.totalPages && matching.length < 30; page++) {
    const next = await getPage(page);
    matching.push(...toSets(next.nodes).filter(inScope));
  }
  return { standings, sets: matching.slice(0, 30) };
}
