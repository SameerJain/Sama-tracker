import { flushSave, forGuild, forgetServer, inGuildContext, isMultiGuild, save, state } from '../store.js';
import { MESSAGE_TYPES, activePause } from '../message-settings.js';
import { startingMessages } from '../commands/groups.js';
import { DAY, secondsNow } from '../time.js';
import { forgetOldSessions } from './sessions.js';
import { dropOldDays } from './usage.js';
import { forgetOldUsers } from './users.js';

// one server's saved data as a whole: keeping it when the bot leaves, wiping it, and putting its settings back

// a server the bot left keeps its data for a rejoin, marked with when, and its name, which discord won't say anymore
export function markLeft(id, name = null) {
  if (!state.guilds[id] || state.guilds[id].left) return;
  state.guilds[id].left = { at: secondsNow(), name };
  save();
}

// whether the bot's owner blocked this server, and then the bot is on its way out of it again. it won't join one whose
// server owner has a blocked account either, but it stays in the ones it was already in
// not async, since a wait here would let a quick add and remove finish in the wrong order
export function leaveBlocked(guild, { joining = false } = {}) {
  const ownerBlocked = joining && state.users[guild.ownerId]?.blocked;
  if (!ownerBlocked && !Object.hasOwn(state.blockedServers, guild.id)) return false;
  guild.leave().catch((err) => console.error(`couldn't leave ${guild.name}, which is blocked (${err.message})`));
  return true;
}

// back to how a server starts out, keeping who it tracks, its main channel, its roles, a pause that's on and the fun post
// limits, which only the bot's staff can change
export function resetSettings(id) {
  inGuildContext(id, () => {
    const now = secondsNow();
    const { pause, trialEnds, funLimits } = state.messages;
    const messages = startingMessages();
    if (funLimits) messages.funLimits = funLimits;
    if (pause) messages.pause = pause;
    if (activePause(now)?.trial) messages.trialEnds = trialEnds;
    // so nothing that came due before this goes out late
    messages.enabledAt = Object.fromEntries(Object.keys(MESSAGE_TYPES).map((type) => [type, now]));
    messages.recapChangedAt = now;
    messages.upcomingChangedAt = now;
    state.messages = messages;
    state.channels = {};
    state.matchmakingChannels = {};
    save();
  });
}

// everything saved for a server. one the bot is still in starts over like it just joined
export function deleteServer(id, stillIn) {
  forgetServer(id);
  if (stillIn && isMultiGuild()) forGuild(id).messages = startingMessages();
  flushSave();
}

// deletes servers the bot left more days ago than its owner picked. guilds are the ones it's in now. no guilds at all means no client
// has answered yet, which isn't the same as being in none
export function deleteLeftServers(guilds, now = secondsNow()) {
  const { days } = state.retention;
  if (!isMultiGuild() || !guilds) return;
  for (const [id, { left }] of Object.entries(state.guilds)) {
    if (!left || guilds.has(id) || left.at + days * DAY > now) continue;
    deleteServer(id, false);
    console.log(`deleted the saved data of ${left.name ?? id}, ${days} days after the bot left`);
  }
}

// once a day: questions, setup changes and feedback that's dealt with go once they're this old, and command counts,
// registration warnings, logins and accounts at their own age. in every server, even one nobody uses anymore
const HISTORY_KEPT = 90 * DAY;
export function forgetOldHistories(now = secondsNow()) {
  const isRecent = ({ at }) => at + HISTORY_KEPT > now;
  for (const saved of [state, ...Object.values(state.guilds)]) {
    saved.askHistory = saved.askHistory.filter(isRecent);
    saved.activity = saved.activity.filter(isRecent);
    saved.feedback = saved.feedback.filter((entry) => entry.status !== 'resolved' || isRecent(entry));
    saved.regWarned = saved.regWarned.filter(({ at }) => at + DAY > now);
    dropOldDays(saved.usage, now * 1000);
  }
  forgetOldUsers(now);
  forgetOldSessions(now);
  save();
}
