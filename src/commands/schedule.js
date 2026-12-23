import { REG_REMINDER_LABELS } from '../message-settings.js';
import { state, save } from '../store.js';
import { nextRegReminder } from '../tracker/index.js';
import { t } from '../i18n/index.js';
import { replyEphemeral } from './replies.js';
import { scheduleLines } from './settings-text.js';
import { applySettings } from './settings.js';
import { isTO, notTO } from './to.js';

// the recap timezone's autocomplete: zones with what's typed in them, the usual ones when nothing is
const COMMON_ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'UTC'];

function timezoneChoices(focused) {
  const typed = focused.trim().toLowerCase().replaceAll(' ', '_');
  const zones = typed ? Intl.supportedValuesOf('timeZone').filter((zone) => zone.toLowerCase().includes(typed)) : COMMON_ZONES;
  return zones.slice(0, 25).map((zone) => ({ name: zone, value: zone }));
}

// /t-o schedule: when the weekly posts and the reg reminders go out
async function configureSchedule(interaction) {
  const fail = (content) => replyEphemeral(interaction, content);
  const changes = {};
  const day = interaction.options.getInteger('day');
  if (day !== null) changes.recapDay = day;
  const upcomingDay = interaction.options.getInteger('upcoming_day');
  if (upcomingDay !== null) changes.upcomingDay = upcomingDay;
  for (const [option, key] of [['time', 'recapTime'], ['upcoming_time', 'upcomingTime']]) {
    const time = interaction.options.getString(option)?.trim();
    if (time === undefined) continue;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return fail(t('Use a 24-hour time in HH:MM format, like 09:00 or 21:30.'));
    changes[key] = time;
  }
  const regReminders = interaction.options.getString('reg_reminders');
  if (regReminders !== null) {
    if (!Object.hasOwn(REG_REMINDER_LABELS, regReminders)) return fail(t('Pick usual, last day or last call for registration reminders.'));
    changes.regReminders = regReminders;
  }
  const timezone = interaction.options.getString('timezone')?.trim();
  if (timezone !== undefined) {
    try {
      changes.timezone = new Intl.DateTimeFormat('en-US', { timeZone: timezone }).resolvedOptions().timeZone;
    } catch {
      return fail(t('Unknown timezone. Use one like America/New_York, America/Los_Angeles, Europe/London or UTC.'));
    }
  }
  if (!Object.keys(changes).length) return replyEphemeral(interaction, scheduleLines().join('\n'));
  if (!isTO(interaction)) return notTO(interaction, t('change server settings'));
  applySettings({ changes });
  // a shorter (or longer) reminder list re-spots each tournament's next reminder, so its saved index stays valid
  if (changes.regReminders) {
    for (const tournament of Object.values(state.tournaments)) {
      if (tournament.reminder?.deadline) tournament.reminder.next = nextRegReminder(tournament.reminder.deadline);
    }
    save();
  }
  return replyEphemeral(interaction, scheduleLines().join('\n'));
}

export { configureSchedule, timezoneChoices };
