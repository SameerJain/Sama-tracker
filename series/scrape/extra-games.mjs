// a game a series runs next to smash keeps a folder of its own, so no smash view ever reads it. attendance-melee.json in a
// folder is that folder's game
import fs from 'node:fs';
import path from 'node:path';
import { DAY } from '../../src/time.js';
import { readJSON, writeJSON } from '../shared/files.mjs';
import { NIGHT_FILES, readNights, saveNights } from './night-files.mjs';
import { charRow, entrantsRow, standingsRow } from './rows.mjs';
import { getTop8 } from './scrape.mjs';

const PLAYED = 'played';

// start.gg ties everyone at last place in a bracket nobody finished, so those placements say nothing
const finished = (standings) => (standings.some((row) => row.placement === 1) ? standings : []);

function dropBracket(out, eventId) {
  for (const key of ['standings', 'melee', 'chars']) out[key] = out[key].filter((row) => String(row.eventId) !== String(eventId));
}

// each night's crowd here is its bracket's entrants, not the smash players next door
function nightsOf(brackets, nights) {
  const kept = new Set(brackets.map((row) => String(row.eventId)));
  return nights
    .map((night) => ({ ...night, events: (night.events ?? []).filter((event) => kept.has(String(event.id))) }))
    .filter((night) => night.events.length)
    .map((night) => ({ ...night, numAttendees: Math.max(...night.events.map((event) => event.numEntrants)) }));
}

// a bracket counts once somebody played a real set in it, since plenty list a lone entrant or never ran. only what isn't
// saved yet gets asked about, plus the nights recent enough to still be changing
export async function scrapeExtraGame(dir, { id, folder }, options = {}) {
  const { recheckDays = 0, now = Math.floor(Date.now() / 1000), onEvent = () => {} } = options;
  const gameDir = path.join(dir, folder);
  const doneFile = path.join(gameDir, 'done.json');
  // fails when it's missing, since going on with no nights would empty the game's own list
  const nights = JSON.parse(fs.readFileSync(path.join(dir, NIGHT_FILES.nights), 'utf8'));
  const out = readNights(gameDir);
  const done = readJSON(doneFile, {});
  const isDue = (night, event) => event.videogame?.id === id && (event.numEntrants ?? 0) >= 2
    && (!done[event.id] || night.startAt >= now - recheckDays * DAY);
  const todo = nights.filter((night) => night.startAt <= now)
    .flatMap((night) => (night.events ?? []).filter((event) => isDue(night, event)).map((event) => ({ night, event })));
  for (const { night, event } of todo) {
    const chars = await charRow(night, event);
    const played = chars.sets.some((set) => !set.dq);
    // start.gg can answer short, and a bracket that was played can't stop having been
    if (!played && done[event.id] === PLAYED) continue;
    dropBracket(out, event.id);
    if (played) {
      out.standings.push(standingsRow(night, event, finished(await getTop8(event.id))));
      out.melee.push(await entrantsRow(night, event));
      out.chars.push(chars);
    }
    done[event.id] = played ? PLAYED : 'no sets played';
    onEvent({ name: night.name, played });
  }
  out.nights = nightsOf(out.standings, nights);
  saveNights(gameDir, out);
  writeJSON(doneFile, done);
  return { checked: todo.length, brackets: out.standings.length };
}
