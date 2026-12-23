// the side brackets of another game from UB's nights, saved apart from every Smash file
import path from 'node:path';
import { readJSON, writeJSON } from '../shared/files.mjs';
import { miscBrackets } from '../stats/nasb.mjs';
import { putRow } from './night-files.mjs';
import { getTop8 } from './scrape.mjs';

export function openMisc(dir, nowSec) {
  const nightsFile = path.join(dir, 'misc-tournaments.json'), standingsFile = path.join(dir, 'misc-standings.json');
  const nights = readJSON(nightsFile, []), results = readJSON(standingsFile, []);
  const hasWinner = (eventId) => results.some((saved) => saved.eventId === eventId
    && saved.standings?.some((row) => row.placement === 1));

  // saves a night that has any, and asks for each one's results until somebody won it
  async function capture(night) {
    const brackets = miscBrackets([night]);
    if (!brackets.length) return;
    putRow(nights, night, 'id');
    const isOver = (night.endAt ?? night.startAt) <= nowSec;
    for (const { eventId, eventName, startAt, entrants } of brackets) {
      if (!isOver || entrants < 2 || hasWinner(eventId)) continue;
      putRow(results, { eventId, eventName, startAt, standings: await getTop8(eventId) }, 'eventId');
    }
    writeJSON(nightsFile, nights);
    writeJSON(standingsFile, results);
  }
  return { nights, capture };
}
