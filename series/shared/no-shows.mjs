// a date someone only got DQed on isn't a night they came, and someone with nothing but those never played. it goes by
// every series and game, and by the whole date, since two tournaments on one date are one evening. a real set or a top 8
// that date keeps the night, since the winners cards name them. a night with no set either way keeps it too, since that
// isn't a DQ
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { dstr } from './compute.mjs';

const FOLDERS = ['', 'pre-rebrand', 'melee', 'one-offs', 'sf6', 'rivals'];
const LISTS = ['attendance-ultimate.json', 'attendance-melee.json', 'attendance-offweek.json', 'attendance-side.json'];
const STANDINGS = ['standings.json', 'offweek-standings.json'];
const SETS = ['chars-by-event.jsonl', 'offweek-chars-by-event.jsonl'];
// the sets of brackets nobody saved them for, asked about once by series/backfill-no-shows.mjs
export const NO_SHOW_CHECKS = 'research_notes/no-show-checks.json';

function read(file, fallback = []) {
  if (!existsSync(file)) return fallback;
  const text = readFileSync(file, 'utf8');
  return file.endsWith('.jsonl') ? text.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line)) : JSON.parse(text);
}

export const readChecks = (root) => read(path.join(root, NO_SHOW_CHECKS), { checkedEvents: [], setRows: [] });

// every saved place a series names a person
export function savedActivity(dir) {
  const every = (files) => FOLDERS.flatMap((folder) => files.flatMap((file) => read(path.join(dir, folder, file))));
  const doubles = read(path.join(dir, 'doubles.json'), { events: [] }).events ?? [];
  return {
    nights: FOLDERS.flatMap((folder) => [...read(path.join(dir, folder, 'tournaments-events.json')), ...read(path.join(dir, folder, 'offweek-tournaments.json'))]),
    lists: [...every(LISTS), ...doubles.filter((row) => row.entrants?.length)],
    standings: [...every(STANDINGS), ...doubles, ...read(path.join(dir, 'misc-standings.json'))],
    setRows: [...every(SETS), ...doubles.filter((row) => row.sets?.length)],
  };
}

// all of a person's accounts answer to one id, so everything here is about the person and never one account of theirs
export const personFinder = (folded = new Map()) => (id) => {
  const visited = new Set();
  let person = String(id);
  while (folded.has(person) && !visited.has(person)) {
    visited.add(person);
    person = String(folded.get(person));
  }
  return person;
};

// who only got DQed on which dates, as a map of person to dates. someone whose only other trace is a real set no list
// has, like a game the pages don't count, still played, so they keep their nights
export function dqOnlyNights({ nights = [], lists = [], standings = [], setRows = [], personOf = String, dayOf = dstr }) {
  const startOf = new Map(nights.map((t) => [String(t.id), t.startAt]));
  const dateOf = (row) => {
    const at = row.startAt ?? startOf.get(String(row.tournamentId));
    return at == null ? null : dayOf(at);
  };
  const on = (person, date) => `${person}|${date}`;
  const listed = new Map(), dq = new Set(), kept = new Set(), played = new Set();
  for (const row of lists) {
    const date = dateOf(row);
    if (date == null) continue;
    for (const entrant of row.entrants ?? []) for (const p of entrant.players ?? []) {
      if (p.id == null) continue;
      const person = personOf(p.id);
      if (!listed.has(person)) listed.set(person, new Set());
      listed.get(person).add(date);
    }
  }
  for (const row of setRows) {
    const date = dateOf(row);
    for (const set of row.sets ?? []) {
      const isDq = set.dq || set.wScore === -1 || set.lScore === -1;
      for (const p of [...(set.wPlayers ?? []), ...(set.lPlayers ?? [])]) {
        if (p.id == null) continue;
        const person = personOf(p.id);
        if (isDq) dq.add(on(person, date));
        else {
          kept.add(on(person, date));
          played.add(person);
        }
      }
    }
  }
  for (const row of standings) {
    const date = dateOf(row);
    for (const s of row.standings ?? []) {
      if (s.placement < 1 || s.placement > 8) continue;
      for (const p of s.players ?? []) if (p.id != null) kept.add(on(personOf(p.id), date));
    }
  }
  const out = new Map();
  for (const [person, dates] of listed) {
    const gone = [...dates].filter((date) => dq.has(on(person, date)) && !kept.has(on(person, date)));
    if (!gone.length || (gone.length === dates.size && played.has(person))) continue;
    out.set(person, new Set(gone));
  }
  return out;
}

// the same, across every series in dirs
export function loadDqNights(root, dirs, folded = new Map()) {
  const activity = dirs.map(savedActivity);
  return dqOnlyNights({
    nights: activity.flatMap((each) => each.nights),
    lists: activity.flatMap((each) => each.lists),
    standings: activity.flatMap((each) => each.standings),
    setRows: [...activity.flatMap((each) => each.setRows), ...readChecks(root).setRows],
    personOf: personFinder(folded),
  });
}
