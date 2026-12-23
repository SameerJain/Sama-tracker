import { readFileSync, readdirSync } from 'node:fs';
import { extname } from 'node:path';
import { masterAction } from './actions.js';
import { refusal } from './auth.js';
import { botAvatar } from './bot.js';
import { pageSnapshot } from './snapshot.js';

export { masterAction } from './actions.js';
export { setMasterClient } from './bot.js';
export { masterSnapshot } from './snapshot.js';

// the owner's web view at /master, on the health check's port. one password kept in the env goes along with every request
// for data. the page itself holds none, so it needs no password

const PAGE_FOLDER = new URL('./page/', import.meta.url);
const read = (name) => readFileSync(new URL(name, PAGE_FOLDER), 'utf8');
const PAGE = read('index.html');

// the page's own files by their address. a request only gets one by asking for exactly one of these, never by a path of
// its own
const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const FILES = new Map(readdirSync(PAGE_FOLDER, { recursive: true })
  .filter((name) => TYPES[extname(name)])
  .map((name) => name.replaceAll('\\', '/'))
  .map((name) => [`/master/${name}`, { type: TYPES[extname(name)], body: read(name) }]));

// the page only runs and looks like its own files, and talks only to this host. pictures come from start.gg, discord and
// uploads shown as data. only the samatracker shell (web/) may frame it
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  'img-src https: data:',
  "connect-src 'self'",
  "frame-ancestors 'self' https://samatracker.vercel.app",
].join('; ');

// a snapshot is the server's data, so nothing in between keeps a copy, and a deploy shows on the page's next load
function send(res, status, type, body, headers = {}) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...headers });
  res.end(body);
  return true;
}

const sendJson = (res, status, data, headers) => send(res, status, 'application/json', JSON.stringify(data), headers);

function sendPage(res) {
  // asked for each time, so a new picture on discord shows here on the next load
  const avatar = botAvatar();
  const body = PAGE.replace('<!-- bot-avatar -->', () => (avatar ? `<img src="${avatar}" alt="" width="96" height="96">` : ''));
  return send(res, 200, 'text/html; charset=utf-8', body, { 'content-security-policy': POLICY, 'referrer-policy': 'no-referrer' });
}

const BODY_LIMIT = 100_000;
async function readJson(req) {
  // reads a body that's too big to its end, and decodes it whole so a split UTF-8 character survives
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes <= BODY_LIMIT) chunks.push(chunk);
  }
  if (bytes > BODY_LIMIT) throw new Error('body too big');
  try {
    return JSON.parse(Buffer.concat(chunks).toString() || '{}');
  } catch {
    throw new Error('bad json');
  }
}

const SNAPSHOT = '/api/master/snapshot';
const ACTION = '/api/master/action';

// http handler shared with health.js. true when this answered, false for other paths
export async function handleMaster(req, res) {
  // not new URL(), which throws on a path like //[
  const [path, query] = req.url.split('?');
  if (req.method === 'GET' && path === '/master') return sendPage(res);
  if (req.method === 'GET' && FILES.has(path)) return send(res, 200, FILES.get(path).type, FILES.get(path).body);
  if (path !== SNAPSHOT && path !== ACTION) return false;
  const refused = refusal(req);
  if (refused) return sendJson(res, refused.status, { error: refused.error }, refused.headers);
  try {
    if (req.method === 'GET' && path === SNAPSHOT) {
      return sendJson(res, 200, await pageSnapshot(new URLSearchParams(query).get('guildId') || undefined));
    }
    if (req.method === 'POST' && path === ACTION) {
      const { guildId, action, params } = await readJson(req);
      const result = await masterAction(guildId, action, params);
      return sendJson(res, result.error ? 400 : 200, result);
    }
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }
  return false;
}
