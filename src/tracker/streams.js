import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { t } from '../i18n/index.js';
import { guildId, state, save } from '../store.js';
import { countPost } from '../master/usage.js';
import { playersFor, messageEnabled, setCounts } from '../message-settings.js';
import { secondsNow } from '../time.js';
import { linkedTo, pingIds, playingIn, sendAlert } from './pings.js';
import { posting, runsUntil } from './saved-tournament.js';
import { currentChannel } from './shared.js';

// sets on stream with someone who has alerts on, by id. a set in a stream queue goes by the queue's
// stream, since the set's own can still name a stream it was moved off. narrowed by /t-o saved-list, only sets with
// someone from the list
async function streamedNow() {
  const found = new Map();
  if (!messageEnabled('streams')) return found;
  try {
    const playerIds = Object.values(playersFor('streams')).map((player) => player.playerId);
    for (const set of await startgg.getStreamedSets(playerIds)) if (messageEnabled('streams')) found.set(set.id, set);
  } catch (err) {
    console.error('checking streams failed:', err.message);
  }

  // lots of TOs never hit "call", but they still use the stream queue for their overlay. a tracked tournament
  // announces everything on its stream, the rest only sets with someone who has alerts on
  for (const tournament of liveTournaments()) {
    try {
      const everyone = posting(tournament, 'streams');
      for (const queue of await startgg.getStreamQueues(tournament.id)) {
        for (const set of setsToAnnounce(queue.sets)) {
          if (!setCounts('streams', set)) continue;
          if (everyone || (hasPlayerWithAlerts(set) && messageEnabled('streams'))) found.set(set.id, set);
        }
      }
    } catch (err) {
      console.error(`checking stream queue at ${tournament.name} failed:`, err.message);
    }
  }
  return found;
}

// TOs misclick a set onto stream and take it back seconds later, so a new one has to still be there after this
const STREAM_CONFIRM_MS = 30_000;
// that's also how far apart the checks are, and how long the servers before this one took moves each by a few seconds, so
// the next one still counts when it comes early
const EARLY_MS = 10_000;
// the sets each server is waiting on, by id: { streamName, at }, at being when one was first seen on that stream. in memory,
// since a restart only starts the wait over
const firstSeen = new Map();

export const streamAlert = (set) => ({ text: t('on stream'), card: embeds.onStream(set, state.players) });

// everyone with /notification-settings streams on who is in this set
const streamPingIds = (set) => pingIds(playingIn(set, linkedTo(state.streamPings)));

// false when discord turned it down, which leaves the set for the next check and doesn't hold up the rest. with the
// switch turned off since the check started nothing goes out, and the set still counts as announced
async function announce(postChannel, set, ids) {
  if (!messageEnabled('streams')) return true;
  try {
    await sendAlert(postChannel, set, ids, streamAlert(set));
    return true;
  } catch (err) {
    console.error(`posting a stream alert for ${set.id} failed:`, err.message);
    return false;
  }
}

// someone who turned stream pings on after their set was announced
async function pingLate(postChannel, set) {
  const ids = streamPingIds(set);
  const pinged = state.streamPinged.find((each) => each.setId === set.id);
  // announced with nobody saved, so there's no telling who already got pinged
  if (!pinged) {
    state.streamPinged.push({ setId: set.id, discordIds: ids });
    return save();
  }
  const newIds = ids.filter((id) => !pinged.discordIds.includes(id));
  if (!newIds.length || !await announce(postChannel, set, newIds)) return;
  pinged.discordIds.push(...newIds);
  // saved now so a crash can't ping them again
  save();
}

export async function postStreamAlerts(postChannel = currentChannel(), confirmAfter = STREAM_CONFIRM_MS) {
  const current = [...(await streamedNow()).values()];
  const seen = current.filter((set) => !state.streamed.includes(set.id));
  for (const set of current.filter((each) => !seen.includes(each))) await pingLate(postChannel, set);

  const before = firstSeen.get(guildId());
  // only what's on stream now, so one taken off again is forgotten
  const waiting = new Map();
  firstSeen.set(guildId(), waiting);
  for (const set of seen) {
    const { streamName } = set.stream;
    const last = before?.get(set.id);
    // moved to another stream, so it waits again
    const first = last?.streamName === streamName ? last : { streamName, at: Date.now() };
    waiting.set(set.id, first);
    if (Date.now() - first.at < confirmAfter - EARLY_MS) continue;
    const ids = streamPingIds(set);
    if (!await announce(postChannel, set, ids)) continue;
    countPost('streams');
    waiting.delete(set.id);
    state.streamPinged.push({ setId: set.id, discordIds: ids });
    state.streamed.push(set.id);
    // saved per set so a crash can't ping it again
    save();
  }
  if (!waiting.size) firstSeen.delete(guildId());

  state.streamed = state.streamed.slice(-200);
  state.streamPinged = state.streamPinged.filter((each) => state.streamed.includes(each.setId)).slice(-200);
  save();
}

// queueSets is in queue order, front first
function setsToAnnounce(queueSets) {
  const unfinished = queueSets.filter((set) => set.state !== 3);
  // front of the queue counts even if it was never called
  const live = unfinished.filter((set, i) => i === 0 || set.state === 2 || set.state === 6);
  return live.filter((set) => set.stream?.streamName);
}

function liveTournaments() {
  const now = secondsNow();
  return Object.values(state.tournaments).filter((tournament) => {
    // doneAt means every event they're in has finished, or every event at a tracked one
    if (tournament.archivedAt || tournament.resultsPosted || tournament.doneAt || !(tournament.startAt <= now)) return false;
    if (now > runsUntil(tournament)) return false;
    return posting(tournament, 'streams') || (tournament.entries ?? []).some((entry) => state.players[entry.userId]);
  });
}

function hasPlayerWithAlerts(set) {
  const players = Object.values(state.players).filter(Boolean);
  return set.sides.some((side) => players.some((player) => side.playerIds.includes(player.playerId)));
}
