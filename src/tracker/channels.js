import { PermissionFlagsBits } from 'discord.js';
import * as startgg from '../startgg/index.js';
import { guildId, guildIds, inGuildContext, isMultiGuild, postsChannelId, state } from '../store.js';
import { POSTING_PERMISSIONS, currentChannel, inChannel } from './shared.js';

// which channel a server's posts go in, and running a check once in every server

let botClient = null;
// every server's channels, by server and then by area for the ones picked with /t-o channels
const channelCache = new Map();

export function setBotClient(client) {
  botClient = client;
}

export const forgetChannels = () => channelCache.clear();

// the servers the bot is in, as discord.js keeps them. undefined before it's logged in
export const joinedServers = () => botClient?.guilds?.cache;

// a fetched channel only counts while it's still the saved one, so picking another takes effect on the next check.
// the key starts with the server it's for, and another server's channel never counts
async function savedChannel(key, channelId, client = botClient) {
  const cached = channelCache.get(key);
  if (cached?.id === channelId) return cached;
  try {
    const found = await client.channels.fetch(channelId);
    if (!found?.isTextBased()) return null;
    const server = key.split(':')[0];
    if (server !== 'single' && found.guildId && found.guildId !== server) return null;
    channelCache.set(key, found);
    return found;
  } catch {
    return null;
  }
}

// a server's main posts channel, set by /t-o auto-posts channel:
export async function guildChannel(id) {
  const channelId = postsChannelId(id);
  return channelId ? savedChannel(id, channelId) : null;
}

// drops one server's fetched channels, so the next check fetches the new ones. for when the bot leaves a server
export function dropGuildChannel(id) {
  channelCache.delete(id);
  dropAreaChannels(id);
}

export function dropAreaChannels(id = guildId() ?? 'single') {
  for (const key of channelCache.keys()) if (key.startsWith(`${id}:`)) channelCache.delete(key);
}

// separate channels picked with /t-o channels. falls back to the main posts channel when unset, deleted or lacking permissions
export async function areaChannel(area, fallback = currentChannel()) {
  const channelId = state.channels?.[area];
  if (!channelId || channelId === fallback?.id) return fallback;
  const target = await savedChannel(`${guildId() ?? 'single'}:${area}`, channelId, fallback?.client ?? botClient);
  if (!target) return fallback;
  const has = target.permissionsFor?.(target.client?.user ?? botClient?.user);
  if (has && Object.keys(POSTING_PERMISSIONS).some((name) => !has.has(PermissionFlagsBits[name]))) return fallback;
  return target;
}

// every server with a saved entry or the bot in it. ones the bot left are skipped once discord's list is in, so they
// don't cost a channel fetch
function serverIds() {
  const joined = joinedServers();
  return joined?.size ? [...joined.keys()] : guildIds();
}

async function inEveryServer(run) {
  for (const id of serverIds()) {
    try {
      await inGuildContext(id, () => run(id));
    } catch (err) {
      console.error(`background check failed in ${id}:`, err.message);
    }
  }
}

// multi-server only: every server's checks run in one pass, in its own guild entry, with its
// own channel. the servers' parts share one pass of start.gg answers, so a tournament two servers track gets asked
// about once, and who's playing gets asked for all of them together
export function eachGuild(fn) {
  const everyone = serverIds().filter((id) => postsChannelId(id)).flatMap((id) => inGuildContext(id, () => Object.values(state.players)));
  return startgg.sharingAcrossServers(() => inEveryServer(async (id) => {
    const postChannel = await guildChannel(id);
    if (postChannel) await inChannel(postChannel, () => fn(id, postChannel));
  }), [...new Set(everyone.map((player) => player.playerId))]);
}

// for checks that only need the server, so one with no usable posts channel still gets them
export function eachServer(fn) {
  if (isMultiGuild()) return inEveryServer((id) => fn(joinedServers()?.get(id)));
  return fn(joinedServers()?.get(process.env.GUILD_ID) ?? currentChannel()?.guild);
}

// a check on the root, or once per server in multi-server builds
export const runScoped = (check) => (isMultiGuild() ? eachGuild(() => check()) : check());

// the same, posting in one of the /t-o channels areas
export function runInArea(area, check) {
  return runScoped(async () => {
    const channel = await areaChannel(area);
    return channel ? inChannel(channel, () => check()) : check();
  });
}
