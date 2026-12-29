import { cantMakeEvents } from '../discord-events.js';
import { switchFunLanguage } from '../fun/index.js';
import { LANGUAGES, listOf, permissionList, t } from '../i18n/index.js';
import {
  MAX_AUTO_TRACK_NAME_LENGTH, MAX_AUTO_TRACK_NAMES, MAX_AUTO_TRACK_PLAYERS, MAX_EVENT_LENGTH_HOURS, MAX_STARTING_MAX, MESSAGE_TYPES,
  MIN_EVENT_LENGTH_HOURS, MIN_STARTING_MAX, STARTING_LISTS, aiAllowed, messageSettings,
} from '../message-settings.js';
import { isMultiGuild, postsChannelId, state, save } from '../store.js';
import { autoTrack, checkSportsNow, currentChannel, missingThreadPermissions, moveReminders } from '../tracker/index.js';
import { setChannel } from '../tracker/shared.js';
import { secondsNow } from '../time.js';
import { channelChange, pinNote } from './channels.js';
import { askFirst, confirmable, scopedKey } from './confirm.js';
import { changesPicker, syncPicker } from './picker.js';
import { replyEphemeral, replyInParts } from './replies.js';
import { settingsLines } from './settings-text.js';
import { isTO, notTO } from './to.js';
import { escapeMarkdown } from '../format.js';

// turning off this many kinds of post in one go asks first. one at a time is the usual change, and a misclick that
// switches off half of what the server posts goes unnoticed until a tournament night goes quiet
const ASK_WHEN_TURNING_OFF = 2;

// how long the question's buttons work
const ASK_SECONDS = 5 * 60;

const between = (min, max) => (value) => Number.isInteger(value) && value >= min && value <= max;

// MNSB, Monday Night. none or off clears them
function parseNames(typed) {
  if (/^\s*(none|off)\s*$/i.test(typed)) return [];
  return [...new Set(typed.split(',').map((name) => name.trim()).filter(Boolean))];
}

// the options that aren't an on and off switch for a post, with what's allowed and what to say when it isn't
const OPTIONS = [
  { option: 'set_colors', get: 'getBoolean', key: 'setColors' },
  { option: 'threads', get: 'getString', key: 'threads' },
  {
    option: 'event_length', get: 'getInteger', key: 'eventLength',
    allowed: between(MIN_EVENT_LENGTH_HOURS, MAX_EVENT_LENGTH_HOURS),
    problem: () => t`Event length is ${MIN_EVENT_LENGTH_HOURS} to ${MAX_EVENT_LENGTH_HOURS} hours, like 5.`,
  },
  {
    option: 'starting_list', get: 'getString', key: 'startingList',
    allowed: (list) => Object.hasOwn(STARTING_LISTS, list),
    problem: () => t('Pick everyone entered, server members who entered or tracked players only.'),
  },
  {
    option: 'starting_max', get: 'getInteger', key: 'startingMax',
    allowed: between(MIN_STARTING_MAX, MAX_STARTING_MAX),
    problem: () => t`Tournament starting posts can list ${MIN_STARTING_MAX} to ${MAX_STARTING_MAX} people, like 32.`,
  },
  {
    option: 'auto_track', get: 'getString', key: 'autoTrackNames', parse: parseNames,
    allowed: (names) => names.length <= MAX_AUTO_TRACK_NAMES && names.every((name) => name.length <= MAX_AUTO_TRACK_NAME_LENGTH),
    problem: () => t`Auto-track takes up to ${MAX_AUTO_TRACK_NAMES} names of up to ${MAX_AUTO_TRACK_NAME_LENGTH} characters, comma-separated, like Smash Weekly, Monday Night.`,
  },
  {
    option: 'auto_track_players', get: 'getInteger', key: 'autoTrackPlayers',
    allowed: between(0, MAX_AUTO_TRACK_PLAYERS),
    problem: () => t`Auto-track by players is 0 to ${MAX_AUTO_TRACK_PLAYERS} tracked players, and 0 turns it off.`,
  },
  {
    option: 'language', get: 'getString', key: 'language',
    allowed: (language) => Object.hasOwn(LANGUAGES, language),
    problem: () => t('Pick English or Español.'),
  },
];

// the settings the options ask for, or the problem with the first one that can't be taken
function readChanges(options) {
  const changes = {};
  for (const type of Object.keys(MESSAGE_TYPES)) {
    const on = options.getBoolean(type);
    if (on !== null) changes[type] = on;
  }
  for (const { option, get, key, parse = (value) => value, allowed, problem } of OPTIONS) {
    const picked = options[get](option);
    if (picked === null) continue;
    changes[key] = parse(picked);
    if (allowed && !allowed(changes[key])) return { problem: problem() };
  }
  return { changes };
}

// checked when threads are turned on, so it doesn't wait for the next tournament to find out. in the posts channel,
// not wherever this ran. a multi-server build with no posts channel yet posts nothing, and picking one checks threads
// then. a string is the problem, and an array is notes to add to the answer
function checkThreads(interaction, channel) {
  const channelId = channel?.id ?? postsChannelId();
  const postChannel = channel ?? (channelId && (interaction.client.channels.cache.get(channelId) ?? currentChannel()));
  if (!postChannel) return [];
  const missing = missingThreadPermissions(postChannel);
  if (!missing) return t`Threads can't be started in <#${channelId}>, so posts stay in the channel.`;
  if (missing.length) return t`I need ${permissionList(missing)} in <#${channelId}> to start threads. Add them to my role or the channel, then try again.`;
  return channel ? [] : pinNote(postChannel, interaction.client?.user);
}

// /t-o auto-posts and /t-o standings both save server-wide switches.
async function configureSettings(interaction) {
  const standings = interaction.options.getSubcommand() === 'standings';
  const fail = (content) => replyEphemeral(interaction, content);
  const { changes, problem } = readChanges(interaction.options);
  if (problem) return fail(problem);
  const channel = interaction.options.getChannel?.('channel');
  if (!Object.keys(changes).length && !channel) return replyInParts(interaction, settingsLines(standings), { ephemeral: true });
  if (!isTO(interaction)) return notTO(interaction, t('change server settings'));

  const previous = messageSettings();
  // checked when it's turned on, the way threads are, so a missing permission doesn't fail quietly later
  const cantEvents = changes.events && !previous.events && cantMakeEvents(interaction.guild);
  if (cantEvents) return fail(cantEvents);
  const threadNotes = changes.threads && changes.threads !== 'off' ? checkThreads(interaction, channel) : [];
  if (typeof threadNotes === 'string') return fail(threadNotes);
  const channelNotes = channel ? channelChange(interaction, channel) : [];
  if (typeof channelNotes === 'string') return fail(channelNotes);

  const asked = { changes, channel, notes: [...channelNotes, ...threadNotes] };
  const turningOff = Object.keys(MESSAGE_TYPES).filter((type) => changes[type] === false && previous[type]);
  if (turningOff.length >= ASK_WHEN_TURNING_OFF) return askToTurnOff(interaction, asked, turningOff, standings);
  const tracked = applySettings(asked);
  await replyInParts(interaction, [...settingsLines(standings), ...tracked, ...asked.notes], { ephemeral: true });
  if (changesPicker(changes)) await syncPicker(interaction);
}

// asked-about changes waiting on a button press, by server, the command's interaction id and who ran it, since the
// website can send a button with any id in it
const pending = new Map();

const postNames = (types) => listOf(types.map((type) => `**${t(MESSAGE_TYPES[type])}**`));

function askToTurnOff(interaction, asked, turningOff, standings) {
  const target = String(interaction.id ?? Date.now());
  const key = scopedKey(interaction, target, interaction.user.id);
  pending.set(key, asked);
  setTimeout(() => pending.delete(key), ASK_SECONDS * 1000).unref?.();
  const question = t`Turn off ${postNames(turningOff)}? They stay off until a TO turns them back on, and what comes due meanwhile is skipped.`;
  return askFirst(interaction, standings ? 'standings' : 'settings', target, question, t('Turn them off'), { ephemeral: true });
}

// the full list would run past what one message holds, so the answer is what changed and where to see the rest
function turnOff(asked, press, command) {
  const off = Object.keys(MESSAGE_TYPES).filter((type) => asked.changes[type] === false);
  // saved first, since a language change goes for this answer too
  const tracking = applySettings(asked);
  const lines = [t`Turned off ${postNames(off)}.`, ...tracking, ...asked.notes, t`-# Run \`${command}\` without options to see the switches.`];
  return { content: lines.join('\n'), afterUpdate: changesPicker(asked.changes) ? () => syncPicker(press) : null };
}

for (const [kind, command] of [['settings', '/t-o auto-posts'], ['standings', '/t-o standings']]) {
  confirmable(kind, {
    command,
    authorize: (press) => isTO(press),
    run: (target, press) => {
      const key = scopedKey(press, target, press.user.id);
      const asked = pending.get(key);
      pending.delete(key);
      return asked ? turnOff(asked, press, command) : { content: t`That button doesn't work anymore. Run \`${command}\` again.` };
    },
    cancel: (target, press) => {
      pending.delete(scopedKey(press, target, press.user.id));
      return t('Nothing changed.');
    },
  });
}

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
  // a new schedule starts with the next recap, and with the next Upcoming this week
  const moved = (...keys) => keys.some((key) => Object.hasOwn(saved, key) && saved[key] !== previous[key]);
  if (moved('recapDay', 'recapTime', 'timezone')) saved.recapChangedAt = now;
  if (moved('upcomingDay', 'upcomingTime', 'timezone')) saved.upcomingChangedAt = now;
  state.messages = { ...state.messages, ...saved };
  delete state.messages.commandChannels;
  if (moved('regReminders')) moveReminders(previous.regReminders, messageSettings().regReminders);
  // new auto-track rules reach the tournaments the crew is already in right away, not at their next check
  const newRules = Object.hasOwn(saved, 'autoTrackNames') || Object.hasOwn(saved, 'autoTrackPlayers');
  const autoTracked = newRules ? Object.values(state.tournaments).filter((tournament) => autoTrack(tournament, now)) : [];
  if (channel) {
    state.channelId = channel.id;
    if (!isMultiGuild()) setChannel(channel);
  }
  save();
  if (saved.language && aiAllowed()) switchFunLanguage(saved.language);
  if (reenabled.includes('bills') || reenabled.includes('sabres')) checkSportsNow();
  return autoTracked.length ? [t`Tracking now: ${listOf(autoTracked.map((tournament) => escapeMarkdown(tournament.name)))}.`] : [];
}

export { applySettings, configureSettings };
