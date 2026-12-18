import { escapeMarkdown } from 'discord.js';
import * as startgg from '../startgg.js';
import { postsChannelId, state, save } from '../store.js';
import { cancelDiscordEvent, ensureDiscordEvent, hasDiscordEvent } from '../discord-events.js';
import { messageEnabled } from '../message-settings.js';
import {
  regReminderSchedule, RUNS_LATE_HOURS, checkRegReminders, checkTournaments, endTime, missingThreadPermissions, nextRegReminder, regDeadline,
  secondsNow, trackTournament,
} from '../tracker.js';
import { count } from '../embeds/shared.js';
import * as embeds from '../embeds/index.js';
import { lookup, replyEphemeral, sendEmbeds, t, listOf } from './shared.js';
import { permissionList } from '../i18n.js';
import { askFirst, confirmable } from './confirm.js';
import { isTO, notTO } from './to.js';
import { tournamentNotFound, tournamentSlug } from './registration.js';

const HOUR = 60 * 60;

// 7 days, 3 days, 1 day and 6 hours
const inWords = (hours) => (hours % 24 ? count(hours, 'hour') : count(hours / 24, 'day'));

function trackedPick(interaction) {
  const value = interaction.options.getString('tournament', true).trim().toLowerCase();
  const tracked = Object.values(state.tournaments).filter((tournament) => tournament.tracked);
  return tracked.find((tournament) => tournament.slug === `tournament/${tournamentSlug(value)}`)
    ?? lookup(Object.fromEntries(tracked.map((tournament) => [String(tournament.id), tournament])), value, 'name');
}

// every set, stream alert, match call and next opponent goes in its thread, so say when that can't happen yet
function threadWarning(interaction) {
  // the posts channel, not wherever this ran. a multi-server build with no channel in /t-o auto-posts yet has none
  const channelId = postsChannelId();
  const postChannel = channelId && interaction.client?.channels?.cache?.get(channelId);
  if (!postChannel) return null;
  const missing = missingThreadPermissions(postChannel);
  if (!missing) return t`Threads can't be started in <#${channelId}>, so its sets, stream alerts, match calls and next opponents post there instead.`;
  if (missing.length) return t`I need ${permissionList(missing)} in <#${channelId}> to start its thread. Until then its sets, stream alerts, match calls and next opponents post there instead.`;
  return null;
}

// tracks a tournament from getRegistration by hand for /t-o tournament add, and says what that set up. one
// already tracked keeps its switches and reminder schedule
function trackLines(interaction, found, now) {
  const name = escapeMarkdown(found.name);
  if (state.tournaments[found.id]?.tracked) return [t`[tournament] Already tracking ${name}.`];

  const { id, slug, startAt, endAt, city, addrState, venueName, venueAddress, isOnline } = found;
  const images = (found.images ?? []).filter((image) => image.type === 'profile').map(({ url }) => ({ url }));
  const tournament = state.tournaments[id] ??= {
    id, name: found.name, slug, startAt, endAt, city, addrState, venueName, venueAddress, isOnline, images, entries: [], userIds: [],
  };
  trackTournament(tournament, 'manual', now);
  // tracked by hand again after a TO stopped tracking it, so auto-track can have it back too
  delete tournament.autoSkip;
  const reminders = messageEnabled('registration');
  const lines = [t`Tracking ${name}.`, t('-# Every set, stream alert, match call, next opponent, top 8 and reg reminder that `/t-o auto-posts` has on posts from it.')];
  const deadline = regDeadline(found);
  const schedule = regReminderSchedule();
  const next = nextRegReminder(deadline, schedule);
  const firstAt = deadline - schedule[next] * HOUR;
  // further out it might just not be open yet
  const open = deadline > now && (firstAt > now || found.isRegistrationOpen);
  if (open) tournament.reminder = { deadline, next };
  if (!reminders) lines.push(t('No reg reminders.'));
  else if (!open) lines.push(t('Registration is closed, so no reg reminders.'));
  else if (firstAt <= now) lines.push(t`Registration ends <t:${deadline}:R>, sending the last call now.`);
  else {
    const when = listOf(schedule.slice(next).map(inWords));
    lines.push(t`Everyone with \`/notification-settings registration\` on gets pinged ${when} before registration ends, starting <t:${firstAt}:R>.`);
  }
  const warning = threadWarning(interaction);
  if (warning) lines.push(warning);
  return lines;
}

// /t-o tournament is TOs only. discord shows it to everyone, since the TO role is the bot's to check
async function tournamentAdd(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('track tournaments'));
  const input = interaction.options.getString('tournament', true).trim();
  const addEvent = interaction.options.getString('add_event') === 'on';

  await interaction.deferReply();
  const found = await startgg.getRegistration(tournamentSlug(input));
  if (!found) return interaction.editReply(tournamentNotFound(input));
  const name = escapeMarkdown(found.name);
  const now = secondsNow();
  if (now > endTime(found) + RUNS_LATE_HOURS * HOUR) return interaction.editReply({ content: t`${name} is already over.`, allowedMentions: { parse: [] } });
  // with add_event it still makes the event
  if (state.tournaments[found.id]?.tracked && !addEvent) {
    return interaction.editReply({ content: t`${name} is already tracked. \`/t-o auto-posts\` changes what every tournament posts.`, allowedMentions: { parse: [] } });
  }

  const lines = trackLines(interaction, found, now);
  if (addEvent) lines.push(...await eventLines(interaction, found));
  save();
  await interaction.editReply({ content: lines.join('\n'), allowedMentions: { parse: [] } });

  // its events and crew, and a last call that's due now
  checkTournaments();
  checkRegReminders();
}

// asks first, then has an Undo button for a minute. it stays saved while tracked players are in it, or until its
// placements are over, so the thread card still gets unpinned
function tournamentRemove(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('stop tracking tournaments'));
  const tournament = trackedPick(interaction);
  if (!tournament) return replyEphemeral(interaction, t('That tournament isn\'t tracked. `/player-track list` shows the ones that are.'));
  const name = escapeMarkdown(tournament.name);
  const question = hasDiscordEvent(tournament.id)
    ? t`Stop tracking ${name}? Everything it posts stops, and its Discord event gets cancelled.`
    : t`Stop tracking ${name}? Everything it posts stops.`;
  return askFirst(interaction, 'untrack_tournament', tournament.id, question, t('Stop tracking'));
}

// the reply says how it went, since one that couldn't be cancelled is still up for everyone to see
async function cancelItsEvent(press, tournament, kept) {
  const name = escapeMarkdown(tournament.name);
  let content;
  try {
    kept.hadEvent = await cancelDiscordEvent(tournament.id, press.guild);
    if (!kept.hadEvent) return;
    content = t`[tournament] Stopped tracking ${name} and cancelled its Discord event.`;
  } catch (err) {
    console.error(`cancelling the discord event for ${tournament.name} failed:`, err.message);
    content = t`[tournament] Stopped tracking ${name}, but I couldn't cancel its Discord event. Check that I have Manage Events, or cancel it in Discord.`;
  }
  await press.editReply({ content, allowedMentions: { parse: [] } });
}

// discord can't bring a cancelled event back, so Undo makes a new one
async function remakeItsEvent(press, id, content) {
  const found = await startgg.getRegistrationById(id);
  if (!found) return;
  const lines = [content, ...await eventLines(press, found)];
  save();
  await press.editReply({ content: lines.join('\n'), allowedMentions: { parse: [] } });
}

confirmable('untrack_tournament', {
  command: '/t-o tournament remove',
  authorize: (press) => isTO(press),
  run: (id, press) => {
    const tournament = state.tournaments[id];
    if (!tournament?.tracked) return { content: t('It isn\'t tracked anymore.') };
    const kept = { id: tournament.id, tracked: tournament.tracked, reminder: tournament.reminder, crew: tournament.crew };
    delete tournament.tracked;
    delete tournament.reminder;
    delete tournament.crew;
    // auto-track leaves it alone from now on, until a TO tracks it again
    tournament.autoSkip = true;
    save();
    return {
      content: t`[tournament] Stopped tracking ${escapeMarkdown(tournament.name)}.`, undo: kept,
      afterUpdate: hasDiscordEvent(id) ? () => cancelItsEvent(press, tournament, kept) : null,
    };
  },
  cancel: (id) => (state.tournaments[id]?.tracked ? t`[tournament] Still tracking ${escapeMarkdown(state.tournaments[id].name)}.` : t('It isn\'t tracked anymore.')),
  undo: (kept, discordId, press) => {
    const tournament = state.tournaments[kept.id];
    // its placements went out and it got cleared in the minute since, which the next check would redo anyway
    if (!tournament) return t('Too late to undo, it\'s over. `/t-o tournament add` it again.');
    if (tournament.tracked) return t`[tournament] ${escapeMarkdown(tournament.name)} is already tracked again.`;
    Object.assign(tournament, { tracked: kept.tracked, reminder: kept.reminder, crew: kept.crew });
    delete tournament.autoSkip;
    save();
    const content = t`[tournament] Tracking ${escapeMarkdown(tournament.name)} again, with the same settings as before.`;
    return { content, afterUpdate: kept.hadEvent ? () => remakeItsEvent(press, kept.id, content) : null };
  },
  tooLate: () => t('Too late to undo. `/t-o tournament add` it again.'),
});

// one line about the discord event, made or found. errors go in the reply the same way
async function eventLines(interaction, found) {
  const name = escapeMarkdown(found.name);
  if (!found.startAt) return [t`${name} has no start time on start.gg, so Discord can't schedule it.`];
  if (found.startAt <= secondsNow()) return [t`${name} already started <t:${found.startAt}:R>. Discord events have to start in the future.`];
  const result = await ensureDiscordEvent(found, interaction.guild);
  if (result.error) return [result.error];
  return result.isNew
    ? [t`Made a Discord event for ${name} on <t:${found.startAt}:F>: ${result.url}`]
    : [t`${name} already has a Discord event: ${result.url}`];
}

// /t-o tournament event: paste a start.gg link, get a discord event. it doesn't track the tournament, /t-o tournament add
// does that. the event follows start.gg's time, end time, cover and place from then on, see syncDiscordEvents
async function tournamentEvent(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('make Discord events'));
  const input = interaction.options.getString('tournament', true).trim();

  await interaction.deferReply();
  const found = await startgg.getRegistration(tournamentSlug(input));
  if (!found) return interaction.editReply(tournamentNotFound(input));
  const lines = await eventLines(interaction, found);
  // the event id, so the sync can find it
  save();
  await interaction.editReply({ content: lines.join('\n'), allowedMentions: { parse: [] } });
}

// when a tracked tournament's next reg reminder goes out, or null when it has none left or they're off
function nextReminderAt(tournament, now) {
  const { reminder } = tournament;
  if (!messageEnabled('registration') || !reminder?.deadline || reminder.deadline <= now) return null;
  const hours = regReminderSchedule()[reminder.next ?? 0];
  return hours === undefined ? null : Math.max(now, reminder.deadline - hours * HOUR);
}

// anyone can see what's tracked, the way anyone can see who the TOs are. changing it stays with the TOs
function tournamentList(interaction) {
  const now = secondsNow();
  const reminders = Object.fromEntries(Object.values(state.tournaments).map((tournament) => [tournament.id, nextReminderAt(tournament, now)]));
  return sendEmbeds(interaction, embeds.tournamentList(state.tournaments, {
    now, reminders, events: state.discordEvents, threads: state.threads, guildId: interaction.guildId ?? null, players: state.players,
  }));
}

export { tournamentAdd, tournamentRemove, tournamentEvent, tournamentList };
