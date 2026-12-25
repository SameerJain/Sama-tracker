import { MessageFlags } from 'discord.js';
import { NOTIFICATION_POSTS, messageSettings } from '../message-settings.js';
import { t } from '../i18n/index.js';
import { wrappedYear } from '../stats/reports.js';
import { secondsNow } from '../time.js';
import { registeredCommands } from './definitions.js';

// discord's own list of a server's commands, which has to be sent again when a setting changes what's in it

// These switches change which options Discord offers.
const changesPicker = (changes) => ['language', 'sets', 'starting', 'events', ...Object.values(NOTIFICATION_POSTS)].some((key) => Object.hasOwn(changes, key));

// false when discord turned the list down, like past its 200 new commands a server a day, which turning groups
// on and off while testing can reach. the switch is saved either way
const registrations = new WeakMap();
async function refreshCommands(guild) {
  // Overlapping saves must reach Discord in order. Build each list from the latest guild settings.
  const pending = registrations.get(guild) ?? Promise.resolve();
  const next = pending.then(() => guild.commands.set(registeredCommands())).then(() => true, (err) => {
    console.error('registering the commands failed:', err.message);
    return false;
  });
  registrations.set(guild, next);
  return next;
}

async function syncPicker(interaction) {
  if (interaction?.guild?.commands && !await refreshCommands(interaction.guild)) {
    await interaction.followUp({ content: t('Saved, but Discord didn\'t take the new command list, so its command picker hasn\'t changed yet. Flip it again later to try again.'), flags: MessageFlags.Ephemeral });
  }
}

// /wrapped joins the list on december 16 and leaves it after january 31, without a restart. every start sends the list, so
// only a date that passed since then matters. one discord turned down is tried again at the next check
const startedAt = secondsNow();
const seasonChecked = new WeakMap();
async function followWrappedSeason(guild) {
  if (!guild?.commands) return;
  const now = secondsNow();
  const { timezone } = messageSettings();
  const isOpen = (at) => Boolean(wrappedYear(timezone, at));
  if (isOpen(seasonChecked.get(guild) ?? startedAt) !== isOpen(now) && !await refreshCommands(guild)) return;
  seasonChecked.set(guild, now);
}

export { changesPicker, followWrappedSeason, refreshCommands, syncPicker };
