import { guildId, isMultiGuild, state } from '../store.js';
import { secondsNow } from '../time.js';
import { trackTournament } from './saved-tournament.js';

// fills in what older state files were saved without. runs on the root, or inside each server
export function migrateSaved() {
  // saved from before userIds existed
  for (const tournament of Object.values(state.tournaments)) {
    tournament.entries ??= [];
    tournament.userIds ??= [...new Set(tournament.entries.map((entry) => entry.userId))];
  }
  // saved from before trackedAt existed. lastSetAt means they played while tracked, so it
  // counts as the start. otherwise now, so nobody gets pruned for time before this was kept
  for (const player of Object.values(state.players)) {
    player.trackedAt ??= player.lastSetAt ?? secondsNow();
  }
  migrateTracking();
}

// Move legacy reminders, Discord events and personal pings to their current owners.
export function migrateTracking(now = secondsNow()) {
  delete state.regAdmins;
  delete state.regSkipped;
  delete state.dqWarnPings;
  delete state.messages.callsWarn;
  delete state.messages.callsDq;
  for (const tournament of Object.values(state.tournaments)) {
    if (!tournament.discordEventId) continue;
    state.discordEvents[tournament.id] ??= { eventId: tournament.discordEventId, slug: tournament.slug, startAt: tournament.startAt, synced: null };
    delete tournament.discordEventId;
  }

  // single-server leftovers live on the root, but tournaments live per server. only the migrated
  // server claims them, so whichever guild checks first doesn't take another server's reminders
  const legacyId = process.env.GUILD_ID;
  if (!isMultiGuild() || !legacyId || guildId() === legacyId) {
    for (const reminder of Object.values(state.regReminders ?? {})) {
      const { id, name, slug, startAt, endAt, images } = reminder;
      const tournament = state.tournaments[id] ??= { id, name, slug, startAt, endAt, images: images ?? [], entries: [], userIds: [] };
      if (!tournament.tracked) trackTournament(tournament, 'manual', now);
      tournament.reminder = { deadline: reminder.deadline, next: reminder.next };
    }
    delete state.regReminders;
  }

  const pinging = state.messages.calls === true;
  for (const player of Object.values(state.players)) {
    const keeps = player.callPings === true && pinging && player.discordId;
    if (keeps && !state.callPings.includes(player.discordId)) state.callPings.push(player.discordId);
    delete player.callPings;
  }
}
