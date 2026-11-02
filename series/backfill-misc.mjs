// the saved NASB side brackets have their own results, never Ultimate standings
// usage: node --env-file=.env series/backfill-misc.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { miscBrackets } from './shared/misc.mjs';
import { getTop8 } from './shared/scrape.mjs';

const dir = fileURLToPath(new URL('../research_notes/ub-smash-royale/', import.meta.url));
const tournaments = ['', 'pre-rebrand/', 'one-offs/'].flatMap((folder) => JSON.parse(readFileSync(path.join(dir, folder, 'tournaments-events.json'), 'utf8')));
const file = path.join(dir, 'misc-standings.json');
const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
for (const row of miscBrackets(tournaments)) {
  if (row.entrants < 2 || saved.some((s) => s.eventId === row.eventId)) continue;
  const standings = await getTop8(row.eventId);
  saved.push({ eventId: row.eventId, eventName: row.eventName, startAt: row.startAt, standings });
  writeFileSync(file, JSON.stringify(saved, null, 2) + '\n');
  console.log(row.eventId, row.tournamentName, standings.length ? 'results saved' : 'no results reported');
}
