import { ApplicationCommandOptionType as Option, ApplicationCommandType, ChannelType, PermissionFlagsBits } from 'discord.js';
import * as startgg from '../startgg.js';
import {
  CHANNEL_AREAS, MAX_AUTO_TRACK_PLAYERS, MAX_STARTING_MAX, MESSAGE_TYPES, MIN_STARTING_MAX, STARTING_LISTS, STAT_REPLY_MODES, SWITCH_ABOUT, THREAD_MODES, WEEKDAYS,
} from '../message-settings.js';
import { funCommands } from '../fun/index.js';

// /characters game choices. left out, it goes with whichever has more reported
const PICKABLE_GAMES = [{ id: startgg.ULTIMATE, displayName: 'Ultimate' }, { id: startgg.MELEE, displayName: 'Melee' }];

// an optional one that's left out means whoever ran the command
function playerOption(description, name = 'player', required = true) {
  return { type: Option.String, name, description, required, autocomplete: true };
}

function memberOption() {
  return { type: Option.User, name: 'user', description: 'Server member instead of player. Use /player-track add or /link first' };
}

function opponentMemberOption() {
  return { type: Option.User, name: 'user', description: 'Server member instead of opponent. Use /player-track add or /link first' };
}

// every stat command also takes a start.gg profile link or ID, so nobody has to be tracked or linked to look up
const YOU = 'Tracked or linked player, or a start.gg profile link or ID. Leave out for yourself';
const YOU_OR_ALL = 'Tracked or linked player, a start.gg link or ID, or all for everyone tracked. Blank for you';
const MATCHUP = 'Tracked or linked player to compare with, or a start.gg profile link or ID';

// picking one saves pasting a link, which is slow on a phone
const KNOWN_TOURNAMENT = 'start.gg tournament link, or pick one that\'s tracked or has tracked players in it';
const UPCOMING_TOURNAMENT = 'start.gg tournament link, or pick an upcoming one tracked players are in';
const TRACKED_TOURNAMENT = 'Tracked tournament';

const ON_OFF = [{ name: 'on', value: 'on' }, { name: 'off', value: 'off' }];

// an on or off switch. left out means leave it as it is
function switchOption(name, description) {
  return { type: Option.String, name, description, choices: ON_OFF };
}

// a post on the saved list or everyone tracked. left out means leave it as it is
function scopeOption(name, description) {
  return { type: Option.String, name, description, choices: [{ name: 'Saved list only', value: 'list' }, { name: 'Everyone tracked', value: 'everyone' }] };
}

// opt-out off: a tracked tournament's own setting, for /t-o tournament posts. default drops it, so the tournament
// follows /t-o auto-posts again
// function overrideOption(name, description) {
//   return { type: Option.String, name, description, choices: [...ON_OFF, { name: 'default', value: 'default' }] };
// }

// the /t-o auto-posts switches a tracked tournament can override, which makes them the default for every tournament
// opt-out off: every tournament follows /t-o auto-posts for now, see SWITCHES in message-settings.js
const TOURNAMENT_KINDS = [/* opt-out off: 'sets', 'streams', 'calls', 'next', 'top8', 'registration' */];

// long-press a member, then Apps. these names are what the menu shows, so they can have capitals and spaces
const MEMBER_H2H = 'H2H with me';
const MEMBER_SCOUT = 'Scout them';

// groups of commands a server can turn off with /t-o feature-select, by their top-level names, so a big server can run
// a lean bot and a small one everything. setup, tracking, /t-o and /get-roles always stay on, since the
// automatic posts need them. a group that's off answers privately that it's off, buttons included
const COMMAND_GROUPS = {
  fun: { label: 'Fun commands', commands: [...Object.values(funCommands).map((fun) => fun.name).filter((name) => name !== 'go-bills'), 'view_pfp'] },
  bills: { label: 'Bills', commands: ['go-bills'] },
  samai: { label: 'sam.ai', commands: ['samai'] },
  ask: { label: 'Smash helper', commands: ['ask-me'] },
  data: { label: 'Data pages', commands: ['data'] },
  socials: { label: 'Socials', commands: ['socials'] },
  matchmaking: { label: 'Matchmaking', commands: ['matchmaking'] },
  slippi: { label: 'Slippi commands', commands: ['slippi'] },
  stats: { label: 'Stat lookups', commands: ['stats', 'recent', 'run', 'progress', 'h2h', 'predict', 'scout', 'doubles', 'characters', 'profile', MEMBER_H2H, MEMBER_SCOUT] },
  tournaments: { label: 'Tournament lookups', commands: ['upcoming', 'bracket', 'stream_link', 'who-registered', 'registration-warn'] },
};

// the group a command is in, by its top-level name like interaction.commandName, or null for one that's always on
const groupOf = (name) => Object.keys(COMMAND_GROUPS).find((group) => COMMAND_GROUPS[group].commands.includes(name)) ?? null;

// a role per game that people give themselves and anyone can ping, keyed by the game option's value.
// role is the name it gets made with
const MATCHMAKING = {
  ult: { label: 'Ultimate', role: 'Ultimate Matchmaking' },
  melee: { label: 'Melee', role: 'Melee Matchmaking' },
};

// every game at once, for /matchmaking channel only. never saved, it stands for each key of MATCHMAKING
const ALL_GAMES = 'all';

function matchmakingGame(description, { all = false } = {}) {
  const choices = Object.entries(MATCHMAKING).map(([value, { label }]) => ({ name: label, value }));
  if (all) choices.push({ name: 'All games', value: ALL_GAMES });
  return { type: Option.String, name: 'game', description, required: true, choices };
}

function verboseOption(description) {
  return { type: Option.Boolean, name: 'verbose', description };
}

function privateOption() {
  return { type: Option.Boolean, name: 'private', description: 'Only show the answer to you (ignored when stat answers are set to public)' };
}

// date and online filters for the singles reports. venue left out means both
function sinceOption() {
  return { type: Option.String, name: 'since', description: 'Only count sets since this date, like 2026-01-01' };
}

function venueOption() {
  return {
    type: Option.String, name: 'venue', description: 'Only offline or online tournaments, leave out for both',
    choices: [{ name: 'Offline only', value: 'offline' }, { name: 'Online only', value: 'online' }],
  };
}

const SETTINGS_OPTIONS = [
  ...Object.entries(MESSAGE_TYPES).map(([name, label]) => ({
    // opt-out off: type: Option.Boolean, name, description: TOURNAMENT_KINDS.includes(name) ? `${label} on or off, the default for every tournament` : `${label} on or off`,
    // what it posts, so each switch says how it differs from the others
    type: Option.Boolean, name, description: SWITCH_ABOUT[name],
  })),
  { type: Option.Boolean, name: 'set_colors', description: 'Color set result cards green win, red loss, gold crew vs crew, blue otherwise' },
  {
    type: Option.String, name: 'threads', description: 'Where set results, stream alerts, match calls and next opponents go: the channel or a thread',
    choices: Object.entries(THREAD_MODES).map(([value, name]) => ({ name, value })),
  },
  {
    type: Option.String, name: 'starting_list', description: 'Who Tournament starting posts list at a tracked tournament',
    choices: Object.entries(STARTING_LISTS).map(([value, name]) => ({ name, value })),
  },
  {
    type: Option.Integer, name: 'starting_max', description: 'Skip a Tournament starting post past this many people, 3 to 100',
    min_value: MIN_STARTING_MAX, max_value: MAX_STARTING_MAX,
  },
  {
    type: Option.String, name: 'auto_track', description: 'Track tournaments on their own whose name has one of these, like MNSB. none clears',
    max_length: 400,
  },
  {
    type: Option.Integer, name: 'auto_track_players', description: 'Track tournaments on their own once this many tracked players register. 0 is off',
    min_value: 0, max_value: MAX_AUTO_TRACK_PLAYERS,
  },
  { type: Option.Integer, name: 'event_length', description: 'Discord event hours when start.gg has no end time, 2 to 12', min_value: 2, max_value: 12 },
  {
    type: Option.String, name: 'language', description: 'English or Spanish for this server',
    choices: [{ name: 'English', value: 'en' }, { name: 'Español', value: 'es' }],
  },
  {
    type: Option.Channel, name: 'channel', description: 'The server channel for bot replies and automatic posts, except matchmaking',
    channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
  },
];

// kept separate from /t-o auto-posts so neither subcommand crosses discord's 25-option limit
const SCHEDULE_OPTIONS = [
  { type: Option.Integer, name: 'day', description: 'Weekly recap day', choices: WEEKDAYS.map((name, value) => ({ name, value })) },
  { type: Option.String, name: 'time', description: 'Weekly recap time in 24-hour HH:MM, like 21:00' },
  { type: Option.Integer, name: 'upcoming_day', description: 'Upcoming this week day', choices: WEEKDAYS.map((name, value) => ({ name, value })) },
  { type: Option.String, name: 'upcoming_time', description: 'Upcoming this week time in 24-hour HH:MM, like 12:00' },
  { type: Option.String, name: 'timezone', description: 'Timezone for the weekly recap and upcoming posts, like America/New_York', autocomplete: true },
];

const commands = [
  {
    name: 'help', description: 'Short command list, verbose:True for the full one with details',
    options: [verboseOption('Every command with the details, instead of the short list')],
  },
  { name: 'data', description: 'The MNSB and UB Smash data pages' },
  { name: 'socials', description: 'Streams and social links saved for this server' },
  {
    name: 'player-track',
    description: 'Players whose placements, sets and streams get posted here',
    options: [
      {
        type: Option.Subcommand,
        name: 'add',
        description: 'Post your start.gg placements, sets and streams here. TOs can add anyone',
        options: [
          { type: Option.String, name: 'profile', description: 'start.gg profile link or ID, required to track. Leave out to find yours. Someone else needs a TO' },
          { type: Option.User, name: 'user', description: 'Server member, found by the Discord on their start.gg. Someone else needs a TO' },
        ],
      },
      {
        type: Option.Subcommand,
        name: 'remove',
        description: 'Stop tracking yourself, or anyone if you\'re a TO. Asks first, then Undo puts them back',
        options: [playerOption('Tracked player, leave out for yourself. Someone else needs a TO', 'player', false)],
      },
      { type: Option.Subcommand, name: 'list', description: 'List tracked players and tournaments' },
      // opt-out off: /player-track posts, a player's set results and stream alerts on or off. every tracked player's post for
      // now, see resultsOn in tracker/shared.js
      // {
      //   type: Option.Subcommand,
      //   name: 'posts',
      //   description: 'Your set results and stream alerts on or off, or anyone\'s if you\'re a TO. Leave both out to see',
      //   options: [
      //     playerOption('Tracked player or all, leave out for yourself. Changing someone else\'s needs a TO', 'player', false),
      //     switchOption('sets', 'Their finished sets. Asks first unless already off for everyone'),
      //     switchOption('stream', 'Their sets on stream or up next in the stream queue'),
      //   ],
      // },
    ],
  },
  {
    name: 't-o',
    description: 'TO tools for roles, tournaments, settings, socials and cleanup',
    // hidden from everyone without Manage Server. a server lets its TO role see them in Server Settings > Integrations
    default_member_permissions: PermissionFlagsBits.ManageGuild.toString(),
    options: [
      {
        type: Option.SubcommandGroup,
        name: 'role',
        description: 'TO role members',
        options: [
          {
            type: Option.Subcommand,
            name: 'add',
            description: 'Give someone the TO role. TOs only',
            options: [{ type: Option.User, name: 'user', description: 'Server member', required: true }],
          },
          {
            type: Option.Subcommand,
            name: 'set',
            description: 'Use an existing server role as the TO role. Needs Manage Server',
            options: [{ type: Option.Role, name: 'role', description: 'Existing role to use for TO privileges', required: true }],
          },
          {
            type: Option.Subcommand,
            name: 'set-matchmaking',
            description: 'Use an existing role for Ultimate or Melee matchmaking pings. Needs Manage Server',
            options: [
              { type: Option.String, name: 'game', description: 'Which game matchmaking pings to set', required: true, choices: [{ name: 'Ultimate', value: 'ult' }, { name: 'Melee', value: 'melee' }] },
              { type: Option.Role, name: 'role', description: 'Existing role to ping for those games', required: true },
            ],
          },
          {
            type: Option.Subcommand,
            name: 'set-reminders',
            description: 'Use an existing role for Reg Reminders pings. Needs Manage Server',
            options: [{ type: Option.Role, name: 'role', description: 'Existing role to ping for reg reminders', required: true }],
          },
          {
            type: Option.Subcommand,
            name: 'remove',
            description: 'Take the TO role off someone, or yourself. TOs only',
            options: [{ type: Option.User, name: 'user', description: 'A TO', required: true }],
          },
          { type: Option.Subcommand, name: 'list', description: 'Who the TOs are' },
        ],
      },
      {
        type: Option.SubcommandGroup,
        name: 'tournament',
        description: 'TO tournament tools',
        options: [
          {
            type: Option.Subcommand,
            name: 'add',
            description: 'Track a tournament: sets, streams, calls, next opponents, top 8s and reminders, per /t-o auto-posts',
            options: [
              { type: Option.String, name: 'tournament', description: UPCOMING_TOURNAMENT, required: true, autocomplete: true },
              // opt-out off: switchOption('registration', 'Reg reminders and 1-hour DMs. Leave out to follow /t-o auto-posts'),
              // opt-out off: { type: Option.String, name: 'schedule', description: 'Custom reminder times, like 7d,3d,1d,6h. Leave out for the usual four' },
              switchOption('add_event', 'Also make a Discord event from it. Off unless you turn it on'),
            ],
          },
          {
            type: Option.Subcommand,
            name: 'remove',
            description: 'Stop tracking a tournament. Asks first, then Undo puts it back for a minute',
            options: [{ type: Option.String, name: 'tournament', description: TRACKED_TOURNAMENT, required: true, autocomplete: true }],
          },
          // opt-out off: /t-o tournament posts, one tracked tournament's own settings
          // {
          //   type: Option.Subcommand,
          //   name: 'posts',
          //   description: 'What one tracked tournament posts. default follows /t-o auto-posts. Leave all out to see',
          //   options: [
          //     { type: Option.String, name: 'tournament', description: TRACKED_TOURNAMENT, required: true, autocomplete: true },
          //     overrideOption('sets', 'Every finished set'),
          //     overrideOption('streams', 'Every set on stream or up next in the stream queue'),
          //     overrideOption('calls', 'Every set the TO calls on start.gg'),
          //     overrideOption('next', 'Each next opponent once both players are known, round 1 left out'),
          //     overrideOption('top8', 'Each event\'s top 8 once the bracket is finished'),
          //     overrideOption('registration', 'Reg reminders, plus 1-hour DMs for people with /get-roles on'),
          //     { type: Option.String, name: 'schedule', description: 'Custom reminder times, like 7d,3d,1d,6h. default goes back to the usual four' },
          //   ],
          // },
          {
            type: Option.Subcommand,
            name: 'event',
            description: 'Make a Discord event without tracking it. Time, end time, cover and streams from start.gg',
            options: [{ type: Option.String, name: 'tournament', description: KNOWN_TOURNAMENT, required: true, autocomplete: true }],
          },
          { type: Option.Subcommand, name: 'list', description: 'Every tracked tournament: when, where, what it has off and its next reminder' },
        ],
      },
      {
        type: Option.Subcommand,
        name: 'cleanup',
        description: 'Untrack players whose start.gg Discord isn\'t in this server. Asks first. TOs only',
        options: [{ type: Option.Boolean, name: 'no_discord', description: 'Also untrack players with no Discord connected on start.gg' }],
      },
      {
        type: Option.Subcommand,
        name: 'auto-posts',
        description: 'What posts on its own: each kind on or off, threads, auto-track, posts channel, language. TOs only',
        options: SETTINGS_OPTIONS,
      },
      {
        type: Option.Subcommand,
        name: 'schedule',
        description: 'Day, time and timezone for the weekly recap and Upcoming this week. TOs only',
        options: SCHEDULE_OPTIONS,
      },
      {
        type: Option.Subcommand,
        name: 'feature-select',
        description: 'Which groups of commands are on and who sees stat answers. Anyone can look, TOs only to change',
        options: [
          {
            type: Option.String, name: 'group', description: 'Which commands',
            choices: Object.entries(COMMAND_GROUPS).map(([value, { label }]) => ({ name: label, value })),
          },
          { type: Option.Boolean, name: 'on', description: 'On or off. Leave out to see them all' },
          {
            type: Option.String, name: 'stat_replies', description: 'Who sees stat answers: public unless private:True, always private, or always public',
            choices: Object.entries(STAT_REPLY_MODES).map(([value, name]) => ({ name, value })),
          },
        ],
      },
      {
        type: Option.Subcommand,
        name: 'channels',
        description: 'Send the tournament feed, updates, other posts or stat commands to separate channels. TOs only',
        options: [
          {
            type: Option.Channel, name: 'tournaments', description: 'Tournament feed: sets, streams, calls, next opponents, starting, placements, top 8s and threads',
            channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
          {
            type: Option.Channel, name: 'updates', description: 'Bot updates and back-online posts',
            channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
          {
            type: Option.Channel, name: 'posts', description: 'Other automatic posts: reg reminders, Slippi ranks, weekly recap, Upcoming this week, Bills',
            channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
          {
            type: Option.Channel, name: 'stats', description: 'Where stat lookup commands and their buttons work',
            channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
          {
            type: Option.String, name: 'same', description: 'Put one area, or all of them, back in the main posts channel',
            choices: [
              { name: 'All in the same channel', value: 'all' },
              ...Object.entries(CHANNEL_AREAS).map(([value, { label }]) => ({ name: label, value })),
            ],
          },
        ],
      },
      {
        type: Option.SubcommandGroup,
        name: 'socials',
        description: 'Add or remove links shown by /socials',
        options: [
          {
            type: Option.Subcommand,
            name: 'add',
            description: 'Add a link to /socials',
            options: [
              { type: Option.String, name: 'name', description: 'Whose link it is, like 716 Esports. Links with the same name share a line', required: true, max_length: 50 },
              { type: Option.String, name: 'link', description: 'Profile, channel or page link', required: true },
            ],
          },
          {
            type: Option.Subcommand,
            name: 'remove',
            description: 'Remove a link from /socials',
            options: [{ type: Option.String, name: 'link', description: 'Link to remove', required: true, autocomplete: true }],
          },
        ],
      },
      // a TO-picked part of the tracked players, for a big server where everyone tracked is too many
      {
        type: Option.SubcommandGroup,
        name: 'saved-list',
        description: 'The saved list: tracked players a TO picks, that chosen posts can be narrowed to',
        options: [
          { type: Option.Subcommand, name: 'show', description: 'Who\'s on the saved list and which posts only cover them' },
          {
            type: Option.Subcommand,
            name: 'add',
            description: 'Put a tracked player on the saved list. TOs only',
            options: [playerOption('Tracked player')],
          },
          {
            type: Option.Subcommand,
            name: 'remove',
            description: 'Take a player off the saved list. TOs only',
            options: [playerOption('Player on the saved list')],
          },
          {
            type: Option.Subcommand,
            name: 'settings',
            description: 'The list\'s name and which posts only cover it. TOs only',
            options: [
              { type: Option.String, name: 'name', description: 'What to call the list, like Buffalo', max_length: 40 },
              scopeOption('streams', 'Stream alerts: only sets with someone on the list'),
              scopeOption('sets', 'Set results: only sets with someone on the list'),
              scopeOption('placements', 'Crew placements: only where people on the list placed'),
              scopeOption('recap', 'Weekly recap: only people on the list'),
              scopeOption('upcoming', 'Upcoming this week: only people on the list'),
              scopeOption('colors', 'Set result colors: green and red only go by people on the list'),
            ],
          },
        ],
      },
    ],
  },
  {
    name: 'get-roles',
    description: 'Your pings for calls, next opponents, streams, reg reminders and 1-hour DMs. TOs can set anyone\'s',
    options: [
      { type: Option.User, name: 'user', description: 'Server member. Leave out for yourself. Someone else needs a TO' },
      playerOption('Tracked player or all, leave out for yourself. Someone else needs a TO', 'player', false),
      switchOption('calls', 'Your match getting called. Needs you linked, or tracked with Discord on start.gg'),
      switchOption('next', 'Your next opponent being decided. Needs you linked, or tracked with Discord on start.gg'),
      switchOption('streams', 'When your set is on stream. Needs you linked, or tracked with Discord on start.gg'),
      switchOption('registration', 'Reg Reminders role and its pings for tracked tournaments'),
      switchOption('dm_registration', 'DM 1 hour before registration closes, with link, location and image'),
      switchOption('dm_start', 'DM 1 hour before the tournament starts, with link, location and image'),
      switchOption('all', 'All six at once'),
    ],
  },
  // not under /get-roles: these are roles people ping each other with, not posts the bot sends
  {
    name: 'matchmaking',
    description: 'Ultimate and Melee roles people give themselves to find games, and the pings that find them',
    options: [
      {
        type: Option.Subcommand, name: 'role', description: 'Get the Ultimate or Melee role for a while, or take it off if you have it',
        options: [
          matchmakingGame('Which role'),
          { type: Option.Number, name: 'duration', description: 'Hours to keep it, like 2 or 0.5 for 30 minutes. Leave out to keep it until you take it off', min_value: 0.5, max_value: 24 },
        ],
      },
      {
        type: Option.Subcommand, name: 'search', description: 'Ping Ultimate or Melee Matchmaking to find games. Only people with that role can',
        options: [
          matchmakingGame('Which role to ping'),
          { type: Option.String, name: 'message', description: 'What you want, like netplay with your connect code or where you\'re playing', max_length: 300 },
          { type: Option.Boolean, name: 'thread', description: 'Start a thread on your search to arrange games' },
        ],
      },
      {
        type: Option.Subcommand, name: 'channel', description: 'Where Ultimate or Melee searches post. Anyone can look, TOs only to change',
        options: [
          matchmakingGame('Which searches', { all: true }),
          {
            type: Option.Channel, name: 'channel', description: 'Channel for these searches. Leave out to see where they go',
            channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          },
          { type: Option.Boolean, name: 'clear', description: 'Back to posting where the command runs' },
        ],
      },
    ],
  },
  {
    name: 'link',
    description: 'Link your start.gg profile so commands know who you are. Linking alone posts nothing',
    options: [{ type: Option.String, name: 'profile', description: 'Your start.gg profile link or ID. Leave out to find it by the Discord connected on start.gg' }],
  },
  { name: 'unlink', description: 'Remove your /link, with an Undo button for a minute. Doesn\'t change whether you\'re tracked' },
  {
    name: 'profile',
    description: 'Someone\'s start.gg profile. They need /player-track add or /link with their profile link first',
    options: [
      { type: Option.User, name: 'user', description: 'Server member, leave out for yourself' },
      playerOption('Tracked or linked player, instead of a server member', 'player', false),
      privateOption(),
    ],
  },
  { name: 'upcoming', description: 'Upcoming tournaments', options: [playerOption(YOU_OR_ALL, 'player', false), memberOption()] },
  { name: 'recent', description: 'Latest reported sets', options: [playerOption(YOU_OR_ALL, 'player', false), memberOption(), privateOption()] },
  { name: 'run', description: 'Current tournament run and next opponent. Only you see it', options: [playerOption(YOU, 'player', false), memberOption()] },
  {
    name: 'progress',
    description: 'Last 30 days compared with the previous 30, by game',
    options: [
      playerOption(YOU, 'player', false), memberOption(),
      verboseOption('Streaks, close sets, seeds, upsets, rematches and characters, plus a 6 month trend. Slower'),
      { type: Option.Boolean, name: 'melee', description: 'Only count Melee sets, placements and characters, plus Slippi rank vs last season' },
      privateOption(),
    ],
  },
  {
    name: 'scout', description: 'Scout any start.gg opponent. Needs you tracked or linked, with Discord connected on start.gg',
    options: [
      playerOption(MATCHUP, 'opponent', false), opponentMemberOption(),
      verboseOption('More history, habits, game 3 and 5 rates in every game, matchups, stages and your odds. Slower'),
      { type: Option.Boolean, name: 'melee', description: 'Only look at their Melee sets, characters and Melee odds, plus Slippi ranks toward them' },
      sinceOption(), venueOption(),
    ],
  },
  // discord wants required options before optional ones, so the opponent goes first
  {
    name: 'h2h',
    description: 'Head-to-head record with one-line predicted odds',
    options: [
      playerOption(MATCHUP, 'opponent', false), playerOption(YOU, 'player', false), opponentMemberOption(),
      verboseOption('Every set, splits and streaks. Odds stay one line. Slower'),
      { type: Option.Boolean, name: 'melee', description: 'Only count Melee sets and Melee odds, plus Slippi ranks which count toward them' },
      sinceOption(), venueOption(), privateOption(),
    ],
  },
  {
    name: 'stats',
    description: 'Recent placements and set record',
    options: [
      playerOption(YOU, 'player', false), memberOption(), verboseOption('Full lifetime report, slower'),
      { type: Option.Boolean, name: 'melee', description: 'Only count Melee sets and placements, plus their Slippi rank' },
      sinceOption(), venueOption(), privateOption(),
    ],
  },
  {
    name: 'doubles',
    description: 'One player\'s 2v2 doubles: record, partners and placements',
    options: [
      playerOption(YOU, 'player', false), memberOption(),
      verboseOption('Up to 600 doubles sets: every partner, teams played, seeds and best finishes. Slower'),
      { type: Option.Boolean, name: 'melee', description: 'Only count Melee doubles sets and placements' },
      privateOption(),
    ],
  },
  {
    name: 'characters',
    description: 'Characters a player has reported in Ultimate or Melee',
    options: [
      playerOption(YOU, 'player', false), memberOption(),
      {
        type: Option.Integer, name: 'game', description: 'Ultimate or Melee, leave out for whichever has more reported. Melee adds Slippi ranked picks',
        choices: PICKABLE_GAMES.map((game) => ({ name: game.displayName, value: game.id })),
      },
      verboseOption('Every other game they have characters reported in too, going further back. Slower'),
      privateOption(),
    ],
  },
  {
    name: 'predict',
    description: 'Odds of beating another player',
    options: [
      playerOption(MATCHUP, 'opponent', false), playerOption(YOU, 'player', false), opponentMemberOption(),
      verboseOption('The full breakdown: how much each part counts, with bars and how sure the odds are'),
      { type: Option.Boolean, name: 'melee', description: 'Melee odds instead of Ultimate, plus Slippi ranks which count toward them' },
      sinceOption(), venueOption(), privateOption(),
    ],
  },
  {
    name: 'slippi',
    description: 'Slippi ranked: a watchlist with rank change and season wrap-up posts, rank cards and a leaderboard',
    options: [
      {
        type: Option.Subcommand,
        name: 'add',
        description: 'Add yourself to the watchlist, or anyone if you\'re a TO. Rank changes get posted here',
        options: [
          { type: Option.String, name: 'code', description: 'Your connect code like ABCD#123, or leave out to find it on your start.gg', max_length: 60 },
          { type: Option.User, name: 'user', description: 'Member whose code it is. Leave out for yours, except a TO\'s typed code, which is nobody\'s' },
        ],
      },
      {
        type: Option.Subcommand,
        name: 'remove',
        description: 'Take yourself off the watchlist, or anyone if you\'re a TO',
        options: [{ type: Option.String, name: 'player', description: 'Player on the watchlist, leave out for yourself', autocomplete: true }],
      },
      {
        type: Option.Subcommand,
        name: 'rank',
        description: 'Rank, rating, record, characters and past seasons',
        options: [{ type: Option.String, name: 'player', description: 'Player on the watchlist or any connect code. Leave out for yourself', autocomplete: true }],
      },
      { type: Option.Subcommand, name: 'leaderboard', description: 'Everyone on the watchlist, best rank first' },
    ],
  },
  { name: 'sama-status', description: 'Uptime, when the latest version was deployed, and the last start.gg and Slippi checks' },
  { name: 'bracket', description: 'Bracket links for tracked tournaments, 30 min before start to 6 hours after the end' },
  { name: 'stream_link', description: 'Stream links for tournaments that are tracked or have tracked players, live or starting soon' },
  {
    name: 'who-registered',
    description: 'Who in this server is registered for a tournament, going by the Discord on their start.gg',
    options: [
      { type: Option.String, name: 'tournament', description: KNOWN_TOURNAMENT, required: true, autocomplete: true },
      { type: Option.Boolean, name: 'by_event', description: 'Each event with who\'s in it, instead of each person with their events' },
    ],
  },
  {
    name: 'registration-warn',
    description: 'Warn someone who isn\'t registered for a tournament yet. No ping if they are, or got one in 12h',
    options: [
      { type: Option.String, name: 'tournament', description: KNOWN_TOURNAMENT, required: true, autocomplete: true },
      { type: Option.User, name: 'user', description: 'Who to check', required: true },
    ],
  },
  ...Object.values(funCommands).map((fun) => ({ name: fun.name, description: fun.description ?? fun.line })),
  {
    name: 'samai',
    description: 'Ask sam.ai one question, with an optional picture. It doesn\'t remember past ones',
    // the most sam.ai reads of a message
    options: [
      { type: Option.String, name: 'prompt', description: 'What to ask sam.ai. Leave out with only a picture', max_length: 4000 },
      { type: Option.Attachment, name: 'image', description: 'A picture for sam.ai to comment on' },
      { type: Option.Boolean, name: 'link', description: 'Just get the sam.ai site link. Any prompt or image is ignored and not sent' },
    ],
  },
  {
    name: 'ask-me',
    description: 'Ask the Smash helper: players, upcoming events, matchups, Buffalo stats or how to use the bot',
    options: [
      { type: Option.String, name: 'prompt', description: 'What to ask, like how often did Tea attend or how do I beat Snake', required: true, max_length: 2000 },
    ],
  },
  { name: 'view_pfp', description: 'My profile picture, full size' },
  // these don't count toward the 100, discord allows 5 more of them
  { type: ApplicationCommandType.User, name: MEMBER_H2H },
  { type: ApplicationCommandType.User, name: MEMBER_SCOUT },
];

// the one command that works anywhere: any channel, DMs and group chats. see anywhereCommands in index.js
const ANYWHERE = 'go-bills';

export { commands, ANYWHERE, PICKABLE_GAMES, MEMBER_H2H, MEMBER_SCOUT, MATCHMAKING, ALL_GAMES, COMMAND_GROUPS, groupOf };
