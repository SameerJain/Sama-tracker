import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { alertOwner } from './alert.js';

// where state.json lives. STATE_DIR works anywhere, Railway sets its own when a volume is attached,
// and anything else is wiped on redeploy, so the fallback is only for local runs. one file holds every
// server: state.guilds[guildId] is that server's track list, settings and posts
export const stateDir = process.env.STATE_DIR ?? process.env.RAILWAY_VOLUME_MOUNT_PATH ?? 'data';
const FILE = `${stateDir}/state.json`;

// which guild's data the current command or background check is using. tests run outside it
export const guildLocal = new AsyncLocalStorage();
export const guildId = () => guildLocal.getStore() ?? null;

// multi-server mode is opt-in. unset means the original single-server build: GUILD_ID and
// CHANNEL_ID are required, commands register to that one server, and everything reads the
// root state. MULTI_GUILD=true serves every server it's invited to, each with its own
// guild entry picked by /t-o auto-posts channel:
export const isMultiGuild = () => process.env.MULTI_GUILD === 'true';

// what's in state, server by server:
//
// players are tracked players keyed by start.gg user id. links cache profiles by the Discord id connected
// on start.gg. accounts are start.gg user ids keyed by the discord id connected to them, from participant lists.
// signUpsAt on a player is when their upcoming tournaments were last read.
// posted, streamed, called and dqs are set and entrant ids already announced.
// regPings, streamPings and callPings are discord ids with /notification-settings registration, streams or calls on. regDmPings and
// startDmPings are the same for the 1-hour DMs before registration closes and before the start.
// toRole holds the Discord role id and the members seen with it for /t-o role list.
//
// tournaments are keyed by id: the ones tracked players are in, and tracked ones.
//   tracked: { by, at, because? }. All tournaments use the server's automatic post settings.
//   reminder: { deadline, next, askedAt } is its reg reminder progress, next is the index in REG_REMINDER_HOURS and askedAt when
//   start.gg last said the close time.
//   dmRegSentFor and dmStartSentFor are the close and start times its 1-hour DMs went out for.
//   startDms are [channelId, messageId] of its start DMs, kept until they get edited to past tense once it starts.
//   events are all its events from start.gg. notableUpsets are tracked players' big upset wins, saved as their sets
//   posted, for the results card. crew is the registered server members who aren't tracked, keyed by user id as
//   { userId, slug, tag }, so cards can name them. lastCheck is when its sets were last checked, like a player's.
//   projected: { at, checkedAt, results, top8 } means placements went out projected, each list being the
//   { channelId, messageId } posts to edit once they're final. an empty top8 list with top8Posted unset means nothing
//   was reported yet, and the final goes out as a new message once every event is finished.
//   top8Posted means its top 8 went out or was switched off, and top8Failed that it's being retried hourly for 3 days.
//   archivedAt, on an untracked one, is when the website parked it: out of pickers and lists, still saved until the
//   month-past-end forget below takes it for good. messages.webOnly keeps TO controls off Discord's picker.
//
// socials are { name, url } in the order they were added. messages holds the /t-o auto-posts and /t-o standings switches, recap schedule and language,
// weeklyRecap, weeklyResults and savedWeekly keep separate progress so a restart sends only the rest. weeklyUpcoming
// is { until }, the last Upcoming this week that went out.
// slippi is the /slippi watchlist keyed by slippi user id, which outlasts a code change, with the ranked numbers from
// the last check. userId is set when the code came from that start.gg player's netplay registrations, and discordId
// when someone who isn't a TO typed it in as theirs. lastSeason is { at, characters, global, regional } from the last
// check before their profile turned over to a new season, for the wrap-up.
// slippiSkipped are slippi user ids /slippi remove took off, so the code search doesn't add them back, and
// slippiWrapped the names of the seasons that got a wrap-up, so each goes out once.
// threads are the threads from /t-o auto-posts threads, keyed by tournament slug, or event slug for one per event:
// { id, at, channelId, messageId, pinned }. the last three are its card in the channel, pinned saying if the pin
// worked, so it comes off once the tournament or event is over.
// recentPicks are the start.gg user ids each discord id last picked in a player option, newest first, for autocomplete.
// nextPings are discord ids with /notification-settings next on. nextPosted are the pairings whose next opponent card went out, as
// `setId:side:side` with each side's player ids joined by + (1000 kept), so the same two in a set post once. nextPosts
// are the cards still watched for 60 minutes: { setId, key, channelId, messageId, at, discordIds, text } (200 kept),
// key being that pairing, discordIds who got pinged, and text the ping as it went out, so a changed pairing crosses it out.
// buttons are match calls and stream alerts still showing a Head to head button: { setId, channelId, messageId, at }.
// resultPosts are set results still watched for a TO's fix: { setId, channelId, messageId, at, outcome, reset }, with
// outcome being startgg.outcomeOf when it was last shown.
// callPosts are match calls still watched for going back to waiting: { setId, channelId, messageId, calledAt,
// discordIds, text }, text being the You're up ping as it went out, so an uncalled edit matches it.
// streamPinged is who already got pinged for a live streamed set: { setId, discordIds }.
// regWarned are /registration-warn pings from the last day: { tournamentId, discordId, by, at }, so nobody is warned twice for
// a tournament, and by, whoever sent it, can't send more than the daily cap.
// billsPosted and sabresPosted hold processed ESPN game IDs. billsSent and sabresSent hold posted finals.
// matchmaking is each game's matchmaking role id, keyed ult and melee, so a role renamed in server settings still
// counts. matchmakingChannels is the channel id each game's searches post in, left out for wherever the command ran.
// matchmakingExpiry is when timed roles from /matchmaking role duration come off, in unix seconds keyed
// `discordId:game`, so a restart doesn't cancel them.
// discordEvents are the Discord scheduled events the bot made or found, keyed by start.gg tournament id, so
// /t-o tournament event, /t-o tournament add add_event and /t-o auto-posts events all land on the same one:
// { eventId, slug, startAt, synced, gone }. synced is start.gg's side as of the last sync, null until one ran, and gone
// means a mod deleted it, it started or start.gg deleted the tournament, so it's left alone.
// deployNotice is { id } for the latest deployment successfully announced in this server, so missed updates retry.
// savedList is the /t-o saved-list a TO keeps: { name, userIds, posts }, userIds being tracked players' start.gg user ids and
// posts the kinds from LIST_POSTS that only cover them. someone untracked stays in userIds but doesn't count.
// channels holds optional per-area channel ids from /t-o channels: { tournaments, updates, posts, stats }. unset areas
// use the main posts channel.
// left is { at, name } once the bot isn't in the server anymore, for the website's delete after so many days.
// usage is what got run here per day, keyed by date, for the website's Usage section: { commands, within, people }, see usage.js.
// feedback is what /feedback sent, the last 200: { id, at, by, name, type, message, status }.
// activity is who changed this server's setup, the last 200, for the website: { id, at, by, name, what, changes, undone }, see activity.js.
// askHistory is the last 50 /ask-me and mention replies: { at, by, name, kind, question, answer }.
// perks is what the bot's owner allows a server past the usual: { ai, unlimited }, ai being the commands that cost Claude
// answers and unlimited the tracking limits. null is neither, which is how a new server starts.
//
// and once per bot, in GLOBAL_KEYS below:
//
// deploy is the railway deployment that last started: { id, at, message }, at being the first time it started and
// message the first line of RAILWAY_GIT_COMMIT_MESSAGE when there was one, for the bot update post. no commit id.
// funQueue are the prefetched fun and team posts still waiting, keyed by command name, so a restart serves them
// instead of throwing away paid-for Claude posts. each is saved without its image bytes, which get downloaded again.
// funModel is the Claude model new fun posts are made with, one per bot like the queues, picked on /master. null is
// the default in fun/generated.js.
// billsMeta and sabresMeta each hold { lastImage, kinds }, so the team no-repeat and even photo/gif rotation survive a restart too.
// newGroupsSet, setupGroupSet, feedbackGroupSet and wrappedGroupSet mean offWithTheRest below already ran on this file for
// those groups, so it never runs twice.
// emergency is the website's kill switch: { killed, awaiting, at }. killed stops every loop and command
// (the page itself still answers, so it can be rolled back, deployed latest, or restarted from there).
// awaiting is 'rollback' after a rollback until deploy latest clears it, so that button survives a restart.
// retention is { days }, how long a server's data stays after the bot leaves it. start.gg's and discord's terms want it gone
// once a server is done with the bot, so there's no keeping it for good.
// ops is the bot's own side of that, { since, days }, each day being { up, limited, ai }: minutes online, start.gg rate
// limits and what claude's answers cost.
// users are the people who logged in to the website, by discord id: { name, avatar, twoFactor, firstAt, lastAt, admin, blocked }.
// webSessions are where they're logged in, by the hash of what's in that browser's cookie, see master/sessions.js.
// announcements are the owner's last 20 messages to every server: { at, by, text, servers, waiting }. servers is how many it was
// for, and waiting has the ids that haven't got it yet.
// audit is what the bot's owner and admins did on the website and who logged in, the last 1000: { at, by, name, what, about }.
// aiLimits is { dollars, questions }: what claude can cost a day, and how many questions one person gets a day.
// optedOut are discord ids that deleted their data and shouldn't be saved again from a tournament's list.
// blockedServers are the ones the bot's owner keeps it out of, by id: { at, by, name, reason }.
// serversOff are the ones the owner switched the bot off in without leaving, by id, in the same shape.
// offEverywhere is { commands, posts }: the command groups and automatic posts the owner switched off in every server at once.
// perksSet means every server saved before perks already got them.
// dmsSent are the 1-hour DMs that went out, as `discordId:tournamentId:reg|start:time` (kept a day past that time), so someone in two
// servers that both track a tournament gets each DM once.
const emptyGuild = {
  channelId: null,
  deployNotice: null,
  players: {}, links: {}, accounts: {},
  posted: [], streamed: [], called: [], dqs: [],
  regPings: [], streamPings: [], callPings: [], regDmPings: [], startDmPings: [],
  toRole: { id: null, members: [] },
  regRole: null,
  tournaments: {},
  socials: [], messages: {}, weeklyRecap: null, weeklyResults: null, savedWeekly: null, weeklyUpcoming: null,
  slippi: {}, slippiSkipped: [], slippiWrapped: [],
  threads: {}, recentPicks: {}, buttons: [], resultPosts: [], callPosts: [], streamPinged: [], regWarned: [], billsPosted: [], billsSent: [], sabresPosted: [], sabresSent: [],
  nextPings: [], nextPosted: [], nextPosts: [],
  matchmaking: {}, matchmakingChannels: {}, matchmakingExpiry: {}, discordEvents: {},
  savedList: { name: null, userIds: [], posts: [] },
  channels: {},
  askHistory: [],
  feedback: [],
  activity: [],
  left: null,
  usage: {},
  perks: null,
};

// the root also keeps a copy of every guild key so old state files and tests keep working, and live servers
// read their guild's copy through the state proxy below. deploy is one per bot. the fun queues and the sports
// rotation are one per bot too: posts get made ahead at startup, outside any server, so a per-server copy
// would save them where no command reads them. dmsSent is one per bot since a DM goes to the person, not a server
const GLOBAL_KEYS = new Set(['deploy', 'guilds', 'funQueue', 'funModel', 'billsMeta', 'sabresMeta', 'dmsSent', 'newGroupsSet', 'setupGroupSet', 'feedbackGroupSet', 'wrappedGroupSet', 'emergency', 'retention', 'ops', 'users', 'webSessions', 'audit', 'aiLimits', 'optedOut', 'blockedServers', 'serversOff', 'offEverywhere', 'announcements', 'perksSet']);
const empty = {
  ...structuredClone(emptyGuild),
  deploy: null, guilds: {}, funQueue: {}, funModel: null, billsMeta: {}, sabresMeta: {}, dmsSent: [], newGroupsSet: true, setupGroupSet: true, feedbackGroupSet: true, wrappedGroupSet: true,
  emergency: { killed: false, awaiting: null, at: null },
  retention: { days: 90 },
  ops: {},
  users: {}, webSessions: {}, audit: [], aiLimits: { dollars: 5, questions: 25 }, optedOut: [], blockedServers: {}, serversOff: {},
  offEverywhere: { commands: [], posts: [] }, announcements: [], perksSet: true,
};

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameShape(value, fallback, key) {
  if (key === 'channelId' || key === 'regRole' || key === 'funModel') return value === null || typeof value === 'string';
  if (Array.isArray(fallback)) return Array.isArray(value);
  if (isPlainObject(fallback)) return isPlainObject(value);
  if (typeof fallback === 'boolean') return typeof value === 'boolean';
  // what's left are null defaults like weeklyRecap and deploy, which are null or an object
  return value === null || isPlainObject(value);
}

// the lists where every entry is an object. one that isn't used to stop the whole bot from starting
const LISTS_OF_OBJECTS = ['players', 'links', 'slippi', 'tournaments', 'discordEvents', 'users', 'webSessions'];

// a valid file with the wrong shape shouldn't stick: one bad key falls back to its default instead of
// crashing whoever reads it later, and one bad entry goes. where is whose data it is, for the log
function withDefaults(parsed, defaults, where, dropped) {
  if (!isPlainObject(parsed)) {
    dropped.push(`everything in ${where}`);
    return structuredClone(defaults);
  }
  const out = { ...structuredClone(defaults), ...parsed };
  for (const [key, fallback] of Object.entries(defaults)) {
    if (out[key] === undefined || !sameShape(out[key], fallback, key)) {
      if (out[key] !== undefined) dropped.push(`${key} in ${where}`);
      out[key] = structuredClone(fallback);
    }
  }
  for (const key of LISTS_OF_OBJECTS) {
    for (const [id, entry] of Object.entries(out[key] ?? {})) {
      if (isPlainObject(entry)) continue;
      dropped.push(`${key} ${id} in ${where}`);
      delete out[key][id];
    }
  }
  return out;
}

// keys older files have that nothing reads anymore. matchmakingThreads listed every /matchmaking search thread for a
// cleanup that never got written, and grew forever. commandChannels was the old per-command channel
// pick, replaced by the one bot channel plus matchmaking's own channels
const RETIRED_KEYS = ['matchmakingThreads'];

// switches saved under a name they don't have anymore. the roll call is the Tournament starting post now, and
// results is placements, so it can't be mistaken for set results
const RENAMED_SWITCHES = { rollcall: 'starting', results: 'placements' };
function renameSwitches(messages) {
  for (const [old, now] of Object.entries(RENAMED_SWITCHES)) {
    for (const saved of [messages, messages.enabledAt]) {
      if (!isPlainObject(saved) || !Object.hasOwn(saved, old)) continue;
      saved[now] ??= saved[old];
      delete saved[old];
    }
  }
}

// tracking, pings and the rest had no switch until 2026-12-14. a server that had turned off every group there was wanted
// only setup left, so the new ones start off there too, once, and stay how a TO sets them after that
const FIRST_GROUPS = ['fun', 'bills', 'samai', 'ask', 'data', 'socials', 'matchmaking', 'slippi', 'stats', 'tournaments'];
const NEW_GROUPS = ['sabres', 'tracking', 'saved_list', 'tournament_tracking', 'pings', 'status', 'pfp'];
// pfp only got its own switch later, so a server saved before that can't have it off and mustn't block the
// setup and feedback migrations below. the same goes for the /t-o setup commands, which got theirs on 2026-12-17,
// and /feedback, new on 2026-12-21
const NEW_BEFORE_PFP = NEW_GROUPS.filter((group) => group !== 'pfp');
function offWithTheRest(messages, older, added) {
  const off = messages.commandsOff;
  if (Array.isArray(off) && older.every((group) => off.includes(group))) messages.commandsOff = [...new Set([...off, ...added])];
}

export function cleanState(parsed) {
  const dropped = [];
  const out = withDefaults(parsed, empty, 'the main data', dropped);
  for (const [id, guild] of Object.entries(out.guilds)) {
    out.guilds[id] = withDefaults(guild, emptyGuild, `server ${id}`, dropped);
    // a server saved before these were one per bot had its own copy, which nothing reads now
    for (const key of GLOBAL_KEYS) delete out.guilds[id][key];
  }
  for (const server of [out, ...Object.values(out.guilds)]) {
    if (!parsed?.newGroupsSet) offWithTheRest(server.messages, FIRST_GROUPS, NEW_GROUPS);
    if (!parsed?.setupGroupSet) offWithTheRest(server.messages, [...FIRST_GROUPS, ...NEW_BEFORE_PFP], ['setup']);
    if (!parsed?.feedbackGroupSet) offWithTheRest(server.messages, [...FIRST_GROUPS, ...NEW_BEFORE_PFP, 'setup'], ['pfp', 'feedback']);
    // /wrapped was one of the stat lookups until 2026-12-25, so it starts out however those are
    if (!parsed?.wrappedGroupSet) offWithTheRest(server.messages, ['stats'], ['wrapped']);
    // a server from before perks keeps everything it had
    if (!parsed?.perksSet) server.perks = { ai: true, unlimited: true };
    for (const key of RETIRED_KEYS) delete server[key];
    delete server.messages.commandChannels;
    renameSwitches(server.messages);
    // Older refreshes could leave a disconnected profile under its former Discord ID.
    for (const [id, player] of Object.entries(server.links)) {
      if (player.discordId !== id) delete server.links[id];
    }
  }
  // it used to have a for good and a year, which those terms don't allow
  if (![30, 90].includes(out.retention.days)) out.retention = structuredClone(empty.retention);
  if (dropped.length) {
    console.error(`dropped saved data that had the wrong shape: ${dropped.join(', ')}`);
    alertOwner('Some saved data had the wrong shape and was dropped', 'What went is in the host\'s log. A backup from the host may still have it.');
  }
  return out;
}

// servers whose data was deleted. a check still running in one reads it as empty, and what it saves goes nowhere
const forgotten = new Set();

// the stored data for one server, made on first use. channelId is where its posts go,
// set by /t-o auto-posts channel: (or the old CHANNEL_ID for the migrated server)
export function forGuild(id) {
  if (!id) return null;
  forgotten.delete(id);
  raw.guilds[id] ??= structuredClone(emptyGuild);
  return raw.guilds[id];
}

// run fn inside one server's context, making its entry first so reads don't fall back to the root's lists.
// in a single-server build there is no per-server copy to switch to, so fn just runs
export function inGuildContext(id, fn) {
  if (!isMultiGuild() || !id) return fn();
  forGuild(id);
  return guildLocal.run(id, fn);
}

// what a read sees, without making an entry. writes still go through forGuild above,
// so a check that only looks never dirties the file with an empty server
function peekGuild(id) {
  if (!id) return null;
  return raw.guilds[id] ?? null;
}

export const serverKeys = () => Object.keys(emptyGuild);

export function guildIds() {
  return Object.keys(raw.guilds);
}

// where a server's bot replies and automatic posts go. a saved channel beats CHANNEL_ID. multi-server builds use
// the channel picked with /t-o auto-posts channel:, and the server migrated from GUILD_ID falls back to CHANNEL_ID until it picks one.
// looking it up never makes the entry, so a stray id can't fill the file with empty servers
export function postsChannelId(id = guildId()) {
  if (!isMultiGuild()) return state.channelId ?? process.env.CHANNEL_ID ?? null;
  if (!id) return null;
  return peekGuild(id)?.channelId ?? (id === process.env.GUILD_ID ? process.env.CHANNEL_ID ?? null : null);
}

// copy the old single-server root into that server's entry once, so nobody loses their
// track list. runs at startup for GUILD_ID/CHANNEL_ID, then those env vars are just fallback.
// only into an entry that doesn't exist yet: a server that untracked everyone used to get the old
// root's track list and settings back on every restart, its command channels and language included
export function migrateLegacyToGuild(id, channelId = null) {
  if (!id) return null;
  const fresh = !Object.hasOwn(raw.guilds, id);
  const guild = forGuild(id);
  if (fresh) {
    guild.channelId = raw.channelId ?? channelId;
    for (const key of Object.keys(emptyGuild)) {
      if (key === 'channelId') continue;
      guild[key] = structuredClone(raw[key] ?? emptyGuild[key]);
    }
    // it's the owner's own server
    guild.perks ??= { ai: true, unlimited: true };
  }
  if (!guild.channelId && channelId) guild.channelId = channelId;
  return guild;
}

// drops everything saved for one server. a copy left on the root from a single-server build goes too, or
// migrateLegacyToGuild would bring it back on the next start, and the next write replaces the backup, which still has it
export function forgetServer(id) {
  delete raw.guilds[id];
  forgotten.add(id);
  if (!isMultiGuild() || id === process.env.GUILD_ID) Object.assign(raw, structuredClone(emptyGuild));
  backedUpAt = 0;
}

function load() {
  // a missing or wrong-shaped main file shouldn't wipe the track list either: the backup from the last
  // good save is the only copy left. start empty only when neither file is there, and quit when files are
  // there but neither reads as a state object, so a bad load can't save empty defaults over the backup.
  // to reset on purpose, delete state.json and state.json.bak, then restart
  const read = (file) => {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isPlainObject(parsed)) throw new Error('not a state object');
    return cleanState(parsed);
  };
  if (fs.existsSync(FILE)) {
    try {
      return read(FILE);
    } catch (err) {
      console.error(`couldn't read ${FILE} (${err.message}), trying ${FILE}.bak`);
    }
  } else if (fs.existsSync(`${FILE}.bak`)) {
    console.error(`no state file at ${FILE}, trying ${FILE}.bak`);
  } else return structuredClone(empty);
  alertOwner('Started from the backup', 'The saved file was missing or unreadable, so up to the last hour of changes is gone and everyone has to log in again.');
  try {
    // the backup can be from before someone logged out or got blocked, so everyone logs in again
    return { ...read(`${FILE}.bak`), webSessions: {} };
  } catch {
    console.error(`couldn't read ${FILE}, fix or delete it and ${FILE}.bak to start over`);
    process.exit(1);
  }
}

const raw = load();

// the server's own copy when a per-server key gets used inside guildLocal.run(), otherwise null.
// reads peek so they never make an entry, writes go through forGuild so there's somewhere to put them
function guildFor(key, ensure) {
  const id = guildLocal.getStore();
  if (!id || typeof key !== 'string' || GLOBAL_KEYS.has(key) || !Object.hasOwn(emptyGuild, key)) return null;
  if (forgotten.has(id)) return structuredClone(emptyGuild);
  return ensure ? forGuild(id) : peekGuild(id);
}

// live code reads state.players etc, which routes to the current guild's copy inside
// guildLocal.run(), and to the root otherwise, which single-server builds, tests and DMs use
export const state = new Proxy(raw, {
  get(target, key, receiver) {
    const guild = guildFor(key, false);
    return guild ? guild[key] : Reflect.get(target, key, receiver);
  },
  set(target, key, value) {
    (guildFor(key, true) ?? target)[key] = value;
    return true;
  },
  deleteProperty(target, key) {
    delete (guildFor(key, true) ?? target)[key];
    return true;
  },
  has(target, key) {
    return key in (guildFor(key, false) ?? target);
  },
  getOwnPropertyDescriptor(target, key) {
    const guild = guildFor(key, false);
    if (!guild) return Object.getOwnPropertyDescriptor(target, key);
    return Object.getOwnPropertyDescriptor(guild, key) ?? { configurable: true, enumerable: true, value: undefined, writable: true };
  },
  ownKeys(target) {
    return Reflect.ownKeys(target);
  },
});

// saves so far, for /sama-status
export let saveCount = 0;
let backedUpAt = 0;
// a backup every hour at most, so a corrupt main file falls back to something recent
const BACKUP_HOURS = 1;

// best effort: windows temp files refuse this, the rename after it is the real safety. the file is fully written either way
export function syncToDisk(file, sync = fs.fsyncSync) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      sync(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
  return true;
}

// a check saves after every set it posts, so a crash can't post it again, and each save rewrites the whole file,
// which took a few hundred ms with many servers. so a save writes now unless the last write was under a second
// ago, and the saves in that second share one write at its end. a crash in that second can repost what it
// covered. what's still waiting gets written at exit.
// shortcut: nothing else runs during a save, about 40ms at 100 servers and a second at 1,000 busy ones. the gap grows
// with it, so saving stays under a tenth of the time. past that, give each server its own row in sqlite
const SAVE_EVERY_MS = 1000;
let gap = SAVE_EVERY_MS;
let lastWrite = 0;
let waiting = null;

// activity.js compares what's about to be saved with the last time. that failing is never why something doesn't save
let beforeSave = () => {};
export function onSave(fn) {
  beforeSave = fn;
}

export function save() {
  try {
    beforeSave();
  } catch (err) {
    console.error('couldn\'t log a settings change:', err.message);
  }
  const since = Date.now() - lastWrite;
  // a clock that went backwards writes now instead of waiting it out
  if (since >= gap || since < 0) return flushSave();
  waiting ??= setTimeout(() => {
    try {
      flushSave();
    } catch (err) {
      // the next save tries again
      console.error(`couldn't save state (${err.message})`);
    }
  }, gap - since);
  waiting.unref?.();
}

process.on('exit', () => {
  if (!waiting) return;
  try {
    flushSave();
  } catch (err) {
    console.error(`couldn't save state on exit (${err.message})`);
  }
});

// write + fsync + rename so a crash can't leave it half written. 0600 so ids in it aren't world readable.
// stringifies the raw file, not the guild-scoped proxy, so saving inside one server keeps the others.
// writes now, with anything waiting, for shutdown and for tests that read the file. backup writes the backup too, for a
// change that a copy from an hour ago would take back, like logging someone out
export function flushSave(options) {
  try {
    writeState(options);
  } catch (err) {
    alertOwner('Nothing the bot saves is getting written', err.message);
    throw err;
  }
}

function writeState({ backup = false } = {}) {
  if (backup) backedUpAt = 0;
  clearTimeout(waiting);
  waiting = null;
  lastWrite = Date.now();
  const began = performance.now();
  fs.mkdirSync(stateDir, { recursive: true });
  // not indented: that took seven times as long with 100 servers
  const text = JSON.stringify(raw);
  fs.writeFileSync(`${FILE}.tmp`, text, { mode: 0o600 });
  syncToDisk(`${FILE}.tmp`);
  fs.renameSync(`${FILE}.tmp`, FILE);
  gap = Math.max(SAVE_EVERY_MS, (performance.now() - began) * 10);
  saveCount++;
  if (Date.now() - backedUpAt > BACKUP_HOURS * 60 * 60 * 1000) {
    backedUpAt = Date.now();
    fs.writeFileSync(`${FILE}.bak`, text, { mode: 0o600 });
  }
}

// a tiny file rewritten every minute while the bot is up, so the next start knows how long it was off.
// state.json only saves when something changed, so it can't say that
const HEARTBEAT = `${stateDir}/heartbeat`;

export function readHeartbeat() {
  try {
    const at = Number(fs.readFileSync(HEARTBEAT, 'utf8'));
    return Number.isInteger(at) && at > 0 ? at : null;
  } catch {
    return null;
  }
}

export function writeHeartbeat(at) {
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(HEARTBEAT, String(at));
  } catch (err) {
    console.error(`couldn't write the heartbeat (${err.message})`);
  }
}
