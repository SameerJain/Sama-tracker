import { SWITCHES, activeNotifications, commandsOn, messageSettings, switchedOn } from '../message-settings.js';
import { funCommands } from '../fun/index.js';
import { isMultiGuild } from '../store.js';

// which commands belong to which switch, and what else takes a command or an option out of a server

// long-press a member, then Apps. these names are what the menu shows, so they can have capitals and spaces
const MEMBER_H2H = 'H2H with me';
const MEMBER_SCOUT = 'Scout them';

// These also register for DMs and group chats.
const ANYWHERE = ['go-bills', 'go-sabres'];
// those in a DM or group chat, and /help, which only says what the bot is there. a server's own /help never counts
const worksInDMs = ({ commandName, guild, guildId }) => !guild && !guildId && [...ANYWHERE, 'help'].includes(commandName);

// groups of commands a server can turn off with /t-o feature-select, so a big server can run a lean bot and a small one
// everything. a name covers the subcommands under it, so one part of /t-o can have a switch. /help is in no group, and
// neither is /t-o pause, so a server can always stop the bot itself. setup only switches on the website, by someone with
// Manage Server, since nobody in discord could turn it back on
const COMMAND_GROUPS = {
  fun: { label: 'Fun commands', commands: Object.keys(funCommands).filter((name) => !ANYWHERE.includes(name)) },
  pfp: { label: 'Profile picture', commands: ['view_pfp'] },
  bills: { label: 'Bills fan posts', commands: ['go-bills'] },
  sabres: { label: 'Sabres fan posts', commands: ['go-sabres'] },
  samai: { label: 'sam.ai', commands: ['samai'] },
  ask: { label: 'Smash helper', commands: ['ask-me'] },
  data: { label: 'Buffalo data', commands: ['today', 'buffalo-data', 'local-leaderboard', 'upsets', 'random-stat'] },
  socials: { label: 'Socials', commands: ['socials', 't-o socials'] },
  matchmaking: { label: 'Matchmaking', commands: ['matchmaking', 't-o role set-matchmaking'] },
  slippi: { label: 'Slippi commands', commands: ['slippi'] },
  stats: {
    label: 'Stat lookups',
    commands: [
      'my-stats', 'stats', 'rivals', 'milestones', 'compare', 'recent', 'run', 'progress', 'h2h', 'predict', 'scout', 'doubles',
      'characters', 'profile', MEMBER_H2H, MEMBER_SCOUT,
    ],
  },
  // on its own, so a server can have it only at the end of the year
  wrapped: { label: 'Wrapped', commands: ['wrapped'] },
  tournaments: {
    label: 'Tournament lookups',
    commands: ['tracked-upcoming', 'bracket-path', 'stream_link', 'who-registered', 'registration-warn'],
  },
  tracking: { label: 'Player tracking', commands: ['player-track', 't-o cleanup'] },
  saved_list: { label: 'Saved list', commands: ['t-o saved-list'] },
  tournament_tracking: { label: 'Tournament tracking', commands: ['t-o tournament'] },
  pings: { label: 'Pings', commands: ['notification-settings'] },
  status: { label: 'Bot status', commands: ['sama-status'] },
  feedback: { label: 'Feedback', commands: ['feedback'] },
  setup: { label: 'TO setup', commands: ['t-o auto-posts', 't-o standings', 't-o schedule', 't-o channels', 't-o feature-select', 't-o role'] },
};

// the ones whose answers follow stat_replies and can have a channel of their own
const STAT_COMMANDS = new Set([...COMMAND_GROUPS.stats.commands, ...COMMAND_GROUPS.wrapped.commands]);

const groupNames = new Map(Object.entries(COMMAND_GROUPS)
  .flatMap(([group, { commands }]) => commands.map((name) => [name, group])));

// A group can cover an entire command, a subcommand group or one subcommand.
function groupOf(name) {
  while (!groupNames.has(name)) {
    const end = name.lastIndexOf(' ');
    if (end < 0) return null;
    name = name.slice(0, end);
  }
  return groupNames.get(name);
}

// a server the bot just joined starts with everything optional off, so nothing shows up in it unasked. a single-server
// build belongs to whoever set it up, so it starts with everything on
function startingMessages() {
  if (!isMultiGuild()) return {};
  const postsOff = Object.fromEntries(Object.keys(SWITCHES).map((type) => [type, false]));
  return { commandsOff: Object.keys(COMMAND_GROUPS), backOnline: false, ...postsOff };
}

// with website-only controls on, these TO controls leave Discord's picker and /help and only change on the website.
// /t-o pause, /t-o tournament list and /t-o saved-list show stay, and so does everyone's own tracking and pings
const WEB_ONLY = new Set([
  't-o auto-posts', 't-o standings', 't-o schedule', 't-o channels', 't-o feature-select', 't-o role', 't-o cleanup',
  't-o tournament add', 't-o tournament remove', 't-o tournament event', 't-o saved-list add', 't-o saved-list remove', 't-o saved-list settings',
  't-o socials add', 't-o socials remove', 'matchmaking channel',
]);
const webOnlyCommand = (name) => WEB_ONLY.has(name) || name.startsWith('t-o role ');

function notificationOption(name) {
  const active = activeNotifications();
  if (name === 'all') return active.length > 1;
  if (name === 'player') return commandsOn('tracking');
  return name === 'user' || active.includes(name);
}

// the /t-o auto-posts options that only matter while one of these posts is on. the posts' own switches always show
const NEEDS_POSTS = {
  set_colors: ['sets'], threads: ['sets', 'calls', 'streams', 'next'],
  starting_list: ['starting'], starting_max: ['starting'], event_length: ['events'],
};

// whether a command, subcommand or option shows here, past its group's switch. path is what comes before its name
function shownHere(path, name) {
  const { webOnly, statReplies } = messageSettings();
  if (webOnly && webOnlyCommand(path + name)) return false;
  if (name === 'private') return statReplies === 'both';
  if (path === 'notification-settings ') return notificationOption(name);
  if (path === 't-o auto-posts ' && Object.hasOwn(NEEDS_POSTS, name)) return NEEDS_POSTS[name].some(switchedOn);
  return true;
}

// how a new server starts: every command and automatic post off
const everythingOff = () => !Object.keys(SWITCHES).some(switchedOn) && !Object.keys(COMMAND_GROUPS).some(commandsOn);

export {
  ANYWHERE, COMMAND_GROUPS, MEMBER_H2H, MEMBER_SCOUT, STAT_COMMANDS, everythingOff, groupOf, notificationOption, shownHere, startingMessages, webOnlyCommand,
  worksInDMs,
};
