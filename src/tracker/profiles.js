import { isOptedOut } from '../accounts.js';
import * as startgg from '../startgg/index.js';
import { state, save } from '../store.js';
import { DAY, secondsNow } from '../time.js';
import { playingIn } from './pings.js';

const PRUNE_AFTER_DAYS = 6 * 30;

// the discord on their start.gg, unless they deleted their data here
const discordOf = ({ discordId }) => (isOptedOut(discordId) ? undefined : discordId);

// tracked from now, so nobody's old sets post
export function newTracked(player) {
  const now = secondsNow();
  return { ...player, discordId: discordOf(player), lastCheck: now, trackedAt: now };
}

// picks up tag, avatar and connected discord changes for tracked and connected profiles, 20 a request
export async function updateProfiles() {
  const records = [...Object.values(state.players), ...Object.values(state.links)];
  try {
    const latest = new Map(await startgg.getProfiles([...new Set(records.map((record) => String(record.userId)))]));
    for (const record of records) {
      const profile = latest.get(String(record.userId));
      if (state.links[record.discordId] === record && profile?.discordId !== record.discordId) {
        delete state.links[record.discordId];
        continue;
      }
      if (!profile) continue;
      record.tag = profile.tag;
      record.image = profile.image;
      record.discordId = discordOf(profile);
    }
  } catch (err) {
    console.error('refreshing profiles failed:', err.message);
  }
  save();
}

// players with no reported set in six months come off the track list, silently. lastSetAt only moves for sets the
// set check asked about, so anyone stale gets one fresh lookup first
export async function pruneInactive(now = secondsNow()) {
  const cutoff = now - PRUNE_AFTER_DAYS * DAY;
  const isStale = (player) => (player.lastSetAt ?? player.trackedAt ?? now) < cutoff;
  const candidates = Object.values(state.players).filter(isStale);
  if (!candidates.length) return;
  try {
    const sets = await startgg.getSets(candidates.map((player) => player.playerId), { perPage: 1 });
    for (const set of sets) {
      for (const player of playingIn(set, candidates)) player.lastSetAt = Math.max(player.lastSetAt ?? 0, set.completedAt);
    }
  } catch (err) {
    console.error('checking inactive players failed:', err.message);
    return;
  }
  const pruned = candidates.filter(isStale);
  for (const player of pruned) delete state.players[player.userId];
  save();
  if (pruned.length) console.log(`pruned ${pruned.length} inactive player${pruned.length === 1 ? '' : 's'} from the track`);
}
