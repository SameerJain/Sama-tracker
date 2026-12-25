import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { t } from '../i18n/index.js';
import { guildId, state, save } from '../store.js';
import { messageEnabled } from '../message-settings.js';
import { secondsNow } from '../time.js';
import { alertOnce, linkedTo, playingIn } from './pings.js';
import { crossOut, setIds, stillWatched, stopWatching } from './posts.js';
import { eventIds, eventsToRead, isLive, named, trackedFor, trackedLive } from './saved-tournament.js';
import { currentChannel } from './shared.js';

// cards get looked at this long for the TO putting someone else in the set
const NEXT = { type: 'next', name: 'a next opponent', posted: 'nextPosted', watched: 'nextPosts', minutes: 60 };
// which unplayed set needs a player soonest: called, queued, ready, then waiting
const SOONEST = [6, 7, 4, 1];

// someone with nothing to play gets looked at this often instead of on every check, unless they're in a saved tournament
// that's going on. idle is each server's people who had nothing, by player id, and it's in memory since a restart can
// just look again
const IDLE_SECONDS = 5 * 60;
const idle = new Map();

function worthAsking(people, now) {
  const server = guildId() ?? '';
  if (!(now - idle.get(server)?.since < IDLE_SECONDS)) idle.set(server, { since: now, ids: new Set() });
  const { ids } = idle.get(server);
  const entered = new Set(Object.values(state.tournaments).filter((each) => isLive(each, now)).flatMap((each) => each.userIds ?? []).map(String));
  return people.filter((person) => !ids.has(person.playerId) || entered.has(String(person.userId)));
}

// for tests
export const forgetIdle = () => idle.clear();

// who is in a set, the same whichever order start.gg lists the slots or a team's players in. posting builds it
// from the set and the follow-up from getSetPairings, so the two compare
function pairKey(setId, playerIdsBySide) {
  const sides = playerIdsBySide.map((ids) => ids.map(String).sort().join('+')).sort();
  return `${setId}:${sides.join(':')}`;
}

// start.gg hands back sets left unplayed in brackets abandoned years ago, so only ones from tournaments going on count
function live(set, now) {
  const tournament = set.event?.tournament;
  return startgg.UNPLAYED_STATES.includes(set.state) && Boolean(tournament) && isLive(tournament, now);
}

// each player's soonest set in each event. only players whose unplayed sets were all read count: a /notification-settings next
// person's own sets don't show what their opponents play first, so those would all look like the opponents' soonest
function soonest(sets, complete) {
  const order = (a, b) => SOONEST.indexOf(a.state) - SOONEST.indexOf(b.state)
    || Math.abs(a.roundNumber ?? 0) - Math.abs(b.roundNumber ?? 0) || Number(a.id) - Number(b.id);
  const first = new Map();
  const sorted = sets.toSorted(order);
  for (const set of sorted) {
    for (const playerId of set.sides.flatMap((side) => side.playerIds)) {
      const key = `${set.event.slug}:${playerId}`;
      if (complete(set, playerId) && !first.has(key)) first.set(key, set);
    }
  }
  const eligible = new Set(first.values());
  return sorted.filter((set) => eligible.has(set));
}

// every unplayed set at a tracked tournament
async function unplayedSets(tournament) {
  try {
    const events = eventIds(eventsToRead(tournament).filter((entry) => entry.started && !entry.done));
    return events.length ? await startgg.getUnplayedEventSets(events) : [];
  } catch (err) {
    console.error(`checking next opponents at ${named(tournament)} failed:`, err.message);
    return [];
  }
}

// the unplayed sets going on now for the /notification-settings next people, and every one at tracked tournaments with next on
async function candidates(people) {
  const now = secondsNow();
  const found = new Map();
  // where all of someone's unplayed sets were read: whole events by slug, and one player's sets in one event as
  // slug:playerId
  const read = new Set();
  for (const tournament of trackedLive('next')) {
    for (const set of await unplayedSets(tournament)) {
      found.set(set.id, set);
      read.add(set.event.slug);
    }
  }

  const playerIds = worthAsking(people, now).map((player) => player.playerId);
  let more = new Set();
  if (playerIds.length) {
    try {
      const next = await startgg.getNextSets(playerIds);
      more = next.more;
      for (const set of next.sets) found.set(set.id, set);
      const playing = new Set(next.sets.filter((set) => live(set, now)).flatMap((set) => set.sides.flatMap((side) => side.playerIds)));
      for (const id of playerIds) if (!playing.has(id)) idle.get(guildId() ?? '').ids.add(id);
      // a full page can leave sets out, like the rest of a round-robin pool, and start.gg doesn't say what order it
      // lists them in. so those players get their own sets read whole in each event going on now, unless a tracked
      // tournament's whole event was just read
      const pairs = new Map();
      for (const set of next.sets.filter((each) => live(each, now) && !read.has(each.event.slug))) {
        for (const playerId of set.sides.flatMap((side) => side.playerIds).filter((id) => more.has(id))) {
          pairs.set(`${set.event.slug}:${playerId}`, { eventId: set.event.id, playerId });
        }
      }
      if (pairs.size) {
        for (const set of await startgg.getPlayerUnplayedSets([...pairs.values()])) found.set(set.id, set);
        for (const key of pairs.keys()) read.add(key);
      }
    } catch (err) {
      console.error('checking next opponents failed:', err.message);
    }
  }
  const asked = new Set(playerIds.filter((id) => !more.has(id)));
  const complete = (set, playerId) => read.has(set.event.slug) || read.has(`${set.event.slug}:${playerId}`) || asked.has(playerId);
  return soonest([...found.values()].filter((set) => live(set, now)), complete);
}

// what a card says. people are the ones in it with pings on, tracked or not. a singles card between two people the bot
// doesn't know still gets a button, about the first side
export function nextOpponent(set, people) {
  return {
    text: t('Next opponent'),
    card: embeds.nextOpponent(set, { ...Object.fromEntries(people.map((player) => [player.userId, player])), ...state.players }),
    about: people[0] ?? { playerId: set.sides[0].playerIds[0] },
  };
}

export async function postNextOpponents(postChannel = currentChannel()) {
  try {
    const people = linkedTo(state.nextPings);
    // nothing to look for costs no request. with next off server-wide, only tracked tournaments turned on can post
    if (!trackedLive('next').length && (!people.length || !messageEnabled('next'))) return;
    for (const set of await candidates(people)) {
      const inSet = playingIn(set, people);
      // untracked tournaments only post for someone pinged. a bracket or pool starting would be a wall of cards,
      // so round 1 at a tracked one does too
      if (!inSet.length && (!trackedFor(set) || set.roundNumber === 1)) continue;
      const key = pairKey(set.id, set.sides.map((side) => side.playerIds));
      await alertOnce(postChannel, set, inSet, NEXT, { key, makeAlert: () => nextOpponent(set, inSet), details: { key, at: secondsNow() } });
    }
  } catch (err) {
    console.error('checking next opponents failed:', err.message);
  }

  state.nextPosted = state.nextPosted.slice(-1000);
  save();
}

// recent next opponent cards in one request. a TO fixing or resetting the set that fed one can put someone else
// in it: that card gets crossed out, and the new pairing posts as its own card if it's someone's next. a slot gone
// empty waits to see who lands there, so the same two again post nothing. started, finished and deleted sets stop
// being watched
export async function followNextOpponents(postChannel = currentChannel()) {
  const watching = stillWatched(NEXT.watched, NEXT.minutes);
  if (!watching.length) return;
  let pairings;
  try {
    pairings = await startgg.getSetPairings(setIds(watching));
  } catch (err) {
    console.error('following up next opponents failed:', err.message);
    return;
  }
  for (const each of watching) {
    const pairing = pairings.get(each.setId);
    if (!pairing || !startgg.UNPLAYED_STATES.includes(pairing.state)) {
      stopWatching(NEXT.watched, each);
      continue;
    }
    if (pairing.playerIds.length !== 2 || pairing.playerIds.some((ids) => !ids.length)) continue;
    if (pairKey(each.setId, pairing.playerIds) === each.key) continue;
    try {
      // edited before it stops being watched, so a failed edit goes again next check
      await crossOut(postChannel, each, t('Changed by the TO'), { components: [] });
    } catch (err) {
      console.error(`crossing out next opponent ${each.messageId} failed:`, err.message);
      continue;
    }
    stopWatching(NEXT.watched, each);
    // forgotten, so if the TO puts the same two back it posts again
    state.nextPosted = state.nextPosted.filter((key) => key !== each.key);
  }
  save();
}
