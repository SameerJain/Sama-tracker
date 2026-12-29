import * as slippi from '../slippi/index.js';
import { state } from '../store.js';

// the watchlist entry tied to this start.gg user, if there is one
function entryFor(userId) {
  return Object.values(state.slippi).find((entry) => String(entry.userId) === String(userId));
}

// for the melee reports: the slippi profile of someone on the watchlist, tied to their start.gg. anyone else
// gets null without a single request, so their reports go exactly the way they did before slippi. the live
// profile has past seasons, and slippi gets a few seconds before the last rank check's numbers stand in.
// kept a while so a report and its Full report button ask once. nothing here throws
const SLIPPI_KEPT_MINUTES = 30;
const SLIPPI_WAIT_MS = 3000;
const looked = new Map();

async function slippiFor(player) {
  const entry = entryFor(player.userId);
  if (!entry) return null;
  const kept = looked.get(entry.uid);
  if (kept && Date.now() - kept.at < SLIPPI_KEPT_MINUTES * 60 * 1000) return kept.profile;

  const live = slippi.getProfiles([entry.uid]).then((found) => {
    const profile = found.get(entry.uid);
    if (profile) looked.set(entry.uid, { at: Date.now(), profile });
    return profile ?? entry;
  }, (err) => {
    console.error(`slippi lookup for ${player.tag} failed:`, err.message);
    return entry;
  });
  return Promise.race([live, new Promise((resolve) => { setTimeout(resolve, SLIPPI_WAIT_MS, entry).unref?.(); })]);
}

// a report's slippi profiles, one per player. melee:True starts asking right away, next to the start.gg requests.
// otherwise it waits to see whether everything the report found was melee anyway. null when nobody's on the watchlist
function slippiLookup(players, melee) {
  const any = () => players.some((player) => entryFor(player.userId));
  let started = melee && any() ? Promise.all(players.map(slippiFor)) : null;
  return async (show) => (show && any() ? (started ??= Promise.all(players.map(slippiFor))) : null);
}

export { slippiFor, slippiLookup };
