import { PermissionFlagsBits, RESTJSONErrorCodes } from 'discord.js';
import { isTO } from '../commands/to.js';
import { inGuildContext, state } from '../store.js';
import { DAY, secondsNow } from '../time.js';
import { client, connectedServer, servers } from './bot.js';
import { sessionFrom } from './sessions.js';
import { ownerId } from './usage.js';

// who's asking, and what they can do in a server. discord decides that, so it's asked again every time instead of going by
// what was true when they logged in: someone who lost their role an hour ago is out now

const MINUTE = 60;
const RECENT = 15 * MINUTE;

// everyone at the bot's own level needs a login from the last day and two-factor on, since theirs opens every server
function staffProblem(twoFactor, age) {
  if (!twoFactor) return 'Your admin tools are off until your Discord account has two-factor on. Turn it on there, then log in again.';
  return age > DAY ? 'Your admin tools need a login from the last day.' : null;
}
// a no for someone whose powers are off right now says that instead, with the way to log in again
export const turnedAway = ({ locked }, error) => ({ status: 403, error: locked ?? error, again: Boolean(locked) });

// the person behind a request, or null when nobody's logged in. locked says why someone's owner or admin powers are off
export function viewerOf(req) {
  const session = sessionFrom(req);
  if (!session) return null;
  const { id: sessionId, user: id, at, guilds } = session;
  if (session.recovery) {
    return { id: null, name: 'Recovery key', avatar: null, owner: true, admin: false, locked: null, recent: true, recovery: true, sessionId, guilds: [], at };
  }
  const user = Object.hasOwn(state.users, id) ? state.users[id] : null;
  if (!user || user.blocked) return null;
  const age = secondsNow() - at;
  const isOwner = id === ownerId(client);
  const locked = isOwner || user.admin ? staffProblem(user.twoFactor, age) : null;
  return {
    id,
    name: user.name,
    avatar: user.avatar,
    owner: isOwner && !locked,
    admin: Boolean(user.admin) && !locked,
    locked,
    recent: age <= RECENT,
    recovery: false,
    twoFactor: user.twoFactor,
    sessionId,
    guilds,
    at,
  };
}

// discord not answering isn't a no, so it gets a line of its own
export class CantAsk extends Error {
  constructor() {
    super("Discord isn't answering right now, so the bot can't check what you can do here. Try again in a minute.");
    this.status = 503;
  }
}

const ANSWER_MS = 4000;
const KEPT_MS = 30_000;
const MOST_KEPT = 1000;
const asked = new Map();
// for tests, which make a new server for each case
export const forgetMembers = () => asked.clear();

async function askDiscord(guild, id) {
  let timer;
  const tooSlow = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('too slow')), ANSWER_MS); });
  try {
    return await Promise.race([guild.members.fetch({ user: id, force: true }), tooSlow]);
  } catch (err) {
    // not in the server, or not anyone's id
    if ([RESTJSONErrorCodes.UnknownMember, RESTJSONErrorCodes.UnknownUser].includes(err.code)) return null;
    console.error(`couldn't check who's in ${guild.name}: ${err.message}`);
    throw new CantAsk();
  } finally {
    clearTimeout(timer);
  }
}

// the member as discord has them now. a page asks for a few things at once, so an answer is kept for 30 seconds, except
// for what can't be taken back
export function liveMember(guild, id, { fresh = false } = {}) {
  const key = `${guild.id} ${id}`;
  const kept = asked.get(key);
  if (!fresh && kept && Date.now() - kept.at < KEPT_MS) return kept.member;
  const member = askDiscord(guild, id);
  asked.delete(key);
  asked.set(key, { at: Date.now(), member });
  if (asked.size > MOST_KEPT) asked.delete(asked.keys().next().value);
  // a no answer is asked again next time
  member.catch(() => asked.get(key)?.member === member && asked.delete(key));
  return member;
}

// what discord says this member is. nothing for everyone else in the server
function memberLevel(guild, member, twoFactor) {
  if (guild.ownerId === member.id) return 'head';
  const isAdmin = member.permissions.has(PermissionFlagsBits.Administrator);
  // discord takes everything but reading off someone in a timeout, unless they're an administrator
  if (member.isCommunicationDisabled?.() && !isAdmin) return null;
  // and a server can want two-factor on before its mods can do anything
  const modsNeedTwoFactor = guild.mfaLevel === 1 && !twoFactor;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild) && !modsNeedTwoFactor) return 'manager';
  // the same rule as in discord, without its Manage Server part, which just got decided
  return inGuildContext(guild.id, () => isTO({ guild, member, user: member.user })) ? 'to' : null;
}

// what this person can do in a server: { level, member }, or null for nothing. a server that isn't one answers the same as
// one they're not in, so nobody can find out where the bot is by trying ids. the bot's own staff can open every one of them
export async function accessIn(viewer, guildId, { fresh = false } = {}) {
  if (!servers().some(({ id }) => id === guildId)) return null;
  const guild = connectedServer(guildId);
  const member = guild && viewer.id ? liveMember(guild, viewer.id, { fresh }) : null;
  if (viewer.owner || viewer.admin) {
    // discord being down can't keep the owner out
    return { level: viewer.owner ? 'owner' : 'admin', member: await Promise.resolve(member).catch(() => null) };
  }
  const found = await member;
  const level = found && memberLevel(guild, found, viewer.twoFactor);
  return level ? { level, member: found } : null;
}
