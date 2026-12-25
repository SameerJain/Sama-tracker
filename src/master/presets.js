import { DEFAULT_FUN_LIMITS, MESSAGE_TYPES, messageSettings } from '../message-settings.js';
import { refreshCommands } from '../commands/picker.js';
import { applySettings } from '../commands/settings.js';
import { secondsNow } from '../time.js';
import { atLeast } from './levels.js';

const TRIAL_SECONDS = 14 * 86400;

// these change the tournament feed and its commands, leaving personal choices and other features alone
const little = {
  name: 'Little server',
  groups: {
    stats: true, tournaments: true, tournament_tracking: true, matchmaking: true, pings: true, tracking: true, saved_list: true,
  },
  posts: {
    registration: true, top8: true, sets: true, streams: true, calls: true, next: true, starting: true, placements: true,
    recap: true, upcoming: true, weekly_results: true,
  },
  settings: { statReplies: 'both', startingList: 'tracked' },
};
const big = {
  name: 'Big server',
  groups: { ...little.groups, tracking: false, saved_list: false },
  posts: {
    ...little.posts, sets: false, streams: false, calls: false, next: false, starting: false, placements: false,
    recap: false, upcoming: false, weekly_results: false, saved_results: false, saved_weekly: false,
  },
  settings: { statReplies: 'private', startingList: 'members' },
};

// for showing the bot to a server without it getting in anyone's way: nothing posts by itself, no AI answers questions,
// and what's on works for anyone. stats, tournament lookups and slippi stay however they were
const trial = {
  name: 'Trial Mode',
  groups: {
    data: true, socials: true, feedback: true, fun: true, pfp: true, bills: true, sabres: true,
    ask: false, samai: false, tracking: false, saved_list: false, tournament_tracking: false, matchmaking: false, pings: false,
    setup: false,
  },
  posts: Object.fromEntries(Object.keys(MESSAGE_TYPES).map((type) => [type, false])),
  settings: {
    privateHelp: true, backOnline: false, sportsMainOnly: true, mentionsAnywhere: false, funLimits: DEFAULT_FUN_LIMITS,
  },
};

export const PRESETS = { little, big, trial };

export async function applyPreset({ preset: key, expires }, guildId, guild, { level }) {
  if (!guild?.commands || !Object.hasOwn(PRESETS, key)) return { error: 'Pick a connected server and a preset.' };
  // it's for the bot's owner to show the bot off with
  if (key === 'trial' && !atLeast(level, 'admin')) return { status: 403, error: "You can't change that here." };
  const { groups, posts, settings } = PRESETS[key];
  const untouched = messageSettings().commandsOff.filter((group) => !(group in groups));
  const off = Object.keys(groups).filter((group) => !groups[group]);
  // another preset ends a trial
  const trialEnds = key === 'trial' && expires === true ? secondsNow() + TRIAL_SECONDS : null;
  applySettings({ changes: { ...posts, ...settings, commandsOff: [...untouched, ...off], trialEnds } });
  return { registered: await refreshCommands(guild) };
}
