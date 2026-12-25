import { HOUR, secondsNow } from '../time.js';
import { aliases, allPages, cleanId, currentPass, fitPage, lookupMany, pagesOf, query } from './queue.js';
import { CALLED_FIELDS, SET_FIELDS, SET_SLOTS, UNPLAYED_FIELDS, outcomeOf, toSet, toSets, uniqueSets } from './sets.js';

// sets at tournaments going on now: just finished, called, on stream or still to play

// servers sharing a check pass ask for sets updated since a time rounded down to this, so two servers whose last
// checks were seconds apart send the same request and share its answer
const SHARED_SINCE_STEP = 5 * 60;

// set states: 1 waiting, 2 in progress, 3 done, 4 ready, 6 called, 7 queued
export const UNPLAYED_STATES = [1, 4, 6, 7];

// sets get left called or in progress forever, so the ones going on now are the last hour's
const lastHour = () => secondsNow() - HOUR;

// a check across servers asks once which of all their players had a set called, on stream or finished in the last hour,
// so a server where nobody's playing costs nothing. players it didn't cover stay in, and so does everyone when that
// question failed or this one goes further back
async function playingInPass(playerIds, since) {
  const pass = currentPass();
  if (!pass?.everyone.length || !(since >= pass.startedAt - HOUR)) return playerIds;
  pass.playing ??= getActivePlayers(pass.everyone, pass.startedAt - HOUR, { state: [2, 3, 6] }).catch(() => null);
  const playing = await pass.playing;
  return playing ? playerIds.filter((id) => playing.has(id) || !pass.everyone.includes(id)) : playerIds;
}

// their newest finished sets, or the ones in other states
export async function getSets(playerIds, { since, perPage = 10, states = [3], fields = SET_FIELDS }) {
  const data = await lookupMany(await playingInPass(playerIds, since), (group) => `
    query ($perPage: Int!, $filters: SetFilters) {
      ${aliases(group, 'p', 'player', `sets(perPage: $perPage, page: 1, filters: $filters) { nodes { ${fields} } }`)}
    }
  `, { perPage, filters: { state: states, updatedAfter: since } });

  return uniqueSets(toSets(Object.values(data).flatMap((player) => player?.sets?.nodes ?? [])));
}

export async function getStreamedSets(playerIds) {
  // last hour only, old sets get left in progress forever
  const sets = await getSets(playerIds, { since: lastHour(), perPage: 3, states: [2, 6] });
  // some streams have no name to link to
  return sets.filter((set) => set.stream?.streamName);
}

// called sets for match call pings. last hour only, since a set stays called until it starts
export function getCalledSets(playerIds) {
  return getSets(playerIds, { since: lastHour(), perPage: 3, states: [6], fields: CALLED_FIELDS });
}

// the ones with a set matching filters updated since then, finished singles unless it says otherwise. a set finished then
// was updated then too, so nobody who played gets missed. one id each, so 50 players fit in a request
export async function getActivePlayers(playerIds, since, filters = { state: [3], entrantSize: [1] }) {
  const data = await lookupMany(playerIds, (group) => `
    query ($filters: SetFilters) {
      ${aliases(group, 'p', 'player', 'sets(perPage: 1, page: 1, filters: $filters) { nodes { id } }')}
    }
  `, { filters: { ...filters, updatedAfter: since - 1 } }, 50);
  return new Set(playerIds.filter((id) => data[`p${id}`]?.sets?.nodes?.length));
}

const eventSetsQuery = (fields, sortType) => `
  query ($id: ID!, $page: Int!, $perPage: Int!, $filters: SetFilters) {
    event(id: $id) {
      sets(page: $page, perPage: $perPage, sortType: ${sortType}, filters: $filters) {
        pageInfo { totalPages }
        nodes { ${fields} }
      }
    }
  }
`;

const RUN_QUERY = eventSetsQuery(`
  id state completedAt fullRoundText winnerId startAt vodUrl
  event { name slug videogame { id displayName } }
  station { number }
  ${SET_SLOTS}
`, 'STANDARD');

// a set is about 16 objects, 17 with its station, so 30 a page comes to about 510.
// the event's game rides along so the run's head-to-head button filters to it
export async function getRunSets(eventId, playerId) {
  const getPage = pagesOf(RUN_QUERY, { id: eventId, filters: { playerIds: [playerId], showByes: false } }, (data) => data.event?.sets);
  const pages = await allPages((page) => fitPage(getPage, page, 30));
  return toSets(pages.flatMap((page) => page.nodes));
}

// a set with its games is about 55 objects, so 10 an event a page comes to about 550
const EVENT_SETS_PER_PAGE = 10;

// every set in these events matching filters, whoever played. most checks find a few sets or none, so the
// events share a request that splits when it runs over, and an event with more than a page gets the rest on its own
async function setsInEvents(eventIds, filters, { fields = SET_FIELDS, perPage = EVENT_SETS_PER_PAGE } = {}) {
  // the sets between the rounded time and the real one come back off below, so nobody gets more than they asked for
  const { updatedAfter } = filters;
  const rounded = updatedAfter && currentPass();
  const asked = rounded ? { ...filters, updatedAfter: updatedAfter - (updatedAfter % SHARED_SINCE_STEP) } : filters;
  const firstPage = `
    sets(perPage: ${perPage}, page: 1, sortType: RECENT, filters: $filters) { pageInfo { totalPages } nodes { ${fields} } }
  `;
  const data = await lookupMany(eventIds, (group) => `
    query ($filters: SetFilters) { ${aliases(group, 'e', 'event', firstPage)} }
  `, { filters: asked });

  const nodes = [];
  const rest = [];
  for (const id of eventIds) {
    const sets = data[`e${id}`]?.sets;
    nodes.push(...(sets?.nodes ?? []));
    const getPage = pagesOf(eventSetsQuery(fields, 'RECENT'), { id: cleanId(id), filters: asked }, (reply) => reply.event?.sets);
    for (let page = 2; page <= (sets?.pageInfo?.totalPages ?? 0); page++) rest.push(fitPage(getPage, page, perPage));
  }
  for (const page of await Promise.all(rest)) nodes.push(...page.nodes);
  const found = toSets(nodes);
  return rounded ? found.filter((set) => set.updatedAt == null || set.updatedAt >= updatedAfter) : found;
}

// every set finished in these events since then, for a tracked tournament's set results
export function getEventSets(eventIds, since) {
  return setsInEvents(eventIds, { state: [3], updatedAfter: since, showByes: false });
}

// every called set in these events, for a tracked tournament with match calls on. last hour only, like getCalledSets
export function getCalledEventSets(eventIds) {
  return setsInEvents(eventIds, { state: [6], updatedAfter: lastHour(), showByes: false }, { fields: CALLED_FIELDS });
}

// every unplayed set in these events, to find who is waiting on whom. an unplayed set is about 15 objects,
// so 40 a page comes to about 600
export function getUnplayedEventSets(eventIds) {
  return setsInEvents(eventIds, { state: UNPLAYED_STATES, showByes: false }, { fields: UNPLAYED_FIELDS, perPage: 40 });
}

const NEXT_SETS_PER_PLAYER = 4;

// each player's next sets, for next opponent cards, and more: the players whose page came back full, who can have
// sets it left out. 4 a player at about 16 objects is 65 with the page, so 15 players to a request stays under 1000
// even when every page is full, which abandoned brackets can do for good. no time filter: old abandoned sets come
// back too, and the caller drops those by their tournament's dates
export async function getNextSets(playerIds) {
  const sets = `sets(perPage: ${NEXT_SETS_PER_PLAYER}, page: 1, filters: $filters) { nodes { ${UNPLAYED_FIELDS} } }`;
  const data = await lookupMany(playerIds, (group) => `
    query ($filters: SetFilters) { ${aliases(group, 'p', 'player', sets)} }
  `, { filters: { state: UNPLAYED_STATES } }, 15);

  const nodesOf = (id) => data[`p${id}`]?.sets?.nodes ?? [];
  return {
    sets: uniqueSets(toSets(playerIds.flatMap(nodesOf))),
    more: new Set(playerIds.filter((id) => nodesOf(id).length >= NEXT_SETS_PER_PLAYER)),
  };
}

// every unplayed set each player has in one event, as [{ eventId, playerId }], for a player whose getNextSets page
// came back full. a pool is far under 40 sets, so one page each. a pool of 8 leaves 7 sets each, about 115 objects,
// so 8 to a request stays under the limit, and a bigger pool splits
export async function getPlayerUnplayedSets(pairs) {
  const setsOf = ({ eventId, playerId }) => `
    e${cleanId(eventId)}_${cleanId(playerId)}: event(id: ${cleanId(eventId)}) {
      sets(perPage: 40, page: 1, filters: { state: $state, showByes: false, playerIds: [${cleanId(playerId)}] }) {
        nodes { ${UNPLAYED_FIELDS} }
      }
    }
  `;
  const data = await lookupMany(pairs, (group) => `
    query ($state: [Int]) { ${group.map(setsOf).join('\n')} }
  `, { state: UNPLAYED_STATES }, 8);
  return toSets(Object.values(data).flatMap((event) => event?.sets?.nodes ?? []));
}

export async function getStreamQueues(tournamentId) {
  const data = await query(`
    query ($id: ID!) {
      tournament(id: $id) {
        streamQueue {
          stream { streamName streamSource }
          sets { ${SET_FIELDS} }
        }
      }
    }
  `, { id: tournamentId });

  // the queue is what the overlay shows. a set's own stream can be missing, or left on the stream it was moved off
  return (data.tournament?.streamQueue ?? []).map((queue) => ({
    stream: queue.stream,
    sets: toSets(queue.sets ?? []).map((set) => ({ ...set, stream: queue.stream ?? set.stream })),
  }));
}

// a Map of each set by id to read(set), or to null for one that got deleted
async function setsById(setIds, fields, read, size = 50) {
  const data = await lookupMany(setIds, (group) => `query { ${aliases(group, 's', 'set', fields)} }`, {}, size);
  return new Map(setIds.map((id) => [id, data[`s${id}`] ? read(data[`s${id}`]) : null]));
}

// each set's state, so a post's Head to head button can come off once its set is over and a match call
// can be followed up. a set is a couple of objects, so 50 to a request stays far under the complexity limit
export const getSetStates = (setIds) => setsById(setIds, 'state', ({ state }) => state ?? null);

// for set results a TO might fix: each set's state and outcomeOf. about 9 objects a set. the whole set only gets
// asked for when one changed, with getSetsById
export const getSetOutcomes = (setIds) => setsById(setIds, 'state winnerId slots { standing { stats { score { value } } } }', (set) => {
  const sides = (set.slots ?? []).map((slot) => ({ score: slot.standing?.stats?.score?.value ?? null }));
  return { state: set.state, outcome: outcomeOf({ winnerId: set.winnerId, sides }) };
});

// who is in each set, as player ids by side in slot order, and its state. a set is about 8 objects
export const getSetPairings = (setIds) => setsById(setIds, 'state slots { entrant { participants { player { id } } } }', (set) => ({
  state: set.state,
  playerIds: (set.slots ?? []).map((slot) => (slot.entrant?.participants ?? []).map((participant) => participant.player?.id)),
}));

// whole sets, to post again after a TO fixed one. a set with its games is about 55 objects, so 10 to a request
export const getSetsById = (setIds) => setsById(setIds, SET_FIELDS, toSet, 10);
