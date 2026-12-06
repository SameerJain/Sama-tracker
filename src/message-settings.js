import { state } from './store.js';
import { DEFAULT_RECAP_SCHEDULE } from './reports.js';

// every /t-o settings switch, in the order it lists them. tournament means /t-o tournament posts can change it for
// one tracked tournament, which then follows this switch until it does. discord events show in the server's event
// list, so a server asks for them, and bills is a buffalo thing
export const SWITCHES = {
  sets: { label: 'Set results', tournament: true },
  streams: { label: 'Stream alerts', tournament: true },
  calls: { label: 'Match call pings', tournament: true },
  next: { label: 'Next opponents', tournament: true },
  starting: { label: 'Tournament starting posts' },
  results: { label: 'Tournament placements' },
  top8: { label: 'Top 8s', tournament: true },
  registration: { label: 'Registration reminders', tournament: true },
  events: { label: 'Discord events for tracked tournaments', startsOff: true },
  slippi: { label: 'Slippi rank changes and season wrap-ups' },
  recap: { label: 'Weekly crew recap' },
  bills: { label: 'Bills final results', startsOff: true },
};
export const MESSAGE_TYPES = Object.fromEntries(Object.entries(SWITCHES).map(([type, { label }]) => [type, label]));
// the kinds a tracked tournament can override, in the order /t-o tournament posts lists them
export const TOURNAMENT_POSTS = Object.keys(SWITCHES).filter((type) => SWITCHES[type].tournament);
// where set results, stream alerts, match calls and next opponents go, named the way /t-o settings lists them
export const THREAD_MODES = { off: 'Off, post in the channel', tournament: 'One thread per tournament', event: 'One thread per event' };
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// dueAt is when it would have gone out. something that came due while it was off stays skipped
// after it's turned back on, even if no check ran in between to skip it then. a switch never saved is at its start
export function messageEnabled(type, dueAt) {
  const { messages } = state;
  if (SWITCHES[type]?.startsOff ? messages[type] !== true : messages[type] === false) return false;
  return dueAt == null || dueAt >= (messages.enabledAt?.[type] ?? 0);
}

// whether a post of this kind goes out, for a tracked tournament when one is given. its own override beats the
// server switch either way, and one turned on skips what came due before then, the way the server switch does
export function postsOn(type, tournament = null, dueAt) {
  const tracked = tournament?.tracked;
  const override = tracked?.posts?.[type];
  if (override === false) return false;
  if (override === true) return dueAt == null || dueAt >= (tracked.onAt?.[type] ?? 0);
  return messageEnabled(type, dueAt);
}

// how long a discord event runs when start.gg has no end time, per server. 5 hours is the
// middle of a weekly, and each server tunes its own with /t-o settings event_length
export const DEFAULT_EVENT_LENGTH_HOURS = 5;
export const MIN_EVENT_LENGTH_HOURS = 2;
export const MAX_EVENT_LENGTH_HOURS = 12;
// a major or regional with no end time still gets a full day, however short the server tuned
// its own events. 128 entrants is ~8 rounds and 5 brackets is a multi-track schedule, both
// past what one evening can hold
export const BIG_EVENT_HOURS = 12;
export const BIG_EVENT_ATTENDEES = 128;
export const BIG_EVENT_BRACKETS = 5;

// who a Tournament starting post lists at a tracked tournament, by /t-o settings starting_list. a small server
// can list everyone entered, a big one only its tracked players. members, the default, is the tracked players
// plus anyone entered whose start.gg discord is in the server. at a tournament nobody tracks, the bot only knows
// the tracked players who entered, so it lists them whatever this says
export const STARTING_LISTS = {
  everyone: 'Everyone entered',
  members: 'Server members who entered',
  tracked: 'Tracked players only',
};
// past this many people the post is skipped, so a big bracket isn't dumped in the channel. /t-o settings
// starting_max changes it. the post needs 3 people anyway, so that's the least it can be
export const DEFAULT_STARTING_MAX = 32;
export const MIN_STARTING_MAX = 3;
export const MAX_STARTING_MAX = 100;

export function messageSettings() {
  const defaults = Object.fromEntries(Object.entries(SWITCHES).map(([type, { startsOff }]) => [type, !startsOff]));
  const saved = state.messages.threads;
  // saved as true or false before there were three modes
  const threads = saved === true ? 'tournament' : Object.hasOwn(THREAD_MODES, saved) ? saved : 'off';
  const startingList = Object.hasOwn(STARTING_LISTS, state.messages.startingList) ? state.messages.startingList : 'members';
  const commandsOff = Array.isArray(state.messages.commandsOff) ? state.messages.commandsOff : [];
  return {
    ...defaults, ...DEFAULT_RECAP_SCHEDULE, eventLength: DEFAULT_EVENT_LENGTH_HOURS, startingMax: DEFAULT_STARTING_MAX,
    ...state.messages, threads, startingList, commandsOff,
  };
}

// whether a command group is on in this server. /features turns them off, by its key in COMMAND_GROUPS
export const commandsOn = (group) => !messageSettings().commandsOff.includes(group);

// the role /notify registration hands out and reg reminders ping, so one ping reaches everyone
// who opted in instead of naming each of them
export const REG_ROLE = 'Reg Reminders';

// green for a tracked win, red for a loss, gold when two tracked players meet and blue when
// nobody tracked played. off, every set result card stays blue. small crews turn it on to see
// each member at a glance, big servers leave it off
export const setResultColors = () => messageSettings().setColors === true;
