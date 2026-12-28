import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { t } from '../i18n/index.js';
import { state, save } from '../store.js';
import { secondsNow } from '../time.js';
import { alertOnce, linkedTo, playingIn } from './pings.js';
import { crossOut, setIds, stillWatched, stopWatching } from './posts.js';
import { eventIds, eventsToRead, named, trackedLive } from './saved-tournament.js';
import { currentChannel } from './shared.js';

// calls get looked at this long for going back to waiting
const CALLS = { type: 'calls', name: 'a match call', posted: 'called', watched: 'callPosts', minutes: 15 };
const CALLED = 6;
// a set back to waiting, ready or queued isn't called anymore
const UNCALLED_STATES = [1, 4, 7];

// what a call says. people are the ones in it with pings on, tracked or not
export function matchCall(set, people) {
  return {
    text: set.station ? t`You're up - Station ${set.station}` : t('You\'re up'),
    card: embeds.matchCall(set, { ...Object.fromEntries(people.map((player) => [player.userId, player])), ...state.players }),
    about: people[0],
  };
}

function callSet(set, people, postChannel) {
  // a called set was last updated when it got called
  const details = { calledAt: Math.min(set.updatedAt ?? Infinity, secondsNow()) };
  return alertOnce(postChannel, set, people, CALLS, { makeAlert: () => matchCall(set, people), details });
}

async function calledSets(tournament) {
  try {
    const events = eventIds(eventsToRead(tournament));
    const sets = events.length ? await startgg.getCalledEventSets(events) : [];
    return sets.sort((a, b) => (a.updatedAt ?? 0) - (b.updatedAt ?? 0));
  } catch (err) {
    console.error(`checking match calls at ${named(tournament)} failed:`, err.message);
    return [];
  }
}

export async function postMatchCalls(postChannel = currentChannel()) {
  try {
    const people = linkedTo(state.callPings);
    // both sides can have pings on, still one message for the set
    for (const set of people.length ? await startgg.getCalledSets([...new Set(people.map((player) => player.playerId))]) : []) {
      const inSet = playingIn(set, people);
      if (inSet.length) await callSet(set, inSet, postChannel);
    }
    // a tracked tournament with match calls on posts every called set, whoever played, even when
    // nobody in it has /notification-settings calls on. sets already posted above keep their pings
    for (const tournament of trackedLive('calls')) {
      for (const set of await calledSets(tournament)) await callSet(set, [], postChannel);
    }
  } catch (err) {
    console.error('checking match calls failed:', err.message);
  }

  state.called = state.called.slice(-200);
  save();
}

// recent match calls in one request. a call usually means go now, so there's no wait
// before it goes out like stream alerts have. instead one whose set goes back to waiting gets edited to say
// it was uncalled, and the next call pings again. started, finished and deleted sets stop being watched
export async function followCalls(postChannel = currentChannel()) {
  const watching = stillWatched(CALLS.watched, CALLS.minutes);
  if (!watching.length) return;
  try {
    const states = await startgg.getSetStates(setIds(watching));
    for (const each of watching) {
      const setState = states.get(each.setId);
      if (setState === CALLED) continue;
      if (UNCALLED_STATES.includes(setState)) {
        state.called = state.called.filter((id) => id !== each.setId);
        try {
          await crossOut(postChannel, each, t('Uncalled by the TO, wait for the next call'));
        } catch (err) {
          // still watched, so it goes again next check
          console.error(`crossing out the call for set ${each.setId} failed:`, err.message);
          continue;
        }
      }
      stopWatching(CALLS.watched, each);
    }
  } catch (err) {
    console.error('following up match calls failed:', err.message);
  }
  save();
}
