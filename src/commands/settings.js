import { MessageFlags, escapeMarkdown } from 'discord.js';
import { isMultiGuild, postsChannelId, state, save } from '../store.js';
import { autoTrack, checkSportsNow, currentChannel, missingThreadPermissions, nextRegReminder, secondsNow } from '../tracker.js';
import { setChannel } from '../tracker/shared.js';
import {
  MAX_AUTO_TRACK_NAME_LENGTH, MAX_AUTO_TRACK_NAMES, MAX_AUTO_TRACK_PLAYERS, MAX_EVENT_LENGTH_HOURS, MAX_STARTING_MAX, MESSAGE_TYPES, NOTIFICATION_POSTS, REG_REMINDER_LABELS,
  MIN_EVENT_LENGTH_HOURS, MIN_STARTING_MAX, STANDINGS, STARTING_LISTS, SWITCHES, THREAD_MODES, WEEKDAYS, messageSettings,
} from '../message-settings.js';
import { registeredCommands } from './definitions.js';
import { cantMakeEvents } from '../discord-events.js';
import { switchFunLanguage } from '../fun/index.js';
import { LANGUAGES, language, listOf, permissionList, t } from '../i18n.js';
import { replyEphemeral, replyInParts } from './shared.js';
import { askFirst, confirmable } from './confirm.js';
import { isTO, notTO } from './to.js';
import { channelChange, pinNote } from './channels.js';

// EST or EDT when the zone has a short name for it, otherwise the zone id itself
function zoneLabel(timezone) {
  const label = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'short' })
    .formatToParts(new Date()).find((part) => part.type === 'timeZoneName')?.value;
  return label && /^[A-Z]{2,4}$/.test(label) ? label : timezone;
}

// the recap timezone's autocomplete: zones with what's typed in them, the usual ones when nothing is
const COMMON_ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'UTC'];

function timezoneChoices(focused) {
  const typed = focused.trim().toLowerCase().replaceAll(' ', '_');
  const zones = typed ? Intl.supportedValuesOf('timeZone').filter((zone) => zone.toLowerCase().includes(typed)) : COMMON_ZONES;
  return zones.slice(0, 25).map((zone) => ({ name: zone, value: zone }));
}

// /t-o auto-posts and /t-o standings both save server-wide switches.
async function configureSettings(interaction) {
  const standings = interaction.options.getSubcommand() === 'standings';
  const fail = (content) => replyEphemeral(interaction, content);
  const previous = messageSettings();
  const changes = {};
  for (const type of Object.keys(MESSAGE_TYPES)) {
    const value = interaction.options.getBoolean(type);
    if (value !== null) changes[type] = value;
  }
  const setColors = interaction.options.getBoolean('set_colors');
  if (setColors !== null) changes.setColors = setColors;
  const threads = interaction.options.getString('threads');
  if (threads !== null) changes.threads = threads;
  const eventLength = interaction.options.getInteger('event_length');
  if (eventLength !== null) {
    if (!Number.isInteger(eventLength) || eventLength < MIN_EVENT_LENGTH_HOURS || eventLength > MAX_EVENT_LENGTH_HOURS) {
      return fail(t`Event length is ${MIN_EVENT_LENGTH_HOURS} to ${MAX_EVENT_LENGTH_HOURS} hours, like 5.`);
    }
    changes.eventLength = eventLength;
  }
  const startingList = interaction.options.getString('starting_list');
  if (startingList !== null) {
    if (!Object.hasOwn(STARTING_LISTS, startingList)) return fail(t('Pick everyone entered, server members who entered or tracked players only.'));
    changes.startingList = startingList;
  }
  const startingMax = interaction.options.getInteger('starting_max');
  if (startingMax !== null) {
    if (!Number.isInteger(startingMax) || startingMax < MIN_STARTING_MAX || startingMax > MAX_STARTING_MAX) {
      return fail(t`Tournament starting posts can list ${MIN_STARTING_MAX} to ${MAX_STARTING_MAX} people, like 32.`);
    }
    changes.startingMax = startingMax;
  }
  const autoTrackNames = interaction.options.getString('auto_track');
  if (autoTrackNames !== null) {
    const names = /^\s*(none|off)\s*$/i.test(autoTrackNames) ? [] : [...new Set(autoTrackNames.split(',').map((name) => name.trim()).filter(Boolean))];
    if (names.length > MAX_AUTO_TRACK_NAMES || names.some((name) => name.length > MAX_AUTO_TRACK_NAME_LENGTH)) {
      return fail(t`Auto-track takes up to ${MAX_AUTO_TRACK_NAMES} names of up to ${MAX_AUTO_TRACK_NAME_LENGTH} characters, comma-separated, like MNSB, Monday Night.`);
    }
    changes.autoTrackNames = names;
  }
  const autoTrackPlayers = interaction.options.getInteger('auto_track_players');
  if (autoTrackPlayers !== null) {
    if (!Number.isInteger(autoTrackPlayers) || autoTrackPlayers < 0 || autoTrackPlayers > MAX_AUTO_TRACK_PLAYERS) {
      return fail(t`Auto-track by players is 0 to ${MAX_AUTO_TRACK_PLAYERS} tracked players, and 0 turns it off.`);
    }
    changes.autoTrackPlayers = autoTrackPlayers;
  }
  const pickedLanguage = interaction.options.getString('language');
  if (pickedLanguage !== null) {
    if (!Object.hasOwn(LANGUAGES, pickedLanguage)) return fail(t('Pick English or Español.'));
    changes.language = pickedLanguage;
  }
  const channel = interaction.options.getChannel?.('channel');

  if (!Object.keys(changes).length && !channel) return replyInParts(interaction, settingsLines(standings), { ephemeral: true });
  if (!isTO(interaction)) return notTO(interaction, t('change server settings'));
  // checked when it's turned on, the way threads are, so a missing permission doesn't fail quietly later
  if (changes.events && !previous.events) {
    const cant = cantMakeEvents(interaction.guild);
    if (cant) return fail(cant);
  }
  let pinLines = [];
  if (changes.threads && changes.threads !== 'off') {
    // checked when it's turned on so it doesn't wait for the next tournament to find out. in the posts
    // channel, not wherever this ran. a multi-server build with no posts channel yet posts nothing, and
    // /t-o auto-posts checks threads when it picks a channel
    const channelId = channel?.id ?? postsChannelId();
    const postChannel = channel ?? (channelId && (interaction.client.channels.cache.get(channelId) ?? currentChannel()));
    if (postChannel) {
      const missing = missingThreadPermissions(postChannel);
      if (!missing) return fail(t`Threads can't be started in <#${channelId}>, so posts stay in the channel.`);
      if (missing.length) return fail(t`I need ${permissionList(missing)} in <#${channelId}> to start threads. Add them to my role or the channel, then try again.`);
      if (!channel) pinLines = pinNote(postChannel, interaction.client?.user);
    }
  }
  const channelLines = channel ? channelChange(interaction, channel) : [];
  if (typeof channelLines === 'string') return fail(channelLines);
  channelLines.push(...pinLines);

  const asked = { changes, channel, channelLines };
  const turningOff = Object.keys(MESSAGE_TYPES).filter((type) => changes[type] === false && previous[type]);
  if (turningOff.length >= ASK_WHEN_TURNING_OFF) {
    const target = String(interaction.id ?? Date.now());
    pending.set(target, asked);
    setTimeout(() => pending.delete(target), ASK_SECONDS * 1000).unref?.();
    return askFirst(interaction, standings ? 'standings' : 'settings', target, t`Turn off ${postNames(turningOff)}? They stay off until a TO turns them back on, and what comes due meanwhile is skipped.`, t('Turn them off'), { ephemeral: true });
  }
  const tracked = applySettings(asked);
  await replyInParts(interaction, [...settingsLines(standings), ...tracked, ...channelLines], { ephemeral: true });
  if (changesPicker(changes)) await syncPicker(interaction);
}

// The recap and standings share a schedule. Upcoming this week has its own.
function scheduleLines() {
  const settings = messageSettings();
  const onOff = (on) => (on ? t('on') : t('off'));
  return [
    t('**Weekly recap**'),
    t`**Posts:** ${onOff(settings.recap)} · **Day and time:** ${t(WEEKDAYS[settings.recapDay])} ${settings.recapTime} ${zoneLabel(settings.timezone)}`,
    '', t('**Upcoming this week**'),
    t`**Posts:** ${onOff(settings.upcoming)} · **Day and time:** ${t(WEEKDAYS[settings.upcomingDay])} ${settings.upcomingTime} ${zoneLabel(settings.timezone)}`,
    '', t('**Registration reminders**'),
    t`**When:** ${t(REG_REMINDER_LABELS[settings.regReminders])}`,
    t('-# Weekly standings use the recap time even when the recap is off. Turn them on with `/t-o standings`.'),
  ];
}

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

// turning off this many kinds of post in one go asks first. one at a time is the usual change, and a misclick that
// switches off half of what the server posts goes unnoticed until a tournament night goes quiet
const ASK_WHEN_TURNING_OFF = 2;

// how long the question's buttons work
const ASK_SECONDS = 5 * 60;

// asked-about changes waiting on a button press, by the command's interaction id
const pending = new Map();

const postNames = (types) => listOf(types.map((type) => `**${t(MESSAGE_TYPES[type])}**`));

// saves a change and returns the lines that say what it did, besides the settings list. the times that go with it
// are worked out against the settings as they are now, so one confirmed a few minutes after it was asked about
// still skips what came due before then
function applySettings({ changes, channel }) {
  const previous = messageSettings();
  const saved = { ...changes };
  const now = secondsNow();
  // anything that came due while one was off stays skipped once it's back on
  const reenabled = Object.keys(MESSAGE_TYPES).filter((type) => saved[type] && !previous[type]);
  if (reenabled.length) saved.enabledAt = { ...previous.enabledAt, ...Object.fromEntries(reenabled.map((type) => [type, now])) };
  // a new schedule starts with the next recap
  if (['recapDay', 'recapTime', 'timezone'].some((key) => Object.hasOwn(saved, key) && saved[key] !== previous[key])) {
    saved.recapChangedAt = now;
  }
  // and with the next Upcoming this week
  if (['upcomingDay', 'upcomingTime', 'timezone'].some((key) => Object.hasOwn(saved, key) && saved[key] !== previous[key])) {
    saved.upcomingChangedAt = now;
  }
  state.messages = { ...state.messages, ...saved };
  // new auto-track rules reach the tournaments the crew is already in right away, not at their next check
  const autoTracked = ['autoTrackNames', 'autoTrackPlayers'].some((key) => Object.hasOwn(saved, key))
    ? Object.values(state.tournaments).filter((tournament) => autoTrack(tournament, now)) : [];
  if (channel) {
    state.channelId = channel.id;
    if (!isMultiGuild()) setChannel(channel);
  }
  delete state.messages.commandChannels;
  save();
  if (saved.language) switchFunLanguage(saved.language);
  if (reenabled.includes('bills') || reenabled.includes('sabres')) checkSportsNow();
  return autoTracked.length ? [t`Tracking now: ${listOf(autoTracked.map((tournament) => escapeMarkdown(tournament.name)))}.`] : [];
}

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

// the full list would run past what one message holds, so the answer is what changed and where to see the rest
for (const [kind, command] of [['settings', '/t-o auto-posts'], ['standings', '/t-o standings']]) confirmable(kind, {
  command,
  authorize: (press) => isTO(press),
  run: (target, press) => {
    const asked = pending.get(target);
    pending.delete(target);
    if (!asked) return { content: t`That button doesn't work anymore. Run \`${command}\` again.` };
    const off = Object.keys(MESSAGE_TYPES).filter((type) => asked.changes[type] === false);
    const tracked = applySettings(asked);
    return { afterUpdate: changesPicker(asked.changes) ? () => syncPicker(press) : null, content: [t`Turned off ${postNames(off)}.`, ...tracked, ...asked.channelLines, t`-# Run \`${command}\` without options to see the switches.`].join('\n') };
  },
  cancel: (target) => {
    pending.delete(target);
    return t('Nothing changed.');
  },
});

// Shown without options and after a change. lines, since the whole list with its
// footnotes runs past what one message holds, in spanish and in a multi-server build
function settingsLines(standings) {
  const settings = messageSettings();
  const onOff = (on) => (on ? t('on') : t('off'));
  const lines = [standings ? t('**Standings**') : t('**Automatic posts**')];
  for (const [key, { label, about }] of Object.entries(SWITCHES)) {
    if (key === 'recap' || key === 'upcoming' || standings !== Object.hasOwn(STANDINGS, key)) continue;
    // what it posts after the switch, so two that sound alike read as different things
    lines.push(t`**${t(label)}:** ${onOff(settings[key])} · ${t(about)}`);
  }
  if (standings) {
    lines.push(t`**Weekly cards:** ${t(WEEKDAYS[settings.recapDay])} ${settings.recapTime} ${zoneLabel(settings.timezone)}`,
      t('-# Use `/t-o schedule` to change the time and `/t-o saved-list add` to pick players.'));
    return lines;
  }
  lines.push(t('-# Use `/t-o standings` for tournament and weekly standings.'));
  lines.push(t`**Tournament starting lists:** ${t(STARTING_LISTS[settings.startingList])}, skipped past ${settings.startingMax} people`);
  const rules = [];
  if (settings.autoTrackNames.length) rules.push(t`names with ${settings.autoTrackNames.map(escapeMarkdown).join(', ')}`);
  if (settings.autoTrackPlayers) rules.push(t`${settings.autoTrackPlayers}+ tracked players registered`);
  lines.push(t`**Auto-track:** ${rules.length ? rules.join(' · ') : t('off')}`);
  lines.push(t`**Threads:** ${t(THREAD_MODES[settings.threads])}`);
  lines.push(t`**Event length:** ${settings.eventLength} hours`);
  lines.push(t`**Set result colors:** ${onOff(settings.setColors)}`);
  lines.push(t`**Language:** ${LANGUAGES[language()]}`);
  lines.push(postsChannelId() ? t`**Posts channel:** <#${postsChannelId()}>` : t('**Posts channel:** not set'));
  lines.push('', t('**Weekly recap**'),
    t`**Posts:** ${onOff(settings.recap)} · **Day and time:** ${t(WEEKDAYS[settings.recapDay])} ${settings.recapTime} ${zoneLabel(settings.timezone)}`,
    '', t('**Upcoming this week**'),
    t`**Posts:** ${onOff(settings.upcoming)} · **Day and time:** ${t(WEEKDAYS[settings.upcomingDay])} ${settings.upcomingTime} ${zoneLabel(settings.timezone)}`,
    t('-# Every tracked tournament follows these. `auto_track` and `auto_track_players` track tournaments on their own, never ones with 128+ entrants.'),
    t('-# Stream alerts, match calls and next opponents still going on post when switched back on. Anything else missed while off stays skipped. Schedule changes apply to the next recap, weekly standings and Upcoming this week.'),
    t('-# `events` makes a Discord event for each upcoming tracked tournament, once each. Needs Manage Events'),
    t('-# `threads` has three modes for set results, stream alerts, match calls and next opponents. Off posts them here, except a tracked tournament\'s, which always get a thread. One per tournament gives each tournament a thread, and one per event gives each event its own, like Genesis 11 · Ultimate Singles. Each thread pins its channel card until the tournament ends.'),
    t('-# `set_colors` paints set result cards green for a tracked win, red for a loss, gold when two tracked players meet and blue when nobody tracked played. Off leaves every card blue.'),
    t('-# `event_length` is how long a Discord event runs when start.gg has no end time. A major or regional with no end time still gets 12 hours.'),
    t('-# Bot replies and automatic posts use the posts channel and its threads. Settings work privately anywhere. Matchmaking can use another channel.'));
  return lines;
}

export { applySettings, syncPicker, configureSettings, configureSchedule, timezoneChoices, refreshCommands };
