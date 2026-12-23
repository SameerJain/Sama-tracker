import { inGuildContext, isMultiGuild, postsChannelId, state } from '../store.js';
import {
  CHANNEL_AREAS, FUN_LIMITS, LIST_POSTS, MESSAGE_TYPES, REG_REMINDER_LABELS, STARTING_LISTS, STAT_REPLY_MODES, SWITCH_ABOUT,
  THREAD_MODES, activePause, messageSettings, savedList,
} from '../message-settings.js';
import { COMMAND_GROUPS, notificationOption } from '../commands/groups.js';
import { FEEDBACK_TYPES } from '../commands/options.js';
import { MODEL } from '../fun/generated.js';
import { canUndo } from './activity.js';
import { FEEDBACK_STATUSES, RETENTION, isUntracked } from './admin.js';
import { client, connectedServer, owner, servers } from './bot.js';
import { COMMANDS, isOff } from './commands.js';
import { FEATURES } from './features.js';
import { PRESETS } from './presets.js';
import { latestDeployments } from './railway.js';
import { readiness } from './readiness.js';
import { PRICES, usageReport } from './usage.js';

const { options: PING_OPTIONS } = COMMANDS.find(({ name }) => name === 'notification-settings');

// what's the same for every server: the commands and the labels of everything the page can pick or switch
const LABELS = {
  commands: COMMANDS,
  groups: COMMAND_GROUPS,
  features: FEATURES,
  presets: PRESETS,
  switches: MESSAGE_TYPES,
  about: SWITCH_ABOUT,
  listPosts: LIST_POSTS,
  threadModes: THREAD_MODES,
  startingLists: STARTING_LISTS,
  statReplyModes: STAT_REPLY_MODES,
  regReminderLabels: REG_REMINDER_LABELS,
  channelAreas: CHANNEL_AREAS,
  funLimits: FUN_LIMITS,
  funModels: Object.keys(PRICES),
  retentionChoices: RETENTION,
  feedbackTypes: FEEDBACK_TYPES,
  feedbackStatuses: FEEDBACK_STATUSES,
};

function tournamentRow(tournament) {
  const { id, name, slug, startAt, userIds, tracked, archivedAt } = tournament;
  return { id, name, slug, startAt, userIds, tracked, archivedAt, untracked: isUntracked(tournament) };
}

// one server's saved data and settings. runs inside that server, so state is its copy
const savedData = (guild) => ({
  channelId: postsChannelId(),
  areaChannels: state.channels,
  settings: messageSettings(),
  pause: activePause(),
  readiness: readiness(guild),
  usage: usageReport(),
  feedback: state.feedback,
  activity: state.activity.map((entry) => ({ ...entry, canUndo: canUndo(entry) })),
  off: COMMANDS.map(({ name }) => name).filter(isOff),
  notificationOptions: PING_OPTIONS.map(({ name }) => name).filter(notificationOption),
  players: state.players,
  links: state.links,
  slippi: state.slippi,
  savedList: savedList(),
  tournaments: Object.values(state.tournaments).map(tournamentRow),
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
  left: state.left,
  retention: state.retention,
  socials: state.socials,
  discordEvents: state.discordEvents,
  matchmaking: state.matchmaking,
  matchmakingChannels: state.matchmakingChannels,
  askHistory: state.askHistory.filter(({ kind }) => kind === 'ask-me' || kind === 'mention'),
  funModel: Object.hasOwn(PRICES, state.funModel) ? state.funModel : MODEL,
  deploy: state.deploy,
});

// what the page's pickers offer. a User box takes a member's discord name as well as a start.gg tag or an id
function pickers(guild) {
  const all = (manager) => [...(manager?.cache.values() ?? [])];
  const channels = all(guild?.channels).filter((channel) => channel.isTextBased() && !channel.isThread());
  // @everyone has the server's own id
  const roles = all(guild?.roles).filter((role) => role.id !== guild.id);
  return {
    channels: channels.map(({ id, name, type }) => ({ id, name, type })),
    roles: roles.map(({ id, name }) => ({ id, name })),
    members: all(guild?.members).map(({ id, displayName }) => ({ id, name: displayName })),
  };
}

export function masterSnapshot(guildId) {
  const known = servers();
  const ids = known.map(({ id }) => id);
  // anything the bot doesn't know, like __proto__, gets the first server instead of a junk entry
  const current = ids.includes(guildId) ? guildId : ids[0] ?? null;
  const guild = connectedServer(current);
  return {
    ...LABELS,
    servers: known,
    current,
    multi: isMultiGuild(),
    botId: client?.user?.id,
    memberCount: guild?.memberCount,
    railwayProject: process.env.RAILWAY_PROJECT_ID,
    railwayReady: Boolean(process.env.RAILWAY_TOKEN),
    uptime: Math.floor(process.uptime()),
    ...pickers(guild),
    // a copy, so nothing done with it changes the live data
    ...inGuildContext(current, () => structuredClone(savedData(guild))),
  };
}

// the emergency section's deployment status. kept for a minute, since the page asks for all this again after every save
// and a slow railway held each one up. kept per token, so setting one up shows right away
const DEPLOYMENTS_MS = 60_000;
let deployments = { at: 0 };
async function recentDeployments() {
  const token = Boolean(process.env.RAILWAY_TOKEN);
  if (deployments.token !== token || Date.now() - deployments.at >= DEPLOYMENTS_MS) {
    deployments = { token, list: await latestDeployments(), at: Date.now() };
  }
  return deployments.list;
}

// everything the page draws. masterSnapshot is the part that needs nobody else to answer
export async function pageSnapshot(guildId) {
  return { ...masterSnapshot(guildId), runsAs: (await owner()).displayName, deployments: await recentDeployments() };
}
