import { MessageFlags } from 'discord.js';
import { inGuildContext, isMultiGuild, postsChannelId, state } from '../store.js';
import { activePause, commandsOn, commandsPaused, messageSettings, withSetup } from '../message-settings.js';
import { t } from '../i18n/index.js';
import { ANYWHERE, COMMAND_GROUPS, MEMBER_SCOUT, groupOf, webOnlyCommand } from './groups.js';

// whether a command can run here, right now, and who gets to see the answer. the owner's page, interaction.master,
// is let past every switch, since those are for discord

// /scout, /run and Scout them always answer privately, whatever /t-o feature-select stat_replies says
export const ALWAYS_PRIVATE = new Set(['scout', 'run', MEMBER_SCOUT]);
export const STAT_COMMANDS = new Set(COMMAND_GROUPS.stats.commands);
// the ones a TO needs before a bot channel is set
const SETUP_COMMANDS = ['t-o pause', 't-o auto-posts', 't-o standings', 't-o schedule', 't-o channels', 't-o feature-select'];

const STOPPED = 'The bot is stopped by its owner from the emergency section of `/master`.';

// "player-track add", or just the command for the ones without subcommands. a subcommand group would go in the middle
export function commandName(interaction) {
  const group = interaction.options.getSubcommandGroup?.(false);
  const subcommand = interaction.options.getSubcommand(false);
  return [interaction.commandName, group, subcommand].filter(Boolean).join(' ');
}

// multi-server builds run each interaction inside its server's state, see store.js. single-server builds,
// DMs and the test fakes, which have no guildId, read the root
export const inGuild = (interaction, run) => inGuildContext(isMultiGuild() && interaction.guildId, run);

// the /master kill switch's answer everywhere but the page itself, or null
export const stopped = (interaction) => (state.emergency?.killed && !interaction.master ? t(STOPPED) : null);

// what a command or button says while /t-o pause has everything stopped, or null. the pause command itself still works
export function paused(interaction, name) {
  if (interaction.master || name === 't-o pause' || !commandsPaused()) return null;
  const { until } = activePause();
  return until
    ? t`The bot is paused in this server until <t:${until}:f>. A TO or anyone with Manage Server can turn it back on with \`/t-o pause\`.`
    : t('The bot is paused in this server. A TO or anyone with Manage Server can turn it back on with `/t-o pause`.');
}

// what a command says when /t-o feature-select turned its group off in this server, or null
export function turnedOff(interaction, name) {
  if (interaction.master) return null;
  if (messageSettings().webOnly && webOnlyCommand(name)) {
    return t('That one only changes from the bot\'s web page (`/master`) now, so Discord doesn\'t offer it.');
  }
  const group = groupOf(name);
  if (!group || commandsOn(group)) return null;
  return withSetup(t`That's turned off in this server (**${t(COMMAND_GROUPS[group].label)}**).`, t('A TO can turn it back on with `/t-o feature-select`.'));
}

// every public reply stays in the posts channel or its threads, or the stats channel when /t-o channels sets one.
// settings stay reachable for setup, matchmaking has its own channel choice, and /t-o saved-list and /feedback only ever
// answer privately
function worksAnywhere(interaction) {
  const { commandName: command } = interaction;
  if (command === 'matchmaking' || command === 'feedback') return true;
  if (ANYWHERE.includes(command)) return !state.messages.sportsMainOnly;
  if (command !== 't-o') return false;
  const name = commandName(interaction);
  return SETUP_COMMANDS.includes(name) || name.startsWith('t-o saved-list ');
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
    : withSetup(t('This server has no bot channel yet.'), t('A TO picks it with `/t-o auto-posts channel:`.'));
}

export function needsPrivateReply(interaction) {
  if (interaction.commandName === 'help') return state.messages.privateHelp;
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
