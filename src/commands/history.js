import { KEEP_MS, readHistory, writeHistory } from './history-store.js';
import { dateFilter } from '../startgg/sets.js';
import { state } from '../store.js';
import * as startgg from '../startgg.js';

const HISTORY_PAGES = 15; // 40 sets a page
// 3000 sets, about a minute the first time for someone who's played that many
const LIFETIME_PAGES = 75;
// 1200 sets, years for most people. /scout verbose also has every event, so this keeps it near a minute
const SCOUT_PAGES = 30;
// also 40 a page, so 400 sets, 800 for /scout verbose, or 1600 for /characters verbose. the other games are usually further back
const CHARACTER_PAGES = 10;
const SCOUT_CHARACTER_PAGES = 20;
const LIFETIME_CHARACTER_PAGES = 40;
// /doubles, 30 sets a page. one page is the short report, melee reads back up to 10 to fill it, and
// verbose goes to 600 sets
const DOUBLES_PAGES = 1;
const MELEE_DOUBLES_PAGES = 10;
const FULL_DOUBLES_PAGES = 20;
const HISTORY_CACHE_MINUTES = 10;
// past this a report waits for start.gg instead of showing what's saved
const MAX_AGE = 30 * 60_000;
// pages of each kind of history kept, whoever was looked up longest ago goes first. a lifetime one is
// ~5MB for someone with 2500 sets, so this is about 25 players' usual history and 5 lifetimes
const HISTORY_CACHE_PAGES = 25 * HISTORY_PAGES + 5 * LIFETIME_PAGES;
const CHARACTER_CACHE_PAGES = 25 * CHARACTER_PAGES + 5 * LIFETIME_CHARACTER_PAGES;
// most people have far less doubles than singles, so this is room for about 10 full reports
const DOUBLES_CACHE_PAGES = 10 * FULL_DOUBLES_PAGES;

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
export function warmHistory() {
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

function historyCache(kind, getPage, keep) {
  const lookup = reportCache(kind, keep);
  return async (playerId, pages, since) => {
    const page = (id, number) => getPage(id, number, since);
    const { sets, ends } = await lookup([playerId, since].join(':'), async (previous, depth) => {
      if (!previous) return fetchPages(page, playerId, depth);
      let history = previous.value;
      if (Date.now() - previous.at >= (HISTORY_CACHE_MINUTES - 1) * 60_000) {
        history = await topUp(page, playerId, history);
      }
      return history.ends.length < Math.min(depth, history.totalPages) ? extend(page, playerId, history, depth) : history;
    }, pages);
    return sets.slice(0, ends[Math.min(pages, ends.length) - 1] ?? 0);
  };
}

// the first page says how many there are, then the rest get asked for all at once.
// the rate limit spaces them out, so nothing sits waiting on a slow page
async function fetchPages(getPage, playerId, pages) {
  const first = await getPage(playerId, 1);
  return extend(getPage, playerId, { sets: first.sets, ends: [first.sets.length], totalPages: first.totalPages }, pages);
}

// the pages after the ones it has. sets played since push everything down a little, so the first of these
// can repeat a few it has already, which get skipped
async function extend(getPage, playerId, history, pages) {
  const next = [];
  for (let page = history.ends.length + 1; page <= Math.min(pages, history.totalPages); page++) next.push(getPage(playerId, page));
  const sets = [...history.sets];
  const ids = new Set(sets.map((set) => set.id));
  const ends = [...history.ends];
  let { totalPages } = history;
  for (const page of await Promise.all(next)) {
    for (const set of page.sets) {
      if (ids.has(set.id)) continue;
      ids.add(set.id);
      sets.push(set);
    }
    ends.push(sets.length);
    totalPages = Math.max(totalPages, page.totalPages);
  }
  return { sets, ends, totalPages };
}

// their newest page on top of what's cached. none of it being cached means more than a page is new,
// so everything it had gets fetched again
async function topUp(getPage, playerId, history) {
  const first = await getPage(playerId, 1);
  const latest = new Map(first.sets.map((set) => [set.id, set]));
  const sets = history.sets.map((set) => {
    const updated = latest.get(set.id);
    latest.delete(set.id);
    return updated ?? set;
  });
  const added = [...latest.values()];
  if (added.length && added.length === first.sets.length) {
    return extend(getPage, playerId, { ...first, ends: [first.sets.length] }, history.ends.length);
  }
  return { sets: [...added, ...sets], ends: history.ends.map((end) => end + added.length), totalPages: first.totalPages };
}

const setHistories = historyCache('sets', (id, page, since) => startgg.getSetHistory(id, page, dateFilter(since)), HISTORY_CACHE_PAGES);
const characterHistories = historyCache('characters', (id, page, since) => startgg.getCharacterSets(id, page, 40, since), CHARACTER_CACHE_PAGES);
const setHistory = (playerId, since) => setHistories(playerId, HISTORY_PAGES, since);
const characterHistory = (playerId, since) => characterHistories(playerId, CHARACTER_PAGES, since);
const lifetimeHistory = (playerId, since) => setHistories(playerId, LIFETIME_PAGES, since);
const lifetimeCharacterHistory = (playerId) => characterHistories(playerId, LIFETIME_CHARACTER_PAGES);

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

// event histories are a few pages at most, so they're kept whole for as long as set histories go without a refresh
const EVENT_CACHE_PLAYERS = 50;
const eventLookups = reportCache('events', EVENT_CACHE_PLAYERS);
const eventHistory = (userId, since) => eventLookups([userId, since].join(':'), () => startgg.getEventHistory(userId, { since }));

// every meeting between two players, newest first. the short and full /h2h and /predict reports
// all read the same meetings, so one lookup covers the command and its Full report button
const H2H_CACHE_MINUTES = 10;
const H2H_CACHE_PAIRS = 200;
const meetingLookups = reportCache('meetings', H2H_CACHE_PAIRS);
function h2hHistory(playerId, opponentId, since) {
  // numbers in, so the strict id checks in getHeadToHead can't miss on a string. NaN fails fast at start.gg
  const [a, b] = [Number(playerId), Number(opponentId)];
  // either order is the same meetings
  const key = [a, b].sort((x, y) => x - y).concat(since).join(':');
  return meetingLookups(key, () => startgg.getHeadToHead(a, b, since));
}

// a player a report button names, by profile slug or #playerId. a crowd pressing the same Head to head button,
// each getting their own private answer, looks them up once, kept as long as the meetings
const BUTTON_PLAYERS = 200;
const buttonPlayers = keptPromises(H2H_CACHE_MINUTES, BUTTON_PLAYERS);
const buttonPlayer = (slug) => buttonPlayers(slug, () => (slug.startsWith('#') ? startgg.getPlayerById(slug.slice(1)) : startgg.getPlayer(slug)));

// the short /stats window. it moves when they play, so it's kept for less time than the meetings,
// and a different since or venue is a different lookup
const STATS_CACHE_MINUTES = 3;
const STATS_CACHE_ENTRIES = 200;
const statsLookups = reportCache('stats', STATS_CACHE_ENTRIES, STATS_CACHE_MINUTES);
function statsHistory(playerId, { videogameId, since, venue } = {}) {
  const key = [String(playerId), videogameId ?? '', since ?? '', venue ?? ''].join(':');
  return statsLookups(key, () => startgg.getStats(playerId, { videogameId, since, venue }));
}

const doublesHistories = historyCache('doubles', startgg.getDoublesHistory, DOUBLES_CACHE_PAGES);
const doublesHistory = (playerId, { verbose = false, melee = false } = {}) => {
  if (verbose) return doublesHistories(playerId, FULL_DOUBLES_PAGES);
  return doublesHistories(playerId, melee ? MELEE_DOUBLES_PAGES : DOUBLES_PAGES);
};

// doubles placements by event, kept per player as long as event histories. each event is looked up once,
// as a promise so two reports at once share it, and the full report only asks about events the short one didn't
const doublesEventHistories = new Map();
async function doublesEvents(player, eventIds) {
  let cached = doublesEventHistories.get(player.userId);
  if (!cached || Date.now() - cached.at > HISTORY_CACHE_MINUTES * 60 * 1000) cached = { at: Date.now(), events: new Map() };
  doublesEventHistories.delete(player.userId);
  doublesEventHistories.set(player.userId, cached);
  for (const id of [...doublesEventHistories.keys()].slice(0, -EVENT_CACHE_PLAYERS)) doublesEventHistories.delete(id);

  const missing = eventIds.filter((id) => !cached.events.has(id));
  if (missing.length) {
    const lookup = startgg.getDoublesEvents(player, missing);
    const each = new Map(missing.map((id) => [id, lookup.then((found) => found.get(id) ?? null)]));
    for (const [id, event] of each) cached.events.set(id, event);
    // a failed lookup isn't kept
    lookup.catch(() => {
      for (const [id, event] of each) {
        if (cached.events.get(id) === event) cached.events.delete(id);
      }
    });
  }
  const events = (await Promise.all(eventIds.map((id) => cached.events.get(id)))).filter(Boolean);
  return events.sort((a, b) => b.event.startAt - a.event.startAt);
}

export {
  SCOUT_PAGES, SCOUT_CHARACTER_PAGES, setHistories, characterHistories, setHistory, characterHistory, lifetimeHistory, lifetimeCharacterHistory, eventHistory,
  doublesHistory, doublesEvents, h2hHistory, statsHistory, buttonPlayer, keptPromises,
};
