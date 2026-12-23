// the files one set of nights is saved as, and how new rows go in beside old ones
import fs from 'node:fs';
import path from 'node:path';
import { readJSON, readJSONL, readRows, writeJSON, writeJSONL, writeRows } from '../shared/files.mjs';
import { byDate, byStart } from '../stats/dates.mjs';

export const NIGHT_FILES = {
  nights: 'tournaments-events.json',
  standings: 'standings.json',
  attendance: 'attendance-ultimate.json',
  melee: 'attendance-melee.json',
  side: 'attendance-side.json',
  offNights: 'offweek-tournaments.json',
  offAttendance: 'attendance-offweek.json',
  offStandings: 'offweek-standings.json',
  chars: 'chars-by-event.jsonl',
  offChars: 'offweek-chars-by-event.jsonl',
};
// an entrant list has no date of its own, so these stay in the order they were saved
const UNDATED = new Set(['attendance', 'melee', 'side', 'offAttendance']);

// a list for each file, with nothing in it yet
export const noNights = () => Object.fromEntries(Object.keys(NIGHT_FILES).map((key) => [key, []]));

export const readNights = (dir) => Object.fromEntries(
  Object.entries(NIGHT_FILES).map(([key, name]) => [key, readRows(path.join(dir, name))]));

// a file with nothing in it isn't written, so a folder only has the files its nights use
export function saveNights(dir, out) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [key, name] of Object.entries(NIGHT_FILES)) {
    const file = path.join(dir, name);
    if (!out[key].length && !fs.existsSync(file)) continue;
    writeRows(file, UNDATED.has(key) ? out[key] : out[key].sort(byDate));
  }
}

// everything saved for one night, so a rescrape replaces it
export function dropNight(out, id) {
  for (const key of Object.keys(NIGHT_FILES)) out[key] = out[key].filter((row) => (row.tournamentId ?? row.id) !== id);
}

// in its old one's place, or at the end when it's new
export function putRow(rows, row, key) {
  const at = rows.findIndex((each) => each[key] === row[key]);
  if (at < 0) rows.push(row);
  else rows[at] = row;
}

const hasResults = (row) => (row?.standings ?? row?.entrants ?? row?.sets ?? []).length > 0;
// start.gg can answer short or empty, so a fresh row with nothing in it never replaces a saved one that had something
export function mergeRows(saved, fresh, key) {
  const rows = new Map(saved.map((row) => [row[key], row]));
  for (const row of fresh) if (hasResults(row) || !hasResults(rows.get(row[key]))) rows.set(row[key], row);
  return [...rows.values()];
}

// one event per line, by date
export const mergeJsonl = (file, fresh) => writeJSONL(file, mergeRows(readJSONL(file), fresh, 'eventId').sort(byDate));

// a night scraped again takes its old one's place
const lastOfEach = (nights) => [...new Map(nights.map((night) => [night.id, night])).values()];
const withoutEvents = ({ events, ...night }) => night;

// tournaments.json has no events. it lists what a scan found whether or not it's been scraped, and keeps anything only a
// night's first scrape had, like owner
function mergeTournaments(file, saved, fresh, found) {
  const scraped = new Map(fresh.nights.map((night) => [night.id, withoutEvents(night)]));
  // a series without one gets its list from its nights
  const listed = readJSON(file, saved.nights.map(withoutEvents));
  const tournaments = lastOfEach([...scraped.values(), ...listed, ...found]);
  writeJSON(file, tournaments.map((night) => ({ ...night, ...scraped.get(night.id) })).sort(byStart));
}

// what a run scraped goes in beside what was saved. a file with nothing new for it stays as it is
export function addNights(dir, fresh, found) {
  const saved = readNights(dir);
  const fileOf = (key) => path.join(dir, NIGHT_FILES[key]);
  const merge = (key, id = 'eventId') => mergeRows(saved[key], fresh[key], id);
  mergeTournaments(path.join(dir, 'tournaments.json'), saved, fresh, found);
  writeJSON(fileOf('nights'), lastOfEach([...saved.nights, ...fresh.nights]).sort(byStart));
  writeJSON(fileOf('standings'), merge('standings').sort(byStart));
  for (const key of ['attendance', 'melee', 'side']) if (fresh[key].length) writeJSON(fileOf(key), merge(key));
  if (fresh.offNights.length) {
    writeJSON(fileOf('offNights'), lastOfEach([...saved.offNights, ...fresh.offNights]).sort(byStart));
    writeJSON(fileOf('offAttendance'), merge('offAttendance', 'tournamentId'));
  }
  if (fresh.offStandings.length) writeJSON(fileOf('offStandings'), merge('offStandings', 'tournamentId').sort(byStart));
  // off-week singles have a file of their own, so they reach the rivalries and never the character stats
  for (const key of ['chars', 'offChars']) if (fresh[key].length) mergeJsonl(fileOf(key), fresh[key]);
  if (fresh.chars.length) {
    const progressFile = path.join(dir, 'chars-progress.json');
    const scraped = Object.fromEntries(fresh.chars.map((row) => [row.eventId, true]));
    writeJSON(progressFile, { ...readJSON(progressFile, {}), ...scraped });
  }
}
