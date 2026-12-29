import { MessageFlags, PermissionFlagsBits, RESTJSONErrorCodes, ThreadAutoArchiveDuration } from 'discord.js';
import * as embeds from '../embeds/index.js';
import { colors } from '../embeds/shared.js';
import { state, save } from '../store.js';
import { serverMembers } from '../accounts.js';
import { messageSettings } from '../message-settings.js';
import { secondsNow } from '../time.js';
import { count, listOf, t } from '../i18n/index.js';
import { ALL_GAMES, MATCHMAKING } from './options.js';
import { unsafePingRole } from './ping-roles.js';
import { answer, replyEphemeral } from './replies.js';
import { createRole, isTO, notTO } from './to.js';

// hours a timed role can last, 30 minutes to a day, the same as duration's limits in definitions.js.
// decimals work, like 0.5 for 30 minutes
const MATCHMAKING_DURATION_MIN = 0.5;
const MATCHMAKING_DURATION_MAX = 24;

// a timed role, so a restart doesn't cancel it
const expiryKey = (discordId, game) => `${discordId}:${game}`;

// 30 -> 30 minutes, 60 -> 1 hour, 90 -> 1 hour 30 minutes
function formatDuration(minutes) {
  if (minutes < 60) return count(minutes, 'minute');
  const hours = count(Math.floor(minutes / 60), 'hour');
  return minutes % 60 ? `${hours} ${count(minutes % 60, 'minute')}` : hours;
}

// the saved id first, so a role renamed in server settings still counts, then the name, for one made by
// hand or lost with the state file. whichever turns up gets saved
function savedRole(guild, game) {
  const roles = guild.roles.cache;
  return roles.get(state.matchmaking[game]) ?? roles.find((each) => each.name === MATCHMAKING[game].role);
}

// one that has staff permissions now can't be handed out or pinged anymore
function findRole(guild, game) {
  const role = savedRole(guild, game);
  if (role && unsafePingRole(role)) return null;
  if (role && state.matchmaking[game] !== role.id) {
    state.matchmaking[game] = role.id;
    save();
  }
  return role;
}

// it's only there to be pinged, so it grants nothing. mentionable so anyone can @ it without the bot,
// and no color, which would recolor the name of everyone who has it
async function makeRole(guild, game) {
  const role = await createRole(guild, { name: MATCHMAKING[game].role, permissions: [], mentionable: true, reason: 'first /matchmaking role' });
  state.matchmaking[game] = role.id;
  save();
  return role;
}

// when a timed role comes off. null keeps it until it's taken off by hand, which also clears a stale timer
function setExpiry(key, minutes) {
  if (minutes === null && !(key in state.matchmakingExpiry)) return;
  if (minutes === null) delete state.matchmakingExpiry[key];
  else state.matchmakingExpiry[key] = secondsNow() + minutes * 60;
  save();
}

// /matchmaking role: hands whoever ran it the role, or takes it back if they have it. the role gets made the
// first time. duration keeps it for that long, then the background check takes it off.
// making and handing out roles can take discord past the 3 seconds a command gets, so it defers first
async function matchmakingRole(interaction) {
  const game = interaction.options.getString('game', true);
  const hours = interaction.options.getNumber('duration');
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (hours !== null && !(hours >= MATCHMAKING_DURATION_MIN && hours <= MATCHMAKING_DURATION_MAX)) {
    return answer(interaction, t`Duration is hours to keep the role, ${MATCHMAKING_DURATION_MIN}-${MATCHMAKING_DURATION_MAX}. Leave it out to keep it until you take it off.`);
  }
  const minutes = hours === null ? null : Math.round(hours * 60);
  const role = findRole(interaction.guild, game);
  const name = role?.name ?? MATCHMAKING[game].role;
  try {
    const said = await switchRole(interaction, { game, role, name, minutes });
    setExpiry(expiryKey(interaction.user.id, game), minutes);
    return answer(interaction, said);
  } catch (err) {
    if (err.code === RESTJSONErrorCodes.MissingPermissions) {
      return answer(interaction, t`I couldn't change your **${name}** role. That needs Manage Roles, with my role above ${name}.`);
    }
    // the generic error reply blames start.gg, which this never asks
    console.error(err);
    return answer(interaction, t`Discord didn't let me change your **${name}** role just now. Try again in a minute.`);
  }
}

// says what it did. someone who has the role and gives a duration keeps it for that long instead of losing it
async function switchRole({ guild, member }, { game, role, name, minutes }) {
  const hasIt = role && member.roles.cache.has(role.id);
  if (hasIt && minutes !== null) return t`Keeping your **${name}** role for ${formatDuration(minutes)}, then it comes off on its own.`;
  if (hasIt) {
    await member.roles.remove(role);
    return t`Took off your **${name}** role, so it won't ping you anymore.`;
  }
  await member.roles.add(role ?? await makeRole(guild, game));
  const howToPing = t`\`/matchmaking search game:${MATCHMAKING[game].label}\` pings it, and so does typing @${name}.`;
  return minutes === null
    ? t`You have the **${name}** role now, so you'll get pinged when someone wants games. ${howToPing}`
    : t`You have the **${name}** role now for ${formatDuration(minutes)}, so you'll get pinged when someone wants games. It comes off on its own after that. ${howToPing}`;
}

// takes off the timed roles whose time is up. a restart doesn't cancel them since the times are saved.
// returns who lost the role, so tests can see it
async function checkMatchmakingExpiry(guild, now = secondsNow()) {
  const expiries = state.matchmakingExpiry;
  const due = Object.entries(expiries).filter(([, at]) => at <= now).map(([key, at]) => {
    const [discordId, game] = key.split(':');
    return { key, at, discordId, game };
  });
  if (!due.length || !guild) return [];
  const removed = [];
  for (const [game, entries] of Map.groupBy(due, (entry) => entry.game)) removed.push(...await expireRoles(guild, game, entries));
  save();
  return removed;
}

async function expireRoles(guild, game, entries) {
  const expiries = state.matchmakingExpiry;
  // taking a role back is fine whatever it can do now
  const role = MATCHMAKING[game] && savedRole(guild, game);
  if (!role) {
    for (const { key } of entries) delete expiries[key];
    return [];
  }
  let members;
  try {
    members = await serverMembers(guild, entries.map(({ discordId }) => discordId));
  } catch (err) {
    console.error('checking matchmaking expiry failed:', err.message);
    return [];
  }
  const removed = [];
  for (const { key, discordId, at } of entries) {
    // renewed, or cleared by a role change, while members were fetching: the new timer isn't ours to drop
    if (expiries[key] !== at) continue;
    const member = members.get(discordId);
    // left the server, or took it off by hand
    if (!member?.roles.cache.has(role.id)) {
      delete expiries[key];
      continue;
    }
    // the role was replaced while fetching: the next check starts from the new one
    if (savedRole(guild, game)?.id !== role.id) continue;
    try {
      await member.roles.remove(role);
    } catch (err) {
      // the timer stays, so the next check tries again
      console.error(`taking the matchmaking role off ${discordId} failed:`, err.message);
      continue;
    }
    if (expiries[key] === at) {
      delete expiries[key];
      removed.push({ discordId, game, roleId: role.id });
    } else {
      // renewed while the role came off: give it back and let the new timer run
      await member.roles.add(role).catch((err) => console.error(`putting the matchmaking role back on ${discordId} failed:`, err.message));
    }
  }
  return removed;
}

// one search per person per game this often, so nobody can ping the whole role over and over. kept in memory,
// since a restart forgetting one only lets a single extra ping through. keyed by server too
const SEARCH_COOLDOWN_MINUTES = 10;
const searchedAt = new Map();

// for tests, which search as the same person over and over
const forgetSearches = () => searchedAt.clear();

function startCooldown(key) {
  const now = secondsNow();
  for (const [old, at] of searchedAt) if (at <= now - SEARCH_COOLDOWN_MINUTES * 60) searchedAt.delete(old);
  searchedAt.set(key, now);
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
  const cooldown = `${interaction.guildId ?? ''}:${interaction.user.id}:${game}`;
  const last = searchedAt.get(cooldown);
  const again = last && last + SEARCH_COOLDOWN_MINUTES * 60;
  if (again > Date.now() / 1000) {
    return replyEphemeral(interaction, t`You pinged **${role.name}** <t:${last}:R>. You can ping it again <t:${again}:R>, and anyone with the role can still answer that one.`);
  }
  // discord drops a bot's ping to a role that isn't mentionable unless the bot has Mention Everyone
  if (!role.mentionable && !interaction.appPermissions?.has(PermissionFlagsBits.MentionEveryone)) {
    return replyEphemeral(interaction, t`**${role.name}** can't be pinged right now. A server admin can turn on "Allow anyone to @mention this role" in its settings.`);
  }
  const card = embeds.matchmaking({
    label,
    color: colors[game],
    discordId: interaction.user.id,
    avatar: interaction.member.displayAvatarURL(),
    message: interaction.options.getString('message')?.trim(),
  });
  // the role is the only thing that pings, not a name or @everyone typed into the message
  const ping = { content: `<@&${role.id}>`, embeds: [card], allowedMentions: { roles: [role.id] } };
  // started before anything is sent, so a second search racing this one stands down, and dropped when nothing
  // posted, so a failed search can retry at once
  startCooldown(cooldown);
  let posted = null;
  try {
    posted = await postSearch(interaction, game, ping);
  } finally {
    if (!posted) searchedAt.delete(cooldown);
  }
  if (posted && interaction.options.getBoolean('thread')) {
    await startSearchThread(interaction, posted === 'here' ? await interaction.fetchReply() : posted, label);
  }
}

// posts the ping in the saved channel, or here when there's none. the message it became, 'here' for the reply
// itself, or null once it said why nothing posted
async function postSearch(interaction, game, ping) {
  const { label } = MATCHMAKING[game];
  const channelId = state.matchmakingChannels[game];
  if (!channelId || channelId === interaction.channelId) {
    await interaction.reply(ping);
    return 'here';
  }
  const channel = await interaction.guild.channels.fetch(channelId).catch((err) => (err.code === RESTJSONErrorCodes.UnknownChannel ? null : 'unreachable'));
  if (!channel) {
    // discord confirmed the saved channel is gone, so forget it and post here
    delete state.matchmakingChannels[game];
    save();
    await interaction.reply(ping);
    const content = t`The saved ${label} channel is gone, so this posted here. A TO can set a new one with \`/matchmaking channel\`.`;
    await interaction.followUp({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
    return 'here';
  }
  // a timeout or lost permissions is not a deleted channel: keep the saved one and ping nobody
  if (channel === 'unreachable' || !channel.isTextBased()) {
    await replyEphemeral(interaction, t`I couldn't post in the saved ${label} channel <#${channelId}> just now, so nothing posted. Try again in a minute. If it stays that way, a TO can set a new one with \`/matchmaking channel\`.`);
    return null;
  }
  try {
    const posted = await channel.send(ping);
    await replyEphemeral(interaction, t`Posted your ${label} search in <#${channel.id}>.`);
    return posted;
  } catch (err) {
    console.error(`posting a ${label} search in <#${channelId}> failed:`, err.message);
    await replyEphemeral(interaction, t`I couldn't post in <#${channelId}>. Give me View Channel and Send Messages there, then try again.`);
    return null;
  }
}

// thread:True starts a thread on the search to arrange games. discord archives it after a day with no messages,
// so nothing has to clean it up. the ping stays even when the thread can't start, so a permission change never
// loses the search
async function startSearchThread(interaction, posted, label) {
  try {
    const name = interaction.member.displayName ?? interaction.user.username;
    const dated = new Date().toLocaleDateString('en-US', { timeZone: messageSettings().timezone, month: 'numeric', day: 'numeric' });
    await posted.startThread({ name: `${label}:${name} (${dated})`.slice(0, 100), autoArchiveDuration: ThreadAutoArchiveDuration.OneDay });
  } catch (err) {
    console.error('starting a matchmaking thread failed:', err.message);
    const content = t('Posted your search, but I couldn\'t start a thread here. A server admin can turn on **Create Public Threads** and **Send Messages in Threads** for this channel.');
    await interaction.followUp({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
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
  if (channel && clear) return replyEphemeral(interaction, t('Pick either a channel or `clear:True`, not both.'));
  if (!isTO(interaction)) return notTO(interaction, t('set matchmaking channels'));
  if (clear) {
    for (const game of games) delete state.matchmakingChannels[game];
    save();
    return replyEphemeral(interaction, t`**${label}** searches post wherever the command runs now.`);
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const target = await interaction.guild.channels.fetch(channel.id).catch(() => null);
  if (!target) return answer(interaction, t`Couldn't use that channel for **${label}** searches. Pick one in this server.`);
  if (!target.isTextBased()) return answer(interaction, t`**${label}** searches need a text channel.`);
  // the bot's own member isn't always cached. then discord says no on the first search instead
  const me = interaction.guild.members.me;
  if (me && !target.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
    return answer(interaction, t`I can't post in <#${target.id}>. Give me View Channel and Send Messages there first.`);
  }
  for (const game of games) state.matchmakingChannels[game] = target.id;
  save();
  return answer(interaction, t`**${label}** searches will post in <#${target.id}>.`);
}

export { matchmakingRole, matchmakingSearch, matchmakingChannel, checkMatchmakingExpiry, expiryKey, forgetSearches, SEARCH_COOLDOWN_MINUTES };
