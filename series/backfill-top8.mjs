// re-scrapes every saved standings row with top 8 instead of top 4
// usage: node --env-file=.env series/backfill-top8.mjs
// one request at a time through getTop8, which shares the token with the live bot
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTop8 } from './shared/scrape.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const RESEARCH = path.join(ROOT, 'research_notes');
const PROGRESS_EVERY = 25;

// every standings file under research_notes
function findFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findFiles(full));
    else if (entry.isFile() && (entry.name === 'standings.json' || entry.name === 'offweek-standings.json')) out.push(full);
  }
  return out.sort();
}

const files = findFiles(RESEARCH);
let total = 0, updated = 0;
let filesTouched = 0;
const failed = [];
const short = [];
const empty = [];

for (const file of files) {
  const rel = path.relative(ROOT, file);
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  let dirty = false;
  for (const row of rows) {
    total++;
    try {
      const standings = await getTop8(row.eventId);
      row.standings = standings;
      updated++;
      dirty = true;
      if (standings.length === 0) empty.push(row.eventId);
      else if (standings.length < 8) short.push({ eventId: row.eventId, count: standings.length, numEntrants: row.numEntrants });
    } catch (err) {
      failed.push({ eventId: row.eventId, error: err?.message ?? String(err) });
      console.log(`fail ${rel} event ${row.eventId}: ${err?.message ?? err}`);
    }
    if (total % PROGRESS_EVERY === 0) console.log(`${total} events done, ${updated} updated, ${failed.length} failed`);
  }
  if (dirty) {
    fs.writeFileSync(file, JSON.stringify(rows, null, 2));
    filesTouched++;
    console.log(`wrote ${rel}: ${rows.length} rows`);
  }
}

console.log(`done: ${files.length} files scanned, ${filesTouched} files touched, ${updated} rows updated, ${failed.length} rows failed of ${total} events`);
if (failed.length) console.log(`failed event ids: ${failed.map((f) => f.eventId).join(', ')}`);
if (empty.length) console.log(`empty standings (${empty.length}): ${empty.join(', ')}`);
if (short.length) console.log(`fewer than 8 (${short.length}): ${short.map((s) => `${s.eventId} (${s.count} of ${s.numEntrants ?? '?'} entrants)`).join(', ')}`);
