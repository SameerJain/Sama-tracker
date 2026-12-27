import { guildId, isMultiGuild, state } from './store.js';
import { t } from './i18n/index.js';
import { DEFAULT_RECAP_SCHEDULE, DEFAULT_UPCOMING_SCHEDULE, wrappedYear } from './stats/reports.js';
import { secondsNow } from './time.js';

// /t-o standings adds separate posts without changing the saved-list filters.
export const STANDINGS = {
  saved_results: { label: 'Saved list tournament standings', about: 'One post per tournament with saved players’ placements across all events', startsOff: true },
  weekly_results: { label: 'Weekly standings for tracked players', about: 'Rank all tracked players by weekly singles set wins', startsOff: true },
  saved_weekly: { label: 'Weekly standings for the saved list', about: 'Rank saved players by weekly singles set wins', startsOff: true },
};

export const SWITCHES = {
  sets: { label: 'Set results', about: 'Every finished set at a tracked tournament, and tracked players\' sets anywhere' },
  streams: { label: 'Stream alerts', about: 'A set going on stream, pinging its players who turned on stream pings' },
  calls: { label: 'Match calls', about: 'A set called to a station, pinging its players who turned on call pings' },
  next: { label: 'Next opponents', about: 'Who each player faces next, once both are known' },
  starting: { label: 'Tournament starting', about: 'An hour before a tournament starts, who\'s playing in it' },
  placements: { label: 'Tracked player placements', about: 'How tracked players placed at the end of a tournament' },
  top8: { label: 'Top 8s', about: 'Each event\'s full top 8 at a tracked tournament' },
  registration: { label: 'Registration reminders', about: 'Reminders before registration closes, plus the 1-hour DMs' },
  events: { label: 'Discord events', about: 'A Discord event in the server for each tracked tournament', startsOff: true },
  slippi: { label: 'Slippi ranks', about: 'Slippi rank changes and the season wrap-up' },
  recap: { label: 'Weekly recap', about: 'Weekly singles records and placements for tracked players' },
  upcoming: { label: 'Upcoming this week', about: 'Tournaments tracked players entered for the coming week' },
  bills: { label: 'Bills finals', about: 'The Bills final score after each game', startsOff: true },
  sabres: { label: 'Sabres finals', about: 'The Sabres final score after each game', startsOff: true },
  updates: { label: 'Bot updates', about: 'A post when a new version of the bot goes live' },
  archive_updates: { label: 'Archive refresh updates', about: 'A bot update when only the Buffalo tournament data refreshed', startsOff: true },
  ...STANDINGS,
};
export const MESSAGE_TYPES = Object.fromEntries(Object.entries(SWITCHES).map(([type, { label }]) => [type, label]));
// what tracking a player or a tournament posts, when it's on
export const PLAYER_POSTS = ['placements', 'sets', 'streams'];
export const TOURNAMENT_POSTS = ['sets', 'streams', 'calls', 'next', 'starting', 'placements', 'top8', 'registration'];
// what each one posts, in a line, so the switches read as different things
export const SWITCH_ABOUT = Object.fromEntries(Object.entries(SWITCHES).map(([type, { about }]) => [type, about]));
// where set results, stream alerts, match calls and next opponents go, named the way /t-o auto-posts lists them
export const THREAD_MODES = { off: 'Off, post in the channel', tournament: 'One thread per tournament', event: 'One thread per event' };
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// whether a post's switch is on, for what discord and /help offer. a switch never saved is at its start
export function switchedOn(type) {
  const { messages } = state;
  return SWITCHES[type]?.startsOff ? messages[type] === true : messages[type] !== false;
}

// what the bot's owner switched off from the website: the whole bot in one server, or one command group or automatic post in
// every server, for when something breaks. a server's own switches stay how they were
export const serverOff = (id) => Object.hasOwn(state.serversOff, id);
export const offEverywhere = (kind, name) => Boolean(state.offEverywhere[kind]?.includes(name));

// /t-o pause stops one server without touching its switches: { what: 'all' or 'posts', until }, until being unix seconds,
// or null for until someone resumes it. trialEnds, from the Trial preset, pauses everything once it passes. off is the bot's
// owner switching it off there, which resuming doesn't undo
export function activePause(now = Date.now() / 1000) {
  if (serverOff(guildId())) return { what: 'all', until: null, off: true };
  const { pause, trialEnds } = state.messages;
  if (trialEnds && trialEnds <= now) return { what: 'all', until: null, trial: true };
  return pause && (pause.until === null || pause.until > now) ? pause : null;
}
export const PAUSES = { all: 'Everything', posts: 'Automatic posts only', resume: 'Resume' };
export const PAUSE_LENGTHS = { '1h': { label: '1 hour', hours: 1 }, '24h': { label: '24 hours', hours: 24 } };
export const commandsPaused = () => activePause()?.what === 'all';

// whether a post can go out now. dueAt is when it would have gone out. something that came due while it was off or
// paused stays skipped once it's back, even if no check ran in between to skip it then
export function messageEnabled(type, dueAt) {
  const { messages } = state;
  if (!switchedOn(type) || offEverywhere('posts', type) || activePause()) return false;
  return dueAt == null || dueAt >= Math.max(messages.enabledAt?.[type] ?? 0, messages.pause?.until ?? 0);
}

// how often fun posts can go out, so a full channel can't be flooded with them. the website changes them per server.
// 0 turns one off
export const FUN_LIMITS = {
  user: { label: 'Seconds between one person\'s fun posts', start: 30, max: 3600 },
  server: { label: 'Seconds between any two fun posts', start: 5, max: 600 },
  minute: { label: 'Fun posts a minute', start: 10, max: 60 },
};
export const DEFAULT_FUN_LIMITS = Object.fromEntries(Object.entries(FUN_LIMITS).map(([key, { start }]) => [key, start]));

// how long a discord event runs when start.gg has no end time, per server. 5 hours is the
// middle of a weekly, and each server tunes its own with /t-o auto-posts event_length
const DEFAULT_EVENT_LENGTH_HOURS = 5;
export const MIN_EVENT_LENGTH_HOURS = 2;
export const MAX_EVENT_LENGTH_HOURS = 12;
// a major or regional with no end time still gets a full day, however short the server tuned
// its own events. 128 entrants is ~8 rounds and 5 brackets is a multi-track schedule, both
// past what one evening can hold
export const BIG_EVENT_HOURS = 12;
export const BIG_EVENT_ATTENDEES = 128;
export const BIG_EVENT_BRACKETS = 5;

// who a Tournament starting post lists at a tracked tournament, by /t-o auto-posts starting_list. a small server
// can list everyone entered, a big one only its tracked players. members, the default, is the tracked players
// plus anyone entered whose start.gg discord is in the server. at a tournament nobody tracks, the bot only knows
// the tracked players who entered, so it lists them whatever this says
export const STARTING_LISTS = {
  everyone: 'Everyone entered',
  members: 'Server members who entered',
  tracked: 'Tracked players only',
};
// past this many people the post is skipped, so a big bracket isn't dumped in the channel. /t-o auto-posts
// starting_max changes it. the post needs 3 people anyway, so that's the least it can be
const DEFAULT_STARTING_MAX = 32;
export const MIN_STARTING_MAX = 3;
export const MAX_STARTING_MAX = 100;

// who sees stat lookup replies, set by /t-o feature-select stat_replies. /scout and /run stay private in every mode
export const STAT_REPLY_MODES = {
  both: 'Public, unless they ask for private',
  private: 'Always private',
  public: 'Always public',
};

// how many channel registration reminders go out, and when: hours before registration closes. the shorter
// presets are suffixes of the usual four, so a saved reminder index still points at the same last calls
export const REG_REMINDER_PRESETS = {
  usual: [7 * 24, 3 * 24, 24, 6],
  'last-day': [24, 6],
  'last-call': [6],
};
export const REG_REMINDER_LABELS = {
  usual: 'Usual (7 days, 3 days, 1 day, 6 hours)',
  'last-day': 'Last day (1 day, 6 hours)',
  'last-call': 'Last call only (6 hours)',
};

// optional separate channels set by /t-o channels. any area left unset falls back to the main posts channel
export const CHANNEL_AREAS = {
  tournaments: { label: 'Tournament feed', about: 'Sets, streams, calls, next opponents, tournament starts, placements, saved standings, top 8s and threads' },
  updates: { label: 'Bot updates', about: 'New bot versions and back-online posts' },
  posts: { label: 'Other automatic posts', about: 'Registration reminders, Slippi, weekly recap and standings, Upcoming this week, Bills and Sabres finals' },
  stats: { label: 'Stat lookups', about: 'Stat lookup commands and their buttons only work here' },
};

const DEFAULT_SWITCHES = Object.fromEntries(Object.entries(SWITCHES).map(([type, { startsOff }]) => [type, !startsOff]));

// the owner's recovery key for the website, for when discord can't log anyone in
export const masterKey = () => process.env.MASTER_KEY ?? '';
// whether anyone can get into the website: with discord, or the owner with the key
export const hasWebsite = () => Boolean(process.env.DISCORD_CLIENT_SECRET || masterKey());

// the commands that cost a claude answer. in a bot that's in many servers, its owner says which ones get them
export const AI_GROUPS = ['fun', 'samai', 'ask'];
export const aiAllowed = () => !isMultiGuild() || Boolean(state.perks?.ai);

// how much one server can have tracked at once, since every server's checks share start.gg's 80 requests a minute. the
// bot's owner can lift it for one. tournaments that are over don't count. entrants is the most in one event, since a live
// one gets read whole every 30 seconds. slippi is the watchlist, which shares one request a second. events is discord events
// still to come, each kept up with start.gg. socials is links in /socials, which only take up space
export const TRACK_LIMITS = { players: 100, tournaments: 10, entrants: 256, slippi: 100, events: 20, socials: 50 };
const isLimited = () => isMultiGuild() && !state.perks?.unlimited;
export const isTooBig = (entrants) => isLimited() && (entrants ?? 0) > TRACK_LIMITS.entrants;
export const hasTooBigEvent = ({ events }) => (events ?? []).some(({ numEntrants }) => isTooBig(numEntrants));
const COUNTS = {
  players: () => Object.keys(state.players).length,
  tournaments: () => Object.values(state.tournaments).filter((tournament) => tournament.tracked && !tournament.resultsPosted).length,
  slippi: () => Object.keys(state.slippi).length,
  events: () => Object.values(state.discordEvents).filter(({ gone, startAt }) => !gone && startAt > secondsNow()).length,
  socials: () => state.socials.length,
};
export const trackedCount = (kind) => COUNTS[kind]();
// how many more this server can track. before is how many there were when something got removed, so an Undo in a server
// that was already past the limit still puts everything back
export function trackingRoom(kind, before = 0) {
  if (!isLimited()) return Infinity;
  return Math.max(0, Math.max(TRACK_LIMITS[kind], before) - trackedCount(kind));
}

// without the website, the setup commands are the only way to change anything, so they're always on
function disabledCommands() {
  const { commandsOff } = state.messages;
  return Array.isArray(commandsOff) ? commandsOff.filter((group) => group !== 'setup' || hasWebsite()) : [];
}

export function messageSettings() {
  const saved = state.messages.threads;
  // saved as true or false before there were three modes
  const threads = saved === true ? 'tournament' : Object.hasOwn(THREAD_MODES, saved) ? saved : 'off';
  const startingList = Object.hasOwn(STARTING_LISTS, state.messages.startingList) ? state.messages.startingList : 'members';
  const statReplies = Object.hasOwn(STAT_REPLY_MODES, state.messages.statReplies) ? state.messages.statReplies : 'both';
  const regReminders = Object.hasOwn(REG_REMINDER_PRESETS, state.messages.regReminders) ? state.messages.regReminders : 'usual';
  const autoTrackNames = Array.isArray(state.messages.autoTrackNames) ? state.messages.autoTrackNames.filter((name) => typeof name === 'string' && name) : [];
  return {
    ...DEFAULT_SWITCHES, ...DEFAULT_RECAP_SCHEDULE, ...DEFAULT_UPCOMING_SCHEDULE, eventLength: DEFAULT_EVENT_LENGTH_HOURS, startingMax: DEFAULT_STARTING_MAX, autoTrackPlayers: 0,
    ...state.messages, threads, startingList, statReplies, regReminders, commandsOff: disabledCommands(), autoTrackNames,
    // website-only controls leave Discord's picker, but only while there's a website to change them on
    webOnly: state.messages.webOnly === true && hasWebsite(),
    funLimits: { ...DEFAULT_FUN_LIMITS, ...state.messages.funLimits },
  };
}

// /t-o auto-posts auto_track and auto_track_players: tournaments tracked players enter get tracked on their own when the name has
// one of these words, or this many tracked players register. 0 players is off. the limits keep the setting short
export const MAX_AUTO_TRACK_NAMES = 10;
export const MAX_AUTO_TRACK_NAME_LENGTH = 40;
export const MAX_AUTO_TRACK_PLAYERS = 20;

// why /wrapped can't be used or turned on right now, or null while it's open. a server that left it on gets it back in december
export const wrappedClosed = () => (wrappedYear(messageSettings().timezone) ? null : t('Wrapped is only open from December 16 through January 31.'));

// whether a command group is on in this server. /t-o feature-select turns them off, by its key in COMMAND_GROUPS
// The two one-hour DMs and the role ping all go through registration reminders.
export const NOTIFICATION_POSTS = {
  calls: 'calls', next: 'next', streams: 'streams', registration: 'registration',
  dm_registration: 'registration', dm_start: 'registration',
};
export const activeNotifications = () => Object.keys(NOTIFICATION_POSTS).filter((key) => switchedOn(NOTIFICATION_POSTS[key]));
export const commandsOn = (group) => !disabledCommands().includes(group)
  // the website is the only place to read it
  && (group !== 'feedback' || hasWebsite())
  && (!AI_GROUPS.includes(group) || aiAllowed())
  && (group !== 'wrapped' || !wrappedClosed())
  && (group !== 'pings' || activeNotifications().length > 0);
// whether TOs have the setup commands in discord: website-only controls take them, and so does their own switch
export const setupInDiscord = () => commandsOn('setup') && !messageSettings().webOnly;
// adds how a TO changes something, unless the command for it isn't there
export const withSetup = (line, how) => (setupInDiscord() ? `${line} ${how}` : line);

// the role /notification-settings registration hands out and reg reminders ping, so one ping reaches everyone
// who opted in instead of naming each of them
export const REG_ROLE = 'Reg Reminders';

// green for a tracked win, red for a loss, gold when two tracked players meet and blue when
// nobody tracked played. off, every set result card stays blue. small crews turn it on to see
// each member at a glance, big servers leave it off
export const setResultColors = () => state.messages.setColors === true;

// what /t-o saved-list can narrow to the players on it, in the order it lists them. colors is set_colors' green and red,
// which then only go by how someone on the list did
export const LIST_POSTS = { streams: 'Stream alerts', sets: 'Set results', placements: 'Tracked player placements', recap: 'Weekly recap', upcoming: 'Upcoming this week', colors: 'Set result colors' };

// the saved list: a TO-picked part of the tracked players, for a big server where everyone tracked is too many
export function savedList() {
  const list = state.savedList ?? {};
  return { name: list.name || null, userIds: list.userIds ?? [], posts: list.posts ?? [] };
}

// whether this kind of post only covers the players on the list
export const listOnly = (kind) => savedList().posts.includes(kind);

// Ignore saved IDs once the player stops being tracked.
export function savedPlayers() {
  const ids = new Set(savedList().userIds.map(String));
  return Object.fromEntries(Object.entries(state.players).filter(([userId]) => ids.has(userId)));
}

export const playersFor = (kind) => listOnly(kind) ? savedPlayers() : state.players;

// whether a set counts for a kind of post: always, or with someone from the list in it when it's set to that
export function setCounts(kind, set) {
  if (!listOnly(kind)) return true;
  const playerIds = new Set(Object.values(playersFor(kind)).map((player) => player.playerId));
  return set.sides.some((side) => side.playerIds.some((id) => playerIds.has(id)));
}

// what set result cards take for their colors
export const resultColors = () => ({ setColors: setResultColors(), colorPlayers: playersFor('colors') });
