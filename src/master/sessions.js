import { createHash, createHmac, randomBytes } from 'node:crypto';
import { flushSave, save, state } from '../store.js';
import { masterKey } from '../message-settings.js';
import { DAY, HOUR, secondsNow } from '../time.js';

// who's logged in to the website. the browser holds a random token in a cookie that no script can read, and state.json only
// has its hash, so a copy of the file can't log anyone in. each is { user, at, seenAt, browser, recovery, guilds }, guilds
// being the servers discord listed when they logged in

// __Host- makes a browser refuse the cookie unless it came from this exact site over https
const COOKIE = '__Host-session';

// how long one lasts unused, and at most. the recovery key gets into everything, so it only opens a short one
const IDLE = 7 * DAY;
const LONGEST = 30 * DAY;
const RECOVERY = HOUR;
// logging in on a 6th browser logs out the one used longest ago
const PER_PERSON = 5;

const idOf = (token) => createHash('sha256').update(token).digest('base64url');
// a recovery session's id needs the key as well, so changing the key ends every one of them
const recoveryIdOf = (token) => createHmac('sha256', masterKey()).update(token).digest('base64url');

// strict, so a link or a form on another website never brings it along
const setCookie = (value, seconds) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict`;
export const FORGET_SESSION = setCookie('', 0);

export function cookieFrom(req, name) {
  const pairs = (req.headers.cookie ?? '').split('; ').map((pair) => pair.split('='));
  return pairs.find(([each]) => each === name)?.[1] ?? '';
}

const isOver = ({ at, seenAt, recovery }, now) => (
  recovery ? at + RECOVERY <= now : seenAt + IDLE <= now || at + LONGEST <= now);

// someone's open sessions, the last used first
export const sessionsOf = (user, now = secondsNow()) => Object.entries(state.webSessions)
  .filter(([, session]) => session.user === user && !isOver(session, now))
  .map(([id, session]) => ({ id, ...session }))
  .sort((a, b) => b.seenAt - a.seenAt);

// how many logins each account has going
export function sessionCounts(now = secondsNow()) {
  const counts = {};
  for (const session of Object.values(state.webSessions)) if (!isOver(session, now)) counts[session.user] = (counts[session.user] ?? 0) + 1;
  return counts;
}

// written to the backup too, or a crash could bring one back
export function endSessions(ids) {
  for (const id of ids) delete state.webSessions[id];
  flushSave({ backup: true });
}

export const forgetOldSessions = (now) => endSessions(Object.keys(state.webSessions).filter((id) => isOver(state.webSessions[id], now)));

// logs a browser in and returns its cookie. always a new token, never one the browser came with
export function startSession({ user, browser, recovery = false, guilds = [] }) {
  const now = secondsNow();
  const token = randomBytes(32).toString('base64url');
  const id = recovery ? recoveryIdOf(token) : idOf(token);
  state.webSessions[id] = { user, at: now, seenAt: now, browser, recovery, guilds };
  const others = sessionsOf(user, now).map((session) => session.id).filter((each) => each !== id);
  // logging out writes the file on the spot and the backup too, so only when there's one to log out
  const over = others.slice(PER_PERSON - 1);
  if (over.length) endSessions(over);
  else save();
  return setCookie(token, recovery ? RECOVERY : LONGEST);
}

// the session a request came with, or null
export function sessionFrom(req) {
  const token = cookieFrom(req, COOKIE);
  if (!token) return null;
  const id = [idOf(token), masterKey() && recoveryIdOf(token)].find((each) => Object.hasOwn(state.webSessions, each));
  const session = id && state.webSessions[id];
  const now = secondsNow();
  if (!session || isOver(session, now)) return null;
  // a save rewrites the whole file, so when it was last used is only kept to the hour
  if (session.seenAt + HOUR <= now) {
    session.seenAt = now;
    save();
  }
  return { id, ...session };
}
