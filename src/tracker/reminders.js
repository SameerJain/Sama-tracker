import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { t } from '../i18n/index.js';
import { state, save } from '../store.js';
import { countPost } from '../master/usage.js';
import { REG_REMINDER_PRESETS, messageEnabled, messageSettings } from '../message-settings.js';
import { findRegRole } from '../commands/ping-roles.js';
import { registrants } from '../accounts.js';
import { HOUR, secondsNow } from '../time.js';
import { sendCard, sendPinging } from './posts.js';
import { named, posting, regDeadline } from './saved-tournament.js';
import { currentChannel } from './shared.js';

// hours before registration closes that this server gets reminders, by /t-o schedule. the last one is the last call
export const regReminderSchedule = () => REG_REMINDER_PRESETS[messageSettings().regReminders];

// index of the first reminder still to come. ones already past get skipped,
// except the last call, so setting it late sends that right away
export function nextRegReminder(deadline, schedule = regReminderSchedule()) {
  const next = schedule.findIndex((hours) => secondsNow() < deadline - hours * HOUR);
  return next === -1 ? schedule.length - 1 : next;
}

// a shorter or longer schedule finds each tournament's next reminder again. ones as early as the last that went by stay
// done, so changing it never pings about the same thing twice
export function moveReminders(from, to) {
  const [before, after] = [REG_REMINDER_PRESETS[from], REG_REMINDER_PRESETS[to]];
  for (const { reminder } of Object.values(state.tournaments)) {
    if (!reminder?.deadline || reminder.next == null) continue;
    const wentBy = before[Math.min(reminder.next, before.length) - 1] ?? Infinity;
    reminder.next = Math.max(nextRegReminder(reminder.deadline, after), after.filter((hours) => hours >= wentBy).length);
  }
}

// everyone registered on start.gg, remembered for /profile, as the discords connected there
export async function registeredDiscords(tournamentId) {
  const participants = await registrants(tournamentId);
  return new Set(participants.map((participant) => participant.discordId));
}

// pings the reg reminders role, or everyone with /notification-settings registration on when the server has no such role.
// everyone with the role gets pinged, even when start.gg already has them registered
export async function sendRegReminder(postChannel, registration, lastCall, stillOn) {
  const text = lastCall ? t('last call') : t('registration reminder');
  const card = embeds.regReminder(registration, regDeadline(registration), lastCall);
  const role = findRegRole(postChannel?.guild);
  if (!role) {
    const registered = await registeredDiscords(registration.id);
    return sendPinging(postChannel, state.regPings.filter((id) => !registered.has(id)), text, card, { stillOn });
  }
  // named Reg Reminders by chance, with nobody asking for pings
  if (!state.regPings.length && state.regRole !== role.id) return sendCard(postChannel, card);
  return postChannel.send({ content: `<@&${role.id}> ${text}`, embeds: embeds.withImage([card]), allowedMentions: { roles: [role.id] } });
}

// reminders for tracked tournaments with reminders on
export async function postRegReminders(postChannel = currentChannel()) {
  for (const tournament of Object.values(state.tournaments)) {
    if (!posting(tournament, 'registration') || !tournament.reminder) continue;
    try {
      await remindOf(tournament, postChannel);
    } catch (err) {
      console.error(`reg reminder for ${named(tournament)} failed:`, err.message);
    }
  }
  save();
}

// its close time gets read again this often, in case a TO moves it, and on every check once a reminder is about to be due.
// asking every time about tournaments weeks away was the most start.gg requests the bot made
const NEARLY_DUE_SECONDS = 10 * 60;
const waitsOn = ({ askedAt, deadline, next }, schedule) => next != null && secondsNow() - (askedAt ?? 0) < HOUR
  && secondsNow() < deadline - schedule[next] * HOUR - NEARLY_DUE_SECONDS;

async function remindOf(tournament, postChannel) {
  const { reminder } = tournament;
  const schedule = regReminderSchedule();
  // past the last call, or started, means none are left
  if (reminder.next >= schedule.length || secondsNow() > tournament.startAt) return;
  if (waitsOn(reminder, schedule)) return;
  // TOs move the close time, so always go off the latest. a deleted one is the tournament check's to drop
  const latest = await startgg.getRegistration(tournament.slug);
  reminder.askedAt = secondsNow();
  // deleted, or a TO stopped it or turned its reminders off while start.gg answered
  if (!latest || !posting(tournament, 'registration') || tournament.reminder !== reminder) return;
  const deadline = regDeadline(latest);
  reminder.deadline = deadline;
  // registration wasn't open yet when it was tracked, or reminders just turned back on
  reminder.next ??= nextRegReminder(deadline);
  // it closed, maybe while the bot was down
  if (deadline <= secondsNow()) return;

  // only the latest one if the bot was down through a few
  const due = schedule.findLastIndex((hours, i) => i >= reminder.next && secondsNow() >= deadline - hours * HOUR);
  if (due === -1) return;
  // not open means it filled up, or for the early ones that it hasn't opened yet
  if (latest.isRegistrationOpen && messageEnabled('registration', deadline - schedule[due] * HOUR)) {
    await sendRegReminder(postChannel, latest, due === schedule.length - 1, () => messageEnabled('registration'));
    countPost('registration');
  }
  reminder.next = due + 1;
  // saved per tournament so a crash can't ping it again
  save();
}
