import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ApplicationCommandOptionType as Option, MessageFlags } from 'discord.js';
import { flushSave, guildLocal, inGuildContext, isMultiGuild, postsChannelId, save, state } from '../store.js';
import { deployLatest, latestDeployments, restartService, rollbackDeployment } from '../railway.js';
import { CHANNEL_AREAS, LIST_POSTS, MESSAGE_TYPES, REG_REMINDER_LABELS, STARTING_LISTS, STAT_REPLY_MODES, SWITCH_ABOUT, THREAD_MODES, messageSettings, savedList } from '../message-settings.js';
import { serverAccounts } from '../accounts.js';
import { tournamentSlug } from '../commands/registration.js';
import * as startgg from '../startgg.js';
import { areaChannel, checkDmReminders, checkRegReminders, checkTournaments, newTracked } from '../tracker.js';
import { COMMAND_GROUPS, commandList, notificationOption } from '../commands/definitions.js';
import { applySettings, refreshCommands } from '../commands/settings.js';
import { handleAutocomplete, handleButton, handleCommand } from '../commands/index.js';
import { inTurn } from '../commands/turns.js';
import { failureMessage, turnedOff } from '../commands/shared.js';
import { keptPromises } from '../commands/history.js';
import { funCommands } from '../fun/index.js';
import { forcePost } from './force.js';

// the logged in discord client, for server names, channels, roles and members. index.js hands it over once live
let client = null;
export const setMasterClient = (value) => { client = value; };
// the bot's own discord picture, for the sign-in page. nothing until it's logged in
export const botAvatar = () => client?.user?.displayAvatarURL({ extension: 'png', size: 256 }) ?? null;

const FUN = Object.values(funCommands).map((fun) => fun.name);
// these only make sense as a post in the channel: a ping for someone, or a fun post taken off its made-ahead queue.
// running one with no bot channel picked says so instead of leaving its answer only on the page. every other
// command's public answer goes out in the channel too now, with a copy staying on the page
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
  { label: 'Buffalo data', group: 'data' },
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
  { label: 'Bills fan posts', group: 'bills' },
  { label: 'Sabres fan posts', group: 'sabres' },
  { label: 'Bills game results', posts: ['bills'] },
  { label: 'Sabres game results', posts: ['sabres'] },
  { label: 'Bot status and updates', group: 'status', posts: ['updates', 'archive_updates'] },
  { label: 'TO setup', group: 'setup' },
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

const COMMANDS = commandList();
const isOff = (name) => Boolean(turnedOff({}, name));
// read-only snapshot of one server. inside the guild so the state proxy reads that server's copy.
// structuredClone so the page can't hold (or change) the live objects
function readSnapshot() {
  return structuredClone({
    channelId: postsChannelId(),
    areaChannels: state.channels,
    settings: messageSettings(),
    off: COMMANDS.map(({ name }) => name).filter(isOff),
    notificationOptions: COMMANDS.find((entry) => entry.name === 'notification-settings').options.filter(({ name }) => notificationOption(name)).map(({ name }) => name),
    players: state.players,
    links: state.links,
    slippi: state.slippi,
    savedList: savedList(),
    tournaments: Object.values(state.tournaments).map(({ id, name, slug, startAt, endAt, userIds, resultsPosted, tracked }) =>
      ({ id, name, slug, startAt, endAt, userIds, resultsPosted, tracked })),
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
    discordEvents: state.discordEvents,
    matchmaking: state.matchmaking,
    matchmakingChannels: state.matchmakingChannels,
    askHistory: state.askHistory.filter((entry) => entry?.kind === 'ask-me' || entry?.kind === 'mention'),
    deploy: state.deploy,
  });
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
  const data = inGuildContext(current, readSnapshot);
  return {
    servers: masterServers(), current, multi: isMultiGuild(), commands: COMMANDS,
    switches: MESSAGE_TYPES, threadModes: THREAD_MODES, startingLists: STARTING_LISTS, statReplyModes: STAT_REPLY_MODES, regReminderLabels: REG_REMINDER_LABELS, channelAreas: CHANNEL_AREAS,
    groups: COMMAND_GROUPS, presets: PRESETS, features: FEATURES, about: SWITCH_ABOUT, listPosts: LIST_POSTS,
    botId: client?.user?.id, memberCount: client?.guilds.cache.get(current)?.memberCount,
    railwayProject: process.env.RAILWAY_PROJECT_ID, railwayReady: Boolean(process.env.RAILWAY_TOKEN), uptime: Math.floor(process.uptime()),
    ...pickers(client?.guilds.cache.get(current)), ...data,
  };
}

// the page's snapshot, with the emergency section's deployment status attached when railway answers.
// cached for a minute: the page re-snapshots after every save, and railway answering slowly made
// every save sit on "Saving…" (and time out at the edge as a 502) here
let deploymentsCache = null;
let deploymentsAt = 0;
let deploymentsFor = null;
export async function masterSnapshotWithDeployments(guildId) {
  const snap = { ...masterSnapshot(guildId), runsAs: (await owner()).displayName };
  // keyed by whether a token is set, so setting one up takes effect now instead of a minute later
  const tokenKey = Boolean(process.env.RAILWAY_TOKEN);
  if (deploymentsFor !== tokenKey || Date.now() - deploymentsAt >= 60_000) {
    deploymentsCache = await latestDeployments();
    deploymentsAt = Date.now();
    deploymentsFor = tokenKey;
  }
  return deploymentsCache ? { ...snap, deployments: deploymentsCache } : snap;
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

// a picture a reply uploads, like character art or a rank badge, as something the page can show. a link stays one.
// the type comes from the bytes: a jpeg labelled png shows broken, which is why the go-bills photos never showed here
async function asPicture({ attachment, name }) {
  if (typeof attachment === 'string' && /^https?:\/\//.test(attachment)) return [name, attachment];
  const bytes = Buffer.from(typeof attachment === 'string' ? await readFile(attachment) : attachment);
  const mime = bytes[0] === 0xff ? 'image/jpeg' : bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0x47 ? 'image/gif' : bytes[0] === 0x52 && bytes[8] === 0x57 ? 'image/webp' : 'image/png';
  return [name, `data:${mime};base64,${bytes.toString('base64')}`];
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
// master tells isTO to let the owner through
async function standIn({ entry, values = {}, customId = null, focused = null, discord = true }) {
  const guild = client?.guilds.cache.get(guildIdNow()) ?? null;
  // a box being filled in asks for its choices before the required ones are
  const { read, members } = entry && !focused ? await readOptions(entry, values) : { read: {}, members: {} };
  const user = await owner();
  const member = guild && await guild.members.fetch(user.id).catch(() => null);
  // run in discord: its public answer goes out in the bot channel for real, as the bot, the way running
  // it there would show it, with a copy on the page. a preview (discord off) never posts, and leaves the
  // interaction channel-less like a server with no bot channel picked
  const main = postsChannelId();
  const target = main && COMMAND_GROUPS.stats.commands.includes(entry?.name) ? state.channels?.stats ?? main : main;
  const picked = entry && target ? guild?.channels.cache.get(target) : undefined;
  const postsIn = discord && picked?.send ? picked : undefined;
  if (discord && entry && POSTS.has(entry.name) && !postsIn) throw new Error('This one posts in the bot channel, and this server hasn\'t picked one yet. Pick it with /t-o auto-posts channel first.');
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
    if (!postsIn || into.private || state.emergency?.killed) return;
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
    // the channel the command runs in, so a slow report's late answer lands there the way it would on discord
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
let railwayBusy = false;
async function emergencyAction(op) {
  const at = Math.floor(Date.now() / 1000);
  if (op === 'kill' || op === 'restart') {
    const killed = op === 'kill';
    state.emergency = { ...state.emergency, killed, at };
    flushSave();
    return { ok: true, killed };
  }
  // railway gets one change at a time, so a double click or a second tab can't roll back or deploy twice
  if (railwayBusy) return { error: 'Railway is still working on the last change. Try again in a minute.' };
  railwayBusy = true;
  try {
    return await railwayAction(op, at);
  } finally {
    railwayBusy = false;
  }
}

async function railwayAction(op, at) {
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
  if (op === 'restart-service') {
    await restartService();
    return { ok: true };
  }
  return { error: `unknown emergency op ${op}` };
}

// who a server or tournament has on start.gg. a big tournament is many requests, so pressing Preview again
// within a couple of minutes, or from a second tab, reuses the first lookup
const batchLookups = keptPromises(2, 20);
async function lookupBatch(guild, source, slug) {
  if (source === 'server') return { profiles: await serverAccounts(guild), total: guild.memberCount, name: guild.name };
  const found = await startgg.getRegistration(slug);
  if (!found) return { error: 'Tournament not found on start.gg.' };
  const participants = await startgg.getParticipants(found.id);
  if (startgg.attendeesHidden(found, participants)) return { error: 'The tournament has hidden its registration list.' };
  const ids = participants.map((player) => player.userId).filter(Boolean).map(String);
  return { profiles: await startgg.getProfiles([...new Set(ids)]), total: participants.length, name: found.name };
}

// only the authenticated dashboard can preview a batch. the browser never supplies player records
const previews = new Map();
async function previewTracking(id, { source, tournament }) {
  const guild = client?.guilds.cache.get(id);
  if (!guild) return { error: 'Wait for the bot to connect to this server.' };
  if (source !== 'server' && source !== 'tournament') return { error: 'Pick a tournament or this server.' };
  const slug = source === 'tournament' ? tournamentSlug(String(tournament ?? '').trim()) : '';
  if (source === 'tournament' && !/^[\w-]+$/.test(slug)) return { error: 'Paste a start.gg tournament link or slug.' };
  const { profiles, total, name, error } = await batchLookups(`${id} ${source} ${slug}`, () => lookupBatch(guild, source, slug));
  if (error) return { error };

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
  return inGuildContext(current, () => {
    if ((action === 'apply-preset' || (action === 'emergency' && ['kill', 'rollback'].includes(params.op))) && params.confirmed !== true) {
      return { error: 'Refresh the dashboard and confirm this action.' };
    }
    if (action === 'emergency') return emergencyAction(params.op).catch((err) => ({ error: err.message }));
    if (state.emergency?.killed && !(action === 'command' && params.name === 'sama-status')) {
      return { error: 'The bot is stopped. Turn it back on in the Emergency section.' };
    }
    if (action === 'back-online') {
      if (typeof params.on !== 'boolean') return { error: 'Turn Back online on or off.' };
      state.messages.backOnline = params.on;
      save();
      return { ok: true };
    }
    if (action === 'help-replies') {
      if (!['public', 'private'].includes(params.visibility)) return { error: 'Choose public or private help replies.' };
      state.messages.privateHelp = params.visibility === 'private';
      save();
      return { ok: true };
    }
    if (action === 'sports-channel') {
      if (!['any', 'main'].includes(params.channel)) return { error: 'Choose any channel or the main bot channel.' };
      state.messages.sportsMainOnly = params.channel === 'main';
      save();
      return { ok: true };
    }
    if (action === 'apply-preset') return applyPreset(current, params.preset);
    if (action === 'preview-tracking') return previewTracking(current, params);
    if (action === 'track-players') return trackPlayers(current, params.token);
    if (action === 'force') return forceAction(params.type);
    if (action === 'force-progress') return forceProgress(params.type);
    if (action === 'check') return checkAction(params.name);
    if (action === 'button') {
      if (typeof params.customId !== 'string' || !params.customId) return { error: 'pick a button' };
      return answer({ customId: params.customId.slice(0, 100) }, handleButton);
    }
    if (action !== 'command' && action !== 'autocomplete') return { error: `unknown action ${action}` };
    const entry = COMMANDS.find(({ name }) => name === params.name);
    if (!entry) return { error: 'unknown command' };
    if (action === 'command') {
      const discord = params.discord !== false;
      // what it posts would have buttons discord turns down, and the switch says no
      if (discord && isOff(entry.name)) return { error: `/${entry.name} is turned off in this server. Turn it on under Features to run it in Discord.` };
      return answer({ entry, values: params.values ?? {}, discord }, handleCommand);
    }
    const focused = { name: String(params.option ?? ''), value: String(params.value ?? '').slice(0, 100) };
    return answer({ entry, focused, discord: false }, handleAutocomplete);
  });
}

// the post kinds that go out in the tournament feed channel, against the other automatic posts channel
const TOURNAMENT_POSTS = new Set(['sets', 'streams', 'calls', 'next', 'starting', 'placements', 'top8', 'saved_results']);
const UPDATE_POSTS = new Set(['updates', 'archive_updates']);

// the Force posts being made now, so the page can say how far along one is and pressing it again doesn't post twice
const forcing = new Map();
function forceProgress(type) {
  return { ok: true, ...forcing.get(`${guildIdNow()} ${type}`)?.progress() };
}

// a Force button: the last automatic post of a kind, sent again now. web view only, like the page itself. it asks
// start.gg the way a command does, since someone's waiting, instead of behind every background check
async function forceAction(type) {
  if (!Object.hasOwn(MESSAGE_TYPES, type)) return { error: `unknown post ${type}` };
  const guild = client?.guilds.cache.get(guildIdNow()) ?? null;
  if (!guild) return { error: 'Wait for the bot to connect to this server.' };
  let channel = null;
  if (type !== 'events') {
    const main = guild.channels.cache.get(postsChannelId() ?? '');
    if (!main?.send) return { error: 'This server hasn\'t picked a bot channel yet. Pick one under Channels first.' };
    channel = await areaChannel(UPDATE_POSTS.has(type) ? 'updates' : TOURNAMENT_POSTS.has(type) ? 'tournaments' : 'posts', main);
  }
  const key = `${guildIdNow()} ${type}`;
  if (!forcing.has(key)) {
    startgg.asCommand(() => forcing.set(key, { progress: startgg.commandProgress(), job: forcePost(type, guild, channel) }), undefined, guild.id);
  }
  try {
    return { ok: true, type, sent: await forcing.get(key).job };
  } catch (err) {
    return { error: err.message };
  } finally {
    forcing.delete(key);
  }
}

async function checkAction(name) {
  if (name === 'tournaments') await checkTournaments();
  else if (name === 'reminders') await checkRegReminders();
  else if (name === 'dms') await checkDmReminders();
  else return { error: 'pick tournaments, reminders or dms' };
  return { ok: true };
}
