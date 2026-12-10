// public bracket archive for Buffalo and the four western NY counties around the 716.
// every bracket is checkpointed; reruns resume instead of paying for it twice.
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allPages, fitPage, pagesOf, setRequestGap } from '../src/startgg/queue.js';
import { getCharGames, getEvents } from './shared/scrape.mjs';
import { namedGame } from '../src/startgg/sets.js';
import { readJSON, writeJSON, takeLock } from './shared/files.mjs';
import { asScript } from './shared/script.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const COUNTIES = readJSON(new URL('./buffalo-counties.json', import.meta.url));
const DAY = 86400_000;
const fields = 'id name slug city addrState venueName venueAddress numAttendees startAt endAt isOnline lat lng owner { id }';

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [c, d] = ring[j];
    if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) inside = !inside;
  }
  return inside;
}

export function inRegion(tournament) {
  if (tournament.isOnline || tournament.lat == null || tournament.lng == null) return null;
  for (const county of COUNTIES.features) {
    const polygons = county.geometry.type === 'Polygon' ? [county.geometry.coordinates] : county.geometry.coordinates;
    if (polygons.some(([outer, ...holes]) => inRing(tournament.lng, tournament.lat, outer)
      && !holes.some((hole) => inRing(tournament.lng, tournament.lat, hole)))) return county.properties.NAME;
  }
  return null;
}

async function paged(text, variables, pick, size = 40) {
  return (await allPages((page) => fitPage(pagesOf(text, variables, pick), page, size))).flatMap((p) => p.nodes);
}

async function discoverLive() {
  const text = `query ($page: Int!, $perPage: Int!) {
    tournaments(query: { page: $page, perPage: $perPage, sortBy: "startAt",
      filter: { past: true, addrState: "NY",
        location: { distanceFrom: "42.8864,-78.8784", distance: "100mi" } } }) {
      pageInfo { totalPages } nodes { ${fields} }
    } }`;
  const nearby = (await paged(text, {}, (d) => d.tournaments)).filter(inRegion);
  const owners = new Map();
  for (const t of nearby) if (t.owner?.id) owners.set(t.owner.id, (owners.get(t.owner.id) ?? 0) + 1);
  const online = [];
  for (const [id, count] of owners) {
    if (count < 3) continue;
    const owned = await paged(`query ($id: ID!, $page: Int!, $perPage: Int!) { user(id: $id) {
      tournaments(query: { page: $page, perPage: $perPage,
        filter: { past: true, tournamentView: "admin" } }) {
        pageInfo { totalPages } nodes { ${fields} }
      } } }`, { id }, (d) => d.user?.tournaments);
    online.push(...owned.filter((t) => t.isOnline && String(t.owner?.id) === String(id))
      .map((t) => ({ ...t, foundBy: 'local organizer online' })));
  }
  return [...nearby, ...online];
}

async function bracketLive(id) {
  const entries = await paged(`query ($id: ID!, $page: Int!, $perPage: Int!) { event(id: $id) {
    entrants(query: { page: $page, perPage: $perPage }) {
      pageInfo { totalPages } nodes { name participants { player { id gamerTag } user { slug } } }
    } } }`, { id }, (d) => d.event?.entrants, 40);
  const places = await paged(`query ($id: ID!, $page: Int!, $perPage: Int!) { event(id: $id) {
    standings(query: { page: $page, perPage: $perPage }) {
      pageInfo { totalPages } nodes { placement entrant { name participants { player { id gamerTag } user { slug } } } }
    } } }`, { id }, (d) => d.event?.standings, 40);
  const people = (row) => (row?.participants ?? []).map((p) => ({
    id: p.player?.id, tag: p.player?.gamerTag, slug: p.user?.slug ?? null,
  })).filter((p) => p.id != null);
  const chars = await getCharGames(id);
  return {
    entrants: entries.map((e) => ({ name: e.name, players: people(e) })),
    standings: places.map((s) => ({ placement: s.placement, name: s.entrant?.name, players: people(s.entrant) })),
    sets: chars.sets, games: chars.games,
  };
}
const LIVE = { discover: discoverLive, events: getEvents, bracket: bracketLive };

// use saved public series results now; replace partial top-8s with whole standings on the backfill.
export function seedSeries(root) {
  const archive = path.join(root, 'src/buffalo/events');
  mkdirSync(archive, { recursive: true });
  const registry = readJSON(path.join(root, 'series/series.json'), {});
  for (const cfg of Object.values(registry)) {
    const base = path.join(root, cfg.researchDir);
    const profiles = readJSON(path.join(base, 'player-slugs.json'), {});
    const folders = ['', 'pre-rebrand', 'melee', 'one-offs'];
    for (const folder of folders) {
      const dir = path.join(base, folder);
      const catalog = readJSON(path.join(dir, 'tournaments.json'), []);
      const byId = new Map(catalog.map((t) => [String(t.id), t]));
      const events = new Map();
      const gameOf = (row) => ({
        id: /melee/i.test(row.game ?? row.eventName ?? folder) ? 1 : /ultimate/i.test(row.game ?? row.eventName ?? '') ? 1386 : null,
        displayName: row.game,
      });
      const add = (row) => {
        if (row.eventId == null) return null;
        const id = String(row.eventId);
        if (!events.has(id)) {
          const old = byId.get(String(row.tournamentId));
          events.set(id, {
            tournament: { id: row.tournamentId, name: row.tournamentName ?? old?.name, slug: row.slug ?? old?.slug, startAt: row.startAt ?? old?.startAt, city: old?.city, venueName: old?.venueName, isOnline: old?.isOnline ?? false },
            event: { id: row.eventId, name: row.eventName, slug: row.eventSlug, numEntrants: row.numEntrants,
              videogame: gameOf(row) },
            entrants: [], standings: [], sets: [], games: [], complete: false, source: cfg.researchDir,
          });
        }
        const record = events.get(id);
        if (row.tournamentName) record.tournament.name = row.tournamentName;
        if (row.startAt) record.tournament.startAt = row.startAt;
        if (row.eventName) record.event.name = row.eventName;
        if (row.numEntrants) record.event.numEntrants = row.numEntrants;
        if (row.game) record.event.videogame = gameOf(row);
        return record;
      };
      for (const file of ['standings.json', 'offweek-standings.json']) for (const row of readJSON(path.join(dir, file), [])) {
        const record = add(row);
        if (record) record.standings = row.standings ?? [];
      }
      for (const file of ['attendance-ultimate.json', 'attendance-melee.json', 'attendance-side.json']) {
        for (const row of readJSON(path.join(dir, file), [])) {
          const record = add(row);
          if (!record) continue;
          record.entrants = row.entrants ?? [];
          if (file === 'attendance-ultimate.json') record.event.videogame.id = 1386;
          if (file === 'attendance-melee.json') record.event.videogame.id = 1;
        }
      }
      for (const file of ['chars-by-event.jsonl', 'offweek-chars-by-event.jsonl']) {
        const full = path.join(dir, file);
        if (!existsSync(full)) continue;
        for (const line of readFileSync(full, 'utf8').split('\n').filter((s) => s.trim())) {
          const row = JSON.parse(line);
          const record = add(row);
          if (record) {
            record.sets = row.sets ?? [];
            record.games = row.games ?? [];
          }
        }
      }
      for (const record of events.values()) {
        for (const list of [record.entrants, record.standings]) for (const e of list) for (const p of e.players ?? []) {
          if (profiles[p.id]) p.slug = profiles[p.id];
        }
        const file = path.join(archive, `${record.event.id}.json`);
        const old = readJSON(file, null);
        if (!old) writeJSON(file, record);
        else if (!old.complete && old.source === record.source && old.event.videogame?.id !== record.event.videogame.id) {
          writeJSON(file, { ...old, event: { ...old.event, videogame: record.event.videogame } });
        }
      }
    }
  }
}

export function summarize(records) {
  const players = new Map(), tournaments = new Set();
  let sets = 0, games = 0;
  const player = (p) => {
    const id = String(p.id);
    if (!players.has(id)) players.set(id, { id, tag: p.tag, slug: p.slug ?? null, nights: new Set(), setWins: 0, setLosses: 0, gameWins: 0, gameLosses: 0, titles: 0, best: null });
    return players.get(id);
  };
  for (const r of records) {
    tournaments.add(String(r.tournament.id));
    for (const e of r.entrants) for (const p of e.players ?? []) player(p).nights.add(String(r.tournament.id));
    for (const e of r.standings) for (const p of e.players ?? []) {
      const who = player(p);
      if (e.placement > 0) who.best = Math.min(who.best ?? Infinity, e.placement);
      if (e.placement === 1 && r.sets.some((s) => !s.dq)) who.titles++;
    }
    for (const s of r.sets) {
      if (s.dq) continue;
      sets++;
      const scored = s.wScore != null && s.lScore != null && s.wScore >= 0 && s.lScore >= 0;
      if (scored) games += s.wScore + s.lScore;
      for (const [side, win] of [[s.wPlayers, true], [s.lPlayers, false]]) for (const p of side) {
        const who = player(p);
        who[win ? 'setWins' : 'setLosses']++;
        if (scored) {
          who.gameWins += win ? s.wScore : s.lScore;
          who.gameLosses += win ? s.lScore : s.wScore;
        }
      }
    }
  }
  return {
    totals: { tournaments: tournaments.size, events: records.length, players: players.size, sets, games, completeEvents: records.filter((r) => r.complete).length },
    players: [...players.values()].map(({ nights, ...p }) => ({ ...p, tournaments: nights.size })).sort((a, b) => b.tournaments - a.tournaments || b.setWins - a.setWins),
  };
}

export function aggregate(root = ROOT) {
  const dir = path.join(root, 'src/buffalo/events');
  const records = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJSON(path.join(dir, f))) : [];
  const out = { generatedAt: new Date().toISOString(), ...summarize(records) };
  mkdirSync(path.dirname(dir), { recursive: true });
  writeJSON(path.join(root, 'src/buffalo/summary.json'), out);
  return out;
}

export async function collect(root = ROOT, { api = LIVE, seed = true, redo = false, aggregateOnly = false, discoverOnly = false, maxEvents = Infinity, now = Date.now(), log = console.log } = {}) {
  const dir = path.join(root, 'src/buffalo');
  mkdirSync(dir, { recursive: true });
  const release = takeLock(path.join(dir, 'collection.lock'));
  if (!release) throw new Error('Buffalo collection is already running');
  let failures = 0, pulled = 0;
  try {
    if (seed) seedSeries(root);
    if (aggregateOnly) return aggregate(root);
    const file = path.join(dir, 'tournaments.json');
    const saved = readJSON(file, []);
    const discoveryFile = path.join(dir, 'discovery.json');
    const discovered = readJSON(discoveryFile, null);
    let fresh;
    try {
      if (discovered && now - discovered.at < DAY && !redo) fresh = discovered.tournaments;
      else {
        fresh = await api.discover();
        writeJSON(discoveryFile, { at: now, tournaments: fresh });
      }
    } catch (err) {
      if (!saved.length) throw err;
      failures++;
      log(`Discovery failed; resuming saved tournaments: ${err.message}`);
      fresh = [];
    }
    const catalog = new Map(saved.map((t) => [String(t.id), t]));
    for (const t of fresh) {
      const county = inRegion(t);
      if (county || t.foundBy === 'local organizer online') catalog.set(String(t.id), { ...t, county });
    }
    const tournaments = [...catalog.values()].sort((a, b) => b.startAt - a.startAt);
    writeJSON(file, tournaments);
    if (discoverOnly) return { tournaments: tournaments.length };
    mkdirSync(path.join(dir, 'events'), { recursive: true });
    for (const tournament of tournaments) {
      if (pulled >= maxEvents) break;
      const eventFile = path.join(dir, `events-${tournament.id}.json`);
      const oldEvents = readJSON(eventFile, null);
      const recent = now - tournament.startAt * 1000 < 14 * DAY;
      let events;
      try {
        events = (oldEvents && !recent && !redo ? oldEvents : await api.events(tournament.id)).map(namedGame);
        if (oldEvents?.length && !events.length) throw new Error('empty reply would replace saved events');
        writeJSON(eventFile, events);
      } catch (err) {
        failures++;
        log(`Kept event list for ${tournament.name}: ${err.message}`);
        if (!oldEvents) continue;
        events = oldEvents;
      }
      for (const event of events) {
        if (pulled >= maxEvents) break;
        if (!Number.isInteger(event.videogame?.id) || event.numEntrants < 2) continue;
        const bracketFile = path.join(dir, 'events', `${event.id}.json`);
        const old = readJSON(bracketFile, null);
        if (old?.complete && !redo && (!recent || now - old.fetchedAt < DAY)) continue;
        pulled++;
        try {
          const bracket = await api.bracket(event.id);
          if (!bracket.entrants.length || !bracket.standings.length || (old?.sets.length && !bracket.sets.length)) throw new Error('empty reply would replace saved results');
          writeJSON(bracketFile, { tournament, event, ...bracket, complete: true, fetchedAt: now, source: 'start.gg' });
          log(`Saved ${tournament.name} / ${event.name}`);
        } catch (err) {
          failures++;
          log(`Kept ${tournament.name} / ${event.name}: ${err.message}`);
        }
      }
      // a usable snapshot survives a stopped or interrupted backfill.
      if (pulled && pulled % 20 === 0) aggregate(root);
    }
    const result = aggregate(root);
    log(JSON.stringify({ ...result.totals, pulled, failures }));
    return { ...result, pulled, failures };
  } finally {
    release();
  }
}

export async function run(root = ROOT, args = []) {
  setRequestGap(1800);
  const max = args.find((s) => s.startsWith('--max-events='));
  const maxEvents = max ? Number(max.split('=')[1]) : Infinity;
  if (max && (!Number.isInteger(maxEvents) || maxEvents < 1 || maxEvents > 1000)) throw new Error('--max-events must be 1 to 1000');
  return collect(root, { redo: args.includes('--redo'), aggregateOnly: args.includes('--aggregate-only'),
    discoverOnly: args.includes('--discover-only'), maxEvents });
}
asScript(import.meta.url, (args) => run(ROOT, args));
