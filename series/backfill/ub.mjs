// the UB Smash nights the refresh doesn't go back for. each folder under series/data/ub-smash-royale has a nights.json, picked
// by hand since their names don't always say what they were, and this saves each night in it as the same files the refresh
// writes:
//   pre-rebrand  everything before the numbered night became Smash Royale at #1 in fall 2023, on and off weeks
//   melee        nights of melee and nothing else
//   one-offs     casual events run outside the competitive club, which stay out of every other view
// it also fills in the main bracket's top 8 for off weeks saved before those were kept.
// usage: node --env-file=.env series/backfill/ub.mjs
// it skips what's done, so it's fine to rerun. requests go 1.5s apart, since the deployed bot shares the token
import path from 'node:path';
import { setRequestGap } from '../../src/startgg/queue.js';
import { REQUEST_GAP } from '../scrape/lookups.mjs';
import { readNights, saveNights } from '../scrape/night-files.mjs';
import { scrapeMeleeNight, scrapeOffWeek, scrapeOneOff, scrapeOnWeek } from '../scrape/nights.mjs';
import { offWeekMain, standingsRow } from '../scrape/rows.mjs';
import { getEvents, getTop8, getTournament } from '../scrape/scrape.mjs';
import { readJSON, ROOT, writeJSON } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { utcDay } from '../stats/dates.mjs';

const FOLDERS = ['pre-rebrand', 'melee', 'one-offs'];
const SCRAPES = { on: scrapeOnWeek, off: scrapeOffWeek, melee: scrapeMeleeNight, oneoff: scrapeOneOff };

async function scrapeFolder(dir, folder) {
  const nights = readJSON(path.join(dir, 'nights.json'), []);
  const doneFile = path.join(dir, 'done.json');
  const done = readJSON(doneFile, {});
  const out = readNights(dir);
  const todo = nights.filter((night) => !done[night.id]);
  console.log(`[${folder}] ${todo.length} of ${nights.length} nights to scrape`);
  for (const [i, { id, week, name }] of todo.entries()) {
    const count = `${i + 1}/${todo.length}`;
    const night = await getTournament(id);
    if (!night) {
      console.log(`${count} ${name}: gone from start.gg`);
      continue;
    }
    const kept = await SCRAPES[week](night, out);
    done[id] = kept ? week : 'nothing to save';
    console.log(`${count} ${utcDay(night.startAt)} ${week} ${night.name}${kept ? '' : ': nothing to save'}`);
    // a save per night, so stopping it loses one at most
    saveNights(dir, out);
    writeJSON(doneFile, done);
  }
}

// a night with no main bracket gets looked at again next run
async function fillOffWeekWinners(dir) {
  const out = readNights(dir);
  const have = new Set(out.offStandings.map((row) => row.tournamentId));
  const todo = out.offNights.filter((night) => !have.has(night.id));
  console.log(`[${path.basename(dir)}] ${todo.length} off weeks need their main bracket's top 8`);
  for (const night of todo) {
    const main = offWeekMain(await getEvents(night.id));
    if (main) out.offStandings.push(standingsRow(night, main, await getTop8(main.id)));
    saveNights(dir, out);
  }
}

export async function backfillUb(root = ROOT) {
  const base = path.join(root, 'series/data/ub-smash-royale');
  for (const folder of FOLDERS) await scrapeFolder(path.join(base, folder), folder);
  await fillOffWeekWinners(base);
  await fillOffWeekWinners(path.join(base, 'pre-rebrand'));
  console.log('UB backfill done');
}

export function run(_args, root = ROOT) {
  setRequestGap(REQUEST_GAP);
  return backfillUb(root);
}

asScript(import.meta.url, run);
