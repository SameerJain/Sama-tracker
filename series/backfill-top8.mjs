// re-scrapes every saved standings row with top 8 instead of top 4
// usage: node --env-file=.env series/backfill-top8.mjs
// one request at a time through getTop8, which shares the token with the live bot
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeJSON } from './shared/files.mjs';
import { getTop8 } from './shared/scrape.mjs';
import { asScript } from './shared/script.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PROGRESS_EVERY = 25;

// every standings file under research_notes
function findFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findFiles(full));
    else if (entry.name === 'standings.json' || entry.name === 'offweek-standings.json') out.push(full);
  }
  return out.sort();
}

export async function rescrapeTop8(root = ROOT, log = console.log, { every = PROGRESS_EVERY } = {}) {
  const files = findFiles(path.join(root, 'research_notes'));
  let total = 0, updated = 0, touched = 0;
  const failed = [], short = [], empty = [];
  for (const file of files) {
    const rel = path.relative(root, file);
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
        failed.push({ eventId: row.eventId });
        log(`fail ${rel} event ${row.eventId}: ${err.message}`);
      }
      if (total % every === 0) log(`${total} events done, ${updated} updated, ${failed.length} failed`);
    }
    if (dirty) {
      writeJSON(file, rows);
      touched++;
      log(`wrote ${rel}: ${rows.length} rows`);
    }
  }
  log(`done: ${files.length} files scanned, ${touched} files touched, ${updated} rows updated, ${failed.length} rows failed of ${total} events`);
  if (failed.length) log(`failed event ids: ${failed.map((f) => f.eventId).join(', ')}`);
  if (empty.length) log(`empty standings (${empty.length}): ${empty.join(', ')}`);
  if (short.length) log(`fewer than 8 (${short.length}): ${short.map((s) => `${s.eventId} (${s.count} of ${s.numEntrants ?? '?'} entrants)`).join(', ')}`);
  return { files: files.length, touched, total, updated, failed: failed.map((f) => f.eventId), empty, short: short.map((s) => s.eventId) };
}

asScript(import.meta.url, () => rescrapeTop8());
