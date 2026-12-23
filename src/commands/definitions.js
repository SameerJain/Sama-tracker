import { ApplicationCommandType, PermissionFlagsBits } from 'discord.js';
import { BOARDS } from '../buffalo/boards.js';
import { funCommands } from '../fun/index.js';
import { commandsFor, language } from '../i18n/index.js';
import {
  CHANNEL_AREAS, MAX_AUTO_TRACK_PLAYERS, MAX_EVENT_LENGTH_HOURS, MAX_STARTING_MAX, MIN_EVENT_LENGTH_HOURS, MIN_STARTING_MAX, PAUSES,
  PAUSE_LENGTHS, REG_REMINDER_LABELS, STANDINGS, STARTING_LISTS, STAT_REPLY_MODES, SWITCHES, THREAD_MODES, WEEKDAYS, commandsOn,
} from '../message-settings.js';
import { PERIODS } from '../stats/reports.js';
import { COMMAND_GROUPS, MEMBER_H2H, MEMBER_SCOUT, groupOf, shownHere } from './groups.js';
import {
  FEEDBACK_TYPES, MATCHMAKING, PRIVATE, VENUE, channel, choicesOf, gameOption, isSub, labelsOf, matchmakingGame, meleeOption, member, number,
  optionalPlayer, periodOption, picture, playerOption, role, scopeOption, sinceOption, sub, subGroup, switchOption, text, verboseOption, whole,
  yesNo,
} from './options.js';

// every command discord shows, and which of them this server has on

const REQUIRED = { required: true };

// every stat command also takes a start.gg profile link or ID, so nobody has to be tracked or linked to look up
const YOU = 'Tracked or linked player, or a start.gg profile link or ID. Leave out for yourself';
const YOU_OR_ALL = 'Tracked or linked player, a start.gg link or ID, or all for everyone tracked. Blank for you';

const MEMBER = member('user', 'Server member instead of player. Needs Discord connected on start.gg');
const WHO = [optionalPlayer(YOU), MEMBER];
const WHO_OR_ALL = [optionalPlayer(YOU_OR_ALL), MEMBER];

const OPPONENT = optionalPlayer('Tracked or linked player to compare with, or a start.gg profile link or ID', 'opponent');
const OPPONENT_MEMBER = member('user', 'Server member instead of opponent. Needs Discord connected on start.gg');
const MATCHUP = [OPPONENT, optionalPlayer(YOU), OPPONENT_MEMBER];

// picking a tournament saves pasting a link, which is slow on a phone
const tournamentOption = (description) => text('tournament', description, { required: true, autocomplete: true });
const KNOWN_TOURNAMENT = tournamentOption('start.gg tournament link, or pick one that\'s tracked or has tracked players in it');

// Keep the three standings switches together. Adding them all to auto-posts exceeds 25 options.
const postOptions = Object.entries(SWITCHES).map(([name, { about }]) => yesNo(name, about));
const isStandings = ({ name }) => Object.hasOwn(STANDINGS, name);

const AUTO_POSTS_OPTIONS = [
  ...postOptions.filter((post) => !isStandings(post)),
  yesNo('set_colors', 'Green for a win, red for a loss, gold when two tracked players meet, blue otherwise'),
  text('threads', 'Where set results, stream alerts, match calls and next opponents go: the channel or a thread', { choices: choicesOf(THREAD_MODES) }),
  text('starting_list', 'Who Tournament starting posts list at a tracked tournament', { choices: choicesOf(STARTING_LISTS) }),
  whole('starting_max', 'Skip a Tournament starting post past this many people, 3 to 100', { min_value: MIN_STARTING_MAX, max_value: MAX_STARTING_MAX }),
  text('auto_track', 'Track tournaments on their own whose name has one of these, like MNSB. none clears', { max_length: 400 }),
  whole('auto_track_players', 'Track tournaments on their own once this many tracked players register. 0 is off', {
    min_value: 0, max_value: MAX_AUTO_TRACK_PLAYERS,
  }),
  whole('event_length', 'Discord event hours when start.gg has no end time, 2 to 12', {
    min_value: MIN_EVENT_LENGTH_HOURS, max_value: MAX_EVENT_LENGTH_HOURS,
  }),
  text('language', 'English or Spanish for this server', { choices: choicesOf({ en: 'English', es: 'Español' }) }),
  channel('channel', 'The server channel for bot replies and automatic posts, except matchmaking'),
];

const DAYS = { choices: WEEKDAYS.map((name, value) => ({ name, value })) };

// kept separate from /t-o auto-posts so neither subcommand crosses discord's 25-option limit
const SCHEDULE_OPTIONS = [
  whole('day', 'Weekly recap and standings day', DAYS),
  text('time', 'Weekly recap and standings time in 24-hour HH:MM, like 21:00'),
  whole('upcoming_day', 'Upcoming this week day', DAYS),
  text('upcoming_time', 'Upcoming this week time in 24-hour HH:MM, like 12:00'),
  text('timezone', 'Timezone for the weekly recap, standings and upcoming posts, like America/New_York', { autocomplete: true }),
  text('reg_reminders', 'When registration reminders go out before registration ends', { choices: choicesOf(REG_REMINDER_LABELS) }),
];

const commands = [
  {
    name: 'help', description: 'What each command does. verbose:True adds the TO commands, options and automatic posts',
    options: [verboseOption('Adds the TO commands, options and automatic posts')],
  },
  { name: 'buffalo-data', description: 'The MNSB and UB Smash data pages' },
  {
    name: 'local-leaderboard',
    description: 'Top 10 in Buffalo by set wins, win rate, tournaments, brackets won or top 8s',
    options: [
      text('by', 'What to rank by. Set wins if left out', { choices: labelsOf(BOARDS) }),
      gameOption(), periodOption('Which brackets count. All time if left out'),
    ],
  },
  {
    name: 'upsets',
    description: 'The biggest upsets in Buffalo, or at one tournament',
    options: [
      text('tournament', 'One saved Buffalo tournament, by name or start.gg link', { autocomplete: true }),
      gameOption('Ultimate if left out, or for one tournament, whichever has upsets'),
      periodOption('Which brackets count. All time if left out, and ignored for one tournament'),
    ],
  },
  { name: 'random-stat', description: 'A random fact from Buffalo Smash history' },
  { name: 'today', description: 'Tournaments near Buffalo today and this week, and registration about to close' },
  { name: 'socials', description: 'Streams and social links saved for this server' },
  {
    name: 'player-track',
    description: 'Players whose placements, sets and streams get posted here',
    options: [
      sub('add', 'Post your start.gg placements, sets and streams here. TOs can add anyone', [
        text('profile', 'start.gg profile link or ID. Leave blank to find yours. Only TOs can track someone else'),
        member('user', 'Server member, found by the Discord on their start.gg. Someone else needs a TO'),
      ]),
      sub('remove', 'Stop tracking yourself, or anyone if you\'re a TO. Asks first, then Undo puts them back', [
        optionalPlayer('Tracked player, leave out for yourself. Someone else needs a TO'),
      ]),
      sub('list', 'List tracked players and tournaments'),
    ],
  },
  {
    name: 't-o',
    description: 'TO tools for roles, tournaments, settings, socials and cleanup',
    // hidden from everyone without Manage Server. a server lets its TO role see them in Server Settings > Integrations
    default_member_permissions: PermissionFlagsBits.ManageGuild.toString(),
    options: [
      sub('pause', 'Stop the bot in this server, or turn it back on. TOs and Manage Server', [
        text('what', 'What to stop, or resume', { required: true, choices: choicesOf(PAUSES) }),
        text('for', 'How long. Leave out to stay paused until someone resumes it', { choices: labelsOf(PAUSE_LENGTHS) }),
      ]),
      subGroup('role', 'TO role members', [
        sub('add', 'Give someone the TO role, if the bot made it. TOs only', [member('user', 'Server member', REQUIRED)]),
        sub('set', 'Use an existing server role as the TO role. Needs Manage Server', [
          role('role', 'Existing role to use for TO privileges', REQUIRED),
        ]),
        sub('set-matchmaking', 'Use an existing role for Ultimate or Melee matchmaking pings. Needs Manage Server', [
          matchmakingGame('Which game matchmaking pings to set'),
          role('role', 'Existing role to ping for those games', REQUIRED),
        ]),
        sub('set-reminders', 'Use an existing role for Reg Reminders pings. Needs Manage Server', [
          role('role', 'Existing role to ping for reg reminders', REQUIRED),
        ]),
        sub('remove', 'Take the TO role off someone, if the bot made it. TOs only', [member('user', 'A TO', REQUIRED)]),
        sub('list', 'Who the TOs are'),
      ]),
      subGroup('tournament', 'TO tournament tools', [
        sub('add', 'Track a tournament. Posts its sets, streams, calls, next opponents and top 8s, per /t-o auto-posts', [
          tournamentOption('start.gg tournament link, or pick an upcoming one tracked players are in'),
          switchOption('add_event', 'Also make a Discord event from it. Off unless you turn it on'),
        ]),
        sub('remove', 'Stop tracking a tournament and cancel its Discord event. Asks first, then has Undo for a minute', [
          tournamentOption('Tracked tournament'),
        ]),
        sub('event', 'Make a Discord event without tracking it. Time, end time, cover and streams from start.gg', [KNOWN_TOURNAMENT]),
        sub('list', 'Every tracked tournament. When, where, its next reminder and its Discord event'),
      ]),
      sub('cleanup', 'Untrack players whose start.gg Discord isn\'t in this server. Asks first. TOs only', [
        yesNo('no_discord', 'Also untrack players with no Discord connected on start.gg'),
      ]),
      sub('auto-posts', 'Pick what posts on its own. Also threads, auto-track, posts channel and language. TOs only', AUTO_POSTS_OPTIONS),
      sub('standings', 'Automatic tournament and weekly standings. Only TOs can change them', postOptions.filter(isStandings)),
      sub('schedule', 'Day, time and timezone for the weekly recap, standings and Upcoming this week. TOs only', SCHEDULE_OPTIONS),
      sub('feature-select', 'Which groups of commands are on and who sees stat answers. Anyone can look, TOs only to change', [
        text('group', 'Which commands', { choices: labelsOf(COMMAND_GROUPS) }),
        yesNo('on', 'On or off. Leave out to see them all'),
        text('stat_replies', 'Who sees stat answers: public unless private:True, always private, or always public', { choices: choicesOf(STAT_REPLY_MODES) }),
      ]),
      sub('channels', 'Split the tournament feed, updates, other posts and stats across channels. TOs only', [
        channel('tournaments', 'Tournament feed including live sets, threads, placements, saved list standings and top 8s'),
        channel('updates', 'Bot updates and back-online posts'),
        channel('posts', 'Reminders, Slippi, weekly recap and standings, upcoming tournaments, Bills and Sabres'),
        channel('stats', 'Where stat lookup commands and their buttons work'),
        text('same', 'Put one area, or all of them, back in the main posts channel', {
          choices: [{ name: 'All in the same channel', value: 'all' }, ...labelsOf(CHANNEL_AREAS)],
        }),
      ]),
      subGroup('socials', 'Add or remove links shown by /socials', [
        sub('add', 'Add a link to /socials', [
          text('name', 'Whose link it is, like 716 Esports. Links with the same name share a line', { required: true, max_length: 50 }),
          text('link', 'Profile, channel or page link', REQUIRED),
        ]),
        sub('remove', 'Remove a link from /socials', [text('link', 'Link to remove', { required: true, autocomplete: true })]),
      ]),
      // a TO-picked part of the tracked players, for a big server where everyone tracked is too many
      subGroup('saved-list', 'The saved list: tracked players a TO picks, that chosen posts can be narrowed to', [
        sub('show', 'Who\'s on the saved list and which posts only cover them'),
        sub('add', 'Put a tracked player on the saved list. TOs only', [playerOption('Tracked player')]),
        sub('remove', 'Take a player off the saved list. TOs only', [playerOption('Player on the saved list')]),
        sub('settings', 'The list\'s name and which posts only cover it. TOs only', [
          text('name', 'What to call the list, like Buffalo', { max_length: 40 }),
          scopeOption('streams', 'Stream alerts: only sets with someone on the list'),
          scopeOption('sets', 'Set results: only sets with someone on the list'),
          scopeOption('placements', 'Tracked player placements for the saved list only'),
          scopeOption('recap', 'Weekly recap: only people on the list'),
          scopeOption('upcoming', 'Upcoming this week: only people on the list'),
          scopeOption('colors', 'Set result colors: green and red only go by people on the list'),
        ]),
      ]),
    ],
  },
  {
    name: 'notification-settings',
    description: 'Choose which notifications you get in this server. TOs can manage them for others',
    options: [
      member('user', 'Server member. Leave out for yourself. Someone else needs a TO'),
      optionalPlayer('Tracked player or all, leave out for yourself. Someone else needs a TO'),
      switchOption('calls', 'Your match getting called. Needs Discord connected on start.gg'),
      switchOption('next', 'Your next opponent being decided. Needs Discord connected on start.gg'),
      switchOption('streams', 'When your set is on stream. Needs Discord connected on start.gg'),
      switchOption('registration', 'Reg Reminders role and its pings for tracked tournaments'),
      switchOption('dm_registration', 'DM 1 hour before registration closes, with link, location and image'),
      switchOption('dm_start', 'DM 1 hour before the tournament starts, with link, location and image'),
      switchOption('all', 'All notifications available in this server'),
    ],
  },
  // not under /notification-settings: these are roles people ping each other with, not posts the bot sends
  {
    name: 'matchmaking',
    description: 'Ultimate and Melee roles people give themselves to find games, and the pings that find them',
    options: [
      sub('role', 'Get the Ultimate or Melee role for a while, or take it off if you have it', [
        matchmakingGame('Which role'),
        number('duration', 'Hours to keep it, like 2 or 0.5 for 30 minutes. Leave out to keep it until you take it off', { min_value: 0.5, max_value: 24 }),
      ]),
      sub('search', 'Ping Ultimate or Melee Matchmaking to find games. Only people with that role can', [
        matchmakingGame('Which role to ping'),
        text('message', 'What you want, like netplay with your connect code or where you\'re playing', { max_length: 300 }),
        yesNo('thread', 'Start a thread on your search to arrange games'),
      ]),
      sub('channel', 'Where Ultimate or Melee searches post. Anyone can look, TOs only to change', [
        matchmakingGame('Which searches', { all: true }),
        channel('channel', 'Channel for these searches. Leave out to see where they go'),
        yesNo('clear', 'Back to posting where the command runs'),
      ]),
    ],
  },
  {
    name: 'profile',
    description: 'Someone\'s start.gg profile. Pick a member or paste a start.gg profile link or ID',
    options: [
      member('user', 'Server member, leave out for yourself'),
      optionalPlayer('Player name, start.gg profile link or ID'),
      PRIVATE,
    ],
  },
  {
    name: 'tracked-upcoming',
    description: 'Upcoming tournaments for tracked players',
    options: [...WHO_OR_ALL, text('game', 'Ultimate or Melee. Leave out for both', { choices: labelsOf(MATCHMAKING) })],
  },
  { name: 'recent', description: 'Latest reported sets', options: [...WHO_OR_ALL, PRIVATE] },
  { name: 'run', description: 'Current tournament run and next opponent. Only you see it', options: WHO },
  {
    name: 'progress',
    description: 'Last 30 days compared with the previous 30, by game',
    options: [
      ...WHO,
      verboseOption('Streaks, close sets, seeds, upsets, rematches and characters, plus a 6 month trend. Slower'),
      meleeOption('Only count Melee sets, placements and characters, plus Slippi rank vs last season'),
      PRIVATE,
    ],
  },
  {
    name: 'scout', description: 'Scout any start.gg opponent. Needs you tracked or linked, with Discord connected on start.gg',
    options: [
      OPPONENT, OPPONENT_MEMBER,
      verboseOption('More history, habits, game 3 and 5 rates in every game, matchups, stages and your odds. Slower'),
      meleeOption('Only look at their Melee sets, characters and Melee odds, plus Slippi ranks toward them'),
      sinceOption(), VENUE,
    ],
  },
  {
    name: 'h2h',
    description: 'Head-to-head record with one-line predicted odds',
    options: [
      ...MATCHUP,
      verboseOption('Every set, splits and streaks. Odds stay one line. Slower'),
      meleeOption('Only count Melee sets and Melee odds, plus Slippi ranks which count toward them'),
      sinceOption(), VENUE, PRIVATE,
    ],
  },
  { name: 'my-stats', description: 'Your record, latest results, who you play most and what\'s coming up', options: [PRIVATE] },
  { name: 'rivals', description: 'Who someone plays most, and their closest and toughest matchups', options: [...WHO, PRIVATE] },
  { name: 'milestones', description: 'First set win, first top 8, first bracket win, best finish and 100th win', options: [...WHO, PRIVATE] },
  {
    name: 'compare',
    description: 'Two players side by side over the last 12 months: record, finishes and streaks',
    options: [
      ...MATCHUP,
      sinceOption('Count from this date instead of the last 12 months, like 2024-01-01. Going way back is slow'), VENUE, PRIVATE,
    ],
  },
  {
    name: 'wrapped',
    description: 'Someone\'s month or year of Smash on one card',
    options: [
      periodOption('Which month or year. This year if left out', Object.keys(PERIODS).filter((period) => period !== 'all')),
      ...WHO, PRIVATE,
    ],
  },
  {
    name: 'stats',
    description: 'Recent placements and set record',
    options: [
      ...WHO, verboseOption('Full lifetime report, slower'),
      meleeOption('Only count Melee sets and placements, plus their Slippi rank'),
      sinceOption(), VENUE, PRIVATE,
    ],
  },
  {
    name: 'doubles',
    description: 'One player\'s 2v2 doubles: record, partners and placements',
    options: [
      ...WHO,
      verboseOption('Up to 600 doubles sets: every partner, teams played, seeds and best finishes. Slower'),
      meleeOption('Only count Melee doubles sets and placements'),
      PRIVATE,
    ],
  },
  {
    name: 'characters',
    description: 'Characters a player has reported in Ultimate or Melee',
    options: [
      ...WHO,
      gameOption('Ultimate or Melee, leave out for whichever has more reported. Melee adds Slippi ranked picks'),
      verboseOption('Every other game they have characters reported in too, going further back. Slower'),
      PRIVATE,
    ],
  },
  {
    name: 'predict',
    description: 'Odds of beating another player',
    options: [
      ...MATCHUP,
      verboseOption('The full breakdown: how much each part counts, with bars and how sure the odds are'),
      meleeOption('Melee odds instead of Ultimate, plus Slippi ranks which count toward them'),
      sinceOption(), VENUE, PRIVATE,
    ],
  },
  {
    name: 'slippi',
    description: 'Slippi ranked: a watchlist with rank change and season wrap-up posts, rank cards and a leaderboard',
    options: [
      sub('add', 'Add yourself to the watchlist, or anyone if you\'re a TO. Rank changes get posted here', [
        text('code', 'Your connect code like ABCD#123, or leave out to find it on your start.gg', { max_length: 60 }),
        member('user', 'Member whose code it is. Leave out for yours, except a TO\'s typed code, which is nobody\'s'),
      ]),
      sub('remove', 'Take yourself off the watchlist, or anyone if you\'re a TO', [
        text('player', 'Player on the watchlist, leave out for yourself', { autocomplete: true }),
      ]),
      sub('rank', 'Rank, rating, record, characters and past seasons', [
        text('player', 'Player on the watchlist or any connect code. Leave out for yourself', { autocomplete: true }),
      ]),
      sub('leaderboard', 'Everyone on the watchlist, best rank first', [yesNo('hide_inactive', 'Hide players with no ranked sets this season')]),
    ],
  },
  { name: 'sama-status', description: 'Uptime, latest version and the last start.gg and Slippi checks' },
  { name: 'bracket-path', description: 'Bracket links for tracked tournaments. From 30 min before the start to 6 hours after the end' },
  { name: 'stream_link', description: 'Stream links for tournaments live or starting soon. Tracked ones, or with tracked players' },
  {
    name: 'who-registered',
    description: 'Who in this server is registered for a tournament. Goes by the Discord on their start.gg',
    options: [KNOWN_TOURNAMENT, yesNo('by_event', 'Each event with who\'s in it, instead of each person with their events')],
  },
  {
    name: 'registration-warn',
    description: 'Warn someone who isn\'t registered for a tournament yet. No ping if they are, or got one in 12h',
    options: [KNOWN_TOURNAMENT, member('user', 'Who to check', REQUIRED)],
  },
  ...Object.values(funCommands).map((fun) => ({ name: fun.name, description: fun.description ?? fun.line })),
  {
    name: 'feedback',
    description: 'Tell whoever runs the bot about a bug, an idea or wrong data',
    options: [
      text('type', 'What it\'s about', { required: true, choices: choicesOf(FEEDBACK_TYPES) }),
      text('message', 'What to say. For wrong data, include the player or tournament', { required: true, max_length: 1000 }),
    ],
  },
  {
    name: 'samai',
    description: 'Ask sam.ai one question, with an optional picture. It doesn\'t remember past ones',
    options: [
      // the most sam.ai reads of a message
      text('prompt', 'What to ask sam.ai. Leave out with only a picture', { max_length: 4000 }),
      picture('image', 'A picture for sam.ai to comment on'),
      yesNo('link', 'Just get the sam.ai site link. Any prompt or image is ignored and not sent'),
    ],
  },
  {
    name: 'ask-me',
    description: 'Ask about players, matchups, Buffalo stats or how to use the bot',
    options: [text('prompt', 'What to ask, like how often did Tea attend or how do I beat Snake', { required: true, max_length: 2000 })],
  },
  { name: 'view_pfp', description: 'My profile picture, full size' },
  // these don't count toward the 100, discord allows 5 more of them
  { type: ApplicationCommandType.User, name: MEMBER_H2H },
  { type: ApplicationCommandType.User, name: MEMBER_SCOUT },
];

// the commands this server has on, without the subcommands that are off. each subcommand goes by its own switch, and a
// command whose subcommands are all off goes too
function availableCommands(list = commands, path = '') {
  const shown = list.filter(({ name, options }) => (options?.some(isSub) || commandsOn(groupOf(path + name))) && shownHere(path, name));
  return shown.flatMap((item) => {
    if (!item.options) return [item];
    const options = availableCommands(item.options, `${path}${item.name} `);
    return !options.length && item.options.some(isSub) ? [] : [{ ...item, options }];
  });
}

// guild registration uses the same saved switches as the handlers, in this server's language
const registeredCommands = () => commandsFor(availableCommands(), language());

// how /help and the dashboard group the commands, by how their names start. a new command left out of here shows
// under Other, which a test fails on
const AREAS = [
  ['Setup', [
    'help', 'feedback', 't-o pause', 't-o auto-posts', 't-o standings', 't-o schedule', 't-o channels', 't-o feature-select', 't-o role',
    't-o cleanup', 'sama-status', 'socials', 't-o socials',
  ]],
  ['Players', ['player-track', 't-o saved-list', 'notification-settings']],
  ['Tournaments', ['today', 't-o tournament', 'tracked-upcoming', 'bracket-path', 'stream_link', 'who-registered', 'registration-warn']],
  ['Buffalo', ['local-leaderboard', 'upsets', 'random-stat', 'buffalo-data']],
  ['Stats', [
    'my-stats', 'profile', 'stats', 'rivals', 'milestones', 'compare', 'wrapped', 'recent', 'run', 'progress', 'h2h', 'predict', 'scout',
    'doubles', 'characters',
  ]],
  ['Slippi', ['slippi']],
  ['Matchmaking', ['matchmaking']],
  ['Smash helper', ['ask-me']],
  ['Fun', ['samai', 'view_pfp', ...Object.keys(funCommands)]],
];
const areaOf = (name) => AREAS.find(([, starts]) => starts.some((start) => name === start || name.startsWith(`${start} `)))?.[0] ?? 'Other';

// every slash command and subcommand as one entry, named "t-o tournament add" like commandName in access.js,
// in the order of those groups. the Apps menu ones are /h2h and /scout on a member, so they're left out
function commandList(list = commands) {
  const flatten = (item, before = []) => {
    const path = [...before, item.name];
    const options = item.options ?? [];
    const subs = options.filter(isSub);
    if (subs.length) return subs.flatMap((each) => flatten(each, path));
    const name = path.join(' ');
    return [{ name, path, description: item.description, options, area: areaOf(name) }];
  };
  const order = [...AREAS.map(([area]) => area), 'Other'];
  return list.filter((each) => !each.type).flatMap((command) => flatten(command))
    .sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area));
}

export { AREAS, COMMAND_GROUPS, availableCommands, commandList, commands, registeredCommands };
