import { ApplicationCommandOptionType as Option, ChannelType } from 'discord.js';
import { MELEE, ULTIMATE } from '../startgg/index.js';
import { PERIODS } from '../stats/reports.js';

// short ways to write a command's options, and the games and feedback types they offer. definitions.js puts them together

const option = (type) => (name, description, more) => ({ type, name, description, ...more });
const text = option(Option.String);
const yesNo = option(Option.Boolean);
const whole = option(Option.Integer);
const number = option(Option.Number);
const member = option(Option.User);
const role = option(Option.Role);
const picture = option(Option.Attachment);

const channel = (name, description) => option(Option.Channel)(name, description, { channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement] });

const sub = (name, description, options) => ({ type: Option.Subcommand, name, description, ...(options && { options }) });
const subGroup = (name, description, options) => ({ type: Option.SubcommandGroup, name, description, options });
const isSub = ({ type }) => type === Option.Subcommand || type === Option.SubcommandGroup;

// saved value to shown name, the way discord takes them
const choicesOf = (names) => Object.entries(names).map(([value, name]) => ({ name, value }));
const labelsOf = (entries) => choicesOf(Object.fromEntries(Object.entries(entries).map(([value, { label }]) => [value, label])));

// /characters game choices. left out, it goes with whichever has more reported
const PICKABLE_GAMES = [{ id: ULTIMATE, displayName: 'Ultimate' }, { id: MELEE, displayName: 'Melee' }];

// a role per game that people give themselves and anyone can ping, keyed by the game option's value.
// role is the name it gets made with
const MATCHMAKING = {
  ult: { label: 'Ultimate', role: 'Ultimate Matchmaking' },
  melee: { label: 'Melee', role: 'Melee Matchmaking' },
};

// every game at once, for /matchmaking channel only. never saved, it stands for each key of MATCHMAKING
const ALL_GAMES = 'all';

// what /feedback can be about. the website shows them by these names too
const FEEDBACK_TYPES = { bug: 'Bug', feature: 'Feature request', incorrect: 'Incorrect data', general: 'General feedback' };

const gameOption = (description = 'Ultimate if left out') => whole('game', description, {
  choices: PICKABLE_GAMES.map(({ id, displayName }) => ({ name: displayName, value: id })),
});

function matchmakingGame(description, { all = false } = {}) {
  const choices = labelsOf(MATCHMAKING);
  if (all) choices.push({ name: 'All games', value: ALL_GAMES });
  return text('game', description, { required: true, choices });
}

const periodOption = (description, periods = Object.keys(PERIODS)) => text('period', description, {
  choices: periods.map((value) => ({ name: PERIODS[value], value })),
});

const playerOption = (description) => text('player', description, { required: true, autocomplete: true });

// left out means whoever ran the command
const optionalPlayer = (description, name = 'player') => text(name, description, { required: false, autocomplete: true });

// an on or off switch. left out means leave it as it is
const switchOption = (name, description) => text(name, description, { choices: choicesOf({ on: 'on', off: 'off' }) });

// a post on the saved list or everyone tracked. left out means leave it as it is
const scopeOption = (name, description) => text(name, description, {
  choices: choicesOf({ list: 'Saved list only', everyone: 'Everyone tracked' }),
});

const verboseOption = (description) => yesNo('verbose', description);
const meleeOption = (description) => yesNo('melee', description);
const sinceOption = (description = 'Only count sets since this date, like 2026-01-01') => text('since', description);

const VENUE = text('venue', 'Only offline or online tournaments, leave out for both', {
  choices: choicesOf({ offline: 'Offline only', online: 'Online only' }),
});
const PRIVATE = yesNo('private', 'Only show the answer to you (ignored when stat answers are set to public)');

export {
  text, yesNo, whole, number, member, role, picture, channel, sub, subGroup, isSub, choicesOf, labelsOf, gameOption, matchmakingGame, periodOption,
  playerOption, optionalPlayer, switchOption, scopeOption, verboseOption, meleeOption, sinceOption, VENUE, PRIVATE,
  PICKABLE_GAMES, MATCHMAKING, ALL_GAMES, FEEDBACK_TYPES,
};
