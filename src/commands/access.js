import { MessageFlags } from 'discord.js';
import { inGuildContext, isMultiGuild, postsChannelId, state } from '../store.js';
import {
  activePause, commandsOn, commandsPaused, messageSettings, offEverywhere, serverOff, switchedOn, withSetup, wrappedClosed,
} from '../message-settings.js';
import { t } from '../i18n/index.js';
import { publicSite } from '../master/guard.js';
import { ANYWHERE, COMMAND_GROUPS, MEMBER_SCOUT, STAT_COMMANDS, everythingOff, groupOf, webOnlyCommand } from './groups.js';

// whether a command can run here, right now, and who gets to see the answer. the website is let past every switch, since
// those are for discord. interaction.site is how much that person can do there, see master/levels.js, and
// interaction.master is only the bot's own staff

// /scout, /run and Scout them always answer privately, whatever /t-o feature-select stat_replies says
export const ALWAYS_PRIVATE = new Set(['scout', 'run', MEMBER_SCOUT]);
// the ones a TO needs before a bot channel is set
const SETUP_COMMANDS = ['t-o pause', 't-o auto-posts', 't-o standings', 't-o schedule', 't-o channels', 't-o feature-select'];

const STOPPED = 'The bot is stopped by its owner right now.';

// "player-track add", or just the command for the ones without subcommands. a subcommand group would go in the middle
export function commandName(interaction) {
  const group = interaction.options.getSubcommandGroup?.(false);
  const subcommand = interaction.options.getSubcommand(false);
  return [interaction.commandName, group, subcommand].filter(Boolean).join(' ');
}

// multi-server builds run each interaction inside its server's state, see store.js. single-server builds,
// DMs and the test fakes, which have no guildId, read the root
export const inGuild = (interaction, run) => inGuildContext(isMultiGuild() && interaction.guildId, run);

// what everything answers while the owner has the whole bot stopped, or switched off in this server, or null. the bot's own
// staff get past it on the website
export function stopped(interaction) {
  if (interaction.master) return null;
  if (state.emergency?.killed) return t(STOPPED);
  return serverOff(interaction.guildId) ? inGuild(interaction, () => t('The bot\'s owner switched it off in this server.')) : null;
}

// what a command or button says while /t-o pause has everything stopped, or null. the pause command itself still works
export function paused(interaction, name) {
  if (interaction.site || name === 't-o pause' || !commandsPaused()) return null;
  const { until } = activePause();
  return until
    ? t`The bot is paused in this server until <t:${until}:f>. A TO or anyone with Manage Server can turn it back on with \`/t-o pause\`.`
    : t('The bot is paused in this server. A TO or anyone with Manage Server can turn it back on with `/t-o pause`.');
}

// what a command says when /t-o feature-select turned its group off in this server, or the bot's owner did everywhere, or
// null. one that's off everywhere stays in discord's picker, since taking it out means sending every server its list again
export function turnedOff(interaction, name) {
  if (!interaction.master && offEverywhere('commands', groupOf(name))) return t('That one is switched off everywhere for now, by the bot\'s owner.');
  if (interaction.site) return null;
  if (messageSettings().webOnly && webOnlyCommand(name)) {
    return t('That one only changes on the bot\'s website now, so Discord doesn\'t offer it.');
  }
  const group = groupOf(name);
  if (!group || commandsOn(group)) return null;
  if (group === 'wrapped' && wrappedClosed()) return wrappedClosed();
  return withSetup(t`That's turned off in this server (**${t(COMMAND_GROUPS[group].label)}**).`, t('A TO can turn it back on with `/t-o feature-select`.'));
}

// every public reply stays in the posts channel or its threads, or the stats channel when /t-o channels sets one.
// settings stay reachable for setup, matchmaking has its own channel choice, and /t-o saved-list and /feedback only ever
// answer privately
function worksAnywhere(interaction) {
  const { commandName: command } = interaction;
  if (command === 'matchmaking' || command === 'feedback') return true;
  // there's nowhere to send someone for it yet, and it says how to start
  if (command === 'help') return !postsChannelId();
  if (ANYWHERE.includes(command)) return !state.messages.sportsMainOnly;
  if (command !== 't-o') return false;
  const name = commandName(interaction);
  return SETUP_COMMANDS.includes(name) || name.startsWith('t-o saved-list ');
}

// what to do in a server that hasn't picked a bot channel
export function noChannelYet({ guildId }) {
  const line = withSetup(t('This server has no bot channel yet.'), t('A TO picks it with `/t-o auto-posts channel:`.'));
  const page = publicSite(`/servers/${guildId}`);
  return page ? `${line} ${t`Someone with Manage Server can set the bot up here: ${page}`}` : line;
}

// what /help says to do first in a server that isn't set up yet, or null
export function startHere(interaction) {
  if (!postsChannelId()) return noChannelYet(interaction);
  const page = publicSite(`/servers/${interaction.guildId}/features`);
  return page && everythingOff() ? t`Everything is still off. Someone with Manage Server can turn on what this server wants here: ${page}` : null;
}

// what to do when every post about what just got tracked is off here, or null when one is on
export function nothingPosts({ guildId }, types) {
  if (types.some(switchedOn)) return null;
  const line = withSetup(t('Those posts are off here, so nothing posts yet.'), t('A TO turns them on with `/t-o auto-posts`.'));
  const page = publicSite(`/servers/${guildId}/features`);
  return page ? `${line} ${t`Someone with Manage Server can turn them on here: ${page}`}` : line;
}

// where to run a command instead of here, or null when here is fine. a button passes the name of the report it runs
export function wrongChannel(interaction, name = interaction.commandName) {
  // partial interactions in tests have no channel; real server interactions always do
  if (worksAnywhere(interaction) || !interaction.channelId) return null;
  const statsId = (STAT_COMMANDS.has(name) && state.channels?.stats) || null;
  const channelId = statsId ?? postsChannelId();
  const parent = interaction.channel?.isThread?.() ? interaction.channel.parentId : null;
  if (channelId && (interaction.channelId === channelId || parent === channelId)) return null;
  if (statsId) return withSetup(t`Use stat commands in <#${statsId}>.`, t('A TO picks that channel with `/t-o channels`.'));
  return channelId
    ? withSetup(t`Use the bot in <#${channelId}>.`, t('A TO picks the channel with `/t-o auto-posts channel:`.'))
    : noChannelYet(interaction);
}

export function needsPrivateReply(interaction) {
  if (interaction.commandName === 'help') return state.messages.privateHelp || !postsChannelId();
  if (ALWAYS_PRIVATE.has(interaction.commandName)) return true;
  if (!STAT_COMMANDS.has(interaction.commandName)) return false;
  const mode = messageSettings().statReplies;
  return mode === 'private' || (mode === 'both' && Boolean(interaction.options?.getBoolean?.('private')));
}

// the same interaction with every answer private: the first reply, deferrals and follow-ups together
export function forcePrivate(interaction) {
  const privately = (method) => (payload) => {
    interaction.ephemeral = true;
    return interaction[method]({ ...payload, flags: MessageFlags.Ephemeral });
  };
  const answers = { ephemeral: true, deferReply: privately('deferReply'), reply: privately('reply'), followUp: privately('followUp') };
  return new Proxy(interaction, {
    get(target, prop, receiver) {
      if (Object.hasOwn(answers, prop)) return answers[prop];
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
