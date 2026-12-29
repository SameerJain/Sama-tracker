import { setTimeout as wait } from 'node:timers/promises';
import { ActivityType, Client, Events, GatewayIntentBits, MessageFlags, Options, PermissionFlagsBits, RESTJSONErrorCodes } from 'discord.js';
import { anywhereCommands, clearLeftoverCommands, handleCommand } from './commands/index.js';
import { buttonFailed, handleButton } from './commands/buttons.js';
import { commandName } from './commands/access.js';
import { handleAutocomplete } from './commands/autocomplete.js';
import { registeredCommands } from './commands/definitions.js';
import { startingMessages, worksInDMs } from './commands/groups.js';
import { inTurn } from './commands/turns.js';
import { failureMessage } from './commands/replies.js';
import { badToken, checkToken } from './startgg/index.js';
import { missingThreadPermissions, startTracking, stopTracking, dropGuildChannel } from './tracker/index.js';
import { handleMention } from './ai/mentions.js';
import { messageSettings } from './message-settings.js';
import { setFallbackImage, welcome } from './embeds/index.js';
import { warmFunPosts } from './fun/index.js';
import { setHealthReady, startHealth, stopHealth } from './health.js';
import { publicSite } from './master/guard.js';
import { setMasterClient } from './master/index.js';
import { leaveBlocked, markLeft } from './master/server-data.js';
import { countRun } from './master/usage.js';
import { closeHistory, openHistory } from './commands/history-store.js';
import { flushSave, forGuild, guildLocal, isMultiGuild, migrateLegacyToGuild, postsChannelId, save, state, stateDir } from './store.js';
import { alertBug, alertOwner } from './alert.js';

// answered until the bot is logged in and tracking, so railway only switches
// traffic to a new deploy once it can post. set in service settings as the healthcheck path
startHealth();

// a deploy going away saves first and stops its loops, so a restart can't leave
// half-written state or repeat a post. railway sends SIGTERM, ctrl-C sends SIGINT
let stopping = false;
async function shutdown(signal, client) {
  if (stopping) return;
  stopping = true;
  console.log(`got ${signal}, saving and signing off`);
  setHealthReady(false);
  stopTracking();
  try {
    flushSave();
  } catch (err) {
    console.error(`couldn't save state on shutdown (${err.message})`);
  }
  closeHistory();
  await stopHealth();
  await client.destroy();
  process.exit(0);
}

function quit(message) {
  console.error(message);
  process.exit(1);
}

// for a problem someone has to look at. the alert goes first, since quitting would cut it off
async function quitLoudly(message) {
  await alertOwner('The bot stopped', message);
  quit(message);
}

for (const name of ['DISCORD_TOKEN', 'STARTGG_TOKEN']) {
  if (!process.env[name]) quit(`${name} isn't set, put it in .env or the host's environment variables`);
}
// single-server builds need to know which server and channel are theirs. multi-server builds
// (MULTI_GUILD=true) leave both out and each server picks its posts channel with /t-o auto-posts
if (!isMultiGuild()) {
  for (const name of ['GUILD_ID', 'CHANNEL_ID']) {
    if (!process.env[name]) quit(`${name} isn't set, put it in .env or the host's environment variables`);
  }
}

// never worth quitting over: start.gg being down passes, and a token it turns down, which each one is after a year, would
// take the website, matchmaking and slippi with it once the host stops restarting the bot. never worth waiting for either:
// one that hangs takes a minute and a half to give up
checkToken().catch((err) => {
  if (badToken(err)) console.error(`bad STARTGG_TOKEN (${err.message}), so nothing from start.gg works. make a new one in start.gg Settings > Developer Settings`);
  else console.error(`couldn't check STARTGG_TOKEN (${err.message}), starting anyway`);
});

// discord's codes for the bot not being in a server, or not seeing a channel
const NOT_THERE = [RESTJSONErrorCodes.UnknownGuild, RESTJSONErrorCodes.UnknownChannel, RESTJSONErrorCodes.MissingAccess];

// set here and not after login so it comes back after reconnects. nothing pings unless the message names who:
// start.gg tags and tournament names are anyone's to pick, and one called @everyone would otherwise ping the
// server from any reply that forgot its own allowedMentions. the posts that ping list their user or role ids
// discord exposes content on direct bot mentions without the privileged message content intent.
const client = new Client({
  // discord turns down a login on one connection from 2,500 servers, so it says how many to open
  shards: 'auto',
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
  presence: { activities: [{ name: 'playing melee', type: ActivityType.Custom }] },
  allowedMentions: { parse: [] },
  // nothing here reads old messages, and discord.js keeps 200 a channel, about 200MB for 100 busy servers
  makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 0 }),
});

// replaces whatever was registered before, so old commands go away
async function registerCommands(manager, guildId) {
  await manager.set(registeredCommands()).catch((err) => {
    if (guildId) {
      console.error(`could not register commands for ${guildId} (${err.message})`);
      return;
    }
    if (err.code === RESTJSONErrorCodes.MissingAccess) quit('couldn\'t register the commands, re-invite the bot with the applications.commands scope');
    // usually a command in definitions.js breaking one of discord's limits, which the message names
    quit(`couldn't register the commands (${err.message})`);
  });
}

// /help, /go-bills and /go-sabres in DMs and group chats too. never worth quitting over, since without it everything else still works:
// false when discord turned it down, usually User Install being off in the Developer Portal
async function registerAnywhere(manager) {
  try {
    await manager.set(anywhereCommands());
    return true;
  } catch (err) {
    console.error(`couldn't register /help, /go-bills and /go-sabres for DMs and group chats, so they only work in servers (${err.message})`);
    return false;
  }
}

// what the bot can't post in the channel at all without
function missingPosting(postChannel) {
  const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
  return postChannel.permissionsFor(client.user)?.missing(needed) ?? [];
}

// not worth quitting over: cards without an uploaded picture still post, and thread posts go in the channel
// until it's fixed. threadsOn is the server's /t-o auto-posts threads option
function warnPosting(postChannel, where, threadsOn) {
  if (!postChannel.permissionsFor(client.user)?.has(PermissionFlagsBits.AttachFiles)) {
    console.error(`missing Attach Files in ${where}, so messages that upload character art, rank badges or the Slippi logo will fail`);
  }
  const threads = missingThreadPermissions(postChannel);
  if (threadsOn && threads?.length !== 0) {
    console.error(`threads are on but can't be started in ${where}${threads ? `, missing ${threads.join(' and ')}` : ''}`);
  }
}

// before anything posts, so a message with no picture of its own gets the bot's. then the checks start and
// railway's health check passes
function goLive(singleChannel) {
  setFallbackImage(client.user.displayAvatarURL({ extension: 'png', size: 256 }));
  warmFunPosts();
  process.once('SIGTERM', () => shutdown('SIGTERM', client).catch(console.error));
  process.once('SIGINT', () => shutdown('SIGINT', client).catch(console.error));
  openHistory(stateDir);
  startTracking(client, singleChannel);
  setMasterClient(client);
  setHealthReady(true);
}

function openGuild(guild) {
  if (!state.guilds[guild.id]) {
    forGuild(guild.id).messages = startingMessages();
    save();
  }
  if (state.guilds[guild.id].left) {
    state.guilds[guild.id].left = null;
    save();
  }
}

const registerGuild = (guild) => guildLocal.run(guild.id, () => registerCommands(guild.commands, guild.id));

// one card in the channel discord puts its own join messages in, for a server that just added the bot. it's only a hello,
// so a server without that channel, or one the bot can't post in, just doesn't get it
async function sayHello(guild) {
  const channel = guild.systemChannel;
  if (!channel || missingPosting(channel).length) return;
  await channel.send({ embeds: welcome(publicSite(`/servers/${guild.id}`)) }).catch(() => {});
}

// every server the bot is in, each posting in the channel /t-o auto-posts picked there
async function bootMulti() {
  // before the first await, since a command that lands while the commands register makes the server's entry,
  // and the migration only copies into one that doesn't exist yet
  if (client.guilds.cache.has(process.env.GUILD_ID)) migrateLegacyToGuild(process.env.GUILD_ID, process.env.CHANNEL_ID);
  await client.application.fetch().catch(() => null);
  if (!await registerAnywhere(client.application.commands)) await clearLeftoverCommands([client.application.commands]);

  const guilds = [...client.guilds.cache.values()].filter((guild) => !leaveBlocked(guild));
  guilds.forEach(openGuild);
  // servers that removed the bot while it was off. discord has answered by now, so an empty list is real: the bot
  // is in no servers, and every saved one counts as left
  for (const id of Object.keys(state.guilds)) if (!client.guilds.cache.has(id)) markLeft(id);
  if (!guilds.length) console.error('bot isn\'t in any server yet, invite it with the invite link in the README, then run /t-o auto-posts there');
  // live first. one server's commands take discord a moment, so with a lot of servers the host would give up on the
  // health check before the last one. until then each server keeps the commands from the last start
  goLive();

  for (const guild of guilds) {
    await registerGuild(guild);
    const channelId = postsChannelId(guild.id);
    const postChannel = channelId && await client.channels.fetch(channelId).catch((err) => {
      if (!NOT_THERE.includes(err.code)) console.error(`couldn't load posts channel for ${guild.name} (${err.message})`);
      return null;
    });
    if (!postChannel) {
      console.error(`no posts channel set in ${guild.name}, run /t-o auto-posts channel:#channel there`);
      continue;
    }
    if (!postChannel.isTextBased()) {
      console.error(`can't see a text channel for ${guild.name}, run /t-o auto-posts channel:#channel there`);
      continue;
    }
    const where = `#${postChannel.name} (${guild.name})`;
    const missing = missingPosting(postChannel);
    if (missing.length) {
      console.error(`missing permissions in ${where}: ${missing.join(', ')}`);
      continue;
    }
    console.log(`posting in ${where}`);
    warnPosting(postChannel, where, guildLocal.run(guild.id, () => messageSettings().threads !== 'off'));
  }
}

// one server and one channel, both from the env
async function bootSingle() {
  const guild = await client.guilds.fetch(process.env.GUILD_ID).catch((err) => {
    if (NOT_THERE.includes(err.code)) quit(`bot isn't in server ${process.env.GUILD_ID}, check GUILD_ID or invite it`);
    quit(`couldn't load server ${process.env.GUILD_ID} from Discord (${err.message})`);
  });
  await registerCommands(guild.commands);
  // says who the owner is, whose own commands don't count as usage
  await client.application.fetch().catch(() => null);
  // the global ones are just /go-bills and /go-sabres for DMs. either way, global ones left from a multi-server run go away
  if (!await registerAnywhere(client.application.commands)) await clearLeftoverCommands([client.application.commands]);

  const channel = await client.channels.fetch(postsChannelId()).catch((err) => {
    if (NOT_THERE.includes(err.code)) return null;
    quit(`couldn't load channel ${postsChannelId()} from Discord (${err.message})`);
  });
  if (!channel?.isTextBased()) quit(`can't see a text channel with id ${postsChannelId()}, check the saved bot channel or CHANNEL_ID`);
  const missing = missingPosting(channel);
  if (missing.length) quit(`missing permissions in #${channel.name}: ${missing.join(', ')}`);

  console.log(`logged in as ${client.user.tag}, posting in #${channel.name}`);
  warnPosting(channel, `#${channel.name}`, messageSettings().threads !== 'off');
  goLive(channel);
}

client.once(Events.ClientReady, () => (isMultiGuild() ? bootMulti() : bootSingle()));

// Start optional commands off for new servers. Rejoining servers keep their saved settings.
if (isMultiGuild()) {
  client.on(Events.GuildCreate, async (guild) => {
    if (leaveBlocked(guild, { joining: true })) return;
    const isNew = !state.guilds[guild.id];
    openGuild(guild);
    await registerGuild(guild);
    if (isNew) await sayHello(guild);
    console.log(`joined ${guild.name}, run /t-o auto-posts channel:#channel there`);
  });
  // the saved entry stays for a rejoin, for as long as the website says, but checks skip it and the channel cache goes,
  // so a server the bot left costs no fetches until it's back
  client.on(Events.ChannelDelete, (channel) => dropGuildChannel(channel.guildId));
  client.on(Events.GuildDelete, (guild) => {
    dropGuildChannel(guild.id);
    markLeft(guild.id, guild.name);
    console.log(`left ${guild.name ?? guild.id}, keeping its saved entry for a rejoin`);
  });
}

client.on(Events.MessageCreate, async (message) => {
  // @ping the bot and the Smash helper answers as plain text, like /ask-me
  const started = Date.now();
  let failed = false;
  const answered = await handleMention(message, client).catch((err) => {
    console.error('mention failed:', err.message);
    failed = true;
  });
  if (answered || failed) countRun({ client, guildId: message.guildId, userId: message.author.id, name: '@mention', ms: Date.now() - started, failed });
});

client.on(Events.InteractionCreate, async (interaction) => {
  // everything the bot does is about a server, and an answer outside one would be a DM to someone who may not
  // be in it. the commands only show in servers, but a button on an old DM could still be pressed. /go-bills, /go-sabres
  // and a short /help work anywhere
  if (!interaction.inGuild() && !(interaction.isChatInputCommand() && worksInDMs(interaction))) return;
  if (interaction.isAutocomplete()) {
    await handleAutocomplete(interaction).catch(console.error);
    return;
  }
  // a report's buttons run it again like commands. so do the Apps menu ones on a member
  const button = interaction.isButton();
  if (!interaction.isChatInputCommand() && !interaction.isUserContextMenuCommand() && !button) return;

  // someone's second command starts right away but its start.gg requests wait for their first, see turns.js
  try {
    await inTurn(interaction, async (progress) => {
      const started = Date.now();
      let failed = true;
      try {
        await (button ? handleButton(interaction) : handleCommand(interaction));
        failed = false;
      } finally {
        const { sent, limited } = progress();
        const ms = Date.now() - started;
        console.log(`${described(interaction)}: ${sent} start.gg requests in ${(ms / 1000).toFixed(1)}s${limited ? `, rate limited ${limited} times` : ''}`);
        countRun({
          client, guildId: interaction.guildId, userId: interaction.user.id, name: button ? described(interaction).slice(1) : commandName(interaction), ms, requests: sent, failed,
        });
      }
    });
  } catch (err) {
    console.error(`${described(interaction)} failed:`, err);
    alertBug(`${described(interaction)} failed`, err);
    // detail stays in the logs. users get a plain line saying whether start.gg, slippi, discord or the bot
    // itself went wrong, since the raw text would otherwise land in the channel on a public deferred reply
    const message = failureMessage(err);
    const quiet = { content: message, allowedMentions: { parse: [] } };
    if (button) {
      await buttonFailed(interaction, message).catch(console.error);
    } else if (interaction.replied) {
      await interaction.followUp({ ...quiet, flags: MessageFlags.Ephemeral }).catch(console.error);
    } else if (interaction.deferred) {
      await interaction.editReply(quiet).catch(console.error);
    } else {
      await interaction.reply({ ...quiet, flags: MessageFlags.Ephemeral }).catch(console.error);
    }
  }
});

// /stats verbose, or /stats button for its Full report
function described(interaction) {
  if (interaction.isButton()) return `/${interaction.customId.split(':')[1]} button`;
  return `/${interaction.commandName}${interaction.options.getBoolean('verbose') ? ' verbose' : ''}`;
}

// log instead of crashing
client.on(Events.Error, console.error);
process.on('unhandledRejection', console.error);

// only for a connection discord won't take back, like after the token got reset. discord.js stops trying then, so without
// this the bot would sit offline and still look healthy to the host
client.on(Events.ShardDisconnect, ({ code }) => {
  if (!stopping) quitLoudly(`discord closed the connection for good (${code}), check DISCORD_TOKEN`);
});

// discord being down for a minute shouldn't use up the host's restarts, so anything but a bad token waits before quitting
const LOGIN_WAIT_MS = 60_000;
client.login(process.env.DISCORD_TOKEN).catch(async (err) => {
  if (err.code !== 'TokenInvalid') await wait(LOGIN_WAIT_MS);
  await quitLoudly(`discord login failed: ${err.message}`);
});
