import { createHmac } from 'node:crypto';
import { guildIds, inGuildContext, isMultiGuild, save, state } from '../store.js';
import { hasWebsite, masterKey } from '../message-settings.js';
import { DEFAULT_RECAP_SCHEDULE } from '../stats/reports.js';

// how much the bot gets used, as totals per day for the website's usage pages. with no website, commands don't get
// counted, only what claude costs, which has a limit. nobody's name, id, options or messages are kept: people are only
// here to be counted once, as a code made from their id and a key, so the saved file alone can't say who one is
const KEEP_DAYS = 35;
const DAY_MS = 86_400_000;
const SHOWN_DAYS = 30;
const HISTORY_DAYS = 14;
const TOP_COMMANDS = 10;
// seconds. an answer counts under the first one it fits, which is enough to say how long 95% took without keeping every time
const WITHIN = [1, 2, 3, 5, 8, 15, 30, 60, 120, 300, 900];

// dollars per million tokens, from platform.claude.com/docs/en/about-claude/pricing on 2026-12-21. long is how many
// times as much a model charges once one prompt passes LONG_PROMPT tokens
export const PRICES = {
  'claude-sonnet-5-5': { input: 2, output: 10, write: 2.5, read: 0.1, long: 1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, write: 0.125, read: 0.01, long: 5 },
};
const LONG_PROMPT = 100_000;
const WEB_SEARCH = 0.01;

// a day is buffalo's, so one evening's bracket doesn't land on two
const buffaloDay = new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_RECAP_SCHEDULE.timezone });
export const dayOf = (at) => buffaloDay.format(at);
const daysBefore = (day, days) => new Date(Date.parse(day) - days * DAY_MS).toISOString().slice(0, 10);

// when a day starts there. midnight is 4 or 5 hours behind utc's, whichever side of daylight saving it's on
const startOf = (day) => [4, 5].map((hours) => Date.parse(day) + hours * 3_600_000)
  .find((at) => dayOf(at) === day && dayOf(at - 1) < day);

const sum = (list, value) => list.reduce((total, each) => total + value(each), 0);

function addTo(totals, more) {
  for (const [key, value] of Object.entries(more)) totals[key] = (totals[key] ?? 0) + value;
}

export function dropOldDays(days, now) {
  const oldest = daysBefore(dayOf(now), KEEP_DAYS);
  for (const day of Object.keys(days)) if (day < oldest) delete days[day];
}

function today(days, fresh, now) {
  dropOldDays(days, now);
  return days[dayOf(now)] ??= fresh;
}

const opsToday = (now) => {
  state.ops.since ??= now;
  return today(state.ops.days ??= {}, { up: 0, limited: 0, ai: {} }, now);
};

// whoever runs the bot, or the team owner for an app a team owns
export const ownerId = (client) => client?.application?.owner?.ownerId ?? client?.application?.owner?.id;

export const personCode = (userId) => createHmac('sha256', masterKey() || process.env.DISCORD_CLIENT_SECRET)
  .update(String(userId)).digest('base64url').slice(0, 12);

// a server's counts for today
const serverToday = (now) => today(state.usage, { commands: {}, within: {}, people: [] }, now);

function addRun({ userId, name, ms, requests = 0, failed = false }, now) {
  const day = serverToday(now);
  addTo(day.commands[name] ??= {}, { runs: 1, failed: Number(failed), ms, requests });
  addTo(day.within, { [WITHIN.find((seconds) => ms <= seconds * 1000) ?? 'more']: 1 });
  const person = personCode(userId);
  if (!day.people.includes(person)) day.people.push(person);
  save();
}

// one finished command, button press or answered mention. the owner's own don't count, and neither does anything run on
// the website, which never comes through here
export function countRun({ client, guildId, ...run }, now = Date.now()) {
  if (!hasWebsite() || !guildId || run.userId === ownerId(client)) return;
  // a command still going when its server's data was deleted would save the server again
  if (isMultiGuild() && !guildIds().includes(guildId)) return;
  try {
    inGuildContext(guildId, () => addRun(run, now));
  } catch (err) {
    // counting is never why a command fails
    console.error('couldn\'t count a command:', err.message);
  }
}

// one automatic post that went out, in the server this runs in, however many messages it took. whoever sent it saves right
// after. days from before 2026-12-26 have no posts
export function countPost(type, now = Date.now()) {
  if (hasWebsite()) addTo(serverToday(now).posts ??= {}, { [type]: 1 });
}

// once a minute while the bot runs: whether discord had it online, and how often start.gg said to slow down since the last
// one. it goes out with the next save, since a save of its own would rewrite the whole file every minute
export function countMinute({ online, limited }, now = Date.now()) {
  if (hasWebsite()) addTo(opsToday(now), { up: Number(online), limited });
}

// what one claude answer cost in dollars. a model with no price here only costs its web searches
function priceOf(model, usage) {
  const searches = (usage.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH;
  const price = PRICES[model];
  if (!price) return searches;
  const { input_tokens: input = 0, output_tokens: output = 0 } = usage;
  const read = usage.cache_read_input_tokens ?? 0;
  const write = usage.cache_creation_input_tokens ?? 0;
  const tokens = input * price.input + output * price.output + write * price.write + read * price.read;
  const isLong = input + write + read > LONG_PROMPT;
  return (tokens / 1_000_000) * (isLong ? price.long : 1) + searches;
}

// adds up claude's answers by model, and under each model by kind: fun posts, or everything else
export function countAnswer(model, usage = {}, now = Date.now(), kind = 'other') {
  const answer = { answers: 1, cost: priceOf(model, usage) };
  const total = opsToday(now).ai[model] ??= { answers: 0, cost: 0 };
  // what a day counted before there were kinds goes under other, so the parts still add up
  total.kinds ??= total.answers ? { other: { answers: total.answers, cost: total.cost } } : {};
  addTo(total.kinds[kind] ??= {}, answer);
  addTo(total, answer);
}

// each post's count over these days
export function postTotals(days) {
  const posts = {};
  for (const day of days) addTo(posts, day.posts ?? {});
  return posts;
}

// each command's totals over these days, busiest first
export function commandTotals(days) {
  const commands = {};
  for (const [name, totals] of days.flatMap((day) => Object.entries(day.commands))) addTo(commands[name] ??= { name }, totals);
  return Object.values(commands).sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name));
}

// how many seconds 95% of the runs took at most, or 'more' past the longest one counted
function mostWithin(days, runs) {
  const within = {};
  for (const day of days) addTo(within, day.within);
  let counted = 0;
  for (const seconds of WITHIN) {
    counted += within[seconds] ?? 0;
    if (counted >= runs * 0.95) return seconds;
  }
  return 'more';
}

// the share of the minutes since counting started that the bot was online, or null before there's a whole one
function onlineShare(days, now) {
  const { since = now, days: ops = {} } = state.ops;
  const minutesIn = (day) => {
    const ends = Math.min(now, startOf(daysBefore(day, -1)));
    return Math.max(0, ends - Math.max(since, startOf(day))) / 60_000;
  };
  const expected = sum(days, minutesIn);
  return expected < 1 ? null : Math.min(1, sum(days, (day) => ops[day]?.up ?? 0) / expected);
}

const claudeCost = (day) => sum(Object.values(day?.ai ?? {}), ({ cost }) => cost);

// what claude has cost so far today, in every server together
export const spentToday = (now = Date.now()) => claudeCost(state.ops.days?.[dayOf(now)]);

function claudeTotals(days) {
  const models = {};
  const kinds = {};
  for (const [model, { answers, cost, kinds: split }] of days.flatMap(({ ai }) => Object.entries(ai))) {
    addTo(models[model] ??= { model, priced: Object.hasOwn(PRICES, model) }, { answers, cost });
    for (const [kind, part] of Object.entries(split ?? { other: { answers, cost } })) addTo(kinds[kind] ??= { kind }, part);
  }
  return {
    cost: sum(days, claudeCost),
    models: Object.values(models),
    kinds: [kinds.fun, kinds.other].filter(Boolean),
  };
}

const lastDays = (count, now) => Array.from({ length: count }, (_, i) => daysBefore(dayOf(now), i));
function savedIn(saved = {}, count, now) {
  const oldest = daysBefore(dayOf(now), count);
  return Object.keys(saved).filter((day) => day > oldest).map((day) => saved[day]);
}
// a server's days that the usage pages count
export const daysShown = (usage, now = Date.now()) => savedIn(usage, SHOWN_DAYS, now);
const runsIn = (day) => sum(Object.values(day?.commands ?? {}), ({ runs }) => runs);

// how much one server uses the bot, for the server this runs in. the codes for people stay here
export function usageReport(now = Date.now()) {
  // counting drops old days too, and this does it for a server nobody runs anything in
  dropOldDays(state.usage, now);
  const used = daysShown(state.usage, now);
  const people = (count) => new Set(savedIn(state.usage, count, now).flatMap((day) => day.people));
  // days each person used it, counted in one pass over the days instead of once per person
  const daysByPerson = new Map();
  for (const day of used) for (const person of day.people) daysByPerson.set(person, (daysByPerson.get(person) ?? 0) + 1);
  const commands = commandTotals(used);
  const runs = sum(commands, (command) => command.runs);
  return {
    runs,
    failed: sum(commands, (command) => command.failed),
    active: { today: people(1).size, week: people(7).size, month: people(SHOWN_DAYS).size },
    // someone counts as coming back once they've used it on 2 different days
    returning: [...daysByPerson.values()].filter((days) => days > 1).length,
    ms: runs ? sum(commands, (command) => command.ms) / runs : null,
    within: runs ? mostWithin(used, runs) : null,
    commands: commands.slice(0, TOP_COMMANDS),
    others: Math.max(0, commands.length - TOP_COMMANDS),
    posts: postTotals(used),
    days: lastDays(HISTORY_DAYS, now).map((day) => ({ day, runs: runsIn(state.usage[day]), people: state.usage[day]?.people.length ?? 0 })),
  };
}

// the whole bot's, for the people who run it
export function botUsage(now = Date.now()) {
  dropOldDays(state.ops.days ?? {}, now);
  const everywhere = isMultiGuild() ? guildIds().map((id) => state.guilds[id].usage) : [state.usage];
  const ops = savedIn(state.ops.days, SHOWN_DAYS, now);
  return {
    uptime: onlineShare(lastDays(SHOWN_DAYS, now), now),
    limited: sum(ops, (day) => day.limited),
    ...claudeTotals(ops),
    days: lastDays(HISTORY_DAYS, now).map((day) => ({
      day,
      runs: sum(everywhere, (usage) => runsIn(usage[day])),
      uptime: onlineShare([day], now),
      limited: state.ops.days?.[day]?.limited ?? 0,
      cost: claudeCost(state.ops.days?.[day]),
    })),
  };
}

// how many commands a server ran in the last 30 days, for the servers list
export const runsLately = (usage, now = Date.now()) => sum(daysShown(usage, now), runsIn);
