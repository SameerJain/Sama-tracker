// usage: node --env-file=.env series/backfill/doubles.mjs [slug] [--plan]
import path from 'node:path';
import { setRequestGap } from '../../src/startgg/queue.js';
import { DAY, secondsNow } from '../../src/time.js';
import { REQUEST_GAP } from '../scrape/lookups.mjs';
import * as startgg from '../scrape/scrape.mjs';
import { everySeries, ROOT, writeJSON } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { extractDoubles, readDoublesSources } from '../stats/doubles.mjs';

// start.gg fits 30 of a doubles event's sets on a page
const FETCH = {
  standings: (api, id) => api.getTop8(id),
  sets: (api, id) => api.getSetResults(id, 30),
  entrants: (api, id) => api.getEntrants(id),
};
const FIELDS = Object.keys(FETCH);

function mergeTournaments(tournaments) {
  const merged = new Map();
  for (const t of tournaments) {
    if (t.id == null) continue;
    const known = merged.get(String(t.id));
    const events = new Map([...known?.events ?? [], ...t.events ?? []].map((event) => [String(event.id), event]));
    const hasEvents = Array.isArray(t.events) || known?.events;
    merged.set(String(t.id), { ...known, ...t, ...(hasEvents && { events: [...events.values()] }) });
  }
  return [...merged.values()];
}

// an empty answer from before the night needs another look after it
function needsField(row, field, now) {
  if (!Array.isArray(row[field])) return true;
  if (row[field].length) return false;
  const ends = row.endAt ?? (row.startAt == null ? null : row.startAt + DAY);
  return ends != null && now > ends && (row[`${field}CheckedAt`] ?? 0) <= ends;
}

// what doubles.json keeps about an event: the fields someone collected, and nothing worked out from them
function savedRow(prior, row) {
  const {
    eventUrl, winners, recordedSets, status, teamRecords, standingsCollected, setsCollected, entrantsCollected, ...record
  } = { ...prior, ...row };
  const collected = { standings: standingsCollected, sets: setsCollected, entrants: entrantsCollected };
  for (const field of FIELDS) if (!collected[field]) delete record[field];
  return record;
}

function readSaved(dir) {
  const sources = readDoublesSources(dir);
  const tournaments = mergeTournaments(sources.tournaments);
  const saved = new Map(sources.saved.map((row) => [String(row.eventId), row]));
  const rows = () => extractDoubles({ ...sources, tournaments });
  return { tournaments, saved, rows };
}

export function backfillPlan(dir, now = secondsNow()) {
  const { tournaments, saved, rows } = readSaved(dir);
  const events = rows().map((row) => savedRow(saved.get(String(row.eventId)), row));
  const missing = Object.fromEntries(FIELDS.map((field) => [field, events.filter((row) => needsField(row, field, now)).length]));
  const metadata = tournaments.filter((t) => needsField(t, 'events', now)).length;
  const minimumRequests = metadata + missing.standings + missing.sets + missing.entrants;
  return { events: events.length, metadata, missing, minimumRequests, minimumSeconds: minimumRequests * REQUEST_GAP / 1000 };
}

function startggApi() {
  setRequestGap(REQUEST_GAP);
  return startgg;
}

export async function backfillDoubles(dir, options = {}) {
  const { api = startggApi(), now = secondsNow, onProgress = () => {}, refreshIds = new Set() } = options;
  const { tournaments, saved, rows } = readSaved(dir);
  const save = () => writeJSON(path.join(dir, 'doubles.json'), { tournaments, events: [...saved.values()] }, '\n');
  for (const t of tournaments) {
    if (!needsField(t, 'events', now())) continue;
    t.events = await api.getEvents(t.id);
    t.eventsCheckedAt = now();
    save();
    onProgress({ tournamentId: t.id, field: 'events', count: t.events.length });
  }
  for (const row of rows()) {
    const record = savedRow(saved.get(String(row.eventId)), row);
    saved.set(String(row.eventId), record);
    for (const field of FIELDS) {
      if (!refreshIds.has(String(row.tournamentId)) && !needsField(record, field, now())) continue;
      record[field] = await FETCH[field](api, row.eventId);
      record[`${field}CheckedAt`] = now();
      save();
      onProgress({ eventId: row.eventId, eventName: row.eventName, field, count: record[field].length });
    }
  }
  save();
  return { tournaments, events: [...saved.values()] };
}

export async function run(args, root = ROOT) {
  const planOnly = args.includes('--plan');
  const wanted = args.find((arg) => !arg.startsWith('--'));
  const chosen = everySeries(root).filter(({ slug }) => !wanted || slug === wanted);
  if (wanted && !chosen.length) throw new Error(`unknown series: ${wanted}`);
  for (const { slug, dir } of chosen) {
    const { events, metadata, missing, minimumRequests, minimumSeconds } = backfillPlan(dir);
    console.log(`[${slug}] ${events} known doubles events; ${metadata} tournaments need event metadata; `
      + `missing standings/sets/entrants: ${missing.standings}/${missing.sets}/${missing.entrants}`);
    console.log(`[${slug}] at least ${minimumRequests} requests (${Math.ceil(minimumSeconds / 60)} minutes at 1.5s/request), `
      + 'plus pagination, retries and newly discovered doubles');
    if (planOnly) continue;
    await backfillDoubles(dir, {
      onProgress: (row) => console.log(`[${slug}] ${row.eventId ?? row.tournamentId} ${row.field}: ${row.count}`),
    });
  }
}

asScript(import.meta.url, run);
