import { MessageFlags, PermissionFlagsBits, escapeMarkdown } from 'discord.js';
import { isMultiGuild, postsChannelId, state, save } from '../store.js';
import { autoTrack, checkBillsNow, currentChannel, dropAreaChannels, missingThreadPermissions, secondsNow } from '../tracker.js';
import { POSTING_PERMISSIONS, setChannel } from '../tracker/shared.js';
import {
  CHANNEL_AREAS, MAX_AUTO_TRACK_NAME_LENGTH, MAX_AUTO_TRACK_NAMES, MAX_AUTO_TRACK_PLAYERS, MAX_EVENT_LENGTH_HOURS, MAX_STARTING_MAX, MESSAGE_TYPES,
  MIN_EVENT_LENGTH_HOURS, MIN_STARTING_MAX, REG_ROLE, STARTING_LISTS, STAT_REPLY_MODES, SWITCHES, THREAD_MODES, WEEKDAYS, messageSettings, postsOn,
} from '../message-settings.js';
import { COMMAND_GROUPS } from './definitions.js';
import { cantMakeEvents } from '../discord-events.js';
import { switchFunLanguage } from '../fun/index.js';
import { count } from '../embeds/shared.js';
import { LANGUAGES, language, listOf, permissionList, t } from '../i18n.js';
import { isSelf, linkedPlayer, readTracked, replyEphemeral, replyInParts, replyNotTracked } from './shared.js';
import { askFirst, confirmable, undoRow } from './confirm.js';
import { findRegRole, isTO, notTO } from './to.js';

// remove autocompletes with the link as the value, which discord caps at 100
const SOCIAL_URL_LENGTH = 100;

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

// every server setting lives on /t-o auto-posts. leaving the options blank shows them all.
async function configureSettings(interaction) {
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

  if (!Object.keys(changes).length && !channel) return replyInParts(interaction, settingsLines(), { ephemeral: true });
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
    return askFirst(interaction, 'settings', target, t`Turn off ${postNames(turningOff)}? They stay off until a TO turns them back on, and what comes due meanwhile is skipped.`, t('Turn them off'), { ephemeral: true });
  }
  const tracked = applySettings(asked);
  await replyInParts(interaction, [...settingsLines(), ...tracked, ...channelLines], { ephemeral: true });
  if (pickedLanguage) await refreshCommands(interaction.guild);
}

// /t-o schedule: day, time and timezone for the weekly recap and Upcoming this week
function scheduleLines() {
  const settings = messageSettings();
  const onOff = (on) => (on ? t('on') : t('off'));
  return [
    t('**Weekly recap**'),
    t`**Posts:** ${onOff(settings.recap)} · **Day and time:** ${t(WEEKDAYS[settings.recapDay])} ${settings.recapTime} ${zoneLabel(settings.timezone)}`,
    '', t('**Upcoming this week**'),
    t`**Posts:** ${onOff(settings.upcoming)} · **Day and time:** ${t(WEEKDAYS[settings.upcomingDay])} ${settings.upcomingTime} ${zoneLabel(settings.timezone)}`,
    t('-# Schedule changes apply to the next recap and Upcoming this week. `/t-o auto-posts` turns each post on or off.'),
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
  if (reenabled.includes('bills')) checkBillsNow();
  return autoTracked.length ? [t`Tracking now: ${listOf(autoTracked.map((tournament) => escapeMarkdown(tournament.name)))}.`] : [];
}

// false when discord turned the list down, like past its 200 new commands a server a day, which turning groups
// on and off while testing can reach. the switch is saved either way
async function refreshCommands(guild) {
  const { registeredCommands } = await import('./index.js');
  return guild?.commands?.set(registeredCommands()).then(() => true, (err) => {
    console.error('registering the commands failed:', err.message);
    return false;
  });
}

// the full list would run past what one message holds, so the answer is what changed and where to see the rest
confirmable('settings', {
  command: '/t-o auto-posts',
  run: (target, press) => {
    const asked = pending.get(target);
    pending.delete(target);
    if (!asked) return { content: t('That button doesn\'t work anymore. Run `/t-o auto-posts` again.') };
    const off = Object.keys(MESSAGE_TYPES).filter((type) => asked.changes[type] === false);
    const tracked = applySettings(asked);
    if (asked.changes.language) refreshCommands(press?.guild).catch((err) => console.error('registering the commands failed:', err.message));
    return { content: [t`Turned off ${postNames(off)}.`, ...tracked, ...asked.channelLines, t('-# `/t-o auto-posts` with no options shows every setting.')].join('\n') };
  },
  cancel: (target) => {
    pending.delete(target);
    return t('Nothing changed.');
  },
});

// every setting, shown when /t-o auto-posts has no options and after a change. lines, since the whole list with its
// footnotes runs past what one message holds, in spanish and in a multi-server build
function settingsLines() {
  const settings = messageSettings();
  const onOff = (on) => (on ? t('on') : t('off'));
  const lines = [t('**Automatic posts**')];
  // opt-out off: a tournament with its own setting doesn't follow this one, so say which, or turning one off here looks broken
  // const live = Object.values(state.tournaments).filter((tournament) => tournament.tracked && !tournament.resultsPosted);
  for (const [key, { label, about }] of Object.entries(SWITCHES)) {
    if (key === 'recap' || key === 'upcoming') continue;
    // opt-out off: const differ = tournament ? live.filter((each) => postsOn(key, each) !== settings[key]).map((each) => escapeMarkdown(each.name)) : [];
    // let except = '';
    // if (differ.length) except = settings[key] ? t` · off for ${listOf(differ)}` : t` · on for ${listOf(differ)}`;
    // what it posts after the switch, so two that sound alike read as different things
    lines.push(t`**${t(label)}:** ${onOff(settings[key])} · ${t(about)}`);
  }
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
    // opt-out off: t('-# Set results, stream alerts, match calls, next opponents, top 8s and reg reminders here are the default for every tournament. /t-o tournament posts changes one tournament.'),
    t('-# Every tracked tournament follows these. `auto_track` and `auto_track_players` track tournaments on their own, never ones with 128+ entrants.'),
    t('-# Stream alerts, match calls and next opponents still going on post when switched back on. Anything else missed while off stays skipped. Schedule changes apply to the next recap and Upcoming this week.'),
    t('-# `events` makes a Discord event for each upcoming tracked tournament, once each. Needs Manage Events'),
    t('-# `threads` has three modes for set results, stream alerts, match calls and next opponents. Off posts them here, except a tracked tournament\'s, which always get a thread. One per tournament gives each tournament a thread, and one per event gives each event its own, like Genesis 11 · Ultimate Singles. Each thread pins its channel card until the tournament ends.'),
    t('-# `set_colors` paints set result cards green for a tracked win, red for a loss, gold when two tracked players meet and blue when nobody tracked played. Off leaves every card blue.'),
    t('-# `event_length` is how long a Discord event runs when start.gg has no end time. A major or regional with no end time still gets 12 hours.'),
    t('-# Bot replies and automatic posts use the posts channel and its threads. Settings work privately anywhere. Matchmaking can use another channel.'));
  return lines;
}

// each command group with whether it's on here and the commands in it, for /t-o feature-select
function commandGroupLines() {
  const { commandsOff, statReplies } = messageSettings();
  const lines = Object.entries(COMMAND_GROUPS).map(([key, { label, commands }]) => {
    // the Apps menu ones have spaces in their names and no slash
    const names = commands.map((name) => (name.includes(' ') ? t(name) : `\`/${name}\``)).join(' ');
    return t`**${t(label)}:** ${commandsOff.includes(key) ? t('off') : t('on')} · ${names}`;
  });
  lines.push('', t`**Who sees stat answers:** ${t(STAT_REPLY_MODES[statReplies])}`);
  return lines;
}

// /t-o feature-select changes which commands are registered and who sees stat answers.
async function commandGroups(interaction) {
  const group = interaction.options.getString('group');
  const on = interaction.options.getBoolean('on');
  const statReplies = interaction.options.getString('stat_replies');
  const note = t('-# Disabled groups are hidden from Discord and help. `/scout` and `/run` always answer privately. Server Settings > Integrations can also hide commands from roles or channels.');
  if (on === null && statReplies === null) return replyEphemeral(interaction, [...commandGroupLines(), note].join('\n'));
  if (on !== null && !Object.hasOwn(COMMAND_GROUPS, group ?? '')) return replyEphemeral(interaction, t('Pick a `group` to turn on or off.'));
  if (statReplies !== null && !Object.hasOwn(STAT_REPLY_MODES, statReplies)) return replyEphemeral(interaction, t('Pick both, private or public for stat answers.'));
  if (!isTO(interaction)) return notTO(interaction, t('turn commands on or off'));
  const changed = [];
  const next = { ...state.messages };
  if (on !== null) {
    const off = new Set(messageSettings().commandsOff);
    if (on) off.delete(group);
    else off.add(group);
    next.commandsOff = [...off];
    const label = `**${t(COMMAND_GROUPS[group].label)}**`;
    changed.push(on ? t`Turned on ${label}.` : t`Turned off ${label}.`);
  }
  if (statReplies !== null) {
    next.statReplies = statReplies;
    changed.push(t`Stat answers set to **${t(STAT_REPLY_MODES[statReplies])}**.`);
  }
  state.messages = next;
  save();
  await replyEphemeral(interaction, [...changed, '', ...commandGroupLines()].join('\n'));
  if (on !== null && await refreshCommands(interaction.guild) === false) {
    await interaction.followUp({ content: t('Saved, but Discord didn\'t take the new command list, so its command picker hasn\'t changed yet. Flip it again later to try again.'), flags: MessageFlags.Ephemeral });
  }
}

// /t-o channels: route tournament feed, bot updates, other automatic posts or stat lookups to separate channels.
// any area left unset uses the main posts channel
function channelLines() {
  const main = postsChannelId();
  const lines = [main ? t`**Main posts channel:** <#${main}>` : t('**Main posts channel:** not set')];
  for (const [area, { label, about }] of Object.entries(CHANNEL_AREAS)) {
    const id = state.channels?.[area];
    lines.push(id
      ? t`**${t(label)}:** <#${id}> · ${t(about)}`
      : t`**${t(label)}:** ${t('Same as posts channel')} · ${t(about)}`);
  }
  lines.push(t('-# Any area left unset uses the main posts channel. If a saved channel is deleted or loses permissions, it falls back there. `/t-o auto-posts channel:` changes the main channel.'));
  return lines;
}

function configureChannels(interaction) {
  const fail = (content) => replyEphemeral(interaction, content);
  const picked = {};
  for (const area of Object.keys(CHANNEL_AREAS)) {
    const channel = interaction.options.getChannel?.(area);
    if (channel) picked[area] = channel;
  }
  const same = interaction.options.getString('same');
  if (!Object.keys(picked).length && !same) return replyEphemeral(interaction, channelLines().join('\n'));
  if (!isTO(interaction)) return notTO(interaction, t('change server settings'));
  if (same && (same === 'all' ? Object.keys(picked).length : Object.hasOwn(picked, same))) {
    return fail(t('Pick either a channel or `same:` for the same area, not both.'));
  }
  if (same && same !== 'all' && !Object.hasOwn(CHANNEL_AREAS, same)) return fail(t('Pick an area or all of them for `same:`.'));

  const notes = [];
  for (const [area, channel] of Object.entries(picked)) {
    const check = checkChannel(interaction, channel, { threads: area === 'tournaments' });
    if (typeof check === 'string') return fail(check);
    notes.push(...check);
  }
  const main = postsChannelId();
  const next = same === 'all' ? {} : { ...state.channels };
  if (same && same !== 'all') delete next[same];
  for (const [area, channel] of Object.entries(picked)) {
    if (channel.id === main) delete next[area];
    else next[area] = channel.id;
  }
  state.channels = next;
  dropAreaChannels();
  save();
  return replyInParts(interaction, [...channelLines(), ...notes], { ephemeral: true });
}

// twitch.tv/name works without the https. null for anything that isn't a web link
function socialUrl(input) {
  const text = input.trim();
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  // "hello" parses as https://hello/, and twitch.tv@evil.example goes to evil.example
  if (!url.hostname.includes('.') || url.username || url.password) return null;
  // a ) would end the [Twitch](link) early
  return url.href.replaceAll('(', '%28').replaceAll(')', '%29');
}

// /t-o socials, TOs only. ephemeral so edits don't clutter the channel and a name can't ping anyone
function socialsAdd(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('edit the socials'));
  const reply = (content) => replyEphemeral(interaction, content);
  const typed = interaction.options.getString('name', true).trim();
  const url = socialUrl(interaction.options.getString('link', true));
  if (!url) return reply(t('That isn\'t a web link. Paste the profile, channel or page link.'));
  if (url.length > SOCIAL_URL_LENGTH) return reply(t`Links can be up to ${SOCIAL_URL_LENGTH} characters.`);

  const listed = state.socials.find((social) => social.url === url);
  if (listed) return reply(t`That link is already in \`/socials\` under ${escapeMarkdown(listed.name)}.`);

  // "716 esports" goes on the same line as "716 Esports", spelled like the first one
  const name = state.socials.find((social) => social.name.toLowerCase() === typed.toLowerCase())?.name ?? typed;
  state.socials.push({ name, url });
  save();
  return reply(t`Added ${url} under ${escapeMarkdown(name)}.`);
}

function socialsRemove(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('edit the socials'));
  // autocomplete sends the saved link, typing it out might leave off the https
  const url = socialUrl(interaction.options.getString('link', true));
  const social = state.socials.find((each) => each.url === url);
  if (!social) return replyEphemeral(interaction, t('That link isn\'t in `/socials`. Pick one from the list.'));

  const at = state.socials.indexOf(social);
  state.socials = state.socials.filter((each) => each !== social);
  save();
  // the link can be too long for a button id, so the button goes by this command instead
  return interaction.reply({
    content: t`Removed ${social.url} from ${escapeMarkdown(social.name)}.`,
    components: undoRow(interaction, 'social', String(interaction.id), { social, at }),
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}

// back where it was in the list, so /socials reads the same as before
confirmable('social', {
  command: '/t-o socials remove',
  undo: ({ social, at }) => {
    if (state.socials.some((each) => each.url === social.url)) return t('That link is back in `/socials` already.');
    state.socials.splice(at, 0, social);
    save();
    return t`Put ${social.url} back under ${escapeMarkdown(social.name)}.`;
  },
  tooLate: () => t('Too late to undo. `/t-o socials add` it again.'),
});

// opt-out off: /player-track posts, everything down to the /get-roles switches. every tracked player's sets and streams
// post for now, see resultsOn in tracker/shared.js
// // /player-track posts switches and the player field each one sets. onAt saves when set results went from off to on,
// // since the set check never asked start.gg about sets from while they were off
// const POST_SWITCHES = {
//   sets: { field: 'setResults', onAt: 'setResultsOnAt' },
//   stream: { field: 'streamAlerts' },
// };
// // players saved before set results and stream alerts started off have no field, which counts as on
// const isOn = (player, field) => player[field] !== false;
//
// // Set results on and stream alerts off, or Set results and stream alerts on when they match
// function switchesText({ sets, stream }) {
//   if (stream === undefined) return sets ? t('Set results on') : t('Set results off');
//   if (sets === undefined) return stream ? t('Stream alerts on') : t('Stream alerts off');
//   if (sets === stream) return sets ? t('Set results and stream alerts on') : t('Set results and stream alerts off');
//   return sets ? t('Set results on and stream alerts off') : t('Set results off and stream alerts on');
// }
//
// // returns what to reply
// function flipPosts(choice, changes) {
//   const now = secondsNow();
//   for (const player of choice === 'all' ? Object.values(state.players) : [choice]) {
//     for (const [name, on] of Object.entries(changes)) {
//       const { field, onAt } = POST_SWITCHES[name];
//       if (on && onAt && player[field] === false) player[onAt] = now;
//       player[field] = on;
//     }
//   }
//   save();
//   const who = choice === 'all' ? t('everyone') : escapeMarkdown(choice.tag);
//   return t`${switchesText(changes)} for ${who}.`;
// }
//
// // set results off for everyone asks first, since sets finished while they're off never get posted. the target
// // says what the same command did to stream alerts, so pressing it changes both
// confirmable('sets_off', {
//   command: '/player-track posts player:all sets:off',
//   run: (target) => {
//     const changes = { sets: false };
//     const stream = { 'all-stream-on': true, 'all-stream-off': false }[target];
//     if (stream !== undefined) changes.stream = stream;
//     return { content: flipPosts('all', changes) };
//   },
//   cancel: () => t('Set results stay the way they were.'),
// });
//
// // where a player's or everyone's are at, for /player-track posts with no switches
// function postsText(choice) {
//   if (choice !== 'all') {
//     const tag = escapeMarkdown(choice.tag);
//     const setOn = isOn(choice, 'setResults');
//     const streamOn = isOn(choice, 'streamAlerts');
//     if (setOn && streamOn) return t`${tag}: set results on, stream alerts on.`;
//     if (setOn && !streamOn) return t`${tag}: set results on, stream alerts off.`;
//     if (!setOn && streamOn) return t`${tag}: set results off, stream alerts on.`;
//     return t`${tag}: set results off, stream alerts off.`;
//   }
//   const players = Object.values(state.players);
//   const on = (field) => players.filter((player) => isOn(player, field)).length;
//   return t`Set results are on for ${on('setResults')} and stream alerts for ${on('streamAlerts')} of the ${count(players.length, 'tracked player')}.`;
// }
//
// // /player-track posts: a tracked player's set results and stream alerts, or everyone's with all. anyone can see them and
// // change their own, only TOs can change someone else's or everyone's
// function trackPosts(interaction) {
//   const choice = interaction.options.getString('player')?.toLowerCase() === 'all' ? 'all' : readTracked(interaction);
//   if (!choice) return replyNotTracked(interaction);
//
//   const changes = {};
//   for (const name of Object.keys(POST_SWITCHES)) {
//     const value = interaction.options.getString(name);
//     if (value) changes[name] = value === 'on';
//   }
//   // off here still shows up at a tracked tournament, which reads as the switch not working without this
//   const covers = t('-# These only cover tournaments nobody tracks. A tracked tournament posts every set and stream alert whoever plays, following `/t-o tournament posts`');
//   if (!Object.keys(changes).length) return interaction.reply({ content: `${postsText(choice)}\n${covers}`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
//   if (choice === 'all' && !isTO(interaction)) return notTO(interaction, t('change everyone\'s posts'));
//   if (choice !== 'all' && !isSelf(interaction, choice) && !isTO(interaction)) return notTO(interaction, t('change someone else\'s posts. Leave out `player` to change yours'));
//
//   // nothing to lose when it's already off for everyone
//   const players = Object.values(state.players);
//   if (choice === 'all' && changes.sets === false && players.some((player) => isOn(player, 'setResults'))) {
//     const target = { true: 'all-stream-on', false: 'all-stream-off' }[changes.stream] ?? 'all';
//     return askFirst(interaction, 'sets_off', target, t`Turn set results off for all ${players.length} tracked players? Sets they finish while it's off never get posted, even after it's back on.`, t('Turn off'));
//   }
//   return interaction.reply({ content: flipPosts(choice, changes), allowedMentions: { parse: [] } });
// }

// what each /get-roles switch keeps a list of, how the bulk question names a change, lowercase since that capitalizes
// only the first letter like /player-track posts, and what the reply says, to whoever ran it when self or about someone else.
// the ones that go by start.gg say what's missing without a /link, and what turning them on means while the server
// switch of the same name has them off by default
const PINGS = {
  calls: {
    list: 'callPings',
    changed: (on) => (on ? t('match calls on') : t('match calls off')),
    on: (self) => (self ? t('You\'ll get pinged when your match is called.') : t('They\'ll get pinged when their match is called.')),
    off: () => t('No more match call pings.'),
    unlinked: (self) => (self
      ? t('Match call pings need your start.gg, so `/link` first. Leave out the link and it finds yours.')
      : t('Match call pings need their start.gg. Ask them to run `/link` with their profile link.')),
    // opt-out off: serverOff: () => t('-# Match calls are off by default for tournaments, so pings only come where `/t-o tournament posts` turned them on.'),
    serverOff: () => t('-# Match calls are off in `/t-o auto-posts`, so nobody gets these pings until a TO turns them on.'),
  },
  next: {
    list: 'nextPings',
    changed: (on) => (on ? t('next opponents on') : t('next opponents off')),
    on: (self) => (self ? t('You\'ll get pinged when your next opponent is set.') : t('They\'ll get pinged when their next opponent is set.')),
    off: () => t('No more next opponent pings.'),
    unlinked: (self) => (self
      ? t('Next opponent pings need your start.gg, so `/link` first. Leave out the link and it finds yours.')
      : t('Next opponent pings need their start.gg. Ask them to run `/link` with their profile link.')),
    // opt-out off: serverOff: () => t('-# Next opponents are off by default for tournaments, so pings only come where `/t-o tournament posts` turned them on.'),
    serverOff: () => t('-# Next opponents are off in `/t-o auto-posts`, so nobody gets these pings until a TO turns them on.'),
  },
  streams: {
    list: 'streamPings',
    changed: (on) => (on ? t('stream alerts on') : t('stream alerts off')),
    on: (self) => (self ? t('You\'ll get pinged when your set is on stream.') : t('They\'ll get pinged when their set is on stream.')),
    off: () => t('No more stream alert pings.'),
    unlinked: (self) => (self
      ? t('Stream alert pings need your start.gg, so `/link` first. Leave out the link and it finds yours.')
      : t('Stream alert pings need their start.gg. Ask them to run `/link` with their profile link.')),
    // opt-out off: serverOff: () => t('-# Stream alerts are off by default for tournaments, so pings only come where `/t-o tournament posts` turned them on.'),
    serverOff: () => t('-# Stream alerts are off in `/t-o auto-posts`, so nobody gets these pings until a TO turns them on.'),
  },
  registration: {
    list: 'regPings',
    changed: (on) => (on ? t('reg reminders on') : t('reg reminders off')),
    on: (self, roleName = REG_ROLE) => (self
      ? t`You'll get the ${roleName} role and its pings for tracked tournaments.`
      : t`They'll get the ${roleName} role and its pings for tracked tournaments.`),
    off: () => t('No more reg reminder pings.'),
  },
  dm_registration: {
    list: 'regDmPings',
    changed: (on) => (on ? t('registration DMs on') : t('registration DMs off')),
    on: (self) => (self
      ? t('You\'ll get a DM 1 hour before registration closes, with the link, location and tournament image. Skipped once you\'re registered.')
      : t('They\'ll get a DM 1 hour before registration closes, with the link, location and tournament image. Skipped once they\'re registered.')),
    off: () => t('No more registration DMs.'),
  },
  dm_start: {
    list: 'startDmPings',
    changed: (on) => (on ? t('start DMs on') : t('start DMs off')),
    on: (self) => (self
      ? t('You\'ll get a DM 1 hour before the tournament starts, with the link, location and tournament image.')
      : t('They\'ll get a DM 1 hour before the tournament starts, with the link, location and tournament image.')),
    off: () => t('No more start DMs.'),
  },
};

// footnotes for pings just turned on whose server switch is off
const pingsOff = (changes) => Object.keys(changes).filter((ping) => changes[ping] && PINGS[ping].serverOff && !postsOn(ping)).map((ping) => PINGS[ping].serverOff());

// where someone's pings are at, plus their posts if they're tracked. name is whose when
// it isn't whoever ran it, already escaped
function notifyText(discordId, me, name = null) {
  const has = (ping) => state[PINGS[ping].list].includes(discordId);
  const yours = !name;
  // match calls, next opponents and stream alerts go by start.gg, so they're on in name only until there's an account
  const byStartgg = (ping) => {
    if (!has(ping)) return t('off');
    if (me) return t('on');
    return yours ? t('on, but nothing to go by until you `/link`') : t('on, but nothing to go by until they `/link`');
  };
  const onOff = (on) => (on ? t('on') : t('off'));
  const lines = [
    yours ? t('**Your pings**') : t`**${name}'s pings**`,
    t`**Match calls:** ${byStartgg('calls')}`,
    t`**Next opponents:** ${byStartgg('next')}`,
    t`**Stream alerts:** ${byStartgg('streams')}`,
    t`**Reg reminders:** ${onOff(has('registration'))}`,
    t`**Registration DMs:** ${onOff(has('dm_registration'))}`,
    t`**Start DMs:** ${onOff(has('dm_start'))}`,
  ];
  if (me && state.players[me.userId]) {
    // opt-out off: const setOn = onOff(isOn(me, 'setResults'));
    // opt-out off: const streamOn = onOff(isOn(me, 'streamAlerts'));
    // opt-out off: const posts = t`with set results ${setOn} and stream alerts ${streamOn}. \`/player-track posts\` changes those`;
    const posts = t('so set results and stream alerts post here');
    lines.push(yours ? t`-# You're tracked as ${escapeMarkdown(me.tag)}, ${posts}` : t`-# They're tracked as ${escapeMarkdown(me.tag)}, ${posts}`);
  }
  return lines.join('\n');
}

// saves one person's changes and says what changed. linked is their start.gg, which match calls, next opponents and
// stream alerts need
function changePings(discordId, changes, linked, self, roleName = REG_ROLE) {
  const lines = [];
  const saved = {};
  for (const [ping, on] of Object.entries(changes)) {
    if (PINGS[ping].unlinked && on && !linked) {
      lines.push(PINGS[ping].unlinked(self));
      continue;
    }
    const list = PINGS[ping].list;
    state[list] = state[list].filter((each) => each !== discordId);
    if (on) state[list].push(discordId);
    saved[ping] = on;
    lines.push(on ? PINGS[ping].on(self, roleName) : PINGS[ping].off());
  }
  save();
  return [...lines, ...pingsOff(saved)];
}

// the reg reminders role: the one a TO picked with /t-o role set-reminders, or the Reg Reminders role,
// made the first time. it has to be mentionable or the reg reminder that pings it notifies nobody
async function setRegRole(guild, member, on) {
  let role = findRegRole(guild);
  if (!on) {
    if (role) await member.roles.remove(role);
    return role?.name ?? REG_ROLE;
  }
  if (!role) {
    role = await guild.roles.create({ name: REG_ROLE, permissions: [], mentionable: true, reason: 'shows who has /get-roles registration on' });
  } else {
    if (!role.mentionable && typeof role.edit === 'function') {
      await role.edit({ mentionable: true }, 'reg reminders ping this role').catch(() => {});
    }
  }
  await member.roles.add(role);
  return role.name;
}

// after the defer, since handing out a role can take discord past the 3 seconds a command gets
async function replyWithRegRole(interaction, member, on, self, lines) {
  let roleName = findRegRole(interaction.guild)?.name ?? REG_ROLE;
  try {
    if (member) roleName = await setRegRole(interaction.guild, member, on);
  } catch (err) {
    // missing permissions. the pings still work without the role
    if (err.code !== 50013) throw err;
    lines.push(self
      ? t`-# I couldn't change your ${roleName} role though, that needs Manage Roles and my role above it.`
      : t`-# I couldn't change their ${roleName} role though, that needs Manage Roles and my role above it.`);
  }
  return interaction.editReply(lines.join('\n'));
}

// tracked players with a discord to ping. bulk only touches these, leaving linked-only pings alone
function eligibleNotify() {
  return Object.values(state.players).filter((player) => player.discordId);
}

// "Match calls on and stream alerts off", capitalized like /player-track posts
function notifyChangesText(changes) {
  const text = listOf(Object.entries(changes).map(([ping, on]) => PINGS[ping].changed(on)));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// short so the button id stays under discord's 100 characters, even with all six and a long discord id.
// one char per ping in PINGS order: 1 on, 0 off, - left alone. the old longer form still decodes for buttons already out
const PING_ORDER = Object.keys(PINGS);
function encodeNotifyChanges(changes) {
  return PING_ORDER.map((ping) => {
    if (changes[ping] === undefined) return '-';
    return changes[ping] ? '1' : '0';
  }).join('');
}

// Change pings buttons from before next opponents carry one char for each of these. the question never expires
const OLD_PING_ORDER = ['calls', 'streams', 'registration', 'dm_registration', 'dm_start'];

function decodeNotifyChanges(target) {
  const changes = {};
  const order = [PING_ORDER, OLD_PING_ORDER].find((each) => each.length === target.length);
  if (order && /^[01-]+$/.test(target)) {
    order.forEach((ping, i) => {
      if (target[i] !== '-') changes[ping] = target[i] === '1';
    });
    return changes;
  }
  // calls-on_streams-off
  for (const part of target.split('_')) {
    const [ping, on] = part.split('-');
    if (PINGS[ping]) changes[ping] = on === 'on';
  }
  return changes;
}

// bulk only adds or removes the tracked discord ids, so someone who only /linked keeps theirs
function applyNotifyBulk(changes) {
  const eligible = eligibleNotify();
  const ids = new Set(eligible.map((player) => player.discordId));
  for (const [ping, on] of Object.entries(changes)) {
    const list = PINGS[ping].list;
    state[list] = state[list].filter((each) => !ids.has(each));
    if (on) state[list].push(...ids);
  }
  save();
  const skipped = Object.keys(state.players).length - eligible.length;
  let content = t`Updated /get-roles for ${count(eligible.length, 'tracked player')}.`;
  if (skipped) content += t` Skipped ${skipped} without Discord on start.gg.`;
  return { content: [content, ...pingsOff(changes)].join('\n') };
}

confirmable('notify_all', {
  command: '/get-roles player:all',
  run: (target) => applyNotifyBulk(decodeNotifyChanges(target)),
  cancel: () => t('Bulk ping changes stay the way they were.'),
});

// player:all, TOs only. looking counts everyone, changing asks first
function notifyEveryone(interaction, changes) {
  const players = Object.values(state.players);
  const eligible = eligibleNotify();
  const skipped = players.length - eligible.length;
  if (!Object.keys(changes).length) {
    if (!players.length) return replyEphemeral(interaction, t('Nobody is tracked yet, `/player-track add` someone first.'));
    const on = (ping) => eligible.filter((player) => state[PINGS[ping].list].includes(player.discordId)).length;
    const summary = `${t`**Pings for ${count(eligible.length, 'tracked player')}**`}\n`
      + `${t`**Match calls:** on for ${on('calls')} · **Next opponents:** on for ${on('next')} · **Stream alerts:** on for ${on('streams')}`}\n`
      + `${t`**Reg reminders:** on for ${on('registration')} · **Registration DMs:** on for ${on('dm_registration')} · **Start DMs:** on for ${on('dm_start')}`}`
      + (skipped ? `\n${skipped === 1 ? t('-# 1 tracked player has no Discord on start.gg and stays out') : t`-# ${skipped} tracked players have no Discord on start.gg and stay out`}` : '');
    return replyEphemeral(interaction, summary);
  }
  if (!eligible.length) return replyEphemeral(interaction, t('No tracked players have Discord connected on start.gg, so there is nobody to ping.'));
  const base = t`Change /get-roles for ${count(eligible.length, 'tracked player')}? ${notifyChangesText(changes)}.`;
  const question = base + (skipped ? t` ${count(skipped, 'tracked player')} without Discord on start.gg will be skipped.` : '');
  return askFirst(interaction, 'notify_all', encodeNotifyChanges(changes), question, t('Change pings'));
}

// player:, TOs only. it goes by the discord on their start.gg, since they might not be a member to pick
async function notifyPlayer(interaction, changes) {
  const player = readTracked(interaction);
  if (!player) return replyNotTracked(interaction);
  const tag = escapeMarkdown(player.tag);
  const id = player.discordId;
  if (!Object.keys(changes).length) return replyEphemeral(interaction, notifyText(id ?? '', id && (linkedPlayer(id) ?? player), tag));
  if (!id) return replyEphemeral(interaction, t`${tag} has no Discord connected on start.gg, so there is nobody to ping.`);

  const lines = changePings(id, changes, linkedPlayer(id), false, findRegRole(interaction.guild)?.name ?? REG_ROLE);
  if (!Object.hasOwn(changes, 'registration')) return replyEphemeral(interaction, lines.join('\n'));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const member = await interaction.guild.members.fetch(id).catch(() => null);
  return replyWithRegRole(interaction, member, changes.registration, false, lines);
}

// yours, or a member's picked with user:, which only TOs can do
async function notifyMember(interaction, picked, changes) {
  const target = picked ?? interaction.user;
  const self = target.id === interaction.user.id;
  if (picked?.bot) return replyEphemeral(interaction, t('Bots don\'t need pings.'));
  const member = picked ? interaction.options.getMember('user') : interaction.member;
  if (picked && !member) return replyEphemeral(interaction, t('Pick someone in this server.'));
  if (!self && !isTO(interaction)) return notTO(interaction, t('see or change someone else\'s pings. Leave out `user` for yours'));

  const me = linkedPlayer(target.id);
  if (!Object.keys(changes).length) {
    const name = self ? null : escapeMarkdown(member.displayName ?? target.displayName ?? target.username);
    return replyEphemeral(interaction, notifyText(target.id, me, name));
  }
  const lines = changePings(target.id, changes, me, self, findRegRole(interaction.guild)?.name ?? REG_ROLE);
  if (!Object.hasOwn(changes, 'registration')) return replyEphemeral(interaction, lines.join('\n'));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  return replyWithRegRole(interaction, member, changes.registration, self, lines);
}

// /get-roles: your pings, or anyone's for a TO with user: or player:. user: takes a server member,
// player: a tracked player or all. only one of them
function notify(interaction) {
  const picked = interaction.options.getUser('user');
  const player = interaction.options.getString('player');
  if (picked && player !== null) return replyEphemeral(interaction, t('Pick either `user` or `player`, not both.'));

  const all = interaction.options.getString('all');
  const changes = {};
  for (const ping of Object.keys(PINGS)) {
    const value = interaction.options.getString(ping) ?? all;
    if (value) changes[ping] = value === 'on';
  }
  if (player === null) return notifyMember(interaction, picked, changes);
  if (player.toLowerCase() === 'all') {
    if (!isTO(interaction)) return notTO(interaction, t('see or change everyone\'s pings. Leave out `player` for yours'));
    return notifyEveryone(interaction, changes);
  }
  if (!isTO(interaction)) return notTO(interaction, t('see or change a tracked player\'s pings. Leave out `player` for yours'));
  return notifyPlayer(interaction, changes);
}

// checks that the bot can post in channel. returns an error string or an array of non-fatal permission notes
function checkChannel(interaction, channel, { threads = false } = {}) {
  if (!interaction.guildId && !interaction.guild?.id) return t('Run `/t-o auto-posts` in a server, not in DMs.');
  if (!channel.isTextBased?.()) return t('Pick a text channel.');
  // a channel discord didn't send in full has no permissionsFor, and goes unchecked
  const has = channel.permissionsFor?.(interaction.client.user);
  const missing = has ? Object.keys(POSTING_PERMISSIONS).filter((name) => !has.has(PermissionFlagsBits[name])).map((name) => POSTING_PERMISSIONS[name]) : [];
  if (missing.length) return t`I need ${permissionList(missing)} in <#${channel.id}> to post there. Add them to my role or the channel, then try again.`;
  const lines = [];
  if (has && !has.has(PermissionFlagsBits.AttachFiles)) lines.push(t('-# Without Attach Files there, posts that upload character art, rank badges or the Slippi logo fail.'));
  if (threads) {
    // a tracked tournament always posts in a thread, whatever /t-o auto-posts threads says
    const missingThreads = missingThreadPermissions(channel);
    if (missingThreads?.length) lines.push(t`-# Without ${permissionList(missingThreads)} there, set results, stream alerts, match calls and next opponents post in the channel instead of threads.`);
    else lines.push(...pinNote(channel, interaction.client?.user));
  }
  return lines;
}

// string is the private error, array is notes for the main posts channel
function channelChange(interaction, channel) {
  const checked = checkChannel(interaction, channel, { threads: true });
  return typeof checked === 'string' ? checked : [t`Automatic posts go in <#${channel.id}>.`, ...checked];
}

// pinning a thread's card needs Pin Messages, which discord split off from Manage Messages. threads work
// without it, so it's a note and never a reason to turn the change down
function pinNote(postChannel, me) {
  const has = postChannel.permissionsFor?.(me);
  return has && !has.has(PermissionFlagsBits.PinMessages) ? [t('-# Without Pin Messages there, thread cards don\'t get pinned.')] : [];
}

export { configureSettings, configureSchedule, configureChannels, commandGroups, timezoneChoices, socialsAdd, socialsRemove, notify };
// opt-out off: trackPosts goes back in the exports
