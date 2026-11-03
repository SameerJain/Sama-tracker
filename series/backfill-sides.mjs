// fills in what past nights never saved: who played a side bracket, like redemption or randoms, and the redemption and
// melee results too small for the old 8 entrant minimum. the refresh keeps both up from here. it skips what's done, so
// it's safe to rerun
// usage: node --env-file=.env series/backfill-sides.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTop8 } from './shared/scrape.mjs';
import { isSideBracket, savesSideResults, sideRow, standingsRow } from './shared/nights.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REG = JSON.parse(readFileSync(path.join(ROOT, 'series/series.json'), 'utf8'));
// the folders with nights of the on-week kind. an off week's list already has all of its ultimate brackets
const FOLDERS = ['', 'pre-rebrand', 'one-offs'];
const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []);

for (const [slug, cfg] of Object.entries(REG)) {
  for (const folder of FOLDERS) {
    const dir = path.join(ROOT, cfg.researchDir, folder);
    const nights = read(path.join(dir, 'tournaments-events.json'));
    if (!nights.length) continue;
    const mainIds = new Set(read(path.join(dir, 'attendance-ultimate.json')).map((row) => String(row.eventId)));
    const sideFile = path.join(dir, 'attendance-side.json'), standingsFile = path.join(dir, 'standings.json');
    const side = read(sideFile), standings = read(standingsFile);
    const haveSide = new Set(side.map((row) => String(row.eventId))), haveResults = new Set(standings.map((row) => String(row.eventId)));
    let newSide = 0, newResults = 0;
    for (const t of nights) for (const event of t.events ?? []) {
      if (isSideBracket(event, mainIds) && !haveSide.has(String(event.id))) {
        side.push(await sideRow(t, event));
        newSide++;
      }
      if (savesSideResults(event) && !haveResults.has(String(event.id))) {
        standings.push(standingsRow(t, event, await getTop8(event.id)));
        newResults++;
      }
    }
    if (newSide) writeFileSync(sideFile, JSON.stringify(side, null, 2));
    if (newResults) writeFileSync(standingsFile, JSON.stringify(standings.sort((a, b) => a.startAt - b.startAt), null, 2));
    console.log(`[${slug}] ${folder || 'main'}: ${newSide} side brackets, ${newResults} results`);
  }
}
