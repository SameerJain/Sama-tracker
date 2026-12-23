import { state } from '../store.js';
import * as startgg from '../startgg/index.js';
import { KEEP_MS, readHistory, writeHistory } from './history-store.js';

// what keeps start.gg answers around between reports. history.js says which ones

const HISTORY_CACHE_MINUTES = 10;
// past this a report waits for start.gg instead of showing what's saved
const MAX_AGE = 30 * 60_000;

const caches = [];

// a lookup's latest answer, saved so it outlives a restart. a recent one goes out right away and gets refreshed
// behind it. only start.gg's own data, so each report still applies its server's settings and language. a failed
// lookup isn't kept, and past keep pages whoever was looked up longest ago goes first
function reportCache(kind, keep, minutes = HISTORY_CACHE_MINUTES) {
  const entries = new Map();
  caches.push(entries);
  return async (id, load, pages = 1) => {
    const key = kind + ':' + id;
    const now = Date.now();
    const entry = entries.get(key) ?? { snapshot: readHistory(key), hits: 0, pages: 0 };
    entry.hits = now - entry.last < MAX_AGE ? entry.hits + 1 : 1;
    entry.last = now;
    entry.pages = Math.max(entry.pages, pages, entry.snapshot?.pages ?? 0);
    entries.delete(key);
    entries.set(key, entry);
    let total = [...entries.values()].reduce((sum, each) => sum + each.pages, 0);
    for (const [old, each] of entries) {
      if (total <= keep) break;
      entries.delete(old);
      total -= each.pages;
    }

    function refresh(depth) {
      const previous = entry.snapshot;
      const full = !previous || Date.now() - previous.fullAt >= KEEP_MS;
      entry.pending = load(full ? null : previous, depth).then((value) => {
        const at = Date.now();
        entry.snapshot = { value, at, pages: depth, fullAt: full ? at : previous.fullAt };
        if (entries.get(key) === entry) writeHistory(key, entry.snapshot);
      }).finally(() => { entry.pending = null; });
      return entry.pending;
    }

    entry.ttl = minutes * 60_000;
    entry.warm = () => startgg.inBackground(() => refresh(entry.snapshot.pages)).catch(() => {});
    // a short report can use its copy even while a longer one is loading more pages
    const usable = () => entry.snapshot?.pages >= pages && Date.now() - entry.snapshot.at < MAX_AGE;
    // before starting one, so a lookup others wait on never waits on their command
    if (!usable()) await startgg.myTurn();
    while (!usable()) {
      try {
        await (entry.pending ?? refresh(pages));
      } catch (err) {
        // if start.gg errors it answers with what it had
        if (!(entry.snapshot?.pages >= pages) || Date.now() - entry.snapshot.fullAt >= KEEP_MS) throw err;
        break;
      }
    }
    const { value, at } = entry.snapshot;
    if (Date.now() - at >= entry.ttl) {
      startgg.answeredFrom(at);
      if (!entry.pending && usable()) entry.warm();
    }
    return value;
  };
}

// refreshes one popular lookup just before it goes stale. this never counts as another hit
function warmHistory() {
  if (state.emergency?.killed || startgg.queueLength() || startgg.startggDownSince()) return;
  const now = Date.now();
  let best;
  for (const cache of caches) {
    for (const entry of cache.values()) {
      if (entry.hits < 2 || entry.pending || !entry.snapshot || now - entry.last >= MAX_AGE) continue;
      if (now - entry.snapshot.at < entry.ttl - 60_000) continue;
      if (!best || entry.hits > best.hits) best = entry;
    }
  }
  return best?.warm();
}

// a lookup's promise kept under its key for a while, so repeat and concurrent lookups share one fetch.
// a failed one isn't kept, and past size whoever was looked up longest ago goes first
function keptPromises(minutes, size) {
  const kept = new Map();
  return (key, fetch) => {
    const hit = kept.get(key);
    // map order is least recently looked up first
    kept.delete(key);
    if (hit && Date.now() - hit.at < minutes * 60 * 1000) {
      kept.set(key, hit);
      return hit.promise;
    }
    const entry = { at: Date.now(), promise: fetch() };
    kept.set(key, entry);
    entry.promise.catch(() => {
      if (kept.get(key) === entry) kept.delete(key);
    });
    for (const old of [...kept.keys()].slice(0, -size)) kept.delete(old);
    return entry.promise;
  };
}

export { HISTORY_CACHE_MINUTES, keptPromises, reportCache, warmHistory };
