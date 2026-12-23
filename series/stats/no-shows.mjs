// a date someone only got DQed on isn't a night they came, and someone with nothing but those never played. it goes by
// every series and game, and by the whole date, since two tournaments on one date are one evening. a real set or a top 8
// that date keeps the night, since the winners cards name them. a night with no set either way keeps it too, since that
// isn't a DQ
import path from 'node:path';
import { NIGHT_FILES } from '../scrape/night-files.mjs';
import { readFolders, readJSON } from '../shared/files.mjs';
import { dstr } from './dates.mjs';
import { inTop8, isDq, listedPlayers, personFinder } from './entrants.mjs';

export const ENTRANT_FILES = [NIGHT_FILES.attendance, NIGHT_FILES.melee, NIGHT_FILES.offAttendance, NIGHT_FILES.side];
export const STANDINGS_FILES = [NIGHT_FILES.standings, NIGHT_FILES.offStandings];
const EVENT_LISTS = [NIGHT_FILES.nights, NIGHT_FILES.offNights];
const SET_FILES = [NIGHT_FILES.chars, NIGHT_FILES.offChars];
// the sets of brackets nobody saved them for, asked about once by series/backfill/no-shows.mjs
export const NO_SHOW_CHECKS = 'series/data/no-show-checks.json';

export const readChecks = (root) => readJSON(path.join(root, NO_SHOW_CHECKS), { checkedEvents: [], setRows: [] });

// every saved place a series names a person
export function savedActivity(dir) {
  const doubles = readJSON(path.join(dir, 'doubles.json'), { events: [] }).events;
  return {
    nights: readFolders(dir, EVENT_LISTS),
    lists: [...readFolders(dir, ENTRANT_FILES), ...doubles.filter((row) => row.entrants?.length)],
    standings: [...readFolders(dir, STANDINGS_FILES), ...doubles, ...readJSON(path.join(dir, 'misc-standings.json'), [])],
    setRows: [...readFolders(dir, SET_FILES), ...doubles.filter((row) => row.sets?.length)],
  };
}

// who only got DQed on which dates, as a map of person to dates. someone whose only other trace is a real set no list
// has, like a game the pages don't count, still played, so they keep their nights
export function dqOnlyNights({ nights = [], lists = [], standings = [], setRows = [], personOf = String, dayOf = dstr }) {
  const startOf = new Map(nights.map((t) => [String(t.id), t.startAt]));
  const dated = (rows) => rows.map((row) => {
    const at = row.startAt ?? startOf.get(String(row.tournamentId));
    return { ...row, date: at == null ? null : dayOf(at) };
  });
  const on = (person, date) => `${person}|${date}`;

  const played = new Set(), dqed = new Set(), kept = new Set();
  for (const { date, sets = [] } of dated(setRows)) for (const set of sets) {
    for (const player of [...set.wPlayers ?? [], ...set.lPlayers ?? []].filter((each) => each.id != null)) {
      const person = personOf(player.id);
      if (!isDq(set)) played.add(person);
      (isDq(set) ? dqed : kept).add(on(person, date));
    }
  }
  for (const { row, entry, player } of listedPlayers(dated(standings), (each) => each.standings)) {
    if (inTop8(entry)) kept.add(on(personOf(player.id), row.date));
  }

  const listed = new Map();
  for (const { row, player } of listedPlayers(dated(lists).filter((each) => each.date), (each) => each.entrants)) {
    const person = personOf(player.id);
    if (!listed.has(person)) listed.set(person, new Set());
    listed.get(person).add(row.date);
  }
  const out = new Map();
  for (const [person, dates] of listed) {
    const gone = [...dates].filter((date) => dqed.has(on(person, date)) && !kept.has(on(person, date)));
    if (gone.length && (gone.length < dates.size || !played.has(person))) out.set(person, new Set(gone));
  }
  return out;
}

// the same, across every series in dirs
export function loadDqNights(root, dirs, folded) {
  const activity = dirs.map(savedActivity);
  return dqOnlyNights({
    nights: activity.flatMap((each) => each.nights),
    lists: activity.flatMap((each) => each.lists),
    standings: activity.flatMap((each) => each.standings),
    setRows: [...activity.flatMap((each) => each.setRows), ...readChecks(root).setRows],
    personOf: personFinder(folded),
  });
}
