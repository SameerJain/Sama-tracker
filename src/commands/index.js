import { hostname } from 'node:os';
import { ApplicationIntegrationType, HTTPError, InteractionContextType, MessageFlags, RESTJSONErrorCodes } from 'discord.js';
import * as startgg from '../startgg.js';
import * as embeds from '../embeds/index.js';
import { inGuildContext, isMultiGuild, postsChannelId, state } from '../store.js';
import { deployedAt, health } from '../tracker.js';
import { funCommands, post } from '../fun/index.js';
import { verifiedCaller } from '../accounts.js';
import { askSamAi, SAM_AI } from '../samai.js';
import { listAdd, listRemove, listSettings, listShow } from './list.js';
import { trackAdd, trackRemove, trackCleanup, profile, upcoming, recent, run } from './players.js';
import {
  progress, scout, headToHead, stats, doubles, characters, predict, memberHeadToHead, memberScout, reports, NOT_LINKED,
} from './stats.js';
import { bracket, streamLink, registered, regWarn, tournamentChoices } from './registration.js';
import { tournamentAdd, tournamentRemove, tournamentEvent, tournamentList } from './tournaments.js';
import { toAdd, toSet, toRemove, toList, toSetMatchmaking, toSetReminders } from './to.js';
import { configureSettings, configureSchedule, timezoneChoices } from './settings.js';
import { configureChannels } from './channels.js';
import { commandGroups } from './features.js';
import { socialsAdd, socialsRemove } from './socials.js';
import { notify } from './notify.js';
import { slippiAdd, slippiRemove, slippiRank, slippiLeaderboard, slippiChoices } from './slippi.js';
import { matchmakingRole, matchmakingSearch, matchmakingChannel } from './matchmaking.js';
import {
  pickable, sendEmbeds, readButton, parseSince, playerBySlug, replyEphemeral, replyEphemeralAfterDefer, recentPicks, nameMatches, failureMessage, flag,
  looksLikeProfile, t, turnedOff,
} from './shared.js';
import { handleChoice, isChoice } from './confirm.js';
import { askSmash } from '../ask.js';
import { logAskHistory } from '../ask-history.js';
import { split } from '../embeds/shared.js';

import { help } from './help.js';
import { ANYWHERE, COMMAND_GROUPS, MEMBER_H2H, MEMBER_SCOUT, commands } from './definitions.js';
import { messageEnabled, messageSettings, withSetup } from '../message-settings.js';
import { commandsFor } from '../i18n.js';

export { commands, registeredCommands } from './definitions.js';

export function anywhereCommands() {
  const teams = commands.filter((command) => ANYWHERE.includes(command.name));
  return commandsFor(teams, 'en').map((command) => ({
    ...command,
    integration_types: [ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall],
    contexts: [InteractionContextType.BotDM, InteractionContextType.PrivateChannel],
  }));
}

// Clear old global registrations if Discord refuses the separate DM command.
export async function clearLeftoverCommands(managers) {
  await Promise.all(managers.map((manager) => manager.set([]).catch((err) => console.error(`couldn't clear the old commands (${err.message})`))));
}

// these change what gets posted, so only tracked players can be picked. the rest are lookups, where linked people can be too
const TRACKED_ONLY = ['player-track remove', 'player-track posts', 'notification-settings', 't-o saved-list add', 't-o saved-list remove'];
// all means everyone tracked
const TAKES_ALL = ['tracked-upcoming', 'recent', 'player-track posts', 'notification-settings'];
// the stat commands, whose player boxes also take a start.gg profile link or ID for anyone, tracked or not
const TAKES_LINK = ['profile', 'stats', 'doubles', 'characters', 'progress', 'run', 'recent', 'tracked-upcoming', 'h2h', 'predict', 'scout'];
// a tournament link, or one the bot already knows. new is the ones /t-o tournament add can still track, tracked the ones it does,
// event is every tracked one plus the upcoming ones for /t-o tournament event
const TAKES_TOURNAMENT = { 't-o tournament add': 'new', 't-o tournament remove': 'tracked', 't-o tournament posts': 'tracked', 't-o tournament event': 'event', 'who-registered': 'known', 'registration-warn': 'known' };

// "player-track add", or just the command for the ones without subcommands. a subcommand group would go in the middle
function commandName(interaction) {
  const group = interaction.options.getSubcommandGroup?.(false);
  const subcommand = interaction.options.getSubcommand(false);
  return [interaction.commandName, group, subcommand].filter(Boolean).join(' ');
}

// multi-server builds run each interaction inside its server's state, see store.js. single-server builds,
// DMs and the test fakes, which have no guildId, read the root
function inGuild(interaction, run) {
  return inGuildContext(isMultiGuild() && interaction.guildId, run);
}

const handlers = new Map([
  ['help', (interaction) => sendEmbeds(interaction, help(flag(interaction, 'verbose')))],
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
  [MEMBER_H2H, memberHeadToHead],
  [MEMBER_SCOUT, memberScout],
  ...Object.values(funCommands).map((fun) => [fun.name, (interaction) => post(interaction, fun)]),
]);

// /scout, /run and Scout them always answer privately, whatever /t-o feature-select stat_replies says
const ALWAYS_PRIVATE = new Set(['scout', 'run', MEMBER_SCOUT]);
// the /master kill switch's answer everywhere but the page itself
const STOPPED = 'The bot is stopped by its owner from the emergency section of `/master`.';
const STAT_COMMANDS = new Set(COMMAND_GROUPS.stats.commands);

// every public reply stays in the posts channel or its threads, or the stats channel when /t-o channels sets one.
// settings stay reachable for setup, matchmaking has its own channel choice, and /t-o saved-list only ever answers privately
function wrongChannel(interaction, name = interaction.commandName) {
  if (interaction.commandName === 'matchmaking') return null;
  if (ANYWHERE.includes(interaction.commandName) && !state.messages.sportsMainOnly) return null;
  if (interaction.commandName === 't-o' && (['t-o auto-posts', 't-o standings', 't-o schedule', 't-o channels', 't-o feature-select'].includes(commandName(interaction)) || commandName(interaction).startsWith('t-o saved-list '))) return null;
  const statsId = STAT_COMMANDS.has(name) ? state.channels?.stats ?? null : null;
  const channelId = statsId || postsChannelId();
  // partial interactions in tests have no channel; real server interactions always do
  if (!interaction.channelId) return null;
  const parent = interaction.channel?.isThread?.() ? interaction.channel.parentId : null;
  if (channelId && (interaction.channelId === channelId || parent === channelId)) return null;
  if (statsId) return withSetup(t`Use stat commands in <#${statsId}>.`, t('A TO picks that channel with `/t-o channels`.'));
  return channelId
    ? withSetup(t`Use the bot in <#${channelId}>.`, t('A TO picks the channel with `/t-o auto-posts channel:`.'))
    : withSetup(t('This server has no bot channel yet.'), t('A TO picks it with `/t-o auto-posts channel:`.'));
}

const withEphemeral = (payload) => ({ ...payload, flags: MessageFlags.Ephemeral });

// keep the initial reply, deferrals and follow-ups private together
function forcePrivate(interaction) {
  return new Proxy(interaction, {
    get(target, prop, receiver) {
      if (prop === 'ephemeral') return true;
      if (prop === 'deferReply') return (options = {}) => { target.ephemeral = true; return target.deferReply(withEphemeral(options)); };
      if (prop === 'reply' || prop === 'followUp') return (payload) => { target.ephemeral = true; return target[prop](withEphemeral(payload)); };
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function needsPrivateReply(interaction) {
  if (interaction.commandName === 'help') return state.messages.privateHelp;
  if (ALWAYS_PRIVATE.has(interaction.commandName)) return true;
  if (!STAT_COMMANDS.has(interaction.commandName)) return false;
  const mode = messageSettings().statReplies;
  return mode === 'private' || (mode === 'both' && Boolean(interaction.options?.getBoolean?.('private')));
}

export async function handleCommand(interaction) {
  if (state.emergency?.killed && !interaction.master) return replyEphemeral(interaction, t(STOPPED));
  // A team command in a DM, a group chat or a server the bot isn't in has no server to go by, so it just posts
  if (ANYWHERE.includes(interaction.commandName) && !interaction.guild) return handlers.get(interaction.commandName)(interaction);
  return inGuild(interaction, () => {
    const off = turnedOff(interaction, commandName(interaction));
    if (off) return replyEphemeral(interaction, off);
    const elsewhere = wrongChannel(interaction);
    if (elsewhere) return replyEphemeral(interaction, elsewhere);
    const active = needsPrivateReply(interaction) ? forcePrivate(interaction) : interaction;
    return handlers.get(commandName(interaction))?.(active);
  });
}

// a Full report press swapped twice at once shares the first lookup instead of asking
// start.gg again. the swap lands on the message it's on, so the key adds that message.
// every other press runs its own report: a private answer only shows for whoever pressed it,
// and a new one posts for them too. the history caches share the lookups underneath either way
const inflightButtons = new Map();
// those other presses by each person that haven't answered yet. pressing one again before then would only
// post the same report twice
const pressing = new Set();

// pressing the same button twice greys it out for all first, so this is only the moment before that
async function deferButton(interaction, action) {
  if (action === 'more') {
    await interaction.deferUpdate();
  } else {
    await interaction.deferReply(action === 'private' ? { flags: MessageFlags.Ephemeral } : {});
  }
}

// discord's "didn't respond in time" means the press expired before the ack landed, and that press
// can never be answered. so a dead ack runs the report once more and delivers it as a new message
// instead of leaving the timeout. true when the press is answered, false when the retry took over
async function deferButtonOrRetry(interaction, action) {
  try {
    await deferButton(interaction, action);
    return true;
  } catch (err) {
    // already answered, so the press is still alive
    if (err.code === RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged) return true;
    if (err.code === RESTJSONErrorCodes.UnknownInteraction || err instanceof HTTPError) {
      await retryExpiredButton(interaction, action);
      return false;
    }
    throw err;
  }
}

// one more try for an expired press. public reports go to the channel pinging whoever pressed, and
// private or ephemeral ones go by DM so they stay private. failures here only log, the press itself
// is already dead
async function retryExpiredButton(interaction, effectiveAction = readButton(interaction.customId).action) {
  const { action, command } = readButton(interaction.customId);
  const ephemeral = interaction.message.flags.has(MessageFlags.Ephemeral);
  const toChannel = effectiveAction !== 'private' && !ephemeral && interaction.channel?.send ? interaction.channel : null;
  let target = null;
  if (toChannel) {
    target = { channel: toChannel, ping: `<@${interaction.user.id}> ` };
  } else {
    try {
      target = { channel: await interaction.user.createDM(), ping: '', dm: true };
    } catch (err) {
      console.error(`/${command} button retry failed: couldn't open a DM (${err.message})`);
      return;
    }
  }
  try {
    await target.channel.send({
      content: t`${target.ping}The button press expired before I could answer. Retrying /${command} now.`,
      allowedMentions: target.ping ? { users: [interaction.user.id] } : { parse: [] },
    });
  } catch (err) {
    console.error(`/${command} button retry failed: couldn't post (${err.message})`);
    return;
  }
  // the dead press can't grey out its own buttons, so take them off directly
  if (action === 'more' && toChannel) await interaction.message.edit({ components: disabled(interaction.message) }).catch(() => {});
  const relay = expiredRelay(interaction, target);
  try {
    await answerButton(relay);
    if (!relay.sent && relay.pendingContent) {
      await target.channel.send({ content: relay.pendingContent, allowedMentions: { parse: [] } });
    }
  } catch (err) {
    console.error(`/${command} button retry failed:`, err);
    await target.channel.send({ content: failureMessage(err), allowedMentions: { parse: [] } }).catch(() => {});
  }
}

// stands in for a dead press while its retry runs. sends go to the new message's home, and
// content-only edits stay out since those are loading progress, flushed at the end when the
// retry had nothing else to say
function expiredRelay(interaction, target) {
  const relay = {
    customId: interaction.customId,
    user: interaction.user,
    message: { content: null, embeds: [], components: [], flags: { has: () => false } },
    deferred: true,
    replied: false,
    ephemeral: false,
    createdTimestamp: Date.now(),
    channel: target.channel,
    appPermissions: interaction.appPermissions,
    isButton: () => true,
    sent: false,
    pendingContent: null,
    deferReply: async () => {},
    reply: async (payload) => relaySend(relay, target, payload),
    editReply: async (payload) => relaySend(relay, target, payload),
    followUp: async (payload) => relaySend(relay, target, payload),
    deleteReply: async () => {},
  };
  return relay;
}

async function relaySend(relay, target, payload) {
  const data = typeof payload === 'string' ? { content: payload } : { ...payload };
  delete data.flags; // a channel or DM post can't be ephemeral
  if (!data.embeds?.length) {
    if (typeof data.content === 'string' && data.content) relay.pendingContent = data.content;
    return { id: null };
  }
  await target.channel.send({
    content: data.content ?? undefined,
    embeds: data.embeds,
    // buttons stay in the server. one pressed in a DM gets no answer, see index.js
    components: target.dm ? [] : data.components ?? [],
    files: data.files ?? [],
    allowedMentions: { parse: [] },
  });
  relay.sent = true;
  return { id: null };
}

async function answerButton(interaction, effectiveAction = readButton(interaction.customId).action) {
  const { action, command, player, opponent, melee, game, since: sinceText, venue } = readButton(interaction.customId);
  // buttons only ever hold dates the command accepted, so a bad one just means no filter
  const { since } = parseSince(sinceText);
  if (effectiveAction === 'more') await interaction.editReply({ components: disabled(interaction.message) });
  const report = reports[command];
  if (!report || !['more', 'new', 'private'].includes(action)) return buttonFailed(interaction, t('That button doesn\'t work anymore, run the command again.'));

  // /scout compares with whoever ran it, and nobody else can see its buttons
  const who = command === 'scout' ? await verifiedCaller(interaction.user.id) : player && await playerBySlug(player);
  if (!who && command === 'scout') return buttonFailed(interaction, t(NOT_LINKED));
  const against = opponent ? await playerBySlug(opponent) : null;
  if (!who || (opponent && !against)) return buttonFailed(interaction, t`Couldn't find a start.gg account for that player. Run \`/${command}\` again.`);
  // head-to-head buttons on /run, match calls and stream alerts are a shortcut for /h2h
  // in the set's game, so they run the short report with no second press
  return report(interaction, { player: who, opponent: against, verbose: action === 'more', melee, game, since, venue });
}

// a report's button. more greys out the buttons and swaps the message for the full report, new answers with
// another report, and private does too but only for whoever pressed it, so buttons on the automatic posts
// don't fill the channel. head-to-head buttons run the short report with no second press. the button
// only has profile slugs or player ids, so the players get looked up again
export function handleButton(interaction) {
  return inGuild(interaction, () => pressButton(interaction));
}

async function pressButton(interaction) {
  if (state.emergency?.killed && !interaction.master) return replyEphemeral(interaction, t(STOPPED));
  // Are you sure and Undo answer by changing the message they're on, see confirm.js
  if (isChoice(interaction.customId)) return handleChoice(interaction);
  const { action, command } = readButton(interaction.customId);
  // a report button from before its group was turned off
  const off = turnedOff(interaction, command);
  if (off) return replyEphemeral(interaction, off);
  const sourcePrivate = Boolean(interaction.message?.flags?.has(MessageFlags.Ephemeral));
  const statPrivate = STAT_COMMANDS.has(command) && messageSettings().statReplies === 'private';
  const alwaysPrivate = ALWAYS_PRIVATE.has(command);
  // private messages' buttons and Private-mode stat buttons never post publicly
  const effective = (action === 'new' && (sourcePrivate || statPrivate || alwaysPrivate)) || (action === 'more' && !sourcePrivate && statPrivate) ? 'private' : action;
  const elsewhere = effective !== 'private' && !sourcePrivate && wrongChannel(interaction, command);
  if (elsewhere) return replyEphemeral(interaction, elsewhere);
  const active = effective === 'private' || sourcePrivate || statPrivate || alwaysPrivate ? forcePrivate(interaction) : interaction;
  const press = async () => {
    if (await deferButtonOrRetry(active, effective)) return answerButton(active, effective);
  };
  // only a Full report swaps the message it's on, so only that can be pressed twice before it's done
  const messageId = interaction.message?.id;
  if (effective !== 'more' || !messageId) {
    const mine = `${interaction.guildId} ${interaction.user.id} ${interaction.customId}`;
    if (pressing.has(mine)) return replyEphemeral(interaction, t('Already on it, one press is enough.'));
    pressing.add(mine);
    try {
      return await press();
    } finally {
      pressing.delete(mine);
    }
  }
  const key = `${interaction.customId} ${messageId}`;
  const running = inflightButtons.get(key);
  if (running) return sameReport(interaction, running, key);
  // set before the first wait, so a second press in the meantime sees it
  const done = press();
  inflightButtons.set(key, done);
  try {
    return await done;
  } finally {
    if (inflightButtons.get(key) === done) inflightButtons.delete(key);
  }
}

// the same Full report pressed again while it's still swapping. it says start.gg is on it instead of
// asking again, since the first press swaps the answer in for all to see. when the first
// press fails there's nothing to wait for, so the waiters share one retry instead of each asking alone
async function sameReport(interaction, running, key) {
  try {
    await deferButton(interaction, 'more');
  } catch (err) {
    // already acknowledged is still alive. anything else is dead, and the first press owns delivery anyway
    if (err.code !== RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged) {
      console.error(`/${readButton(interaction.customId).command} button waiter couldn't answer:`, err.message);
      return;
    }
  }
  await interaction.followUp({ content: t('Start.gg is already working on that one. The full report swaps in when it\'s done.'), flags: MessageFlags.Ephemeral });
  if (await running.then(() => true, () => false)) return;
  // a waiter ahead of this one already started the retry, so share that instead of asking alone
  const shared = inflightButtons.get(key);
  if (shared) return shared;
  const retry = answerButton(interaction);
  inflightButtons.set(key, retry);
  try {
    return await retry;
  } finally {
    if (inflightButtons.get(key) === retry) inflightButtons.delete(key);
  }
}

// the same buttons, greyed out
function disabled(message) {
  return message.components.map((row) => {
    const { components, ...rest } = row.toJSON();
    return { ...rest, components: components.map((button) => ({ ...button, disabled: true })) };
  });
}

// only whoever pressed it hears what went wrong. a report that was being swapped goes back the way it was
export async function buttonFailed(interaction, content) {
  if (readButton(interaction.customId).action !== 'more' || !interaction.deferred) return replyEphemeralAfterDefer(interaction, content);
  const { message } = interaction;
  // the cards are still the short report's. sent again they'd lose their uploaded picture, see withCountdown
  await interaction.editReply({ content: message.content || null, components: message.components, allowedMentions: { parse: [] } });
  return interaction.followUp({ content, flags: MessageFlags.Ephemeral });
}

export function handleAutocomplete(interaction) {
  return inGuild(interaction, () => autocomplete(interaction));
}

async function autocomplete(interaction) {
  const name = commandName(interaction);
  if (state.emergency?.killed && !interaction.master) return interaction.respond([]);
  if (turnedOff(interaction, name)) return interaction.respond([]);
  const focused = interaction.options.getFocused();
  const typed = focused.toLowerCase();
  const choices = [];

  if (Object.hasOwn(TAKES_TOURNAMENT, name)) return interaction.respond(tournamentChoices(focused, { only: TAKES_TOURNAMENT[name] }));

  if (name === 'slippi remove' || name === 'slippi rank') return interaction.respond(slippiChoices(focused, { anyCode: name === 'slippi rank' }));

  if (name === 't-o schedule' && interaction.options.getFocused(true).name === 'timezone') return interaction.respond(timezoneChoices(focused));

  if (name === 't-o socials remove') {
    for (const social of state.socials) {
      const label = `${social.name} · ${social.url.replace(/^https?:\/\//, '')}`;
      if (label.toLowerCase().includes(typed)) choices.push({ name: label.slice(0, 100), value: social.url });
    }
    return interaction.respond(choices.slice(0, 25));
  }

  const trackedOnly = TRACKED_ONLY.includes(name);
  if (TAKES_ALL.includes(name) && 'all'.startsWith(typed)) choices.push({ name: 'all', value: 'all' });
  // tracked players, then other players with Discord connected. only 25 fit, so tags that start with what's typed go
  // first, and among those whoever this person picked lately. with nothing typed yet that's the whole list
  const people = trackedOnly ? Object.values(state.players) : Object.values(pickable()).sort((a, b) => !state.players[a.userId] - !state.players[b.userId]);
  const recent = recentPicks(interaction.user.id);
  const recency = (player) => {
    const at = recent.indexOf(String(player.userId));
    return at === -1 ? recent.length : at;
  };
  const matches = people.filter((player) => nameMatches(player.tag, focused));
  const starts = (player) => nameMatches(player.tag, focused, { start: true });
  matches.sort((a, b) => starts(b) - starts(a) || recency(a) - recency(b));
  for (const player of matches) choices.push({ name: state.players[player.userId] ? player.tag : t`${player.tag} (linked)`, value: String(player.userId) });

  // an empty list looks broken, so say why. picking it gets the not found reply. a stat command looks up anyone by a
  // pasted start.gg link or ID, so there a pasted one gets offered as that instead
  if (!choices.length) {
    const takesLink = TAKES_LINK.includes(name);
    let why;
    if (takesLink && looksLikeProfile(focused)) why = t`Look up ${focused.trim()} on start.gg`;
    else if (!people.length) why = takesLink ? t('Nobody is tracked yet. Paste a start.gg profile link to look anyone up') : t('Nobody is tracked yet, /player-track add someone first');
    else if (takesLink) why = t`Nobody tracked or linked matches "${focused}". Paste their start.gg profile link`;
    else why = trackedOnly ? t`Nobody tracked matches "${focused}"` : t`Nobody tracked or linked matches "${focused}", /player-track add them first`;
    choices.push({ name: why.slice(0, 100), value: focused.trim().slice(0, 100) || 'nobody' });
  }

  await interaction.respond(choices.slice(0, 25));
}

function trackList(interaction) {
  const linkedOnly = Object.keys(pickable()).length - Object.keys(state.players).length;
  return sendEmbeds(interaction, embeds.trackedList(state.players, linkedOnly, state.tournaments));
}

function status(interaction) {
  const tournaments = Object.values(state.tournaments).filter((tournament) => tournament.tracked && !tournament.resultsPosted);
  const info = {
    ...health,
    // only off the server, to spot a copy running somewhere it shouldn't. the server's is a random container id
    host: process.env.RAILWAY_ENVIRONMENT_NAME ? null : hostname(),
    deployedAt: deployedAt(),
    deployMessage: state.deploy?.message,
    avatar: interaction.client.user.displayAvatarURL(),
    players: Object.keys(state.players).length,
    slippi: Object.keys(state.slippi).length,
    tournaments: tournaments.length,
    queued: startgg.queueLength(),
    startggDownSince: startgg.startggDownSince(),
    billsOn: messageEnabled('bills'),
    sabresOn: messageEnabled('sabres'),
    killed: Boolean(state.emergency?.killed),
  };
  return interaction.reply({ embeds: [embeds.status(info)], allowedMentions: { parse: [] } });
}

async function samAi(interaction) {
  // just the site, so nothing typed goes to sam.ai
  if (flag(interaction, 'link')) return replyEphemeral(interaction, t`Talk to sam.ai here: ${SAM_AI}`);
  const prompt = (interaction.options.getString('prompt') ?? '').trim().slice(0, 4000);
  const image = interaction.options.getAttachment?.('image') ?? null;
  // a discord attachment that isn't a picture can't go to sam.ai, which only takes images
  if (image && !(image.contentType ?? '').startsWith('image/')) return replyEphemeral(interaction, t('That doesn\'t look like a picture. Pick an image file.'));
  if (!prompt && !image) return replyEphemeral(interaction, t('Ask something, or add a picture.'));
  await interaction.deferReply();
  await sendEmbeds(interaction, embeds.samAi(prompt, await askSamAi(prompt, interaction.id, undefined, image?.url), image?.url));
}

// /ask-me: the Smash helper as plain text, from Buffalo stats, start.gg links and supermajor.gg
async function askMe(interaction) {
  const prompt = (interaction.options.getString('prompt', true) ?? '').trim().slice(0, 2000);
  if (!prompt) return replyEphemeral(interaction, t('Ask something, like "how often did Tea attend" or "how do I beat Snake".'));
  await interaction.deferReply();
  const answer = await askSmash(prompt, {
    scope: `${interaction.guildId}:${interaction.user.id}`,
    contextKey: `${interaction.guildId}:${interaction.user.id}:${interaction.channelId ?? ''}`,
    onStatus: (content) => interaction.editReply({ content, allowedMentions: { parse: [] } }),
  });
  const [first, ...rest] = split(answer.split('\n'), 2000).map((lines) => lines.join('\n'));
  await interaction.editReply({ content: first, allowedMentions: { parse: [] } });
  for (const content of rest) await interaction.followUp({ content, allowedMentions: { parse: [] } });
  if (!interaction.master) logAskHistory({ kind: 'ask-me', question: prompt, answer, by: interaction.user.id, name: interaction.user.displayName ?? interaction.user.username });
}

// just the picture, as big as discord has it
async function viewPfp(interaction) {
  const url = interaction.client.user.displayAvatarURL({ extension: 'png', size: 4096 });
  await interaction.deferReply();
  await interaction.editReply({ files: [{ attachment: url, name: `pfp.${new URL(url).pathname.split('.').pop()}` }] });
}
