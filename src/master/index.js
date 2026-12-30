import { gzipSync } from 'node:zlib';
import { DiscordAPIError, HTTPError } from 'discord.js';
import { failureMessage } from '../commands/replies.js';
import { ApiError } from '../errors.js';
import { CantAsk, viewerOf } from './access.js';
import { accountAction, accountSnapshot } from './account.js';
import { botAction, serverAction } from './actions.js';
import { callerOf, limiter, notFromHere, tooMany } from './guard.js';
import { logOut, loginCallback, loginStart, recoveryLogin } from './login.js';
import { missingPage, pageFor } from './pages.js';
import { adminSnapshot, mySnapshot, serverSnapshot } from './snapshot.js';

export { setMasterClient } from './bot.js';

// the bot's website, on the health check's port. anyone can open its pages. everything about a server or an account needs
// a login, and access.js decides what that person can see and do every time they ask

// a snapshot is a server's data, so nothing in between keeps a copy, and a deploy shows on the next load. pages and
// snapshots past a kilobyte go gzipped when the browser asked for it, since the host may not compress for us
function send(res, { status, type = 'text/plain; charset=utf-8', headers = {}, text = '' }, req) {
  const gzipped = /\bgzip\b/.test(req?.headers?.['accept-encoding'] ?? '') && Buffer.byteLength(text) >= 1024;
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...headers, ...(gzipped ? { 'content-encoding': 'gzip' } : {}) });
  res.end(gzipped ? gzipSync(text) : text);
  return true;
}

const sendJson = (res, { status = 200, headers, body }, req) => send(res, { status, type: 'application/json', headers, text: JSON.stringify(body) }, req);

const BODY_LIMIT = 100_000;
async function readJson(req) {
  // reads a body that's too big to its end, and decodes it whole so a split UTF-8 character survives
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes <= BODY_LIMIT) chunks.push(chunk);
  }
  if (bytes > BODY_LIMIT) return null;
  try {
    const read = JSON.parse(Buffer.concat(chunks).toString());
    return read && typeof read === 'object' ? read : null;
  } catch {
    return null;
  }
}

// what a logged in person can ask for and do, by method and address. each gets who they are and the query or body
const API = {
  'GET /api/me': (viewer) => mySnapshot(viewer),
  'GET /api/server': (viewer, query) => serverSnapshot(viewer, query.get('id')),
  'GET /api/account': (viewer) => accountSnapshot(viewer),
  'GET /api/admin': (viewer) => adminSnapshot(viewer),
  'POST /api/server': (viewer, { server, action, params }) => serverAction(viewer, server, action, params ?? {}),
  'POST /api/account': (viewer, { action, params }) => accountAction(viewer, action, params ?? {}),
  'POST /api/admin': (viewer, { action, params }) => botAction(viewer, action, params ?? {}),
};

// a name or an id sent as a list reads as text in some checks and not in others, so it could get past one of them. only a
// command's boxes come as an object
const isPlain = ({ action, params }) => typeof action === 'string'
  && Object.entries(params ?? {}).every(([key, value]) => key === 'values' || value === null || typeof value !== 'object');

// a page asks for a handful of things and a busy evening's changes are a few a minute, so nobody real gets near these. an
// address is higher, since a venue full of people can share one
const perAddress = limiter(600, 5);
const perPerson = limiter(300, 5);
// for tests, which are one person opening hundreds of pages
export const forgetRequests = (id) => perPerson.forget(id);

function tooFast(limit, key) {
  const wait = limit.over(key);
  if (wait) return tooMany(wait, 'That was a lot at once.');
  limit.note(key);
}

const CANT_READ = { status: 400, error: "The page sent something the bot can't read. Refresh it." };
const LOGGED_OUT = { status: 401, error: 'Log in to see this.' };
const BROKE = { status: 500, error: 'Something went wrong on the bot\'s side. Try again, and tell whoever runs it if it keeps happening.' };
const answerOf = ({ status, headers, error, body, ...rest }) => (
  error ? { status: status ?? 400, headers, body: { error, ...rest } } : { status, headers, body: body ?? rest });

async function answerApi(req, route, query) {
  const slow = tooFast(perAddress, callerOf(req));
  if (slow) return slow;
  const isChange = req.method === 'POST';
  const refused = isChange && notFromHere(req);
  if (refused) return refused;
  const sent = isChange ? await readJson(req) : query;
  if (!sent) return CANT_READ;
  if (route === 'POST /api/recovery') return recoveryLogin(req, sent);
  if (route === 'POST /api/logout') return logOut(req);
  const viewer = viewerOf(req);
  if (!viewer) return LOGGED_OUT;
  if (isChange && !isPlain(sent)) return CANT_READ;
  return tooFast(perPerson, viewer.id ?? viewer.sessionId) ?? API[route](viewer, sent);
}

const OPEN = ['POST /api/recovery', 'POST /api/logout'];
const LOGINS = {
  '/login/start': (req, query) => loginStart(req, query),
  '/login/add': (req, query) => loginStart(req, query, { add: query.get('server') ?? '' }),
  '/login/callback': loginCallback,
  // where the owner's page used to be
  '/master': () => ({ status: 303, headers: { location: '/servers' } }),
};

// http handler shared with health.js. true when this answered, false for other paths
export async function handleMaster(req, res) {
  // not new URL(), which throws on a path like //[
  const [path, search = ''] = req.url.split('?');
  const query = new URLSearchParams(search);
  const route = `${req.method} ${path}`;
  if (Object.hasOwn(API, route) || OPEN.includes(route)) {
    const answer = await answerApi(req, route, query).catch((err) => {
      if (err instanceof CantAsk) return { status: err.status, error: err.message };
      // what went wrong stays in the log
      console.error(`the website failed at ${route}:`, err);
      if (err instanceof ApiError) return { status: 502, error: `Couldn't get that from ${err.source} right now. Try again in a few minutes.` };
      // like a permission the bot is missing, which they can fix, or discord being down
      return err instanceof DiscordAPIError || err instanceof HTTPError ? { status: 502, error: failureMessage(err) } : BROKE;
    });
    return sendJson(res, answerOf(answer), req);
  }
  if (req.method !== 'GET' || path.startsWith('/api/')) return false;
  if (Object.hasOwn(LOGINS, path)) return send(res, await LOGINS[path](req, query), req);
  const loggedIn = Boolean(viewerOf(req));
  return send(res, pageFor(path, query, loggedIn) ?? missingPage(loggedIn), req);
}
