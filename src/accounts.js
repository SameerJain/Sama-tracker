import * as startgg from './startgg/index.js';
import { hasTooBigEvent } from './message-settings.js';
import { state, save } from './store.js';

// about two majors' worth. the locals get seen again every reminder, so they stay in
const MAX_ACCOUNTS = 5000;

// people who deleted their data. the bot doesn't put their discord with a start.gg account again by itself, only once
// they log in to the website or link themselves
export const isOptedOut = (discordId) => state.optedOut.includes(discordId);
export function optIn(discordId) {
  if (!isOptedOut(discordId)) return;
  state.optedOut = state.optedOut.filter((each) => each !== discordId);
  save();
}

// a player or a slippi entry that Undo puts back, without the discord of someone who deleted their data in between
export const asKept = (entry) => (isOptedOut(entry.discordId) ? { ...entry, discordId: undefined } : entry);

// everyone in a participant list with discord connected, so /profile can find them later.
// snowflakes are too big to be array indexes, so key order is the order they were last seen
export function rememberAccounts(participants) {
  let changed = false;
  for (const { discordId, userId } of participants) {
    if (!discordId || !userId || isOptedOut(discordId)) continue;
    delete state.accounts[discordId];
    state.accounts[discordId] = userId;
    changed = true;
  }
  if (!changed) return;
  const ids = Object.keys(state.accounts);
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_ACCOUNTS))) delete state.accounts[id];
  save();
}

// who's registered for a tournament right now, remembering the accounts among them
export async function registrants(tournamentId) {
  const participants = await startgg.getParticipants(tournamentId);
  rememberAccounts(participants);
  return participants;
}

// a big tournament is 10 or more pages of participants, and someone who isn't found tends to try again
// right away, so each list is kept a little. a failed lookup isn't kept
const PARTICIPANTS_CACHE_MINUTES = 10;
const LISTS_KEPT = 200;
const participantLists = new Map();
function participantsOf(tournamentId) {
  const cached = participantLists.get(tournamentId);
  if (cached && Date.now() - cached.at < PARTICIPANTS_CACHE_MINUTES * 60 * 1000) return cached.list;
  const list = startgg.getParticipants(tournamentId);
  participantLists.delete(tournamentId);
  participantLists.set(tournamentId, { at: Date.now(), list });
  // old tournaments fall off, so a long run can't grow this forever
  for (const old of [...participantLists.keys()].slice(0, -LISTS_KEPT)) participantLists.delete(old);
  list.catch(() => participantLists.delete(tournamentId));
  return list;
}

// for tests, which change who's registered between cases
export const forgetParticipants = () => participantLists.clear();

// discord takes this many ids a request when checking who's in the server
const MEMBERS_PER_FETCH = 100;

// the ones of these discord ids that are in the server, id to member. asking by id doesn't need
// the server members intent. discord can say to slow down, then it gets one more try after waiting
// (capped, so a huge retry_after can't stall a command)
const RETRY_AFTER_MAX_SECONDS = 10;
export async function serverMembers(guild, ids) {
  const found = new Map();
  if (!guild) return found;
  for (let i = 0; i < ids.length; i += MEMBERS_PER_FETCH) {
    const user = ids.slice(i, i + MEMBERS_PER_FETCH);
    const members = await guild.members.fetch({ user }).catch(async (err) => {
      if (!err.data?.retry_after) throw err;
      const wait = Math.min(err.data.retry_after, RETRY_AFTER_MAX_SECONDS);
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
      return guild.members.fetch({ user });
    });
    for (const [id, member] of members) found.set(id, member);
  }
  return found;
}

// only the matching Discord connection carries over, never another server's settings
export function linkedElsewhere(discordId) {
  for (const server of Object.values(state.guilds ?? {})) {
    const found = server.links?.[discordId] ?? Object.values(server.players ?? {}).find((player) => player.discordId === discordId);
    if (found) return found;
  }
  return null;
}

// the start.gg users saved for this one discord id: this server's first, then every other server's in a
// multi-server build, so a server the bot just joined finds someone another server already knows. only ever
// this discord id, and start.gg has to confirm it's connected, so it shows nothing else about another server
export function savedFor(discordId) {
  return [state, ...Object.values(state.guilds ?? {})].flatMap((place) => [
    ...Object.values(place.players ?? {}).filter((player) => player.discordId === discordId).map((player) => player.userId),
    place.links?.[discordId]?.userId,
    place.accounts?.[discordId],
  ]);
}

// start.gg can't be searched by discord, so this tries the accounts the bot already has for it, then
// everyone registered for a tournament this server tracks that isn't over. a match only counts if start.gg still has
// this discord connected to it. null if nothing does
export async function findAccount(discordId) {
  const found = await connected(discordId, savedFor(discordId));
  if (found) return found;
  // disconnected there since it was seen
  if (state.accounts[discordId]) {
    delete state.accounts[discordId];
    save();
  }

  // only them, since most of these people are at other servers' tournaments
  const theirs = (await registrations()).filter((participant) => participant.discordId === discordId);
  rememberAccounts(theirs);
  return connected(discordId, theirs.map((participant) => participant.userId));
}

// this server's only. everyone the others read is in their accounts already, and one person's command can't be allowed to
// read every list the bot follows
async function registrations() {
  const ids = Object.values(state.tournaments).filter((tournament) => tournament.tracked && !tournament.resultsPosted && !hasTooBigEvent(tournament))
    .map((tournament) => tournament.id);
  return (await Promise.all(ids.map((id) => participantsOf(id).catch(() => [])))).flat();
}

// Discord can check known IDs in batches. start.gg has no reverse lookup by Discord name or ID.
// shortcut: 2,000 people a preview, this server's own first, since a bot in 100 servers can know 500,000 and asking about
// that many stalls every server's connection. check more in the background if a big server misses people
const CHECKED_PER_PREVIEW = 2000;
export async function serverAccounts(guild) {
  const candidates = new Map();
  function add(discordId, userId) {
    if (!discordId || !userId) return;
    if (!candidates.has(discordId)) candidates.set(discordId, new Set());
    candidates.get(discordId).add(String(userId));
  }
  const registered = await registrations();
  for (const server of [state, ...Object.values(state.guilds)]) {
    for (const [id, player] of Object.entries(server.links ?? {})) add(id, player.userId);
    for (const player of Object.values(server.players ?? {})) add(player.discordId, player.userId);
    if (server === state) for (const player of registered) add(player.discordId, player.userId);
    for (const [id, userId] of Object.entries(server.accounts ?? {})) add(id, userId);
  }
  for (const id of [...candidates.keys()].slice(CHECKED_PER_PREVIEW)) candidates.delete(id);
  const members = await serverMembers(guild, [...candidates.keys()]);
  for (const id of candidates.keys()) {
    if (!members.has(id) || members.get(id).user?.bot) candidates.delete(id);
  }
  const ids = [...new Set([...candidates.values()].flatMap((group) => [...group]))];
  const profiles = await startgg.getProfiles(ids);
  return profiles.filter(([userId, profile]) => candidates.get(profile?.discordId)?.has(userId));
}

// /scout checks start.gg live, including accounts seen on registration lists
export function verifiedCaller(discordId) {
  return connected(discordId, savedFor(discordId));
}

// the first of these start.gg users with this discord connected, checked live
async function connected(discordId, userIds) {
  const ids = [...new Set(userIds.filter(Boolean).map(String))];
  if (!ids.length) return null;
  const match = (await startgg.getProfiles(ids)).find(([, profile]) => profile?.discordId === discordId);
  return match?.[1] ?? null;
}
