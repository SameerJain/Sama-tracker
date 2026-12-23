import { channelTag, personName, roleTag } from './page.js';
import { dateTime } from './parts.js';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const plain = (value) => (Array.isArray(value) ? value.join(', ') || 'None' : String(value));
const weekday = (day) => DAYS[day];
const onOff = (on) => (on ? 'On' : 'Off');

function pauseText(pause) {
  if (!pause) return 'Off';
  const what = pause.what === 'all' ? 'Everything' : 'Automatic posts';
  return pause.until ? `${what} until ${dateTime(pause.until)}` : what;
}

// each setting's name, and how its value reads. a post's switch isn't here, since snap.switches names those
export const settingNames = (snap) => ({
  statReplies: ['Who sees stat answers', (value) => snap.statReplyModes[value]],
  startingList: ['Tournament starting list', (value) => snap.startingLists[value]],
  startingMax: ['Most people a Tournament starting post lists', plain],
  privateHelp: ['Who sees /help', (value) => (value ? 'Only whoever asked' : 'Everyone')],
  // on until someone turns it off, so nothing saved means on
  backOnline: ['Back online posts', (value) => onOff(value !== false)],
  webOnly: ['Website-only controls', (value) => onOff(value !== false)],
  sportsMainOnly: ['Bills and Sabres fan commands', (value) => (value ? 'Main bot channel' : 'Any channel')],
  mentionsAnywhere: ['Smash helper mentions', (value) => (value ? 'Any channel' : 'Main bot channel')],
  funLimits: ['Fun posts', ({ user, server, minute }) => `${user} seconds a person, ${server} seconds apart, ${minute} a minute`],
  threads: ['Threads', (value) => snap.threadModes[value]],
  setColors: ['Set result colors', onOff],
  eventLength: ['Discord event length in hours', plain],
  recapDay: ['Recap day', weekday],
  recapTime: ['Recap time', plain],
  upcomingDay: ['Upcoming this week day', weekday],
  upcomingTime: ['Upcoming this week time', plain],
  timezone: ['Timezone', plain],
  language: ['Language', (value) => (value === 'es' ? 'Spanish' : 'English')],
  regReminders: ['Registration reminders', (value) => snap.regReminderLabels[value]],
  autoTrackNames: ['Auto-track names', plain],
  autoTrackPlayers: ['Auto-track when this many tracked players register', plain],
  pause: ['Pause', pauseText],
  trialEnds: ['Trial ends', (at) => (at ? dateTime(at) : 'Not set')],
});

function listChange({ snap }, { key, to }) {
  if (key === 'name') return `Saved list name: ${to ?? 'Saved list'}`;
  if (snap.listPosts[key]) return `${snap.listPosts[key]}: ${to ? 'Only the saved list' : 'Everyone tracked'}`;
  const player = snap.players[key]?.tag ?? key;
  return to === null ? `Removed ${player} from the saved list` : `Added ${player} to the saved list`;
}

function trackingChange(page, { from, to }) {
  if (to === null) return `Stopped tracking ${from}`;
  return from === null ? `Started tracking ${to}` : `Renamed ${to}`;
}

// a change by the part of the server it's in
const AREAS = {
  settings({ snap }, { key, to }) {
    const [name, reads] = settingNames(snap)[key] ?? [snap.switches[key] ?? key, onOff];
    return `${name}: ${reads(to)}`;
  },
  commandsOff: ({ snap }, { key, to }) => `${snap.groups[key]?.label ?? key}: ${onOff(!to)}`,
  channels(page, { key, to }) {
    const area = key === 'main' ? 'Main bot channel' : (page.snap.channelAreas[key]?.label ?? key);
    return `${area}: ${to ? channelTag(page, to) : 'Main bot channel'}`;
  },
  matchmakingChannels: (page, { key, to }) => `Matchmaking channel (${key}): ${to ? channelTag(page, to) : 'Where the command runs'}`,
  roles: (page, { key, to }) => `Role (${key === 'to' ? 'TO' : key}): ${to ? roleTag(page, to) : 'None'}`,
  tos: (page, { key, to }) => `${to === null ? 'Removed' : 'Added'} TO ${personName(page, key)}`,
  players: trackingChange,
  tournaments: trackingChange,
  list: listChange,
  socials: (_, { key, to }) => `${to === null ? 'Removed' : 'Added'} social ${key}`,
};

// one line of the activity list, like "Set results: Off" or "Started tracking Tea"
export const changeText = (page, change) => AREAS[change.area](page, change);
