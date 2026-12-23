import crypto from 'node:crypto';
import { masterKey } from '../message-settings.js';

// wrong passwords per caller, so the public port can't be used to guess MASTER_KEY. 10 misses in 15 minutes lock that
// address out until the oldest one ages out, the right password included, so guessing stays slow either way
const MISS_LIMIT = 10;
const MISS_WINDOW_MS = 15 * 60 * 1000;
// past this many addresses the oldest go, so made-up addresses off railway can't grow memory
const MISS_ADDRESSES = 5000;
const misses = new Map();

const recentMisses = (caller) => (misses.get(caller) ?? []).filter((at) => at > Date.now() - MISS_WINDOW_MS);

function noteMiss(caller) {
  misses.set(caller, [...recentMisses(caller), Date.now()]);
  if (misses.size > MISS_ADDRESSES) misses.delete(misses.keys().next().value);
}

function hasKey(req, key) {
  // same length first so the compare itself leaks nothing about the key
  const got = Buffer.from(req.headers.authorization ?? '');
  const want = Buffer.from(`Bearer ${key}`);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// a short MASTER_KEY is the weak spot, so the logs say so once
let warnedShortKey = false;
function warnShortKey(key) {
  if (warnedShortKey || key.length >= 16) return;
  warnedShortKey = true;
  console.error('MASTER_KEY is under 16 characters. A longer random one keeps the web view safe from guessing');
}

// why a request can't come in, as its status and what to say, or nothing for the owner
export function refusal(req) {
  // railway's edge sets x-real-ip to the caller's address and replaces any copy they send
  const caller = req.headers['x-real-ip'] ?? req.socket.remoteAddress;
  const recent = recentMisses(caller);
  if (recent.length >= MISS_LIMIT) {
    const wait = recent[0] + MISS_WINDOW_MS - Date.now();
    const minutes = Math.ceil(wait / 60_000);
    return {
      status: 429,
      headers: { 'retry-after': String(Math.ceil(wait / 1000)) },
      error: `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    };
  }
  const key = masterKey();
  if (!key) return { status: 503, error: 'This page stays locked until MASTER_KEY is set on Railway.' };
  if (!hasKey(req, key)) {
    // only a tried password counts. any website the owner visits can send requests here from their address, never with one
    if (req.headers.authorization) noteMiss(caller);
    return { status: 403, error: 'forbidden' };
  }
  misses.delete(caller);
  warnShortKey(key);
}
