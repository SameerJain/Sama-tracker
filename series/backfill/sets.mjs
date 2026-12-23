// fills in what the series scrapes are missing: set results for events scraped before those were saved, nights saved empty
// because the scan found them early, each off-week night's singles bracket, and every night's melee entrants, since melee
// players count toward attendance.
// usage: node --env-file=.env series/backfill/sets.mjs [slug]
// it skips what's done, so it's fine to rerun. requests go 1.5s apart, slower than the refresh, since the deployed bot shares
// the token's 80 a minute
import path from 'node:path';
import { MELEE, setRequestGap } from '../../src/startgg/queue.js';
import { DAY, secondsNow } from '../../src/time.js';
import { REQUEST_GAP, workThrough } from '../scrape/lookups.mjs';
import { NIGHT_FILES, putRow } from '../scrape/night-files.mjs';
import { charRow, entrantsRow, inGame } from '../scrape/rows.mjs';
import { getEvents, getSetResults } from '../scrape/scrape.mjs';
import { OFFWEEK_SINGLES_RE } from '../shared/brackets.mjs';
import { everySeries, readRows, ROOT, writeRows } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { byDate, utcDay } from '../stats/dates.mjs';

const SAVE_EVERY = 5;

// scored means a set list saved since scores were, so an event from the first pass without them goes again. one with no sets
// goes again until it's been looked at after the night, since the refresh can find a tournament the day before it runs
const hasSets = (row) => Array.isArray(row.sets) && row.sets.every((set) => 'wScore' in set)
  && (row.sets.length > 0 || (row.setsCheckedAt ?? 0) > row.startAt + DAY);

async function fillSets({ slug, dir }) {
  const file = path.join(dir, NIGHT_FILES.chars);
  const rows = readRows(file);
  const todo = rows.filter((row) => !hasSets(row));
  console.log(`[${slug}] ${todo.length} of ${rows.length} events need set results`);
  await workThrough(todo, SAVE_EVERY, () => writeRows(file, rows), async (row, count) => {
    row.sets = await getSetResults(row.eventId);
    row.setsCheckedAt = secondsNow();
    // the set count from the first scrape should match, short of sets reset since
    const gap = row.totalSets != null && row.sets.length !== row.totalSets ? ` (first scrape had ${row.totalSets})` : '';
    console.log(`[${slug}] ${count}/${todo.length} ${utcDay(row.startAt)} ${row.eventName}: ${row.sets.length} sets${gap}`);
  });
}

// each off-week night's singles bracket, the same row shape as a main night's, in a file of its own
async function fillOffWeekSingles({ slug, dir }) {
  const nights = new Map(readRows(path.join(dir, NIGHT_FILES.offNights)).map((night) => [night.id, night]));
  if (!nights.size) return;
  const file = path.join(dir, NIGHT_FILES.offChars);
  const rows = readRows(file);
  const done = new Set(rows.filter(hasSets).map((row) => row.eventId));
  const todo = readRows(path.join(dir, NIGHT_FILES.offAttendance))
    .filter((list) => nights.has(list.tournamentId))
    .flatMap((list) => list.eventIds.map((id, i) => ({ night: nights.get(list.tournamentId), event: { id, name: list.events[i] } })))
    .filter(({ event }) => OFFWEEK_SINGLES_RE.test(event.name ?? '') && !done.has(event.id));
  console.log(`[${slug}] ${todo.length} off-week singles brackets need sets`);
  await workThrough(todo, SAVE_EVERY, () => writeRows(file, rows.sort(byDate)), async ({ night, event }, count) => {
    const row = { ...await charRow(night, event), setsCheckedAt: secondsNow() };
    putRow(rows, row, 'eventId');
    console.log(`[${slug}] off week ${count}/${todo.length} ${utcDay(night.startAt)} ${night.name} · ${event.name}: `
      + `${row.sets.length} sets, ${row.games.length} games with characters`);
  });
}

// melee entrants for attendance. main nights have their events saved, so it's every melee event without a list yet. off weeks
// don't, so each gets asked about once, then marked with meleeCheckedAt
async function fillMelee({ slug, dir }) {
  const file = path.join(dir, NIGHT_FILES.melee), offFile = path.join(dir, NIGHT_FILES.offAttendance);
  const rows = readRows(file), offRows = readRows(offFile);
  const have = new Set(rows.map((row) => row.eventId));
  const missing = (events) => events.filter((event) => inGame(event, MELEE) && !have.has(event.id));
  const add = async (night, event) => {
    const row = await entrantsRow(night, event);
    rows.push(row);
    have.add(event.id);
    console.log(`[${slug}] melee ${utcDay(night.startAt)} ${night.name} · ${event.name}: ${row.entrants.length} entrants`);
  };

  const mains = readRows(path.join(dir, NIGHT_FILES.nights))
    .flatMap((night) => missing(night.events ?? []).map((event) => ({ night, event })));
  const offNights = new Map(readRows(path.join(dir, NIGHT_FILES.offNights)).map((night) => [night.id, night]));
  const unchecked = offRows.filter((row) => !row.meleeCheckedAt && offNights.has(row.tournamentId));
  console.log(`[${slug}] ${mains.length} melee events on main nights need entrants, ${unchecked.length} off weeks to check for melee`);

  await workThrough(mains, SAVE_EVERY, () => writeRows(file, rows), ({ night, event }) => add(night, event));
  const saveOffWeeks = () => {
    writeRows(file, rows);
    writeRows(offFile, offRows);
  };
  await workThrough(unchecked, SAVE_EVERY, saveOffWeeks, async (row) => {
    const night = offNights.get(row.tournamentId);
    for (const event of missing(await getEvents(night.id))) await add(night, event);
    row.meleeCheckedAt = secondsNow();
  });
}

export async function backfillSets(root = ROOT, only = null) {
  for (const series of everySeries(root).filter(({ slug }) => !only || slug === only)) {
    await fillSets(series);
    await fillOffWeekSingles(series);
    await fillMelee(series);
  }
  console.log('backfill done');
}

export function run([only], root = ROOT) {
  setRequestGap(REQUEST_GAP);
  return backfillSets(root, only);
}

asScript(import.meta.url, run);
