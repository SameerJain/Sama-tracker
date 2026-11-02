// usage: node --env-file=.env series/backfill-doubles.mjs [slug] [--plan]
import { writeFileSync, renameSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { extractDoubles, readDoublesSources } from './shared/doubles.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DAY = 86400;
const fields = ['standings', 'sets', 'entrants'];
const methods = { standings: 'getTop8', sets: 'getSetResults', entrants: 'getEntrants' };

function mergeTournaments(tournaments) {
  const merged = new Map();
  for (const t of tournaments) {
    if (t.id == null) continue;
    const key = String(t.id), prior = merged.get(key);
    const events = new Map([...(prior?.events ?? []), ...(t.events ?? [])].map((e) => [String(e.id), e]));
    merged.set(key, { ...prior, ...t, ...(Array.isArray(t.events) || prior?.events ? { events: [...events.values()] } : {}) });
  }
  return [...merged.values()];
}

function needsField(row, field, now) {
  if (!Array.isArray(row[field])) return true;
  if (row[field].length) return false;
  // an empty pre-bracket fetch needs another look after the night
  const ends = row.endAt ?? (row.startAt == null ? null : row.startAt + DAY);
  return ends != null && now > ends && (row[`${field}CheckedAt`] ?? 0) <= ends;
}

const needsEvents = (t, now) => !Array.isArray(t.events)
  || (!t.events.length && needsField({ ...t, events: [], eventsCheckedAt: t.eventsCheckedAt }, 'events', now));

function backfillPlan(sources, now = Math.floor(Date.now() / 1000)) {
  const tournaments = mergeTournaments(sources.tournaments);
  const rows = extractDoubles(tournaments, sources.standings, sources.sets, sources);
  const saved = new Map(sources.saved.map((r) => [String(r.eventId), r]));
  const missing = { standings: 0, sets: 0, entrants: 0 };
  for (const row of rows) for (const field of fields) {
    const prior = saved.get(String(row.eventId)) ?? {};
    const candidate = row[`${field}Collected`] ? { ...row, ...prior, [field]: row[field] } : { ...row, ...prior, [field]: undefined };
    if (needsField(candidate, field, now)) missing[field]++;
  }
  const metadata = tournaments.filter((t) => needsEvents(t, now)).length;
  const minimumRequests = metadata + Object.values(missing).reduce((sum, n) => sum + n, 0);
  return { events: rows.length, metadata, missing, minimumRequests, minimumSeconds: minimumRequests * 1.5 };
}

async function save(file, value) {
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2) + '\n');
  for (let tries = 0; ; tries++) {
    try {
      renameSync(`${file}.tmp`, file);
      return;
    } catch (err) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code) || tries >= 19) throw err;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

async function backfillDoubles(dir, { api, now = () => Math.floor(Date.now() / 1000), onProgress = () => {}, refreshIds = new Set() } = {}) {
  const sources = readDoublesSources(dir);
  if (!api) {
    api = await import('./shared/scrape.mjs');
    const { setRequestGap } = await import('../src/startgg/queue.js');
    setRequestGap(1500);
  }
  const file = path.join(dir, 'doubles.json');
  const tournaments = mergeTournaments(sources.tournaments);
  const saved = new Map(sources.saved.map((row) => [String(row.eventId), row]));
  const checkpoint = () => save(file, { tournaments, events: [...saved.values()] });
  for (const t of tournaments) {
    if (!needsEvents(t, now())) continue;
    t.events = await api.getEvents(t.id);
    t.eventsCheckedAt = now();
    await checkpoint();
    onProgress({ tournamentId: t.id, field: 'events', count: t.events.length });
  }
  const rows = extractDoubles(tournaments, sources.standings, sources.sets, sources);
  for (const row of rows) {
    const prior = saved.get(String(row.eventId)) ?? {};
    const record = { ...prior, ...row };
    // keep the disk format as source data, without derived team records or empty placeholders
    for (const field of ['winners', 'teamRecords', 'recordedSets', 'status', 'eventUrl', 'projected']) delete record[field];
    for (const field of fields) {
      const collected = row[`${field}Collected`];
      delete record[`${field}Collected`];
      if (!collected) delete record[field];
    }
    saved.set(String(row.eventId), record);
    await checkpoint();
    for (const field of fields) {
      if (!refreshIds.has(String(row.tournamentId)) && !needsField(record, field, now())) continue;
      record[field] = await api[methods[field]](row.eventId, ...(field === 'sets' ? [30] : []));
      record[`${field}CheckedAt`] = now();
      await checkpoint();
      onProgress({ eventId: row.eventId, eventName: row.eventName, field, count: record[field].length });
    }
  }
  await checkpoint();
  return { tournaments, events: [...saved.values()] };
}

async function main() {
  const args = process.argv.slice(2), planOnly = args.includes('--plan');
  const slug = args.find((arg) => !arg.startsWith('--'));
  const registry = JSON.parse(readFileSync(path.join(ROOT, 'series/series.json'), 'utf8'));
  if (slug && !registry[slug]) throw new Error(`unknown series: ${slug}`);
  for (const [name, config] of Object.entries(registry)) {
    if (slug && name !== slug) continue;
    const dir = path.join(ROOT, config.researchDir), plan = backfillPlan(readDoublesSources(dir));
    console.log(`[${name}] ${plan.events} known doubles events; ${plan.metadata} tournaments need event metadata; missing standings/sets/entrants: ${plan.missing.standings}/${plan.missing.sets}/${plan.missing.entrants}`);
    console.log(`[${name}] at least ${plan.minimumRequests} requests (${Math.ceil(plan.minimumSeconds / 60)} minutes at 1.5s/request), plus pagination, retries and newly discovered doubles`);
    if (planOnly) continue;
    await backfillDoubles(dir, { onProgress: (row) => console.log(`[${name}] ${row.eventId ?? row.tournamentId} ${row.field}: ${row.count}`) });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`doubles backfill failed: ${err.message}`);
    process.exitCode = 1;
  });
}

export { backfillDoubles, backfillPlan };
