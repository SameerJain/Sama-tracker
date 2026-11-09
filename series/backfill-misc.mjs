// the saved NASB side brackets have their own results, never Ultimate standings
// usage: node --env-file=.env series/backfill-misc.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJSON, writeAtomic } from './shared/files.mjs';
import { miscBrackets } from './shared/misc.mjs';
import { getTop8 } from './shared/scrape.mjs';
import { asScript } from './shared/script.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

export async function backfillMisc(root = ROOT, log = console.log) {
  const dir = path.join(root, 'research_notes/ub-smash-royale');
  const tournaments = ['', 'pre-rebrand/', 'one-offs/'].flatMap((folder) => readJSON(path.join(dir, folder, 'tournaments-events.json'), []));
  const file = path.join(dir, 'misc-standings.json');
  const saved = readJSON(file, []);
  for (const row of miscBrackets(tournaments)) {
    if (row.entrants < 2 || saved.some((s) => s.eventId === row.eventId)) continue;
    const standings = await getTop8(row.eventId);
    saved.push({ eventId: row.eventId, eventName: row.eventName, startAt: row.startAt, standings });
    writeAtomic(file, `${JSON.stringify(saved, null, 2)}\n`);
    log(row.eventId, row.tournamentName, standings.length ? 'results saved' : 'no results reported');
  }
}

asScript(import.meta.url, () => backfillMisc());
