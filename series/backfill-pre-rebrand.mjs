// the UB Smash nights from before the club renamed its numbered night Smash Royale and started back at #1 in fall 2023.
// they're history, so the refresh never touches them and this only runs when nights.json changes.
// research_notes/ub-smash-royale/pre-rebrand/nights.json says which tournaments count and whether each was an on or
// off week, picked by hand since their names don't always say. this saves each one as the same files the refresh writes,
// in that same folder, and the every-event views read them next to the nights since.
// usage: node --env-file=.env series/backfill-pre-rebrand.mjs
// it skips what's done, so it's fine to rerun. requests go 1.5s apart, since the deployed bot shares the token
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getEntrants, getTop4, getTournament, OFFWEEK_SINGLES_RE } from './shared/scrape.mjs';
import { charRow, standingsRow } from './refresh.mjs';
import { setRequestGap } from '../src/startgg/queue.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIR = path.join(ROOT, 'research_notes', 'ub-smash-royale', 'pre-rebrand');
const ULTIMATE = 1386;
const MELEE = 1;
// the same minimum the refresh uses for this series
const STANDINGS_MIN_ENTRANTS = 8;
setRequestGap(1500);

const readJson = (name, fallback) => {
  const file = path.join(DIR, name);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
};
const readLines = (name) => {
  const file = path.join(DIR, name);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
};
const byDate = (a, b) => a.startAt - b.startAt || (a.id ?? a.eventId) - (b.id ?? b.eventId);
const writeJson = (name, rows) => fs.writeFileSync(path.join(DIR, name), JSON.stringify(rows, null, 2));
const writeLines = (name, rows) => fs.writeFileSync(path.join(DIR, name), rows.map((row) => JSON.stringify(row)).join('\n') + '\n');

const inGame = (event, game) => event.videogame?.id === game && (event.numEntrants ?? 0) > 0;
// a house-rule bracket that kept singles in its name, which stays out of the rivalries like the ones that don't
const HOUSE_RULES_RE = /gentleman|anything/i;

// standings are for winners, redemption and melee. side brackets of the time, like the Bull Pen, aren't shown. a night's
// main bracket always counts, since the online nights of 2021 could be 4 people and still crowned someone
export async function scrapeOnWeek(t, out) {
  const main = t.events.find((event) => inGame(event, ULTIMATE) && /ultimate singles/i.test(event.name));
  if (!main) return false;
  out.nights.push(t);
  for (const event of t.events) {
    const side = (inGame(event, ULTIMATE) && /redemption/i.test(event.name)) || inGame(event, MELEE);
    if (event === main || (side && event.numEntrants >= STANDINGS_MIN_ENTRANTS)) out.standings.push(standingsRow(t, event, await getTop4(event.id)));
  }
  out.attendance.push({ eventId: main.id, tournamentId: t.id, entrants: await getEntrants(main.id) });
  out.chars.push(await charRow(t, main));
  await addMelee(t, t.events, out);
  return true;
}

// the shape scrapeOffweek in refresh.mjs saves: everyone in its ultimate brackets for attendance, a redemption
// bracket's standings, and its real singles bracket's sets for the rivalries layer
export async function scrapeOffWeek(t, out) {
  const counted = t.events.filter((event) => inGame(event, ULTIMATE));
  if (!counted.length) return false;
  const { events, ...night } = t;
  const entrants = [];
  for (const event of counted) {
    entrants.push(...await getEntrants(event.id));
    if (/redemption/i.test(event.name)) {
      const top = await getTop4(event.id);
      if (top.length) out.standings.push(standingsRow(t, event, top));
    }
    if (OFFWEEK_SINGLES_RE.test(event.name) && !HOUSE_RULES_RE.test(event.name)) out.offChars.push(await charRow(t, event));
  }
  out.offNights.push(night);
  out.offAttendance.push({ tournamentId: t.id, eventIds: counted.map((event) => event.id), events: counted.map((event) => event.name), entrants, meleeCheckedAt: Math.floor(Date.now() / 1000) });
  await addMelee(t, events, out);
  return true;
}

async function addMelee(t, events, out) {
  for (const event of events) {
    if (inGame(event, MELEE)) out.melee.push({ eventId: event.id, tournamentId: t.id, entrants: await getEntrants(event.id) });
  }
}

function saveAll(out) {
  writeJson('tournaments-events.json', out.nights.sort(byDate));
  writeJson('standings.json', out.standings.sort(byDate));
  writeJson('attendance-ultimate.json', out.attendance);
  writeJson('attendance-melee.json', out.melee);
  writeLines('chars-by-event.jsonl', out.chars.sort(byDate));
  writeJson('offweek-tournaments.json', out.offNights.sort(byDate));
  writeJson('attendance-offweek.json', out.offAttendance);
  writeLines('offweek-chars-by-event.jsonl', out.offChars.sort(byDate));
  writeJson('done.json', out.done);
}

// run as a script. a test imports the scrapes without running anything
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const nights = readJson('nights.json', []);
  const out = {
    nights: readJson('tournaments-events.json', []), standings: readJson('standings.json', []), attendance: readJson('attendance-ultimate.json', []),
    melee: readJson('attendance-melee.json', []), chars: readLines('chars-by-event.jsonl'), offNights: readJson('offweek-tournaments.json', []),
    offAttendance: readJson('attendance-offweek.json', []), offChars: readLines('offweek-chars-by-event.jsonl'), done: readJson('done.json', {}),
  };
  const todo = nights.filter((night) => !out.done[night.id]);
  console.log(`${todo.length} of ${nights.length} nights to scrape`);
  for (const [i, { id, week, name }] of todo.entries()) {
    const t = await getTournament(id);
    if (!t) {
      console.log(`${i + 1}/${todo.length} ${name}: gone from start.gg`);
      continue;
    }
    const kept = await (week === 'on' ? scrapeOnWeek : scrapeOffWeek)(t, out);
    out.done[id] = kept ? week : 'no ultimate';
    console.log(`${i + 1}/${todo.length} ${new Date(t.startAt * 1000).toISOString().slice(0, 10)} ${week} ${t.name}${kept ? '' : ': no ultimate, left out'}`);
    // a save per night, so stopping it loses one at most
    saveAll(out);
  }
  console.log('pre-rebrand backfill done');
}
