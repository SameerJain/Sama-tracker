import { setTimeout as wait } from 'node:timers/promises';
import { serverMembers } from '../accounts.js';
import { guildId, inGuildContext, isMultiGuild, postsChannelId, state } from '../store.js';
import {
  AI_GROUPS, CHANNEL_AREAS, FUN_LIMITS, LIST_POSTS, MESSAGE_TYPES, PLAYER_POSTS, REG_REMINDER_LABELS, STARTING_LISTS, STAT_REPLY_MODES,
  SWITCH_ABOUT, THREAD_MODES, TOURNAMENT_POSTS, activePause, aiAllowed, hasTooBigEvent, messageSettings, savedList, serverOff, switchedOn, wrappedClosed,
} from '../message-settings.js';
import { COMMAND_GROUPS, STAT_COMMANDS, notificationOption } from '../commands/groups.js';
import { FEEDBACK_TYPES } from '../commands/options.js';
import { MODEL } from '../fun/generated.js';
import { accessIn, turnedAway } from './access.js';
import { NO_SERVER } from './actions.js';
import { canUndo } from './activity.js';
import { FEEDBACK_STATUSES, RETENTION, isUntracked } from './admin.js';
import { audit } from './audit.js';
import { connectedServer, servers, userOf } from './bot.js';
import { COMMANDS, DISCORD_ONLY, isOff } from './commands.js';
import { FEATURES } from './features.js';
import { BOT_ACTIONS, SERVER_ACTIONS, atLeast } from './levels.js';
import { canSee } from './options.js';
import { MESSAGE_LENGTH, sentAnnouncements } from './announce.js';
import { popularity } from './popular.js';
import { PRESETS } from './presets.js';
import { latestDeployments } from './railway.js';
import { readiness } from './readiness.js';
import { siteUrl } from './guard.js';
import { PRICES, botUsage, runsLately, spentToday, usageReport } from './usage.js';
import { userList } from './users.js';

const { options: PING_OPTIONS } = COMMANDS.find(({ name }) => name === 'notification-settings');

// what's the same for every server: the commands and the labels of everything the page can pick or switch
const LABELS = {
  commands: COMMANDS,
  discordOnly: DISCORD_ONLY,
  groups: COMMAND_GROUPS,
  statCommands: [...STAT_COMMANDS],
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
  // the groups that cost money to answer, which the bot's owner opens to a server
  aiGroups: AI_GROUPS,
};

function tournamentRow(tournament) {
  const { id, name, slug, startAt, userIds, tracked, archivedAt } = tournament;
  return { id, name, slug, startAt, userIds, tracked, archivedAt, untracked: isUntracked(tournament), tooBig: hasTooBigEvent(tournament) };
}

// one server's saved data and settings, as much as this level gets to see. runs inside that server, so state is its copy
const savedData = (guild, level) => ({
  channelId: postsChannelId(),
  areaChannels: state.channels,
  settings: messageSettings(),
  // whether tracking either one posts nothing here
  postsOff: { players: !PLAYER_POSTS.some(switchedOn), tournaments: !TOURNAMENT_POSTS.some(switchedOn) },
  pause: activePause(),
  readiness: readiness(guild),
  off: COMMANDS.map(({ name }) => name).filter(isOff),
  notificationOptions: PING_OPTIONS.map(({ name }) => name).filter(notificationOption),
  players: state.players,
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
  stopped: Boolean(state.emergency.killed),
  serverOff: serverOff(guildId()),
  offEverywhere: state.offEverywhere,
  allowed: { ai: aiAllowed(), wrapped: !wrappedClosed(), unlimited: !isMultiGuild() || Boolean(state.perks?.unlimited) },
  socials: state.socials,
  discordEvents: state.discordEvents,
  matchmaking: state.matchmaking,
  matchmakingChannels: state.matchmakingChannels,
  // what names people for more than what they put on start.gg
  ...(atLeast(level, 'manager') && {
    usage: usageReport(),
    activity: state.activity.map((entry) => ({ ...entry, canUndo: canUndo(entry, level) })),
    askHistory: state.askHistory.filter(({ kind }) => kind === 'ask-me' || kind === 'mention'),
    links: state.links,
  }),
});

// the bot forgets everyone's name when it restarts, so it looks up the ones a server's pages list, once each. a slow answer
// only means some show as numbers until the next load
const NAMES_MS = 3000;
const named = new Set();
async function learnNames(guild) {
  const { toRole, callPings, nextPings, streamPings, regPings, regDmPings, startDmPings, slippi } = state;
  const listed = [...toRole.members, ...callPings, ...nextPings, ...streamPings, ...regPings, ...regDmPings, ...startDmPings, ...Object.values(slippi).map(({ discordId }) => discordId)];
  const key = (id) => `${guild.id} ${id}`;
  const ids = [...new Set(listed)].filter((id) => id && !guild.members.cache.has(id) && !named.has(key(id)));
  if (!ids.length) return;
  for (const id of ids) named.add(key(id));
  const found = serverMembers(guild, ids).catch((err) => {
    for (const id of ids) named.delete(key(id));
    console.error(`couldn't look up who's saved in ${guild.name}: ${err.message}`);
  });
  await Promise.race([found, wait(NAMES_MS, null, { ref: false })]);
}

// what the page's pickers offer. a User box takes a member's discord name as well as a start.gg tag or an id
const all = (manager) => [...(manager?.cache.values() ?? [])];
function pickers(guild, access) {
  const channels = all(guild?.channels).filter((channel) => channel.isTextBased() && !channel.isThread() && canSee(channel, access));
  // @everyone has the server's own id
  const roles = all(guild?.roles).filter((role) => role.id !== guild.id);
  return {
    channels: channels.map(({ id, name, type }) => ({ id, name, type })),
    roles: roles.map(({ id, name }) => ({ id, name })),
    members: all(guild?.members).map(({ id, displayName }) => ({ id, name: displayName })),
  };
}

// what this level can do, so the page only shows what would work
const allowed = (levels, level) => Object.keys(levels).filter((action) => atLeast(level, levels[action]));

// everything a server's pages draw, or an error for someone who can't be in there
export async function serverSnapshot(viewer, guildId) {
  const access = await accessIn(viewer, guildId);
  if (!access) return turnedAway(viewer, NO_SERVER);
  const guild = connectedServer(guildId);
  if (guild) await inGuildContext(guildId, () => learnNames(guild));
  const { id, name, icon } = servers().find((server) => server.id === guildId);
  noteVisit(viewer, access, id, name);
  return {
    ...LABELS,
    current: id,
    name,
    icon,
    level: access.level,
    can: allowed(SERVER_ACTIONS, access.level),
    multi: isMultiGuild(),
    memberCount: guild?.memberCount,
    runsAs: (await userOf({ viewer, ...access })).displayName,
    ...pickers(guild, access),
    // a copy, so nothing done with it changes the live data
    ...inGuildContext(id, () => structuredClone(savedData(guild, access.level))),
  };
}

// the bot's own staff can open every server, so opening one they have no part in goes in the log, once a login
const visits = new Set();
function noteVisit(viewer, { level, member }, id, name) {
  const key = `${viewer.sessionId} ${id}`;
  if (!atLeast(level, 'admin') || member || visits.has(key)) return;
  visits.add(key);
  if (visits.size > 1000) visits.delete(visits.values().next().value);
  audit(viewer, "Opened a server they aren't in", name);
}

// who's logged in and the servers they can open, for every page
export async function mySnapshot(viewer) {
  const { sessionId, guilds, ...shown } = viewer;
  const everyone = servers();
  // the bot's own staff get every server. everyone else gets the ones discord listed at login, each checked again now
  const theirs = viewer.owner || viewer.admin ? everyone : everyone.filter(({ id }) => guilds.some((guild) => guild.id === id));
  let unsure = false;
  const checked = await Promise.all(theirs.map(async (server) => {
    // staff open every server whatever discord says, so asking it about each one would only hold everything else up
    if (viewer.owner || viewer.admin) return { ...server, level: viewer.owner ? 'owner' : 'admin' };
    const access = await accessIn(viewer, server.id).catch(() => {
      unsure = true;
    });
    return access && { ...server, level: access.level };
  }));
  const here = new Set(everyone.filter((server) => server.here).map(({ id }) => id));
  return {
    viewer: shown,
    servers: checked.filter(Boolean),
    // where they could add the bot. a single-server build is only ever in its own
    addable: isMultiGuild() ? guilds.filter(({ id, manages }) => manages && !here.has(id)).map(({ id, name }) => ({ id, name })) : [],
    // discord didn't answer for one, so the list can be missing something
    unsure,
    stopped: Boolean(state.emergency.killed),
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

// a server in the admin list, with what says how much it's used and how much of start.gg's limit it takes
const serverRow = ({ id, name, icon, here }) => inGuildContext(id, () => ({
  id,
  name,
  icon,
  here,
  left: state.left,
  off: state.serversOff[id] ?? null,
  members: connectedServer(id)?.memberCount ?? null,
  players: Object.keys(state.players).length,
  tournaments: Object.values(state.tournaments).filter(({ tracked, resultsPosted }) => tracked && !resultsPosted).length,
  runs: runsLately(state.usage),
  perks: { ai: Boolean(state.perks?.ai), unlimited: Boolean(state.perks?.unlimited) },
  feedback: state.feedback,
}));

// the admin pages: every server, account and piece of feedback, and for the owner what runs the bot
export async function adminSnapshot(viewer) {
  if (!viewer.owner && !viewer.admin) return turnedAway(viewer, "That page is for the bot's owner and admins.");
  const rows = servers().map(serverRow);
  return structuredClone({
    owner: viewer.owner,
    can: allowed(BOT_ACTIONS, viewer.owner ? 'owner' : 'admin'),
    multi: isMultiGuild(),
    // why one is off is only for the owner, who wrote it
    servers: rows.map(({ feedback, off, ...row }) => ({ ...row, off: viewer.owner ? off : off && { at: off.at, by: off.by } })),
    feedback: rows.flatMap(({ id, name, feedback }) => feedback.map((entry) => ({ ...entry, server: { id, name } }))).sort((a, b) => b.at - a.at),
    feedbackTypes: FEEDBACK_TYPES,
    feedbackStatuses: FEEDBACK_STATUSES,
    users: userList(),
    stopped: Boolean(state.emergency.killed),
    ...(viewer.owner && {
      audit: state.audit,
      blockedServers: Object.entries(state.blockedServers).map(([id, entry]) => ({ id, ...entry })),
      usage: botUsage(),
      popular: popularity(),
      ...(isMultiGuild() && { announcements: sentAnnouncements(), messageLength: MESSAGE_LENGTH }),
      offEverywhere: state.offEverywhere,
      // what each setting's values are called
      statReplyModes: STAT_REPLY_MODES,
      threadModes: THREAD_MODES,
      startingLists: STARTING_LISTS,
      regReminderLabels: REG_REMINDER_LABELS,
      spentToday: spentToday(),
      aiLimits: state.aiLimits,
      funModel: Object.hasOwn(PRICES, state.funModel) ? state.funModel : MODEL,
      funModels: Object.keys(PRICES),
      retention: state.retention,
      retentionChoices: RETENTION,
      emergency: state.emergency,
      deploy: state.deploy,
      railwayProject: process.env.RAILWAY_PROJECT_ID,
      railwayReady: Boolean(process.env.RAILWAY_TOKEN),
      deployments: await recentDeployments(),
      uptime: Math.floor(process.uptime()),
      siteUrl: siteUrl(),
    }),
  });
}
