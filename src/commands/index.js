import { ApplicationIntegrationType, InteractionContextType } from 'discord.js';
import * as embeds from '../embeds/index.js';
import { funCommands, post } from '../fun/index.js';
import { commandsFor } from '../i18n/index.js';
import { actingAs } from '../master/activity.js';
import { state } from '../store.js';
import { commandName, forcePrivate, inGuild, needsPrivateReply, paused, startHere, stopped, turnedOff, wrongChannel } from './access.js';
import { askMe, samAi, status, viewPfp } from './bot.js';
import { configureChannels } from './channels.js';
import { characters } from './characters.js';
import { commands } from './definitions.js';
import { commandGroups } from './features.js';
import { feedback } from './feedback.js';
import { ANYWHERE, MEMBER_H2H, MEMBER_SCOUT, worksInDMs } from './groups.js';
import { aboutBot, help } from './help.js';
import { listAdd, listRemove, listSettings, listShow } from './list.js';
import { localLeaderboard, localUpsets, randomStat, today } from './local.js';
import { matchmakingChannel, matchmakingRole, matchmakingSearch } from './matchmaking.js';
import { headToHead, memberHeadToHead, memberScout, predict, scout } from './matchups.js';
import { notify } from './notify.js';
import { pauseServer } from './pause.js';
import { compare, milestones, myStats, rivals, wrapped } from './personal.js';
import { toSetMatchmaking, toSetReminders } from './ping-roles.js';
import { profile, recent, run } from './players.js';
import { bracket, registered, regWarn, streamLink } from './registration.js';
import { replyEphemeral, sendEmbeds } from './replies.js';
import { configureSchedule } from './schedule.js';
import { configureSettings } from './settings.js';
import { flag } from './shared.js';
import { slippiAdd, slippiLeaderboard, slippiRank, slippiRemove } from './slippi.js';
import { socialsAdd, socialsRemove } from './socials.js';
import { doubles, progress, stats } from './stats.js';
import { toAdd, toList, toRemove, toSet } from './to.js';
import { tournamentAdd, tournamentEvent, tournamentList, tournamentRemove } from './tournaments.js';
import { trackAdd, trackCleanup, trackList, trackRemove } from './tracking.js';
import { upcoming } from './upcoming.js';

// the DM and group chat versions of the team commands, and a /help that says where to add the bot
export function anywhereCommands() {
  const teams = commands.filter((command) => ANYWHERE.includes(command.name));
  const about = { name: 'help', description: 'What the bot does and how to add it to a server' };
  return commandsFor([about, ...teams], 'en').map((command) => ({
    ...command,
    integration_types: [ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall],
    contexts: [InteractionContextType.BotDM, InteractionContextType.PrivateChannel],
  }));
}

// Clear old global registrations if Discord refuses the separate DM command.
export async function clearLeftoverCommands(managers) {
  await Promise.all(managers.map((manager) => manager.set([]).catch((err) => console.error(`couldn't clear the old commands (${err.message})`))));
}

const handlers = new Map([
  ['help', (interaction) => sendEmbeds(interaction, help(flag(interaction, 'verbose'), startHere(interaction)))],
  ['t-o auto-posts', configureSettings],
  ['t-o standings', configureSettings],
  ['t-o schedule', configureSchedule],
  ['t-o channels', configureChannels],
  ['t-o feature-select', commandGroups],
  ['t-o saved-list show', listShow],
  ['t-o saved-list add', listAdd],
  ['t-o saved-list remove', listRemove],
  ['t-o saved-list settings', listSettings],
  ['buffalo-data', (interaction) => sendEmbeds(interaction, embeds.dataPages())],
  ['socials', (interaction) => sendEmbeds(interaction, embeds.socials(state.socials))],
  ['t-o socials add', socialsAdd],
  ['t-o socials remove', socialsRemove],
  ['player-track add', trackAdd],
  ['player-track remove', trackRemove],
  ['player-track list', trackList],
  ['t-o cleanup', trackCleanup],
  ['t-o pause', pauseServer],
  ['t-o role add', toAdd],
  ['t-o role set', toSet],
  ['t-o role set-matchmaking', toSetMatchmaking],
  ['t-o role set-reminders', toSetReminders],
  ['t-o role remove', toRemove],
  ['t-o role list', toList],
  ['notification-settings', notify],
  ['matchmaking role', matchmakingRole],
  ['matchmaking search', matchmakingSearch],
  ['matchmaking channel', matchmakingChannel],
  ['profile', profile],
  ['tracked-upcoming', upcoming],
  ['recent', recent],
  ['run', run],
  ['progress', progress],
  ['scout', scout],
  ['h2h', headToHead],
  ['stats', stats],
  ['my-stats', myStats],
  ['rivals', rivals],
  ['milestones', milestones],
  ['compare', compare],
  ['wrapped', wrapped],
  ['local-leaderboard', localLeaderboard],
  ['upsets', localUpsets],
  ['random-stat', randomStat],
  ['today', today],
  ['doubles', doubles],
  ['characters', characters],
  ['predict', predict],
  ['slippi add', slippiAdd],
  ['slippi remove', slippiRemove],
  ['slippi rank', slippiRank],
  ['slippi leaderboard', slippiLeaderboard],
  ['sama-status', status],
  ['ask-me', askMe],
  ['t-o tournament add', tournamentAdd],
  ['t-o tournament remove', tournamentRemove],
  ['t-o tournament event', tournamentEvent],
  ['t-o tournament list', tournamentList],
  ['bracket-path', bracket],
  ['stream_link', streamLink],
  ['who-registered', registered],
  ['registration-warn', regWarn],
  ['view_pfp', viewPfp],
  ['samai', samAi],
  ['feedback', feedback],
  [MEMBER_H2H, memberHeadToHead],
  [MEMBER_SCOUT, memberScout],
  ...Object.values(funCommands).map((fun) => [fun.name, (interaction) => post(interaction, fun)]),
]);

export async function handleCommand(interaction) {
  const halted = stopped(interaction);
  if (halted) return replyEphemeral(interaction, halted);
  // A team command in a DM, a group chat or a server the bot isn't in has no server to go by, so it just posts
  if (ANYWHERE.includes(interaction.commandName) && !interaction.guild) return handlers.get(interaction.commandName)(interaction);
  if (interaction.commandName === 'help' && worksInDMs(interaction)) return sendEmbeds(interaction, aboutBot());
  return inGuild(interaction, () => {
    const name = commandName(interaction);
    const refusal = paused(interaction, name) ?? turnedOff(interaction, name) ?? wrongChannel(interaction);
    if (refusal) return replyEphemeral(interaction, refusal);
    const active = needsPrivateReply(interaction) ? forcePrivate(interaction) : interaction;
    return actingAs(interaction, `/${name}`, () => handlers.get(name)?.(active));
  });
}
