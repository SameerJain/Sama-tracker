// the UB Smash nights the refresh doesn't go back for. each folder under research_notes/ub-smash-royale has a
// nights.json, picked by hand since their names don't always say what they were, and this saves each night in it as the
// same files the refresh writes:
//   pre-rebrand  everything before the numbered night became Smash Royale at #1 in fall 2023, on and off weeks
//   melee        nights of melee and nothing else
//   one-offs     casual events run outside the competitive club, which stay out of every other view
// the refresh adds new nights on its own, so a nights.json is only for the ones it doesn't go back for.
// it also fills in the main bracket's top 4 for off weeks saved before those were kept.
// usage: node --env-file=.env series/backfill-ub.mjs
// it skips what's done, so it's fine to rerun. requests go 1.5s apart, since the deployed bot shares the token
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJSON, writeJSON } from './shared/files.mjs';
import { getEvents, getTop8, getTournament } from './shared/scrape.mjs';
import { offWeekMain, readNights, saveNights, scrapeMeleeNight, scrapeOffWeek, scrapeOneOff, scrapeOnWeek, standingsRow } from './shared/nights.mjs';
import { asScript } from './shared/script.mjs';
import { setRequestGap } from '../src/startgg/queue.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const FOLDERS = ['pre-rebrand', 'melee', 'one-offs'];
const SCRAPES = { on: scrapeOnWeek, off: scrapeOffWeek, melee: scrapeMeleeNight, oneoff: scrapeOneOff };

async function scrapeFolder(dir, folder) {
  const nights = readJSON(path.join(dir, 'nights.json'), []);
  const doneFile = path.join(dir, 'done.json');
  const done = readJSON(doneFile, {});
  const out = readNights(dir);
  const todo = nights.filter((night) => !done[night.id]);
  console.log(`[${folder}] ${todo.length} of ${nights.length} nights to scrape`);
  for (const [i, { id, week, name }] of todo.entries()) {
    const t = await getTournament(id);
    if (!t) {
      console.log(`${i + 1}/${todo.length} ${name}: gone from start.gg`);
      continue;
    }
    const kept = await SCRAPES[week](t, out);
    done[id] = kept ? week : 'nothing to save';
    console.log(`${i + 1}/${todo.length} ${new Date(t.startAt * 1000).toISOString().slice(0, 10)} ${week} ${t.name}${kept ? '' : ': nothing to save'}`);
    // a save per night, so stopping it loses one at most
    saveNights(dir, out);
    writeJSON(doneFile, done);
  }
}

// the off weeks saved before their winners were. a night with no main bracket gets looked at again next run
async function fillOffWeekWinners(dir) {
  const out = readNights(dir);
  const have = new Set(out.offStandings.map((row) => row.tournamentId));
  const todo = out.offNights.filter((t) => !have.has(t.id));
  console.log(`[${path.basename(dir)}] ${todo.length} off weeks need their main bracket's top 4`);
  for (const t of todo) {
    const main = offWeekMain(await getEvents(t.id));
    if (main) out.offStandings.push(standingsRow(t, main, await getTop8(main.id)));
    saveNights(dir, out);
  }
}

export async function backfillUb(root = ROOT) {
  const base = path.join(root, 'research_notes', 'ub-smash-royale');
  for (const folder of FOLDERS) await scrapeFolder(path.join(base, folder), folder);
  await fillOffWeekWinners(base);
  await fillOffWeekWinners(path.join(base, 'pre-rebrand'));
  console.log('UB backfill done');
}

export function run(_args, root = ROOT) {
  setRequestGap(1500);
  return backfillUb(root);
}

asScript(import.meta.url, run);
