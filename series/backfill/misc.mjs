// the saved NASB side brackets have their own results, never Ultimate standings
// usage: node --env-file=.env series/backfill/misc.mjs
import path from 'node:path';
import { getTop8 } from '../scrape/scrape.mjs';
import { readJSON, ROOT, writeJSON } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { miscBrackets } from '../stats/nasb.mjs';

export async function backfillMisc(root = ROOT, log = console.log) {
  const dir = path.join(root, 'series/data/ub-smash-royale');
  const tournaments = ['', 'pre-rebrand', 'one-offs'].flatMap((folder) => readJSON(path.join(dir, folder, 'tournaments-events.json'), []));
  const file = path.join(dir, 'misc-standings.json');
  const saved = readJSON(file, []);
  for (const { eventId, eventName, startAt, entrants, tournamentName } of miscBrackets(tournaments)) {
    if (entrants < 2 || saved.some((s) => s.eventId === eventId)) continue;
    const standings = await getTop8(eventId);
    saved.push({ eventId, eventName, startAt, standings });
    writeJSON(file, saved, '\n');
    log(eventId, tournamentName, standings.length ? 'results saved' : 'no results reported');
  }
}

asScript(import.meta.url, () => backfillMisc());
