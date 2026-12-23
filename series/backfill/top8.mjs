// re-scrapes every saved standings row with top 8 instead of top 4
// usage: node --env-file=.env series/backfill/top8.mjs
// one request at a time through getTop8, which shares the token with the live bot
import fs from 'node:fs';
import path from 'node:path';
import { getTop8 } from '../scrape/scrape.mjs';
import { readRows, ROOT, writeRows } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { STANDINGS_FILES } from '../stats/no-shows.mjs';

const PROGRESS_EVERY = 25;

const standingsFiles = (dir) => fs.readdirSync(dir, { recursive: true })
  .filter((file) => STANDINGS_FILES.includes(path.basename(file)))
  .map((file) => path.join(dir, file))
  .sort();

export async function rescrapeTop8(root = ROOT, log = console.log) {
  const files = standingsFiles(path.join(root, 'series/data'));
  const failed = [], short = [], empty = [];
  let total = 0, updated = 0, touched = 0;
  for (const file of files) {
    const name = path.relative(root, file);
    const rows = readRows(file);
    const updatedBefore = updated;
    for (const row of rows) {
      total++;
      try {
        row.standings = await getTop8(row.eventId);
        updated++;
        if (!row.standings.length) empty.push(row.eventId);
        else if (row.standings.length < 8) short.push(row);
      } catch (err) {
        failed.push(row.eventId);
        log(`fail ${name} event ${row.eventId}: ${err.message}`);
      }
      if (total % PROGRESS_EVERY === 0) log(`${total} events done, ${updated} updated, ${failed.length} failed`);
    }
    if (updated === updatedBefore) continue;
    writeRows(file, rows);
    touched++;
    log(`wrote ${name}: ${rows.length} rows`);
  }
  log(`done: ${files.length} files scanned, ${touched} files touched, ${updated} rows updated, `
    + `${failed.length} rows failed of ${total} events`);
  if (failed.length) log(`failed event ids: ${failed.join(', ')}`);
  if (empty.length) log(`empty standings (${empty.length}): ${empty.join(', ')}`);
  const shortCounts = short.map((row) => `${row.eventId} (${row.standings.length} of ${row.numEntrants ?? '?'} entrants)`);
  if (short.length) log(`fewer than 8 (${short.length}): ${shortCounts.join(', ')}`);
  return { files: files.length, touched, total, updated, failed, empty, short: short.map((row) => row.eventId) };
}

asScript(import.meta.url, () => rescrapeTop8());
