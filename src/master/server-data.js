import { flushSave, forGuild, forgetServer, inGuildContext, isMultiGuild, save, state } from '../store.js';
import { MESSAGE_TYPES, activePause } from '../message-settings.js';
import { startingMessages } from '../commands/groups.js';
import { secondsNow } from '../time.js';

// one server's saved data as a whole: keeping it when the bot leaves, wiping it, and putting its settings back

// a server the bot left keeps its data for a rejoin, marked with when, and its name, which discord won't say anymore
export function markLeft(id, name = null) {
  if (!state.guilds[id] || state.guilds[id].left) return;
  state.guilds[id].left = { at: secondsNow(), name };
  save();
}

// back to how a server starts out, keeping who it tracks, its main channel, its roles and a pause that's on
export function resetSettings(id) {
  inGuildContext(id, () => {
    const now = secondsNow();
    const { pause, trialEnds } = state.messages;
    const messages = startingMessages();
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

// deletes servers the bot left more than /master's number of days ago. 0 keeps them for good. guilds are the ones it's
// in now. no guilds at all means no client has answered yet, which isn't the same as being in none
export function deleteLeftServers(guilds, now = secondsNow()) {
  const { days } = state.retention;
  if (!isMultiGuild() || !days || !guilds) return;
  for (const [id, { left }] of Object.entries(state.guilds)) {
    if (!left || guilds.has(id) || left.at + days * 86400 > now) continue;
    deleteServer(id, false);
    console.log(`deleted the saved data of ${left.name ?? id}, ${days} days after the bot left`);
  }
}
