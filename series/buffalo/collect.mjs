// the public bracket archive for Buffalo and the counties around it, which the bot's local commands read. every bracket saves
// as it comes, so a rerun goes on from there instead of paying for it twice
// usage: node --env-file=.env series/buffalo/collect.mjs [--max-events=80] [--redo] [--aggregate-only] [--discover-only]
//    or: node series/buffalo/collect.mjs --remove=user/abcd1234, for someone who asked to be taken out
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { setRequestGap } from '../../src/startgg/queue.js';
import { namedGame } from '../../src/startgg/sets.js';
import { readJSON, ROOT, takeLock, writeJSON } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { inRegion } from './region.mjs';
import { LIVE, ONLINE_LOCAL } from './requests.mjs';
import { aggregate } from './summary.mjs';

const REQUEST_GAP = 1800;
const DAY = 86400_000;
// a night this recent can still be changing, so it's asked about again once a day
const RECENT_DAYS = 14;
const SUMMARY_EVERY = 20;

// what was found within the last day stands, unless it's told to start over
async function discover(file, last, { api, redo, now }) {
  if (last && now - last.at < DAY && !redo) return last.tournaments;
  const tournaments = await api.discover();
  writeJSON(file, { at: now, tournaments });
  return tournaments;
}

function addToCatalog(file, saved, found) {
  const catalog = new Map(saved.map((tournament) => [String(tournament.id), tournament]));
  for (const tournament of found) {
    const county = inRegion(tournament);
    if (county || tournament.foundBy === ONLINE_LOCAL) catalog.set(String(tournament.id), { ...tournament, county });
  }
  const tournaments = [...catalog.values()].sort((a, b) => b.startAt - a.startAt);
  writeJSON(file, tournaments);
  return tournaments;
}

async function eventsOf(file, tournament, isSettled, api) {
  const saved = readJSON(file, null);
  const events = (saved && isSettled ? saved : await api.events(tournament.id)).map(namedGame);
  if (saved?.length && !events.length) throw new Error('empty reply would replace saved events');
  writeJSON(file, events);
  return events;
}

// the start.gg player ids of people who asked to be out of the archive, which every new bracket leaves out too
const removedFile = (dir) => path.join(dir, 'removed.json');

// a bracket without them. their opponents keep the sets, against nobody
function withoutPlayers(bracket, ids) {
  if (!ids.length) return bracket;
  const isGone = ({ id }) => ids.includes(String(id));
  const left = (players) => (players ?? []).filter((player) => !isGone(player));
  const row = (each) => (each.players?.some(isGone) ? { ...each, name: null, players: left(each.players) } : each);
  const sides = (each) => ({ ...each, wPlayers: left(each.wPlayers), lPlayers: left(each.lPlayers) });
  return {
    ...bracket, entrants: bracket.entrants.map(row), standings: bracket.standings.map(row), sets: bracket.sets.map(sides), games: bracket.games.map(sides),
  };
}

function removePlayer(root, dir, who) {
  const events = path.join(dir, 'events');
  const files = existsSync(events) ? readdirSync(events).map((name) => path.join(events, name)) : [];
  const brackets = files.map((file) => [file, readJSON(file)]);
  const known = brackets.flatMap(([, { entrants }]) => entrants.flatMap(({ players }) => players ?? []));
  const found = known.find(({ id, slug }) => String(id) === who || slug === who);
  if (!found) throw new Error(`nobody in the archive has the start.gg profile ${who}`);
  const id = String(found.id);
  writeJSON(removedFile(dir), [...new Set([...readJSON(removedFile(dir), []), id])]);
  for (const [file, bracket] of brackets) {
    const without = withoutPlayers(bracket, [id]);
    if (JSON.stringify(without) !== JSON.stringify(bracket)) writeJSON(file, without);
  }
  return aggregate(root);
}

async function pullBracket(file, saved, { tournament, event, api, now, removed }) {
  const bracket = withoutPlayers(await api.bracket(event.id), removed);
  const isEmpty = !bracket.entrants.length || !bracket.standings.length || (saved?.sets.length && !bracket.sets.length);
  if (isEmpty) throw new Error('empty reply would replace saved results');
  writeJSON(file, { tournament, event, ...bracket, complete: true, fetchedAt: now, source: 'start.gg' });
}

async function pullArchive(root, dir, options) {
  const { api, redo, discoverOnly, maxEvents, now, log } = options;
  let failures = 0, pulled = 0;
  // a lookup that fails leaves what's saved as it was, and the run goes on
  const attempt = async (whatStays, work) => {
    try {
      return await work();
    } catch (err) {
      failures++;
      log(`${whatStays}: ${err.message}`);
      return null;
    }
  };

  const catalogFile = path.join(dir, 'tournaments.json');
  const saved = readJSON(catalogFile, []);
  // read before anything's attempted, so a broken file stops the run like any other
  const discoveryFile = path.join(dir, 'discovery.json');
  const last = readJSON(discoveryFile, null);
  const search = () => discover(discoveryFile, last, options);
  // with nothing saved there's nothing to go on with
  const found = saved.length ? await attempt('Discovery failed; resuming saved tournaments', search) : await search();
  const tournaments = addToCatalog(catalogFile, saved, found ?? []);
  if (discoverOnly) return { tournaments: tournaments.length };

  mkdirSync(path.join(dir, 'events'), { recursive: true });
  const removed = readJSON(removedFile(dir), []);
  for (const tournament of tournaments) {
    if (pulled >= maxEvents) break;
    const isSettled = now - tournament.startAt * 1000 >= RECENT_DAYS * DAY && !redo;
    const eventsFile = path.join(dir, `events-${tournament.id}.json`);
    const events = await attempt(`Kept event list for ${tournament.name}`, () => eventsOf(eventsFile, tournament, isSettled, api));
    for (const event of events ?? readJSON(eventsFile, [])) {
      if (pulled >= maxEvents) break;
      if (!Number.isInteger(event.videogame?.id) || event.numEntrants < 2) continue;
      const file = path.join(dir, 'events', `${event.id}.json`);
      const old = readJSON(file, null);
      if (old?.complete && !redo && (isSettled || now - old.fetchedAt < DAY)) continue;
      pulled++;
      await attempt(`Kept ${tournament.name} / ${event.name}`, async () => {
        await pullBracket(file, old, { tournament, event, api, now, removed });
        log(`Saved ${tournament.name} / ${event.name}`);
      });
    }
    // so a run that gets stopped leaves one worth using
    if (pulled && pulled % SUMMARY_EVERY === 0) aggregate(root);
  }
  const result = aggregate(root);
  log(JSON.stringify({ ...result.totals, pulled, failures }));
  return { ...result, pulled, failures };
}

export async function collect(root = ROOT, options = {}) {
  const dir = path.join(root, 'src/buffalo');
  mkdirSync(dir, { recursive: true });
  const release = takeLock(path.join(dir, 'collection.lock'));
  if (!release) throw new Error('Buffalo collection is already running');
  try {
    if (options.aggregateOnly) return aggregate(root);
    if (options.remove !== undefined) return removePlayer(root, dir, options.remove);
    return await pullArchive(root, dir, { api: LIVE, maxEvents: Infinity, now: Date.now(), log: console.log, ...options });
  } finally {
    release();
  }
}

export async function run(args, root = ROOT) {
  setRequestGap(REQUEST_GAP);
  const max = args.find((arg) => arg.startsWith('--max-events='));
  const maxEvents = max ? Number(max.split('=')[1]) : Infinity;
  if (max && (!Number.isInteger(maxEvents) || maxEvents < 1 || maxEvents > 1000)) throw new Error('--max-events must be 1 to 1000');
  return collect(root, {
    remove: args.find((arg) => arg.startsWith('--remove='))?.split('=')[1],
    redo: args.includes('--redo'),
    aggregateOnly: args.includes('--aggregate-only'),
    discoverOnly: args.includes('--discover-only'),
    maxEvents,
  });
}

asScript(import.meta.url, run);
