import { state } from './store.js';
import { DEFAULT_RECAP_SCHEDULE, DEFAULT_UPCOMING_SCHEDULE } from './reports.js';

// /t-o standings adds separate posts without changing the saved-list filters.
export const STANDINGS = {
  saved_results: { label: 'Saved list tournament standings', about: 'One post per tournament with saved players’ placements across all events', startsOff: true },
  weekly_results: { label: 'Weekly standings for tracked players', about: 'Rank all tracked players by weekly singles set wins', startsOff: true },
  saved_weekly: { label: 'Weekly standings for the saved list', about: 'Rank saved players by weekly singles set wins', startsOff: true },
};

// opt-out off: every tournament follows these switches for now. To restore /t-o tournament posts, put
// tournament: true back on the six switches below and restore the subcommand in definitions.js and commands/tournaments.js.
export const SWITCHES = {
  sets: { label: 'Set results', about: 'Every finished set at a tracked tournament, and tracked players\' sets anywhere' /* opt-out off: , tournament: true */ },
  streams: { label: 'Stream alerts', about: 'A set going on stream, pinging its players who turned on /notification-settings streams' /* opt-out off: , tournament: true */ },
  calls: { label: 'Match calls', about: 'A set called to a station, pinging its players who turned on /notification-settings calls' /* opt-out off: , tournament: true */ },
  next: { label: 'Next opponents', about: 'Who each player faces next, once both are known' /* opt-out off: , tournament: true */ },
  starting: { label: 'Tournament starting', about: 'An hour before a tournament starts, who\'s playing in it' },
  placements: { label: 'Tracked player placements', about: 'How tracked players placed at the end of a tournament' },
  top8: { label: 'Top 8s', about: 'Each event\'s full top 8 at a tracked tournament' /* opt-out off: , tournament: true */ },
  registration: { label: 'Registration reminders', about: 'Reminders before registration closes, plus the 1-hour DMs' /* opt-out off: , tournament: true */ },
  events: { label: 'Discord events', about: 'A Discord event in the server for each tracked tournament', startsOff: true },
  slippi: { label: 'Slippi ranks', about: 'Slippi rank changes and the season wrap-up' },
  recap: { label: 'Weekly recap', about: 'Weekly singles records and placements for tracked players' },
  upcoming: { label: 'Upcoming this week', about: 'Tournaments tracked players entered for the coming week' },
  bills: { label: 'Bills finals', about: 'The Bills final score after each game', startsOff: true },
  sabres: { label: 'Sabres finals', about: 'The Sabres final score after each game', startsOff: true },
  updates: { label: 'Bot updates', about: 'A post when a new version of the bot goes live' },
  ...STANDINGS,
};
export const MESSAGE_TYPES = Object.fromEntries(Object.entries(SWITCHES).map(([type, { label }]) => [type, label]));
// what each one posts, in a line, so the switches read as different things
export const SWITCH_ABOUT = Object.fromEntries(Object.entries(SWITCHES).map(([type, { about }]) => [type, about]));
// where set results, stream alerts, match calls and next opponents go, named the way /t-o auto-posts lists them
export const THREAD_MODES = { off: 'Off, post in the channel', tournament: 'One thread per tournament', event: 'One thread per event' };
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// dueAt is when it would have gone out. something that came due while it was off stays skipped
// after it's turned back on, even if no check ran in between to skip it then. a switch never saved is at its start
export function messageEnabled(type, dueAt) {
  const { messages } = state;
  if (SWITCHES[type]?.startsOff ? messages[type] !== true : messages[type] === false) return false;
  return dueAt == null || dueAt >= (messages.enabledAt?.[type] ?? 0);
}

// whether a post of this kind goes out for a tournament. every tournament follows the server switches now
// (per-tournament overrides were retired), so a saved tracked.posts/onAt is left unread; the tournament
// argument stays for callers that still have one at hand
export function postsOn(type, tournament = null, dueAt) {
  return messageEnabled(type, dueAt);
}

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
  both: 'Both (public, or private:True)',
  private: 'Private (only whoever ran it)',
  public: 'Public (everyone sees them)',
};

// optional separate channels set by /t-o channels. any area left unset falls back to the main posts channel
export const CHANNEL_AREAS = {
  tournaments: { label: 'Tournament feed', about: 'Sets, streams, calls, next opponents, tournament starts, placements, saved standings, top 8s and threads' },
  updates: { label: 'Bot updates', about: 'New bot versions and back-online posts' },
  posts: { label: 'Other automatic posts', about: 'Registration reminders, Slippi, weekly recap and standings, Upcoming this week, Bills and Sabres finals' },
  stats: { label: 'Stat lookups', about: 'Stat lookup commands and their buttons only work here' },
};

export function messageSettings() {
  const defaults = Object.fromEntries(Object.entries(SWITCHES).map(([type, { startsOff }]) => [type, !startsOff]));
  const saved = state.messages.threads;
  // saved as true or false before there were three modes
  const threads = saved === true ? 'tournament' : Object.hasOwn(THREAD_MODES, saved) ? saved : 'off';
  const startingList = Object.hasOwn(STARTING_LISTS, state.messages.startingList) ? state.messages.startingList : 'members';
  const statReplies = Object.hasOwn(STAT_REPLY_MODES, state.messages.statReplies) ? state.messages.statReplies : 'both';
  const commandsOff = Array.isArray(state.messages.commandsOff) ? state.messages.commandsOff : [];
  const autoTrackNames = Array.isArray(state.messages.autoTrackNames) ? state.messages.autoTrackNames.filter((name) => typeof name === 'string' && name) : [];
  return {
    ...defaults, ...DEFAULT_RECAP_SCHEDULE, ...DEFAULT_UPCOMING_SCHEDULE, eventLength: DEFAULT_EVENT_LENGTH_HOURS, startingMax: DEFAULT_STARTING_MAX, autoTrackPlayers: 0,
    ...state.messages, threads, startingList, statReplies, commandsOff, autoTrackNames,
  };
}

// /t-o auto-posts auto_track and auto_track_players: tournaments tracked players enter get tracked on their own when the name has
// one of these words, or this many tracked players register. 0 players is off. the limits keep the setting short
export const MAX_AUTO_TRACK_NAMES = 10;
export const MAX_AUTO_TRACK_NAME_LENGTH = 40;
export const MAX_AUTO_TRACK_PLAYERS = 20;

// whether a command group is on in this server. /t-o feature-select turns them off, by its key in COMMAND_GROUPS
// The two one-hour DMs and the role ping all go through registration reminders.
export const NOTIFICATION_POSTS = {
  calls: 'calls', next: 'next', streams: 'streams', registration: 'registration',
  dm_registration: 'registration', dm_start: 'registration',
};
export const activeNotifications = () => Object.keys(NOTIFICATION_POSTS).filter((key) => messageEnabled(NOTIFICATION_POSTS[key]));
export const commandsOn = (group) => !messageSettings().commandsOff.includes(group)
  && (group !== 'pings' || activeNotifications().length > 0);

// the role /notification-settings registration hands out and reg reminders ping, so one ping reaches everyone
// who opted in instead of naming each of them
export const REG_ROLE = 'Reg Reminders';

// green for a tracked win, red for a loss, gold when two tracked players meet and blue when
// nobody tracked played. off, every set result card stays blue. small crews turn it on to see
// each member at a glance, big servers leave it off
export const setResultColors = () => messageSettings().setColors === true;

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
