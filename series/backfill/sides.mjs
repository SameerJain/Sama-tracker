// fills in what past nights never saved: who played a side bracket, like redemption or randoms, and the redemption and
// melee results too small for the old 8 entrant minimum. the refresh keeps both up from here. it skips what's done, so
// it's safe to rerun
// usage: node --env-file=.env series/backfill/sides.mjs
import path from 'node:path';
import { isSideBracket, savesSideResults, sideRow, standingsRow } from '../scrape/rows.mjs';
import { getTop8 } from '../scrape/scrape.mjs';
import { everySeries, readJSON, ROOT, writeJSON } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { byStart } from '../stats/dates.mjs';

// the folders with nights of the on-week kind. an off week's list already has all of its ultimate brackets
const ON_WEEK_FOLDERS = ['', 'pre-rebrand', 'one-offs'];
const eventIds = (rows) => new Set(rows.map((row) => String(row.eventId)));

async function backfillFolder(dir, nights) {
  const sideFile = path.join(dir, 'attendance-side.json'), standingsFile = path.join(dir, 'standings.json');
  const side = readJSON(sideFile, []), standings = readJSON(standingsFile, []);
  const mainIds = eventIds(readJSON(path.join(dir, 'attendance-ultimate.json'), []));
  const haveSide = eventIds(side), haveResults = eventIds(standings);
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
  if (newSide) writeJSON(sideFile, side);
  if (newResults) writeJSON(standingsFile, standings.sort(byStart));
  return { newSide, newResults };
}

export async function backfillSides(root = ROOT) {
  for (const { slug, dir } of everySeries(root)) for (const name of ON_WEEK_FOLDERS) {
    const folder = path.join(dir, name);
    const nights = readJSON(path.join(folder, 'tournaments-events.json'), []);
    if (!nights.length) continue;
    const { newSide, newResults } = await backfillFolder(folder, nights);
    console.log(`[${slug}] ${name || 'main'}: ${newSide} side brackets, ${newResults} results`);
  }
}

asScript(import.meta.url, () => backfillSides());
