import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ApplicationCommandOptionType as Option, MessageFlags } from 'discord.js';
import { flushSave, guildLocal, inGuildContext, isMultiGuild, postsChannelId, save, state } from './store.js';
import { deployLatest, rollbackDeployment } from './railway.js';
import { CHANNEL_AREAS, LIST_POSTS, MESSAGE_TYPES, STARTING_LISTS, STAT_REPLY_MODES, SWITCH_ABOUT, THREAD_MODES, messageSettings, savedList } from './message-settings.js';
import { serverAccounts } from './accounts.js';
import { tournamentSlug } from './commands/registration.js';
import * as startgg from './startgg.js';
import { checkDmReminders, checkRegReminders, checkTournaments, newTracked } from './tracker.js';
import { COMMAND_GROUPS, commands, notificationOption } from './commands/definitions.js';
import { applySettings, refreshCommands } from './commands/settings.js';
import { handleAutocomplete, handleButton, handleCommand } from './commands/index.js';
import { inTurn } from './commands/turns.js';
import { failureMessage } from './commands/shared.js';
import { funCommands } from './fun/index.js';
import { masterScript } from './master-page.js';

// closed master web view. same pattern as sam.ai's admin page: one password kept in the env,
// sent as Authorization: Bearer, checked on every API call. the page itself holds no data.
export const masterKey = (env = process.env) => env.MASTER_KEY ?? env.ADMIN_SECRET ?? '';

// wrong passwords per caller, so the public port can't be used to guess MASTER_KEY. railway's edge sets x-real-ip
// to the caller's address and replaces any copy they send. 10 misses in 15 minutes locks that address out until
// the oldest one ages out, the right password included, so guessing stays slow either way
const MISS_LIMIT = 10;
const MISS_WINDOW_MS = 15 * 60 * 1000;
// past this many addresses the oldest go, so made-up addresses off railway can't grow memory
const MISS_ADDRESSES = 5000;
const misses = new Map();
const callerOf = (req) => String(req.headers?.['x-real-ip'] ?? req.socket?.remoteAddress ?? 'unknown');

// ms until this caller can try again, or 0
export function lockedFor(caller, now = Date.now()) {
  const recent = (misses.get(caller) ?? []).filter((at) => at > now - MISS_WINDOW_MS);
  if (recent.length) misses.set(caller, recent);
  else misses.delete(caller);
  return recent.length >= MISS_LIMIT ? recent[0] + MISS_WINDOW_MS - now : 0;
}

function noteMiss(caller, now = Date.now()) {
  misses.set(caller, [...(misses.get(caller) ?? []), now]);
  while (misses.size > MISS_ADDRESSES) misses.delete(misses.keys().next().value);
}

export const forgetMisses = () => misses.clear();

export function masterAuthorized(req, env = process.env) {
  const key = masterKey(env);
  if (!key) return false;
  // same length first so the compare itself leaks nothing about the key
  const got = Buffer.from(String(req.headers?.authorization ?? ''));
  const want = Buffer.from(`Bearer ${key}`);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// the logged in discord client, for server names, channels, roles and members. index.js hands it over once live
let client = null;
export const setMasterClient = (value) => { client = value; };

const FUN = Object.values(funCommands).map((fun) => fun.name);
// these only make sense as a post in the channel: a ping for someone, or a fun post taken off its made-ahead queue.
// so the page posts them in the bot channel for real, where every other command's answer stays on the page
const POSTS = new Set(['matchmaking search', 'registration-warn', ...FUN]);

// every feature the bot has, in the order they're usually listed, each with its /t-o feature-select command group and its
// /t-o auto-posts and /t-o standings switches, so one row on the page turns a whole feature on or off. every group and every
// post switch is in here once, which the test checks
const FEATURES = [
  { label: 'Meme posts', group: 'fun' },
  { label: 'sam.ai', group: 'samai' },
  { label: 'Smash helper', group: 'ask' },
  { label: 'Player tracking', group: 'tracking' },
  { label: 'Saved list', group: 'saved_list' },
  { label: 'Tournament tracking', group: 'tournament_tracking' },
  { label: 'Pings', group: 'pings' },
  { label: 'Data pages', group: 'data' },
  { label: 'Socials', group: 'socials' },
  { label: 'Matchmaking', group: 'matchmaking' },
  { label: 'Slippi ranked', group: 'slippi', posts: ['slippi'] },
  { label: 'Discord events', posts: ['events'] },
  { label: 'Stat lookups', group: 'stats' },
  { label: 'Set results', posts: ['sets'] },
  { label: 'Stream notifications', posts: ['streams'] },
  { label: 'Registration reminders and DMs', posts: ['registration'] },
  { label: 'Tournament lookups', group: 'tournaments' },
  { label: 'Match calls and next opponents', posts: ['calls', 'next'] },
  { label: 'Tournament starting', posts: ['starting'] },
  { label: 'Placements and top 8s', posts: ['placements', 'top8'] },
  { label: 'Standings', posts: ['saved_results', 'weekly_results', 'saved_weekly'] },
  { label: 'Weekly recap for tracked players', posts: ['recap'] },
  { label: 'Upcoming this week', posts: ['upcoming'] },
  { label: 'Bills', group: 'bills', posts: ['bills'] },
  { label: 'Sabres', group: 'sabres', posts: ['sabres'] },
  { label: 'Bot status and updates', group: 'status', posts: ['updates'] },
];

// Presets change the tournament feed and its commands, leaving personal choices and other features alone.
function serverPreset(little) {
  return {
    name: little ? 'Little server' : 'Big server',
    groups: { stats: true, tournaments: true, tournament_tracking: true, matchmaking: true, pings: true, tracking: little, saved_list: little },
    posts: {
      registration: true, top8: true, sets: little, streams: little, calls: little, next: little,
      starting: little, placements: little, recap: little, upcoming: little, weekly_results: little,
      ...(!little && { saved_results: false, saved_weekly: false }),
    },
    statReplies: little ? 'both' : 'private',
    startingList: little ? 'tracked' : 'members',
  };
}
const PRESETS = { little: serverPreset(true), big: serverPreset(false) };

async function applyPreset(id, key) {
  const guild = client?.guilds.cache.get(id);
  if (!guild?.commands || !Object.hasOwn(PRESETS, key)) return { error: 'Pick a connected server and a preset.' };
  const { groups, posts, statReplies, startingList } = PRESETS[key];
  const off = new Set(messageSettings().commandsOff);
  for (const [group, on] of Object.entries(groups)) {
    if (on) off.delete(group);
    else off.add(group);
  }
  applySettings({ changes: { ...posts, statReplies, startingList, commandsOff: [...off] } });
  return { registered: await refreshCommands(guild) };
}

// how the page groups the commands, by how their names start. a new command left out of here shows under Other,
// which the test fails on
const AREAS = [
  ['Setup', ['t-o auto-posts', 't-o standings', 't-o schedule', 't-o channels', 't-o feature-select', 't-o role', 't-o cleanup', 'sama-status', 'help', 'data', 'socials', 't-o socials']],
  ['Players', ['player-track', 't-o saved-list', 'notification-settings']],
  ['Tournaments', ['t-o tournament', 'tracked-upcoming', 'bracket-path', 'stream_link', 'who-registered', 'registration-warn']],
  ['Stats', ['profile', 'stats', 'recent', 'run', 'progress', 'h2h', 'predict', 'scout', 'doubles', 'characters']],
  ['Slippi', ['slippi']],
  ['Matchmaking', ['matchmaking']],
  ['Smash helper', ['ask-me']],
  ['Fun', ['samai', 'view_pfp', ...FUN]],
];
const areaOf = (name) => AREAS.find(([, starts]) => starts.some((start) => name === start || name.startsWith(`${start} `)))?.[0] ?? 'Other';

// every slash command and subcommand as one entry, named "t-o tournament add" like commandName in commands/index.js,
// in the page's groups. the Apps menu ones are /h2h and /scout on a member, which the page has as they are
function runnable() {
  const flat = [];
  const walk = (path, item) => {
    const subs = (item.options ?? []).filter((option) => option.type === Option.Subcommand || option.type === Option.SubcommandGroup);
    if (subs.length) for (const sub of subs) walk([...path, sub.name], sub);
    else flat.push({ name: path.join(' '), path, description: item.description, options: item.options ?? [] });
  };
  for (const command of commands.filter((each) => !each.type)) walk([command.name], command);
  const order = [...AREAS.map(([area]) => area), 'Other'];
  return flat.map((entry) => ({ ...entry, area: areaOf(entry.name), posts: POSTS.has(entry.name) }))
    .sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area));
}
const COMMANDS = runnable();
// what the page says it covers: every slash command, and the Apps menu ones it has as /h2h and /scout
const COVERS = { slash: commands.filter((each) => !each.type).length, menus: commands.filter((each) => each.type).map((each) => each.name) };

// read-only snapshot of one server. inside the guild so the state proxy reads that server's copy.
// structuredClone so the page can't hold (or change) the live objects
function readSnapshot() {
  return structuredClone({
    channelId: postsChannelId(),
    areaChannels: state.channels,
    settings: messageSettings(),
    notificationOptions: COMMANDS.find((entry) => entry.name === 'notification-settings').options.filter(({ name }) => notificationOption(name)).map(({ name }) => name),
    players: state.players,
    links: state.links,
    slippi: state.slippi,
    savedList: savedList(),
    tournaments: state.tournaments,
    pings: {
      calls: state.callPings,
      next: state.nextPings,
      streams: state.streamPings,
      registration: state.regPings,
      dm_registration: state.regDmPings,
      dm_start: state.startDmPings,
    },
    toRole: state.toRole,
    emergency: state.emergency,
    socials: state.socials,
    threads: state.threads,
    discordEvents: state.discordEvents,
    matchmaking: state.matchmaking,
    matchmakingChannels: state.matchmakingChannels,
    buttons: state.buttons,
    nextPosts: state.nextPosts,
    resultPosts: state.resultPosts,
    callPosts: state.callPosts,
    askHistory: state.askHistory.filter((entry) => entry?.kind === 'ask-me' || entry?.kind === 'mention'),
    deploy: state.deploy,
  });
}

// the entry first, like inGuild does for a command, or a server that never saved anything reads the root's lists
function withGuild(guildId, fn) {
  return inGuildContext(guildId, fn);
}

// every server the bot serves, by name: the saved ones and any it joined since, or GUILD_ID in a single-server build
export function masterServers() {
  const ids = isMultiGuild() ? new Set([...Object.keys(state.guilds), ...(client?.guilds.cache.keys() ?? [])]) : [process.env.GUILD_ID].filter(Boolean);
  return [...ids].map((id) => ({ id, name: client?.guilds.cache.get(id)?.name ?? id }));
}

// only a server the bot knows, else the default. anything else, like __proto__,
// falls back instead of reading or making a junk entry
function knownGuild(guildId) {
  const ids = masterServers().map(({ id }) => id);
  return guildId != null && ids.includes(guildId) ? guildId : ids[0] ?? null;
}

// what the page's pickers offer: the server's text channels, roles and members. people come from the
// snapshot's start.gg side plus these members, so a User box takes a discord name as well as a tag or an id
function pickers(guild) {
  const channels = [...(guild?.channels.cache.values() ?? [])].filter((channel) => channel.isTextBased?.() && !channel.isThread?.());
  const roles = [...(guild?.roles.cache.values() ?? [])].filter((role) => role.id !== guild.id);
  const members = [...(guild?.members?.cache?.values() ?? [])].map((member) => ({
    id: member.id ?? member.user?.id,
    name: member.displayName ?? member.nickname ?? member.user?.username ?? member.user?.displayName ?? member.id,
  })).filter((member) => member.id);
  return {
    channels: channels.map(({ id, name, type }) => ({ id, name, type })),
    roles: roles.map(({ id, name }) => ({ id, name })),
    members,
  };
}

export function masterSnapshot(guildId) {
  const current = knownGuild(guildId);
  const data = withGuild(current, readSnapshot);
  return {
    servers: masterServers(), current, multi: isMultiGuild(), commands: COMMANDS, covers: COVERS,
    switches: MESSAGE_TYPES, threadModes: THREAD_MODES, startingLists: STARTING_LISTS, statReplyModes: STAT_REPLY_MODES, channelAreas: CHANNEL_AREAS,
    groups: COMMAND_GROUPS, presets: PRESETS, features: FEATURES, about: SWITCH_ABOUT, listPosts: LIST_POSTS,
    botId: client?.user?.id, memberCount: client?.guilds.cache.get(current)?.memberCount,
    railwayProject: process.env.RAILWAY_PROJECT_ID, railwayReady: Boolean(process.env.RAILWAY_TOKEN), uptime: Math.floor(process.uptime()),
    ...pickers(client?.guilds.cache.get(current)), ...data,
  };
}

// someone the bot knows, by the start.gg tag the page lists them under or a server member's discord name,
// so a User box takes either as well as an id
async function userByTag(raw, guild) {
  const want = String(raw).trim().toLowerCase();
  const ids = [
    ...Object.values(state.players).filter((player) => player.discordId && player.tag?.toLowerCase() === want).map((player) => player.discordId),
    ...Object.entries(state.links).filter(([, player]) => player.tag?.toLowerCase() === want).map(([id]) => id),
  ];
  for (const id of ids) {
    const user = await client?.users.fetch(id).catch(() => null);
    if (user) return user;
  }
  // otherwise a member of this server by their discord name
  for (const member of guild?.members?.cache?.values() ?? []) {
    const user = member.user ?? (member.id ? { id: member.id } : null);
    const names = [member.displayName, member.nickname, user?.username, user?.displayName].filter(Boolean);
    if (user && names.some((name) => String(name).toLowerCase() === want)) return user;
  }
  return null;
}

// discord checks every option against its definition before a handler sees it, and the handlers count on that, like
// /t-o auto-posts saving threads as it comes. so the page's values get the same checks here, and user, channel and role
// ids become the objects discord would send. a User box also takes a start.gg tag or a server member's discord
// name, the way the people list shows them
async function readOption(option, raw, guild) {
  const bad = new Error(`${option.name} can't be ${String(raw).slice(0, 60)}`);
  let value = raw;
  let member = null;
  if (option.type === Option.Boolean) {
    if (typeof raw !== 'boolean') throw bad;
  } else if (option.type === Option.String) {
    value = String(raw);
    if (value.length > (option.max_length ?? 6000)) throw bad;
  } else if (option.type === Option.Integer || option.type === Option.Number) {
    value = Number(raw);
    if (!Number.isFinite(value) || (option.type === Option.Integer && !Number.isInteger(value))) throw bad;
    if (value < (option.min_value ?? -Infinity) || value > (option.max_value ?? Infinity)) throw bad;
  } else if (option.type === Option.User) {
    if (/^\d{17,20}$/.test(raw)) {
      value = await client?.users.fetch(raw).catch(() => null);
      if (!value) throw bad;
      member = await guild?.members.fetch(raw).catch(() => null) ?? null;
    } else {
      value = await userByTag(raw, guild);
      if (!value) throw bad;
      member = await guild?.members.fetch(value.id).catch(() => null) ?? null;
    }
  } else if (option.type === Option.Channel) {
    value = guild?.channels.cache.get(String(raw));
    if (!value || (option.channel_types && !option.channel_types.includes(value.type))) throw bad;
  } else if (option.type === Option.Role) {
    value = guild?.roles.cache.get(String(raw));
    if (!value) throw bad;
  } else {
    // an attachment is a picture already up on discord, by its link, since sam.ai only takes discord's own
    const { pathname } = /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\/\S+$/.test(raw) ? new URL(raw) : {};
    if (!pathname) throw new Error(`${option.name} needs a link to a picture in Discord`);
    const type = pathname.match(/\.(png|jpe?g|gif|webp)$/i)?.[1].toLowerCase();
    value = { url: raw, name: pathname.split('/').pop(), contentType: type ? `image/${type}` : '' };
  }
  if (option.choices && !option.choices.some((choice) => choice.value === value)) throw bad;
  return { value, member };
}

async function readOptions(entry, values) {
  const guild = client?.guilds.cache.get(guildIdNow()) ?? null;
  const read = {};
  const members = {};
  for (const option of entry.options) {
    const raw = values[option.name];
    if (raw === undefined || raw === null || raw === '') {
      if (option.required) throw new Error(`${option.name} is needed`);
      continue;
    }
    ({ value: read[option.name], member: members[option.name] } = await readOption(option, raw, guild));
  }
  return { read, members };
}

const guildIdNow = () => guildLocal.getStore() ?? masterServers()[0]?.id ?? null;

// the page acts as the bot's owner, or the team owner for an app a team owns
async function owner() {
  const app = client?.application;
  if (app && !app.owner) await app.fetch().catch(() => null);
  const id = app?.owner?.ownerId ?? app?.owner?.id;
  return (id && await client.users.fetch(id).catch(() => null)) ?? { id: id ?? 'master', bot: false, username: 'master', displayName: 'master' };
}

// a picture a reply uploads, like character art or a rank badge, as something the page can show. a link stays one
async function asPicture({ attachment, name }) {
  if (typeof attachment === 'string' && /^https?:\/\//.test(attachment)) return [name, attachment];
  const bytes = typeof attachment === 'string' ? await readFile(attachment) : attachment;
  return [name, `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`];
}

const isPrivate = (payload) => Boolean(payload?.flags & MessageFlags.Ephemeral);

// a reply as the page shows it. a field left out of an edit stays as it was, the way discord keeps it
async function shown(payload, into = {}) {
  const data = typeof payload === 'string' ? { content: payload } : payload ?? {};
  if ('content' in data) into.content = data.content;
  if ('embeds' in data) into.embeds = data.embeds.map((card) => card.toJSON?.() ?? card);
  if ('components' in data) {
    into.buttons = data.components.flatMap((row) => (row.toJSON?.() ?? row).components).map((button) => button.toJSON?.() ?? button)
      .map(({ custom_id: customId, label, url, disabled }) => ({ customId, label, url, disabled }));
  }
  if ('files' in data) into.files = Object.fromEntries(await Promise.all(data.files.map(asPicture)));
  return into;
}

// a stand-in for a discord interaction, so the page runs the bot's own handlers with their checks and wording.
// what they reply collects in messages instead of going to discord. master tells isTO to let the owner through
async function standIn({ entry, values = {}, customId = null, focused = null }) {
  const guild = client?.guilds.cache.get(guildIdNow()) ?? null;
  const { read, members } = entry ? await readOptions(entry, values) : { read: {}, members: {} };
  const user = await owner();
  const member = guild && await guild.members.fetch(user.id).catch(() => null);
  // a command that's a post goes to the bot channel for real, the way discord shows it, with a copy on the page
  const postsIn = entry?.posts ? guild?.channels.cache.get(postsChannelId() ?? '') : undefined;
  if (entry?.posts && !postsIn) throw new Error('This one posts in the bot channel, and this server hasn\'t picked one yet. Pick it with /t-o auto-posts channel first.');
  const sent = new Map();
  const messages = [];
  let current = null;
  // the deferred or replied thinking message, which deleteReply removes. a post a POSTS command sends in the
  // channel is its own message, so deleting the reply must leave it alone
  let initial = null;
  const keep = async (payload, extra) => {
    current = await shown(payload, extra);
    messages.push(current);
    return current;
  };
  // private replies stay on the page, like they'd only show to whoever ran it
  const post = async (into, payload) => {
    if (!postsIn || into.private) return;
    const old = sent.get(into);
    sent.set(into, await (old ? old.edit(payload) : postsIn.send(payload)));
    into.posted = postsIn.name;
  };
  const add = async (payload, extra = {}) => {
    const into = await keep(payload, { ...extra, ...(isPrivate(payload) && { private: true }) });
    await post(into, payload);
    return into;
  };
  // a button's own message, which more and Are you sure change in place
  const pressed = () => (current?.replaces ? current : keep({}, { replaces: true }));
  const get = (name) => read[name] ?? null;
  const interaction = {
    master: true, messages, choices: null,
    id: crypto.randomUUID(), guildId: guildIdNow(), guild, member, user, client: client ?? {},
    // only a post gets a channel, so a slow report can't go out in discord as a late answer
    channelId: postsIn?.id ?? null,
    channel: postsIn && { id: postsIn.id, isThread: () => false, send: async (payload) => sent.get(await add(payload)) },
    commandName: entry?.path[0] ?? null, customId, createdTimestamp: Date.now(),
    memberPermissions: { has: () => true },
    // nothing uploads, the browser loads start.gg's pictures from their links
    appPermissions: { has: () => false },
    deferred: false, replied: false, ephemeral: false,
    message: customId ? { id: 'master', content: null, embeds: [], components: [], flags: { has: () => false } } : undefined,
    isButton: () => Boolean(customId),
    options: {
      getSubcommandGroup: () => (entry?.path.length === 3 ? entry.path[1] : null),
      getSubcommand: () => (entry?.path.length > 1 ? entry.path.at(-1) : null),
      getString: get, getBoolean: get, getInteger: get, getNumber: get, getChannel: get, getRole: get, getUser: get,
      getAttachment: get,
      getMember: (name) => members[name] ?? null,
      getFocused: (full) => (full ? focused : focused?.value ?? ''),
    },
    reply: async (payload) => {
      Object.assign(interaction, { replied: true, ephemeral: isPrivate(payload) });
      const into = await add(payload);
      initial ??= into;
      return into;
    },
    deferReply: async (options) => {
      Object.assign(interaction, { deferred: true, ephemeral: isPrivate(options) });
      const into = await keep({}, isPrivate(options) ? { private: true } : {});
      initial ??= into;
      return into;
    },
    editReply: async (payload) => {
      const into = await shown(payload, current ?? await keep({}, {}));
      await post(into, payload);
      return into;
    },
    followUp: (payload) => add(payload),
    fetchReply: async () => sent.get(current),
    deleteReply: async () => {
      const target = initial ?? current;
      await sent.get(target)?.delete();
      if (target && messages.includes(target)) messages.splice(messages.indexOf(target), 1);
      if (current === target) current = null;
      if (initial === target) initial = null;
    },
    deferUpdate: async () => {
      interaction.deferred = true;
      await pressed();
    },
    update: async (payload) => {
      interaction.replied = true;
      return shown(payload, await pressed());
    },
    respond: async (choices) => { interaction.choices = choices; },
  };
  return interaction;
}

// a command, button press or autocomplete, the way index.js runs them for discord, through the same turns
async function answer(request, handler) {
  let interaction;
  try {
    interaction = await standIn(request);
  } catch (err) {
    return { error: err.message };
  }
  if (request.focused) {
    await handler(interaction);
    return { ok: true, choices: interaction.choices ?? [] };
  }
  // shortcut: the page waits on one request, so a report slower than the host's request timeout still runs but its
  // reply never reaches the page. stream the replies to the page if long verbose reports from here become common
  try {
    await inTurn(interaction, () => handler(interaction));
  } catch (err) {
    console.error(`master view ${request.entry?.name ?? 'button'} failed:`, err);
    interaction.messages.push({ content: failureMessage(err) });
  }
  return { ok: true, messages: interaction.messages };
}

// the emergency section's four moves. kill and restart only flip the saved switch the loops and handlers
// check; rollback and deploy latest go to railway, and only a landed one changes what's saved, so a failed
// try leaves the bot exactly as it was. deploy latest clears the kill before the swap, so the newest
// version comes up running, and marks the rollback done in the same save
async function emergencyAction(op) {
  const at = Math.floor(Date.now() / 1000);
  if (op === 'kill') { state.emergency = { ...state.emergency, killed: true, at }; flushSave(); return { ok: true, killed: true }; }
  if (op === 'restart') { state.emergency = { ...state.emergency, killed: false, at }; flushSave(); return { ok: true, killed: false }; }
  if (op === 'rollback') {
    const deploymentId = await rollbackDeployment();
    state.emergency = { ...state.emergency, awaiting: 'rollback', at };
    flushSave();
    return { ok: true, deploymentId };
  }
  if (op === 'deploy') {
    const deploymentId = await deployLatest();
    state.emergency = { killed: false, awaiting: null, at };
    flushSave();
    return { ok: true, deploymentId };
  }
  return { error: `unknown emergency op ${op}` };
}

// only the authenticated dashboard can preview a batch. the browser never supplies player records
const previews = new Map();
async function previewTracking(id, { source, tournament }) {
  const guild = client?.guilds.cache.get(id);
  if (!guild) return { error: 'Wait for the bot to connect to this server.' };
  let profiles, total, name;
  if (source === 'server') {
    profiles = await serverAccounts(guild);
    total = guild.memberCount;
    name = guild.name;
  } else if (source === 'tournament') {
    const slug = tournamentSlug(String(tournament ?? '').trim());
    if (!/^[\w-]+$/.test(slug)) return { error: 'Paste a start.gg tournament link or slug.' };
    const found = await startgg.getRegistration(slug);
    if (!found) return { error: 'Tournament not found on start.gg.' };
    const participants = await startgg.getParticipants(found.id);
    if (startgg.attendeesHidden(found, participants)) return { error: 'The tournament has hidden its registration list.' };
    const ids = participants.map((player) => player.userId).filter(Boolean).map(String);
    profiles = await startgg.getProfiles([...new Set(ids)]);
    total = participants.length;
    name = found.name;
  } else return { error: 'Pick a tournament or this server.' };

  const matched = profiles.filter(([, player]) => player?.userId && player.playerId && player.slug && player.tag);
  const players = matched.filter(([userId]) => !state.players[userId]);
  const token = crypto.randomUUID();
  previews.set(id, { token, players });
  setTimeout(() => {
    if (previews.get(id)?.token === token) previews.delete(id);
  }, 5 * 60 * 1000).unref();
  return { token, name, total, matched: matched.length, adding: players.length, tags: players.slice(0, 10).map(([, player]) => player.tag) };
}

function trackPlayers(id, token) {
  const preview = previews.get(id);
  if (!preview || preview.token !== token) return { error: 'Preview the players again before adding them.' };
  previews.delete(id);
  let added = 0;
  for (const [userId, player] of preview.players) {
    if (state.players[userId]) continue;
    state.players[userId] = newTracked(player);
    added++;
  }
  if (added) save();
  return { added };
}

// every write the page can do: the bot's own commands and buttons, plus running a background check now.
// whoever has the master key is the owner
export async function masterAction(guildId, action, params = {}) {
  const current = guildId ?? masterServers()[0]?.id ?? null;
  // writes fail closed: a typo must not make a junk server, and __proto__ must not reach the store
  if (current != null && !masterServers().some(({ id }) => id === current)) return { error: 'unknown server' };
  return withGuild(current, () => {
    if (action === 'emergency') return emergencyAction(params.op).catch((err) => ({ error: err.message }));
    // a killed bot runs nothing from here either, except the way back in the emergency section
    if (state.emergency?.killed) return { error: 'The bot is stopped. Restart it or deploy latest from the Emergency section.' };
    if (action === 'apply-preset') return applyPreset(current, params.preset);
    if (action === 'preview-tracking') return previewTracking(current, params);
    if (action === 'track-players') return trackPlayers(current, params.token);
    if (action === 'check') return checkAction(params.name);
    if (action === 'button') {
      if (typeof params.customId !== 'string' || !params.customId) return { error: 'pick a button' };
      return answer({ customId: params.customId.slice(0, 100) }, handleButton);
    }
    if (action !== 'command' && action !== 'autocomplete') return { error: `unknown action ${action}` };
    const entry = COMMANDS.find(({ name }) => name === params.name);
    if (!entry) return { error: 'unknown command' };
    if (action === 'command') return answer({ entry, values: params.values ?? {} }, handleCommand);
    const focused = { name: String(params.option ?? ''), value: String(params.value ?? '').slice(0, 100) };
    return answer({ entry, focused }, handleAutocomplete);
  });
}

async function checkAction(name) {
  if (name === 'tournaments') await checkTournaments();
  else if (name === 'reminders') await checkRegReminders();
  else if (name === 'dms') await checkDmReminders();
  else return { error: 'pick tournaments, reminders or dms' };
  return { ok: true };
}

// the page's one script. its hash goes in the content security policy, so no other script can run on the page,
// even one slipped into its html
const PAGE_SCRIPT = `(${masterScript})(document, window);`.replaceAll('\r\n', '\n');
const SCRIPT_HASH = crypto.createHash('sha256').update(PAGE_SCRIPT).digest('base64');

// tiny single-page UI. no build step, no deps: password in, Bearer out, like sam.ai/admin. the script is
// masterScript from master-page.js, put in with toString so the test runs the same code
export const MASTER_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" media="(prefers-color-scheme: light)" content="#f5f6f8"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0f1115">
<title>SamaTracker control panel</title>
<link rel="icon" type="image/png" href="https://static.clubs.nfl.com/image/upload/c_fill,g_face,w_64,h_64/f_png/bills/rupi1nytycprinqanj2l.png">
<meta name="robots" content="noindex,nofollow">
<style>
:root{color-scheme:light dark;--bg:#f5f6f8;--panel:#fff;--side:#eceff4;--line:#dadfe6;--text:#16181d;--mute:#5a6170;--accent:#00338d;--accent-ink:#fff;--accent-soft:#e5ebf6;--on:#0b6634;--on-bg:#dff1e6;--off:#5a6170;--off-bg:#e8eaee;--bad:#b3261e;--warn:#7a4f00;--warn-bg:#fbf0d6;--head:57px}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--panel:#161920;--side:#12151b;--line:#2a2f39;--text:#e8eaef;--mute:#a0a8b6;--accent:#86a8f0;--accent-ink:#0b1020;--accent-soft:#1b2643;--on:#74d9a0;--on-bg:#15301f;--off:#aab1bd;--off-bg:#252a34;--bad:#ff8a80;--warn:#f2c661;--warn-bg:#33290f}}
*{box-sizing:border-box}
::selection{background:var(--accent);color:var(--accent-ink)}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;accent-color:var(--accent)}
a{color:var(--accent);text-underline-offset:2px}
code{font:13px ui-monospace,SFMono-Regular,Consolas,monospace}
[hidden]{display:none!important}
header{position:sticky;top:0;z-index:2;background:var(--panel);border-bottom:1px solid var(--line)}
.bar{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;padding:10px 20px;min-height:var(--head)}
.brand{font-weight:700;font-size:16px;margin-right:auto}.brand span{font-weight:400;color:var(--mute)}
.server{display:flex;gap:8px;align-items:center;color:var(--mute)}
.signin{display:flex;gap:8px;flex-wrap:wrap}
#msg{margin:0;padding:8px 20px;min-height:38px;border-bottom:1px solid var(--line);background:var(--panel)}
#msg:empty{display:none}
.err{color:var(--bad)}.ok{color:var(--on)}
.intro{max-width:680px;margin:48px auto;padding:0 20px}
.intro h1{font-size:26px;line-height:1.25;margin:0 0 14px;letter-spacing:-.01em}
.intro p{margin:0 0 12px}
#layout{display:grid;grid-template-columns:250px minmax(0,1fr);align-items:start}
#nav{position:sticky;top:var(--head);max-height:calc(100vh - var(--head));overflow:auto;background:var(--side);border-right:1px solid var(--line);padding:14px 10px 40px;min-height:calc(100vh - var(--head))}
#nav h3{font-size:12px;font-weight:600;color:var(--mute);margin:16px 10px 4px}
#nav .item{display:block;width:100%;text-align:left;border:0;background:none;padding:5px 10px;border-radius:2px;color:var(--text);font-size:14px}
#nav .item:hover{background:var(--line)}
#nav .item[aria-current]{background:var(--accent-soft);color:var(--accent);font-weight:600}
#nav .covers{font-size:13px;color:var(--mute);margin:10px 10px 4px}
.tag{display:inline-block;font-size:11px;font-weight:600;padding:0 5px;border:1px solid var(--warn);color:var(--warn);border-radius:2px;vertical-align:1px}
#view{padding:24px 32px 64px;max-width:1000px;min-width:0}
#out{scroll-margin-top:calc(var(--head) + 8px)}
@media (max-width:800px){#layout{grid-template-columns:minmax(0,1fr)}#nav{position:static;min-height:0;max-height:45vh;border-right:0;border-bottom:1px solid var(--line)}#view{padding:20px 16px 40px}.bar{padding:10px 16px}}
h2{font-size:20px;line-height:1.3;margin:0 0 6px;letter-spacing:-.01em}
section{border-top:1px solid var(--line);padding-top:22px;margin-top:30px}
.about,.lead{margin:0 0 12px;max-width:70ch}
.lead{font-size:16px}
.about{color:var(--mute)}
.posts{color:var(--warn);font-weight:600}
dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:8px 20px;margin:12px 0}
summary{cursor:pointer;color:var(--accent);font-weight:600}details[open]>summary{margin-bottom:10px}
dt{color:var(--mute)}dd{margin:0;overflow-wrap:anywhere}dd small,td small{display:block;color:var(--mute);font-size:13px}
.warn{color:var(--warn);font-weight:600}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th{font-weight:600;color:var(--mute);font-size:13px}
td,th{border-bottom:1px solid var(--line);padding:8px 10px 8px 0;text-align:left;vertical-align:middle}
.scroll{overflow-x:auto;margin:4px 0 8px}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0}
#opts{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:16px 20px;margin:0 0 8px}
.field{display:flex;flex-direction:column;gap:4px;min-width:0}
.field em{font-style:normal;font-size:12px;color:var(--warn);margin-left:4px}
.field small{color:var(--mute);font-size:13px}
input,select,button{max-width:100%;touch-action:manipulation;font:inherit;font-size:14px;color:inherit;padding:7px 10px;border:1px solid var(--line);border-radius:2px;background:var(--panel)}
input::placeholder{color:var(--mute)}
input:focus-visible,select:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
button,a.button{cursor:pointer}
a.button{display:inline-block;padding:7px 10px;border:1px solid var(--line);border-radius:2px;color:inherit;text-decoration:none}
button:hover{border-color:var(--accent)}
button:disabled{opacity:.5;cursor:default}
.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink);font-weight:600}
.skip{position:absolute;left:-9999px;top:0;z-index:5;background:var(--panel);color:var(--text);padding:8px 12px;border:1px solid var(--line);border-radius:2px}
.skip:focus{left:8px;top:8px}
#savebar{position:sticky;bottom:0;z-index:2;display:flex;gap:12px;align-items:center;justify-content:space-between;background:var(--panel);border-top:1px solid var(--line);padding:10px 20px calc(10px + env(safe-area-inset-bottom))}
#savecount{color:var(--warn);font-weight:600}
.danger{color:var(--bad)}
.confirm{border:1px solid var(--bad);border-radius:2px;padding:12px 16px;margin:10px 0;max-width:720px;background:var(--panel)}
.confirm p{margin:0 0 10px}
.pill{display:inline-block;min-width:34px;text-align:center;border-radius:2px;padding:1px 6px;font-size:12px;font-weight:600;margin-right:6px}
.pill.on{color:var(--on);background:var(--on-bg)}.pill.off{color:var(--off);background:var(--off-bg)}
.flip{display:inline-block;position:relative;vertical-align:middle;min-width:48px;min-height:44px}
.flip input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.flip span{display:block;width:44px;height:26px;margin:9px 2px;border-radius:13px;background:var(--off-bg);border:1px solid var(--line);position:relative;transition:background .15s}
.flip span::after{content:"";position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:var(--panel);border:1px solid var(--line);transition:left .15s}
.flip input:checked + span{background:var(--on);border-color:var(--on)}
.flip input:checked + span::after{left:20px}
.flip input:disabled + span{opacity:.55}
.switch small:empty{display:none}
.switch small{color:var(--bad);max-width:32ch}
.flip input:focus-visible + span{outline:2px solid var(--accent);outline-offset:2px}
@media (prefers-reduced-motion:reduce){.flip span,.flip span::after{transition:none}}
.mute{color:var(--mute)}
.reply{border:1px solid var(--line);border-radius:2px;padding:10px 12px;margin:10px 0;max-width:720px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--panel)}
.who{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;margin-bottom:6px;white-space:normal}
.where{color:var(--mute)}.where.posted{color:var(--warn);font-weight:600}
.card{border:1px solid var(--accent);border-radius:2px;padding:8px 10px;margin:8px 0;background:var(--panel)}
.card img.thumb{float:right;max-width:72px;max-height:72px;margin:0 0 6px 8px}
.card img.big{display:block;max-width:100%;max-height:360px;margin-top:6px}
.card .field{display:block;margin-top:6px}
small.tiny{color:var(--mute)}
@media (pointer:coarse){input,select{font-size:16px}button,a.button,input,select{min-height:44px}#nav .item{padding:10px}}
.menu{display:none}
@media (max-width:800px){.menu{display:inline-block}#nav{display:none;max-height:none}#layout.menu-open #nav{display:block}}
@media (max-width:640px){.brand span{display:none}.server{order:1;width:100%}#guild{flex:1;min-width:0}.bar{gap:8px;padding:8px 14px}td:empty{display:none}td:first-child{font-weight:600}td:first-child::before{display:none!important}dl{grid-template-columns:minmax(0,1fr);gap:2px 0}dt{margin-top:10px}
.scroll{overflow:visible}table,tbody,tr,td{display:block;width:100%}tr.head{display:none}tr{border-bottom:1px solid var(--line);padding:10px 0}
td{border:0;padding:3px 0}td[data-label]::before{content:attr(data-label);display:block;font-size:12px;font-weight:600;color:var(--mute)}#view{padding:16px 14px 32px}}
</style>
</head><body><a class="skip" href="#view">Skip to content</a>
<header><div class="bar"><button id="menu" class="menu" aria-expanded="false" aria-controls="nav" hidden>Commands</button><div class="brand">Sama-tracker <span>control panel</span></div>
<label id="server" class="server" hidden><span>Server</span> <select id="guild" aria-label="Server"></select></label>
<div id="signin" class="signin"><input id="pw" type="password" autocomplete="current-password" placeholder="Master password…" aria-label="Master password"><button id="load" class="primary">Open</button></div>
<button id="lock" hidden>Log out</button></div></header>
<p id="msg" role="status" aria-live="polite"></p>
<div id="intro" class="intro"><h1>Manage SamaTracker</h1>
<p>Enter the master password to run commands as the bot owner. Changes apply to the selected Discord server.</p></div>
<div id="layout" hidden><nav id="nav" aria-label="Commands"></nav><main id="view"><div id="out"></div></main></div>
<div id="savebar" hidden><span id="savecount" role="status"></span><button id="saveall" class="primary">Retry save</button></div>
<datalist id="people"></datalist>
<script>${PAGE_SCRIPT}</script></body></html>`;

// a short MASTER_KEY is the weak spot, so the logs say so once
let warnedShortKey = false;
function warnShortKey() {
  if (warnedShortKey || masterKey().length >= 16) return;
  warnedShortKey = true;
  console.error('MASTER_KEY is under 16 characters. A longer random one keeps the web view safe from guessing');
}

// http handler shared with health.js. true when this answered, false for other paths
export async function handleMaster(req, res) {
  const path = (req.url ?? '').split('?')[0];
  // the page runs its own inline script and talks only to this host. pictures come from start.gg, discord and
  // uploads shown as data. only the samatracker shell (web/) may frame it
  const pageHeaders = {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': `default-src 'none'; script-src 'sha256-${SCRIPT_HASH}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; img-src https: data:; connect-src 'self'; frame-ancestors 'self' https://samatracker.vercel.app`,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
  };
  // the snapshot is the server's data, so nothing in between keeps a copy
  const apiHeaders = { 'content-type': 'application/json', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' };
  if (req.method === 'GET' && path === '/master') {
    res.writeHead(200, pageHeaders);
    res.end(MASTER_PAGE);
    return true;
  }
  if (path === '/api/master/snapshot' || path === '/api/master/action') {
    const caller = callerOf(req);
    const wait = lockedFor(caller);
    if (wait) {
      const minutes = Math.ceil(wait / 60000);
      res.writeHead(429, { ...apiHeaders, 'retry-after': String(Math.ceil(wait / 1000)) });
      res.end(JSON.stringify({ error: `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` }));
      return true;
    }
    if (!masterAuthorized(req)) {
      const missing = !masterKey();
      if (!missing) noteMiss(caller);
      res.writeHead(missing ? 503 : 403, apiHeaders);
      res.end(JSON.stringify({ error: missing ? 'This page stays locked until MASTER_KEY is set on Railway.' : 'forbidden' }));
      return true;
    }
    misses.delete(caller);
    warnShortKey();
    try {
      if (req.method === 'GET' && path === '/api/master/snapshot') {
        // params on the query half, not new URL(): //[ throws, and split('guildId=') also matches ?xguildId=
        const guildId = new URLSearchParams((req.url ?? '').split('?')[1] ?? '').get('guildId') || undefined;
        res.writeHead(200, apiHeaders);
        res.end(JSON.stringify(masterSnapshot(guildId)));
        return true;
      }
      if (req.method === 'POST' && path === '/api/master/action') {
        const body = await readJson(req);
        const result = await masterAction(body.guildId, body.action, body.params ?? {});
        const code = result?.error ? 400 : 200;
        res.writeHead(code, apiHeaders);
        res.end(JSON.stringify(result));
        return true;
      }
    } catch (err) {
      res.writeHead(400, apiHeaders);
      res.end(JSON.stringify({ error: err.message }));
      return true;
    }
  }
  return false;
}

function readJson(req, limit = 100_000) {
  return new Promise((resolve, reject) => {
    let text = '';
    let tooBig = false;
    req.on('data', (chunk) => {
      // past the limit the socket drains without keeping anything, so a huge body can't grow memory
      if (tooBig) return;
      text += chunk;
      if (text.length > limit) {
        tooBig = true;
        text = '';
      }
    });
    req.on('end', () => {
      if (tooBig) return reject(new Error('body too big'));
      try {
        resolve(JSON.parse(text || '{}'));
      } catch {
        reject(new Error('bad json'));
      }
    });
    req.on('error', reject);
  });
}
