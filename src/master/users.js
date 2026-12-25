import { flushSave, state } from '../store.js';
import { optIn } from '../accounts.js';
import { DAY, secondsNow } from '../time.js';
import { audit } from './audit.js';
import { client } from './bot.js';
import { endSessions, sessionCounts, sessionsOf } from './sessions.js';
import { ownerId } from './usage.js';

// everyone who logged in to the website. discord says who they are, so there's no password here to lose or steal

// an id as a number would find someone and then not be equal to theirs
const find = (id) => (typeof id === 'string' && Object.hasOwn(state.users, id) ? state.users[id] : null);
export const reasonOf = (typed) => String(typed ?? '').trim().slice(0, 200) || null;
const GONE = { error: "That account isn't here anymore. Refresh the page." };

// someone who hasn't been back in this long goes, unless the bot's owner decided something about them
const KEPT = 90 * DAY;
export function forgetOldUsers(now) {
  for (const [id, { admin, blocked, lastAt }] of Object.entries(state.users)) {
    if (!admin && !blocked && lastAt + KEPT < now) delete state.users[id];
  }
}

// saves who logged in as discord has them now, or says they're blocked
export function rememberUser({ id, name, avatar, twoFactor }) {
  const known = find(id);
  if (known?.blocked) return { problem: 'blocked' };
  const now = secondsNow();
  // back after deleting their data
  optIn(id);
  state.users[id] = { admin: false, blocked: null, firstAt: now, ...known, name, avatar, twoFactor, lastAt: now };
  return { user: state.users[id] };
}

const logOut = (id) => endSessions(sessionsOf(id).map((session) => session.id));

// admins look after people, and only the bot's owner looks after admins
function cantTouch(viewer, id, user) {
  if (id === ownerId(client)) return { error: "That's the bot's owner." };
  if (user.admin && !viewer.owner) return { error: "Only the bot's owner can change another admin." };
  return id === viewer.id ? { error: "You can't do that to your own account." } : null;
}

// each gets who's asking and what the page sent, and answers with what to say
export const userActions = {
  block(viewer, { id, reason }) {
    const user = find(id);
    if (!user) return GONE;
    const refused = cantTouch(viewer, id, user);
    if (refused) return refused;
    user.blocked = { at: secondsNow(), by: viewer.name, reason: reasonOf(reason) };
    user.admin = false;
    logOut(id);
    audit(viewer, 'Blocked an account', user.name);
    return { said: `Blocked ${user.name} and logged them out. The bot won't join a server they own from now on.` };
  },
  unblock(viewer, { id }) {
    const user = find(id);
    if (!user) return GONE;
    user.blocked = null;
    audit(viewer, 'Unblocked an account', user.name);
    return { said: `Unblocked ${user.name}.` };
  },
  'end-sessions': (viewer, { id }) => {
    const user = find(id);
    if (!user) return GONE;
    const refused = cantTouch(viewer, id, user);
    if (refused) return refused;
    logOut(id);
    audit(viewer, 'Logged an account out everywhere', user.name);
    return { said: `Logged ${user.name} out everywhere.` };
  },
  'make-admin': (viewer, { id }) => {
    const user = find(id);
    if (!user) return GONE;
    if (user.blocked) return { error: `Unblock ${user.name} first.` };
    if (!user.twoFactor) return { error: `${user.name} needs two-factor on in Discord first. Have them turn it on and log in again.` };
    user.admin = true;
    audit(viewer, 'Made an admin', user.name);
    flushSave({ backup: true });
    return { said: `${user.name} is an admin now.` };
  },
  'remove-admin': (viewer, { id }) => {
    const user = find(id);
    if (!user) return GONE;
    user.admin = false;
    logOut(id);
    audit(viewer, 'Removed an admin', user.name);
    return { said: `${user.name} isn't an admin anymore.` };
  },
};

// the list on the Users page. a session's id stays here
export function userList() {
  // counted once, since going through every login again for each account froze the bot with thousands of them
  const sessions = sessionCounts();
  return Object.entries(state.users)
    .map(([id, user]) => ({ id, ...user, isOwner: id === ownerId(client), sessions: sessions[id] ?? 0 }))
    .sort((a, b) => b.lastAt - a.lastAt);
}
