import { MessageFlags, PermissionFlagsBits, ThreadAutoArchiveDuration } from 'discord.js';
import * as embeds from '../embeds/index.js';
import { colors, count } from '../embeds/shared.js';
import { state, save } from '../store.js';
import { serverMembers } from '../accounts.js';
import { isTO, notTO } from './to.js';
import { ALL_GAMES, MATCHMAKING } from './definitions.js';
import { replyEphemeral, t } from './shared.js';
import { listOf } from '../i18n.js';

// discord's code for missing permissions, which includes a role sitting above the bot's
const MISSING_PERMISSIONS = 50013;
// discord's code for a channel that doesn't exist anymore, as opposed to one that can't be reached right now
const UNKNOWN_CHANNEL = 10003;

// hours a timed role can last, 30 minutes to a day, the same as duration's limits in definitions.js.
// decimals work, like 0.5 for 30 minutes
const MATCHMAKING_DURATION_MIN = 0.5;
const MATCHMAKING_DURATION_MAX = 24;

// a timed role, so a restart doesn't cancel it
const expiryKey = (discordId, game) => `${discordId}:${game}`;

// 30 -> 30 minutes, 60 -> 1 hour, 90 -> 1 hour 30 minutes
function formatDuration(minutes) {
  if (minutes < 60) return count(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!rest) return count(hours, 'hour');
  return `${count(hours, 'hour')} ${count(rest, 'minute')}`;
}

// the saved id first, so a role renamed in server settings still counts, then the name, for one made by
// hand or lost with the state file. whichever turns up gets saved
function findRole(guild, game) {
  const roles = guild.roles.cache;
  const role = roles.get(state.matchmaking[game]) ?? roles.find((each) => each.name === MATCHMAKING[game].role);
  if (role && state.matchmaking[game] !== role.id) {
    state.matchmaking[game] = role.id;
    save();
  }
  return role;
}

// it's only there to be pinged, so it grants nothing. mentionable so anyone can @ it without the bot,
// and no color, which would recolor the name of everyone who has it
async function makeRole(guild, game) {
  const role = await guild.roles.create({ name: MATCHMAKING[game].role, permissions: [], mentionable: true, reason: 'first /matchmaking role' });
  state.matchmaking[game] = role.id;
  save();
  return role;
}

// when a timed role comes off, or null to keep it until it's taken off by hand
function setExpiry(key, minutes) {
  if (minutes != null) {
    state.matchmakingExpiry[key] = Math.floor(Date.now() / 1000) + minutes * 60;
  } else if (key in state.matchmakingExpiry) {
    delete state.matchmakingExpiry[key];
  } else {
    return;
  }
  save();
}

// /matchmaking role: hands whoever ran it the role, or takes it back if they have it. the role gets made the
// first time. duration keeps it for that many minutes, then the background check takes it off.
// making and handing out roles can take discord past the 3 seconds a command gets, so it defers first
async function matchmakingRole(interaction) {
  const game = interaction.options.getString('game', true);
  const hours = interaction.options.getNumber('duration');
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (hours != null && (!Number.isFinite(hours) || hours < MATCHMAKING_DURATION_MIN || hours > MATCHMAKING_DURATION_MAX)) {
    return interaction.editReply(t`Duration is hours to keep the role, ${MATCHMAKING_DURATION_MIN}-${MATCHMAKING_DURATION_MAX}. Leave it out to keep it until you take it off.`);
  }
  const minutes = hours == null ? null : Math.round(hours * 60);
  const { guild, member } = interaction;
  let role = findRole(guild, game);
  const name = role?.name ?? MATCHMAKING[game].role;
  const howToPing = t`\`/matchmaking search game:${MATCHMAKING[game].label}\` pings it, and so does typing @${name}.`;
  let reply;
  try {
    if (role && member.roles.cache.has(role.id)) {
      if (minutes == null) {
        await member.roles.remove(role);
        reply = t`Took off your **${name}** role, so it won't ping you anymore.`;
      } else {
        reply = t`Keeping your **${name}** role for ${formatDuration(minutes)}, then it comes off on its own.`;
      }
    } else {
      role ??= await makeRole(guild, game);
      await member.roles.add(role);
      reply = minutes == null
        ? t`You have the **${name}** role now, so you'll get pinged when someone wants games. ${howToPing}`
        : t`You have the **${name}** role now for ${formatDuration(minutes)}, so you'll get pinged when someone wants games. It comes off on its own after that. ${howToPing}`;
    }
    // no duration also clears a stale timer from a role taken off by hand
    setExpiry(expiryKey(interaction.user.id, game), minutes);
  } catch (err) {
    if (err.code === MISSING_PERMISSIONS) {
      reply = t`I couldn't change your **${name}** role. That needs Manage Roles, with my role above ${name}.`;
    } else {
      // the generic error reply blames start.gg, which this never asks
      console.error(err);
      reply = t`Discord didn't let me change your **${name}** role just now. Try again in a minute.`;
    }
  }
  return interaction.editReply(reply);
}

// timed roles whose time is up. a restart doesn't cancel them since the times are saved.
// returns who lost the role, so tests can see it
async function checkMatchmakingExpiry(guild, now = Math.floor(Date.now() / 1000)) {
  const expiries = state.matchmakingExpiry;
  const due = Object.entries(expiries).filter(([, at]) => at <= now);
  if (!due.length || !guild) return [];
  const byGame = new Map();
  let changed = false;
  const drop = (key) => {
    delete expiries[key];
    changed = true;
  };
  for (const [key, at] of due) {
    const sep = key.lastIndexOf(':');
    const discordId = key.slice(0, sep);
    const game = key.slice(sep + 1);
    if (!discordId || !MATCHMAKING[game]) {
      drop(key);
      continue;
    }
    if (!byGame.has(game)) byGame.set(game, []);
    byGame.get(game).push({ key, discordId, at });
  }
  const removed = [];
  for (const [game, entries] of byGame) {
    const role = findRole(guild, game);
    if (!role) {
      for (const { key } of entries) drop(key);
      continue;
    }
    let members;
    try {
      members = await serverMembers(guild, entries.map((entry) => entry.discordId));
    } catch (err) {
      console.error('checking matchmaking expiry failed:', err.message);
      continue;
    }
    for (const { key, discordId, at } of entries) {
      // renewed, or cleared by a role change, while members were fetching: the new timer isn't ours to drop
      if (expiries[key] !== at) continue;
      const member = members.get(discordId);
      // left the server, or took it off by hand
      if (!member?.roles.cache.has(role.id)) {
        if (expiries[key] === at) drop(key);
        continue;
      }
      // the role was replaced while fetching: the next check starts from the new one
      if (findRole(guild, game)?.id !== role.id) continue;
      try {
        await member.roles.remove(role);
        if (expiries[key] !== at) {
          // renewed while the role came off: give it back and let the new timer run
          await member.roles.add(role).catch((err) => console.error(`putting the matchmaking role back on ${discordId} failed:`, err.message));
          continue;
        }
        drop(key);
        removed.push({ discordId, game, roleId: role.id });
      } catch (err) {
        console.error(`taking the matchmaking role off ${discordId} failed:`, err.message);
        // kept, so the next check tries again
      }
    }
  }
  if (changed) save();
  return removed;
}

// one search per person per game this often, so nobody can ping the whole role over and over. kept in memory,
// since a restart forgetting one only lets a single extra ping through. keyed by server too
const SEARCH_COOLDOWN_MINUTES = 10;
const searchedAt = new Map();
const searchKey = (interaction, game) => `${interaction.guildId ?? ''}:${interaction.user.id}:${game}`;

// for tests, which search as the same person over and over
const forgetSearches = () => searchedAt.clear();

function searched(interaction, game) {
  const now = Math.floor(Date.now() / 1000);
  for (const [key, at] of searchedAt) if (at <= now - SEARCH_COOLDOWN_MINUTES * 60) searchedAt.delete(key);
  searchedAt.set(searchKey(interaction, game), now);
}

// /matchmaking search: pings the role with a card saying who's looking. only people with the role can, so it can't
// be used to ping a group someone isn't in. thread:True starts a thread on the ping to arrange games.
// a TO can point each game's searches at their own channel with /matchmaking channel, otherwise they
// post wherever the command ran
async function matchmakingSearch(interaction) {
  const game = interaction.options.getString('game', true);
  const { label } = MATCHMAKING[game];
  const role = findRole(interaction.guild, game);
  // the master view runs as the bot's owner, who may not be in this server
  if (!role || !interaction.member?.roles.cache.has(role.id)) {
    return replyEphemeral(interaction, t`You need the **${role?.name ?? MATCHMAKING[game].role}** role to ping it. \`/matchmaking role game:${label}\` gives it to you.`);
  }
  const last = searchedAt.get(searchKey(interaction, game));
  const again = last && last + SEARCH_COOLDOWN_MINUTES * 60;
  if (again > Date.now() / 1000) {
    return replyEphemeral(interaction, t`You pinged **${role.name}** <t:${last}:R>. You can ping it again <t:${again}:R>, and anyone with the role can still answer that one.`);
  }
  // discord drops a bot's ping to a role that isn't mentionable unless the bot has Mention Everyone
  if (!role.mentionable && !interaction.appPermissions?.has(PermissionFlagsBits.MentionEveryone)) {
    return replyEphemeral(interaction, t`**${role.name}** can't be pinged right now. A server admin can turn on "Allow anyone to @mention this role" in its settings.`);
  }
  // reserve the cooldown slot before anything is sent, so a second search racing this one sees it and
  // stands down. released below on every path where nothing posted, so a failed search can retry at once
  const reservedAt = Math.floor(Date.now() / 1000);
  searchedAt.set(searchKey(interaction, game), reservedAt);
  const release = () => { if (searchedAt.get(searchKey(interaction, game)) === reservedAt) searchedAt.delete(searchKey(interaction, game)); };
  const card = embeds.matchmaking({
    label,
    color: colors[game],
    discordId: interaction.user.id,
    avatar: interaction.member.displayAvatarURL(),
    message: interaction.options.getString('message')?.trim(),
  });
  // the role is the only thing that pings, not a name or @everyone typed into the message
  const ping = { content: `<@&${role.id}>`, embeds: [card], allowedMentions: { roles: [role.id] } };
  const thread = interaction.options.getBoolean('thread');
  const channelId = state.matchmakingChannels[game];
  if (channelId && channelId !== interaction.channelId) {
    let target = null;
    let unreachable = false;
    try { target = await interaction.guild.channels.fetch(channelId); }
    catch (err) { if (err.code === UNKNOWN_CHANNEL) target = null; else unreachable = true; }
    if (unreachable || (target && !target.isTextBased())) {
      // a timeout or lost permissions is not a deleted channel: keep the saved one and ping nobody
      release();
      return replyEphemeral(interaction, t`I couldn't post in the saved ${label} channel <#${channelId}> just now, so nothing posted. Try again in a minute. If it stays that way, a TO can set a new one with \`/matchmaking channel\`.`);
    }
    if (target?.isTextBased()) {
      let posted;
      try {
        posted = await target.send(ping);
        searched(interaction, game);
        await replyEphemeral(interaction, t`Posted your ${label} search in <#${target.id}>.`);
      } catch (err) {
        release();
        console.error(`posting a ${label} search in <#${channelId}> failed:`, err.message);
        return replyEphemeral(interaction, t`I couldn't post in <#${channelId}>. Give me View Channel and Send Messages there, then try again.`);
      }
      if (thread) await startSearchThread(interaction, posted, label);
      return;
    }
    // discord confirmed the saved channel is gone, so forget it and post here
    delete state.matchmakingChannels[game];
    save();
    try { await interaction.reply(ping); } catch (err) { release(); throw err; }
    searched(interaction, game);
    await interaction.followUp({ content: t`The saved ${label} channel is gone, so this posted here. A TO can set a new one with \`/matchmaking channel\`.`, flags: MessageFlags.Ephemeral }).catch(() => {});
  } else {
    try { await interaction.reply(ping); } catch (err) { release(); throw err; }
    searched(interaction, game);
  }
  if (thread) await startSearchThread(interaction, await interaction.fetchReply(), label);
}

// thread:True starts a thread on the search to arrange games. discord archives it after a day with no messages,
// so nothing has to clean it up. the ping stays even when the thread can't start, so a permission change never
// loses the search
async function startSearchThread(interaction, posted, label) {
  try {
    const name = interaction.member.displayName ?? interaction.user.username;
    const today = new Date();
    const dated = `${today.getUTCMonth() + 1}/${today.getUTCDate()}`;
    await posted.startThread({ name: `${label}:${name} (${dated})`.slice(0, 100), autoArchiveDuration: ThreadAutoArchiveDuration.OneDay });
  } catch (err) {
    console.error('starting a matchmaking thread failed:', err.message);
    await interaction.followUp({ content: t('Posted your search, but I couldn\'t start a thread here. A server admin can turn on **Create Public Threads** and **Send Messages in Threads** for this channel.'), flags: MessageFlags.Ephemeral }).catch(() => {});
  }
}

// /matchmaking channel: where a game's searches post. anyone can look, only TOs change it. game:All looks at,
// sets or clears every game at once, so they can share one channel. left out means wherever the command runs.
// the channel gets checked when it's set, so a missing permission fails there instead of on the next search
async function matchmakingChannel(interaction) {
  const picked = interaction.options.getString('game', true);
  const games = picked === ALL_GAMES ? Object.keys(MATCHMAKING) : [picked];
  // "Ultimate and Melee" for all of them
  const label = listOf(games.map((game) => MATCHMAKING[game].label));
  const channel = interaction.options.getChannel('channel');
  const clear = interaction.options.getBoolean('clear') ?? false;
  if (!channel && !clear) {
    const lines = games.map((game) => {
      const saved = state.matchmakingChannels[game];
      const one = MATCHMAKING[game].label;
      return saved ? t`**${one}** searches post in <#${saved}>.` : t`**${one}** searches post wherever the command runs.`;
    });
    return replyEphemeral(interaction, lines.join('\n'));
  }
  if (channel && clear) {
    return replyEphemeral(interaction, t('Pick either a channel or `clear:True`, not both.'));
  }
  if (!isTO(interaction)) return notTO(interaction, t('set matchmaking channels'));
  if (clear) {
    if (games.some((game) => state.matchmakingChannels[game])) {
      for (const game of games) delete state.matchmakingChannels[game];
      save();
    }
    return replyEphemeral(interaction, t`**${label}** searches post wherever the command runs now.`);
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const target = await interaction.guild.channels.fetch(channel.id).catch(() => null);
  if (!target) {
    return interaction.editReply({ content: t`Couldn't use that channel for **${label}** searches. Pick one in this server.`, allowedMentions: { parse: [] } });
  }
  if (!target.isTextBased()) {
    return interaction.editReply({ content: t`**${label}** searches need a text channel.`, allowedMentions: { parse: [] } });
  }
  // the bot's own member isn't always cached. then discord says no on the first search instead
  const me = interaction.guild.members.me;
  if (me && !target.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
    return interaction.editReply({ content: t`I can't post in <#${target.id}>. Give me View Channel and Send Messages there first.`, allowedMentions: { parse: [] } });
  }
  for (const game of games) state.matchmakingChannels[game] = target.id;
  save();
  return interaction.editReply({ content: t`**${label}** searches will post in <#${target.id}>.`, allowedMentions: { parse: [] } });
}

export { matchmakingRole, matchmakingSearch, matchmakingChannel, checkMatchmakingExpiry, expiryKey, forgetSearches, SEARCH_COOLDOWN_MINUTES };
