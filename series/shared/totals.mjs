// the numbers at the top of a page, its running totals and the hub's all come out of one pass, so no two can disagree.
// that pass counts a date, a bracket, a set source and a person once, however many folders or pages name them
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { attendanceRanking, isDoubles } from './compute.mjs';
import { doublesAttendance, loadSeriesDoubles } from './doubles.mjs';
import { cumulativeSnapshots } from './timeline.mjs';

// each game or format at a night is its own bracket. one with fewer than 2 entrants never ran
export const playedBrackets = (t) => (t.events ?? []).filter((e) => e.id != null && (e.numEntrants ?? 0) >= 2).map((e) => ({ eventId: e.id, startAt: e.startAt ?? t.startAt }));

// later than any night, so a sweep to here has all of it
export const ALL_OF_IT = Number.MAX_SAFE_INTEGER;
export const totalsOf = (sources) => cumulativeSnapshots({ ...sources, moments: [ALL_OF_IT] })[0];

// each part is what it adds to the ones before it, so the parts always add up to the whole
const PARTS = [
  { label: 'on and off weeks', folders: ['', 'pre-rebrand/'] },
  { label: 'Melee-only events', folders: ['melee/'] },
  { label: 'Misc. Events', folders: ['one-offs/'], misc: true },
];
const COUNTS = ['nights', 'brackets', 'sets', 'games', 'uniqueEntrants'];
const uniqueBy = (rows, key) => [...new Map(rows.map((row) => [String(row[key]), row])).values()];

function readSaved(dir, file) {
  let text;
  try {
    text = readFileSync(path.join(dir, file), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  return file.endsWith('.jsonl') ? text.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line)) : JSON.parse(text);
}

// the whole of a series, whatever a page narrows it to: every saved folder and every game
export function wholeSeries(dir, { folded = new Map(), dayOf }) {
  const doubles = loadSeriesDoubles(dir, { folded }).filter((r) => r.entrants?.length || r.standings?.length);
  const sourcesOf = (parts) => {
    const every = (file) => parts.flatMap((part) => part.folders).flatMap((folder) => readSaved(dir, folder + file));
    const hasMisc = parts.some((part) => part.misc);
    const nights = uniqueBy([...every('tournaments-events.json'), ...every('offweek-tournaments.json'), ...(hasMisc ? readSaved(dir, 'misc-tournaments.json') : [])], 'id');
    const starts = new Map(nights.map((t) => [String(t.id), t.startAt]));
    const nightOfBracket = new Map(nights.flatMap((t) => (t.events ?? []).map((e) => [String(e.id), t.id])));
    // a misc bracket's standings name players with no entrant list behind them
    const misc = hasMisc ? readSaved(dir, 'misc-standings.json').map((row) => ({ ...row, tournamentId: row.tournamentId ?? nightOfBracket.get(String(row.eventId)), entrants: row.standings ?? [] })) : [];
    const lists = [...every('attendance-ultimate.json'), ...every('attendance-melee.json'), ...every('attendance-offweek.json'), ...misc]
      .map((row) => ({ ...row, startAt: row.startAt ?? starts.get(String(row.tournamentId)) })).filter((row) => row.startAt != null);
    // doubles go with their night's part, and any left over with the last part
    const ownDoubles = hasMisc ? doubles : doubles.filter((r) => starts.has(String(r.tournamentId)));
    const saved = [...every('standings.json'), ...every('offweek-standings.json')].filter((s) => s.eventId != null && s.standings?.length);
    return {
      tournaments: nights,
      rows: doublesAttendance(ownDoubles, lists, { folded, dayOf }),
      brackets: [...nights.flatMap(playedBrackets), ...saved, ...ownDoubles],
      charRows: uniqueBy([...every('chars-by-event.jsonl'), ...every('offweek-chars-by-event.jsonl')].filter((r) => !isDoubles(r)), 'eventId'),
      startAtOf: (r) => r.startAt,
      dayOf,
    };
  };
  const sources = sourcesOf(PARTS);
  let before = Object.fromEntries(COUNTS.map((key) => [key, 0]));
  const parts = PARTS.map((part, i) => {
    const upTo = totalsOf(sourcesOf(PARTS.slice(0, i + 1)));
    const adds = Object.fromEntries(COUNTS.map((key) => [key, upTo[key] - before[key]]));
    before = upTo;
    return { label: part.label, ...adds };
  });
  return { sources, totals: before, parts, nights: sources.tournaments, everyone: attendanceRanking(sources.rows) };
}
