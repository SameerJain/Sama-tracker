// the numbers at the top of a page, its running totals and the hub's all come out of one pass, so no two can disagree.
// that pass counts a date, a bracket, a set source and a person once, however many folders or pages name them
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { attendanceRanking, dstr, isDoubles } from './compute.mjs';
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

// how a player count adds up, for its popup. each game only adds who the bigger ones didn't have, and the ids say how
// many start.gg ids became one person. lists are [{ game, entrants }] with their ids as saved, before any merging
export function peopleSums(lists, { folded = new Map(), guessed = new Map(), profiles = {}, dqNights = new Map(), dayOf = dstr } = {}) {
  const personOf = (id) => {
    const visited = new Set();
    let person = id;
    while (folded.has(person) && !visited.has(person)) {
      visited.add(person);
      person = String(folded.get(person));
    }
    return person;
  };
  const games = new Map(), ids = new Set(), accounts = new Set(), withAccount = new Set(), everyone = new Set();
  for (const { game, entrants, startAt } of lists) for (const entrant of entrants ?? []) for (const p of entrant.players ?? []) {
    const id = p.id != null ? String(p.id) : null;
    if (id == null && (entrant.name ?? p.tag) == null) continue;
    const person = id != null ? personOf(id) : 'name:' + (entrant.name ?? p.tag);
    ids.add(id ?? person);
    // merging the ids of one account or a confirmed group first, so what's left after it is the guessing
    accounts.add(id == null || guessed.has(id) ? id ?? person : String(folded.get(id) ?? id));
    everyone.add(person);
    if (startAt != null && dqNights.get(person)?.has(dayOf(startAt))) continue;
    if (!games.has(game)) games.set(game, new Set());
    games.get(game).add(person);
    if (id != null && profiles[id]) withAccount.add(person);
  }
  const counted = new Set();
  const byGame = [...games].sort((a, b) => b[1].size - a[1].size).map(([game, people]) => {
    const adds = [...people].filter((person) => !counted.has(person)).length;
    for (const person of people) counted.add(person);
    return { game, people: people.size, adds };
  });
  return { total: counted.size, byGame, ids: ids.size, sameAccount: ids.size - accounts.size, guessedGuests: accounts.size - everyone.size, dqOnly: everyone.size - counted.size, withAccount: withAccount.size };
}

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
export function wholeSeries(dir, { folded = new Map(), guessed = new Map(), profiles = {}, dqNights = new Map(), dayOf }) {
  const doubles = loadSeriesDoubles(dir, { folded }).filter((r) => r.entrants?.length || r.standings?.length);
  // the same doubles with the ids they were saved under, for the sums
  const savedDoubles = loadSeriesDoubles(dir).filter((r) => r.entrants?.length);
  const sourcesOf = (parts) => {
    const every = (file) => parts.flatMap((part) => part.folders).flatMap((folder) => readSaved(dir, folder + file));
    const hasMisc = parts.some((part) => part.misc);
    const nights = uniqueBy([...every('tournaments-events.json'), ...every('offweek-tournaments.json'), ...(hasMisc ? readSaved(dir, 'misc-tournaments.json') : [])], 'id');
    const starts = new Map(nights.map((t) => [String(t.id), t.startAt]));
    const nightOfBracket = new Map(nights.flatMap((t) => (t.events ?? []).map((e) => [String(e.id), t.id])));
    // a misc bracket's standings name players with no entrant list behind them
    const misc = hasMisc ? readSaved(dir, 'misc-standings.json').map((row) => ({ ...row, game: 'NASB', tournamentId: row.tournamentId ?? nightOfBracket.get(String(row.eventId)), entrants: row.standings ?? [] })) : [];
    const inGame = (file, game) => every(file).map((row) => ({ ...row, game }));
    const lists = [...inGame('attendance-ultimate.json', 'Ultimate'), ...inGame('attendance-side.json', 'Ultimate'), ...inGame('attendance-melee.json', 'Melee'), ...inGame('attendance-offweek.json', 'Ultimate'), ...misc]
      .map((row) => ({ ...row, startAt: row.startAt ?? starts.get(String(row.tournamentId)) })).filter((row) => row.startAt != null);
    // doubles go with their night's part, and any left over with the last part
    const ownDoubles = hasMisc ? doubles : doubles.filter((r) => starts.has(String(r.tournamentId)));
    const saved = [...every('standings.json'), ...every('offweek-standings.json')].filter((s) => s.eventId != null && s.standings?.length);
    return {
      tournaments: nights,
      rows: doublesAttendance(ownDoubles, lists, { folded, dayOf, leaveOut: dqNights }),
      brackets: [...nights.flatMap(playedBrackets), ...saved, ...ownDoubles],
      charRows: uniqueBy([...every('chars-by-event.jsonl'), ...every('offweek-chars-by-event.jsonl')].filter((r) => !isDoubles(r)), 'eventId'),
      startAtOf: (r) => r.startAt,
      dayOf,
      lists: [...lists, ...(hasMisc ? savedDoubles : savedDoubles.filter((r) => starts.has(String(r.tournamentId))))],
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
  return { sources, totals: before, parts, nights: sources.tournaments, everyone: attendanceRanking(sources.rows), sums: peopleSums(sources.lists, { folded, guessed, profiles, dqNights, dayOf }) };
}
