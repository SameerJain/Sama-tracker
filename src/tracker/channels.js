import { PermissionFlagsBits } from 'discord.js';
import { alertBug } from '../alert.js';
import * as startgg from '../startgg/index.js';
import { serverOff } from '../message-settings.js';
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

function canPost(channel) {
  const has = channel.permissionsFor?.(channel.client?.user ?? botClient?.user);
  return !has || Object.keys(POSTING_PERMISSIONS).every((name) => has.has(PermissionFlagsBits[name]));
}

// a server's main posts channel, set by /t-o auto-posts channel:. null for one the bot can't post in, since every result
// there would get refused again on every check, with the other servers waiting behind it. results from the last few hours
// go out once it can
export async function guildChannel(id) {
  const channelId = postsChannelId(id);
  const found = channelId ? await savedChannel(id, channelId) : null;
  return found && canPost(found) ? found : null;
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
  return target && canPost(target) ? target : fallback;
}

// every server with a saved entry or the bot in it. ones the bot left are skipped once discord's list is in, so they
// don't cost a channel fetch, and one the owner switched off costs nothing at all
function serverIds() {
  const joined = joinedServers();
  return (joined?.size ? [...joined.keys()] : guildIds()).filter((id) => !serverOff(id));
}

// a few at a time, since a message discord never answers takes a minute to give up on, and one server's would hold up
// everyone else's. they share one list, so each takes the next server that's left
const SERVERS_AT_ONCE = 5;
async function inEveryServer(run) {
  const left = serverIds().values();
  await Promise.all(Array.from({ length: SERVERS_AT_ONCE }, async () => {
    for (const id of left) {
      // its data was deleted while this waited, and going in would start it a new entry
      if (joinedServers()?.size && !joinedServers().has(id)) continue;
      try {
        await inGuildContext(id, () => run(id));
      } catch (err) {
        console.error(`background check failed in ${id}:`, err.message);
        alertBug('A background check failed', err);
      }
    }
  }));
}

// multi-server only: every server's checks run in one pass, in its own guild entry, with its
// own channel. the servers' parts share one pass of start.gg answers, so a tournament two servers track gets asked
// about once, and who's playing gets asked for all of them together
export function eachGuild(fn) {
  const servers = serverIds().filter((id) => postsChannelId(id));
  const fromEveryServer = (read) => [...new Set(servers.flatMap((id) => inGuildContext(id, read)))];
  return startgg.sharingAcrossServers(() => inEveryServer(async (id) => {
    const postChannel = await guildChannel(id);
    if (postChannel) await inChannel(postChannel, () => fn(id, postChannel));
  }), { everyone: fromEveryServer(() => Object.values(state.players).map((player) => player.playerId)), fromEveryServer });
}

// this server's part of an answer a pass asks for once, for every server's ids together. a request fits 20 people whichever
// server they're from, and asking a server at a time costs one each, however few it has. idsHere reads one server's ids,
// and ask turns ids into a Map. each server gets its own copy, like any shared answer
export async function askTogether(name, idsHere, ask) {
  const pass = startgg.currentPass();
  if (!pass?.fromEveryServer) return ask(idsHere());
  const mine = idsHere();
  const answers = await (pass[name] ??= ask(pass.fromEveryServer(idsHere)));
  return structuredClone(new Map(mine.filter((id) => answers.has(id)).map((id) => [id, answers.get(id)])));
}

// the kill switch also stops a check before the servers it hasn't got to. announcements use eachGuild, since they still go out
const unlessStopped = (check) => (state.emergency?.killed ? undefined : check());

// for checks that only need the server, so one with no usable posts channel still gets them
export function eachServer(fn) {
  if (isMultiGuild()) return inEveryServer((id) => unlessStopped(() => fn(joinedServers()?.get(id))));
  return fn(joinedServers()?.get(process.env.GUILD_ID) ?? currentChannel()?.guild);
}

// a check on the root, or once per server in multi-server builds
export const runScoped = (check) => (isMultiGuild() ? eachGuild(() => unlessStopped(check)) : check());

// the same, posting in one of the /t-o channels areas
export function runInArea(area, check) {
  return runScoped(async () => {
    const channel = await areaChannel(area);
    return channel ? inChannel(channel, () => check()) : check();
  });
}
