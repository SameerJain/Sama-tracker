import { guildIds, inGuildContext, isMultiGuild, state } from '../store.js';
import { AI_GROUPS, SWITCHES, aiAllowed, messageSettings, switchedOn } from '../message-settings.js';
import { COMMAND_GROUPS, groupOf } from '../commands/groups.js';
import { language } from '../i18n/index.js';
import { servers } from './bot.js';
import { COMMANDS } from './commands.js';
import { commandTotals, daysShown, postTotals } from './usage.js';

// what servers switch on and pick, and what gets used, all of them together, for the bot's owner. only counts, never whose

// a report's buttons and @mentions count for the feature they belong to
const featureOf = (name) => (name === '@mention' ? 'ask' : groupOf(name.replace(/ button$/, '')));

// what this server picked for each setting worth comparing
function picks() {
  const { statReplies, threads, startingList, regReminders, setColors, webOnly, privateHelp, mentionsAnywhere, backOnline } = messageSettings();
  return {
    language: language(),
    statReplies,
    threads,
    startingList,
    regReminders,
    setColors: Boolean(setColors),
    webOnly,
    privateHelp: Boolean(privateHelp),
    mentionsAnywhere: Boolean(mentionsAnywhere),
    backOnline: backOnline !== false,
  };
}

// one server's switches and picks, for the server this runs in
function chosen() {
  const { commandsOff } = messageSettings();
  const isOn = (group) => !commandsOff.includes(group) && (!AI_GROUPS.includes(group) || aiAllowed());
  return { groups: Object.keys(COMMAND_GROUPS).filter(isOn), posts: Object.keys(SWITCHES).filter(switchedOn), picks: picks() };
}

// how many servers picked each value, most first
function tally(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

// the last 30 days. switches and picks are from the servers the bot is in now, and the counts are from every one it has data for
export function popularity(now = Date.now()) {
  const here = servers().filter((server) => server.here).map(({ id }) => inGuildContext(id, chosen));
  const usage = (isMultiGuild() ? guildIds().map((id) => state.guilds[id].usage) : [state.usage]).map((each) => daysShown(each, now));
  const commands = commandTotals(usage.flat());
  const sent = postTotals(usage.flat());
  const usedIn = (name) => usage.filter((days) => days.some((day) => Object.hasOwn(day.commands, name))).length;
  const runsOf = (group) => commands.filter(({ name }) => featureOf(name) === group).reduce((total, { runs }) => total + runs, 0);
  const row = (kind, used) => ([name, { label }]) => ({ name, label, on: here.filter((server) => server[kind].includes(name)).length, used: used(name) });
  const busiest = (a, b) => b.used - a.used || b.on - a.on || a.label.localeCompare(b.label);
  return {
    servers: here.length,
    commands: commands.map(({ name, runs, failed }) => ({ name, runs, failed, servers: usedIn(name) })),
    unused: COMMANDS.map(({ name }) => name).filter((name) => !commands.some((command) => command.name === name)),
    groups: Object.entries(COMMAND_GROUPS).map(row('groups', runsOf)).sort(busiest),
    posts: Object.entries(SWITCHES).map(row('posts', (type) => sent[type] ?? 0)).sort(busiest),
    picks: here.length ? Object.keys(here[0].picks).map((key) => ({ key, values: tally(here.map((server) => server.picks[key])) })) : [],
  };
}
