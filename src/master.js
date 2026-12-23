import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { masterScript } from './master/client.js';
import { botAvatar, masterAction, masterSnapshot, masterSnapshotWithDeployments } from './master/dashboard.js';
import { masterKey } from './message-settings.js';

export { masterAction, masterKey, masterSnapshot, masterSnapshotWithDeployments };
export { masterServers, setMasterClient } from './master/dashboard.js';

// closed master web view. same pattern as sam.ai's admin page: one password kept in the env,
// sent as Authorization: Bearer, checked on every API call. the page itself holds no data.

// wrong passwords per caller, so the public port can't be used to guess MASTER_KEY. railway's edge sets x-real-ip
// to the caller's address and replaces any copy they send. 10 misses in 15 minutes locks that address out until
// the oldest one ages out, the right password included, so guessing stays slow either way
const MISS_LIMIT = 10;
const MISS_WINDOW_MS = 15 * 60 * 1000;
// past this many addresses the oldest go, so made-up addresses off railway can't grow memory
const MISS_ADDRESSES = 5000;
const misses = new Map();
const callerOf = (req) => String(req.headers?.['x-real-ip'] ?? req.socket?.remoteAddress ?? 'unknown');

// ms until this caller can try again, or 0
export function lockedFor(caller, now = Date.now()) {
  const recent = (misses.get(caller) ?? []).filter((at) => at > now - MISS_WINDOW_MS);
  if (recent.length) misses.set(caller, recent);
  else misses.delete(caller);
  return recent.length >= MISS_LIMIT ? recent[0] + MISS_WINDOW_MS - now : 0;
}

function noteMiss(caller, now = Date.now()) {
  misses.set(caller, [...(misses.get(caller) ?? []), now]);
  while (misses.size > MISS_ADDRESSES) misses.delete(misses.keys().next().value);
}

export const forgetMisses = () => misses.clear();

export function masterAuthorized(req, env = process.env) {
  const key = masterKey(env);
  if (!key) return false;
  // same length first so the compare itself leaks nothing about the key
  const got = Buffer.from(String(req.headers?.authorization ?? ''));
  const want = Buffer.from(`Bearer ${key}`);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// the page's one script. its hash goes in the content security policy, so no other script can run on the page,
// even one slipped into its html
const PAGE_SCRIPT = `(${masterScript})(document, window);`.replaceAll('\r\n', '\n');
const SCRIPT_HASH = crypto.createHash('sha256').update(PAGE_SCRIPT).digest('base64');

export const MASTER_PAGE = readFileSync(new URL('./master/index.html', import.meta.url), 'utf8')
  .replace('<!-- master-script -->', () => PAGE_SCRIPT);

// a short MASTER_KEY is the weak spot, so the logs say so once
let warnedShortKey = false;
function warnShortKey() {
  if (warnedShortKey || masterKey().length >= 16) return;
  warnedShortKey = true;
  console.error('MASTER_KEY is under 16 characters. A longer random one keeps the web view safe from guessing');
}

// http handler shared with health.js. true when this answered, false for other paths
export async function handleMaster(req, res) {
  const path = (req.url ?? '').split('?')[0];
  // the page runs its own inline script and talks only to this host. pictures come from start.gg, discord and
  // uploads shown as data. only the samatracker shell (web/) may frame it
  const pageHeaders = {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': `default-src 'none'; script-src 'sha256-${SCRIPT_HASH}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; img-src https: data:; connect-src 'self'; frame-ancestors 'self' https://samatracker.vercel.app`,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
  };
  // the snapshot is the server's data, so nothing in between keeps a copy
  const apiHeaders = { 'content-type': 'application/json', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' };
  if (req.method === 'GET' && path === '/master') {
    res.writeHead(200, pageHeaders);
    // asked for each time, so a new picture on discord shows here on the next load
    const avatar = botAvatar();
    res.end(MASTER_PAGE.replace('<!-- bot-avatar -->', () => (avatar ? `<img src="${avatar}" alt="" width="96" height="96">` : '')));
    return true;
  }
  if (path === '/api/master/snapshot' || path === '/api/master/action') {
    const caller = callerOf(req);
    const wait = lockedFor(caller);
    if (wait) {
      const minutes = Math.ceil(wait / 60000);
      res.writeHead(429, { ...apiHeaders, 'retry-after': String(Math.ceil(wait / 1000)) });
      res.end(JSON.stringify({ error: `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` }));
      return true;
    }
    if (!masterAuthorized(req)) {
      const missing = !masterKey();
      // only a tried password counts. any website the owner visits can send requests here from their address, never with one
      if (!missing && req.headers?.authorization) noteMiss(caller);
      res.writeHead(missing ? 503 : 403, apiHeaders);
      res.end(JSON.stringify({ error: missing ? 'This page stays locked until MASTER_KEY is set on Railway.' : 'forbidden' }));
      return true;
    }
    misses.delete(caller);
    warnShortKey();
    try {
      if (req.method === 'GET' && path === '/api/master/snapshot') {
        // params on the query half, not new URL(): //[ throws, and split('guildId=') also matches ?xguildId=
        const guildId = new URLSearchParams((req.url ?? '').split('?')[1] ?? '').get('guildId') || undefined;
        res.writeHead(200, apiHeaders);
        res.end(JSON.stringify(await masterSnapshotWithDeployments(guildId)));
        return true;
      }
      if (req.method === 'POST' && path === '/api/master/action') {
        const body = await readJson(req);
        const result = await masterAction(body.guildId, body.action, body.params ?? {});
        const code = result?.error ? 400 : 200;
        res.writeHead(code, apiHeaders);
        res.end(JSON.stringify(result));
        return true;
      }
    } catch (err) {
      res.writeHead(400, apiHeaders);
      res.end(JSON.stringify({ error: err.message }));
      return true;
    }
  }
  return false;
}

async function readJson(req, limit = 100_000) {
  // Drain oversized requests. Decode once so a split UTF-8 character survives.
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes <= limit) chunks.push(chunk);
  }
  if (bytes > limit) throw new Error('body too big');
  try {
    return JSON.parse(Buffer.concat(chunks).toString() || '{}');
  } catch {
    throw new Error('bad json');
  }
}
