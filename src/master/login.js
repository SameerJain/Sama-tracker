import { createHash, timingSafeEqual } from 'node:crypto';
import { masterKey } from '../message-settings.js';
import { state } from '../store.js';
import { audit } from './audit.js';
import { client, connectedServer } from './bot.js';
import { FORGET_LOGIN, finishLogin, loginReady, startLogin } from './discord-login.js';
import { callerOf, limiter, siteUrl, tooMany } from './guard.js';
import { FORGET_SESSION, endSessions, sessionFrom, startSession } from './sessions.js';
import { ownerId } from './usage.js';
import { rememberUser } from './users.js';

// logging in and out. each answers { status, headers, body } or { status, headers, error }, and index.js sends it

const redirect = (location, cookies = []) => ({ status: 303, headers: { location, 'set-cookie': cookies } });
// the login page has a line for each of these
const failed = (problem) => redirect(`/login?problem=${problem}`, [FORGET_LOGIN]);

// a browser's own description of itself, cut down to what helps someone tell their computers apart
const BROWSERS = [['Edg/', 'Edge'], ['OPR/', 'Opera'], ['Firefox/', 'Firefox'], ['Chrome/', 'Chrome'], ['Safari/', 'Safari']];
const SYSTEMS = [['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android'], ['Windows', 'Windows'], ['Mac OS', 'Mac'], ['CrOS', 'Chromebook'], ['Linux', 'Linux']];
export function browserName({ headers }) {
  const agent = headers['user-agent'] ?? '';
  const named = (list, otherwise) => list.find(([part]) => agent.includes(part))?.[1] ?? otherwise;
  return `${named(BROWSERS, 'A browser')} on ${named(SYSTEMS, 'an unknown device')}`;
}

// each start and each way back is one, so this is 15 logins in 10 minutes from one place
const attempts = limiter(30, 10);
function tried(req) {
  const caller = callerOf(req);
  const wait = attempts.over(caller);
  if (wait) return failed('slow');
  attempts.note(caller);
}

// add is a server to put the bot in as well, or an empty one for picking it on discord
export function loginStart(req, query, { add = null } = {}) {
  // discord sends everyone back to SITE_URL, so a login started at railway's own address can't finish
  const railway = process.env.RAILWAY_PUBLIC_DOMAIN;
  if (railway && req.headers.host === railway && siteUrl() !== `https://${railway}`) return redirect(`${siteUrl()}${req.url}`);
  const slow = tried(req);
  if (slow) return slow;
  if (!loginReady()) return failed('off');
  const clientId = client?.application?.id;
  if (!clientId) return failed('starting');
  const old = sessionFrom(req)?.id;
  const { location, cookie } = startLogin(clientId, { next: query.get('next'), again: query.has('again'), add, old });
  return redirect(location, [cookie]);
}

export async function loginCallback(req, query) {
  const slow = tried(req);
  if (slow) return slow;
  if (!loginReady()) return failed('off');
  const clientId = client?.application?.id;
  if (!clientId) return failed('starting');
  const { problem, user, guilds, next, old } = await finishLogin(req, clientId, query);
  if (problem) return failed(problem);
  const known = rememberUser(user);
  if (known.problem) return failed(known.problem);
  if (Object.hasOwn(state.webSessions, old)) endSessions([old]);
  // the ones a page could list, since someone can be in 200 servers
  const listed = guilds.filter(({ id, manages }) => manages || connectedServer(id));
  const cookie = startSession({ user: user.id, browser: browserName(req), guilds: listed });
  if (known.user.admin || user.id === ownerId(client)) audit(user, 'Logged in');
  return redirect(next, [FORGET_LOGIN, cookie]);
}

// under this a key could be guessed, and it opens everything
const SHORTEST_KEY = 16;
const guesses = limiter(5, 15);
const digest = (text) => createHash('sha256').update(String(text)).digest();

// the owner's way in when discord can't log anyone in. the key comes once and gets swapped for a short login, so the
// browser never keeps it
export function recoveryLogin(req, { key }) {
  const caller = callerOf(req);
  const wait = guesses.over(caller);
  if (wait) return tooMany(wait, 'Too many wrong keys.');
  const right = masterKey();
  if (right.length < SHORTEST_KEY) {
    return { status: 503, error: `The recovery key isn't set up. It's MASTER_KEY in the bot's settings on Railway, ${SHORTEST_KEY} characters or more.` };
  }
  if (!timingSafeEqual(digest(key), digest(right))) {
    guesses.note(caller);
    // only here, since a list of them would push everything else out of the bot's own log
    console.error('someone tried a wrong recovery key on the website');
    return { status: 403, error: "That isn't the recovery key." };
  }
  guesses.forget(caller);
  const cookie = startSession({ user: 'recovery', browser: browserName(req), recovery: true });
  audit({ id: null, name: 'Recovery key' }, 'Logged in with the recovery key');
  return { status: 200, headers: { 'set-cookie': [cookie] }, body: { ok: true } };
}

export function logOut(req) {
  const session = sessionFrom(req);
  if (session) endSessions([session.id]);
  return { status: 200, headers: { 'set-cookie': [FORGET_SESSION] }, body: { ok: true } };
}
