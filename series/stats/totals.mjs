// the numbers at the top of a page, its running totals and the hub's all come out of one pass, so no two can disagree.
// that pass counts a date, a bracket, a set source and a person once, however many folders or pages name them
import path from 'node:path';
import { cumulativeSnapshots } from './timeline.mjs';
import { readFolders, readJSON } from '../shared/files.mjs';
import { attendanceRanking } from './attendance.mjs';
import { doublesAttendance, loadSeriesDoubles } from './doubles.mjs';
import { isDoubles, personFinder } from './entrants.mjs';

// each game or format at a night is its own bracket. one with fewer than 2 entrants never ran
export const playedBrackets = (t) => (t.events ?? []).filter((event) => event.numEntrants >= 2)
  .map((event) => ({ eventId: event.id, startAt: event.startAt ?? t.startAt }));

// later than any night, so a sweep to here has all of it
export const ALL_OF_IT = Number.MAX_SAFE_INTEGER;
export const totalsOf = (sources) => cumulativeSnapshots({ ...sources, moments: [ALL_OF_IT] })[0];

// each part is what it adds to the ones before it, so the parts always add up to the whole
const PARTS = [
  { label: 'on and off weeks', folders: ['', 'pre-rebrand'] },
  { label: 'Melee-only events', folders: ['melee'] },
  { label: 'Misc. Events', folders: ['one-offs'], misc: true },
];
const LISTS = [
  { file: 'attendance-ultimate.json', game: 'Ultimate' }, { file: 'attendance-side.json', game: 'Ultimate' },
  { file: 'attendance-melee.json', game: 'Melee' }, { file: 'attendance-offweek.json', game: 'Ultimate' },
];
const COUNTS = ['nights', 'brackets', 'sets', 'games', 'uniqueEntrants'];
const uniqueBy = (rows, key) => [...new Map(rows.map((row) => [String(row[key]), row])).values()];

// how a player count adds up, for its popup. each game only adds who the bigger ones didn't have, and the ids say how
// many start.gg ids became one person. lists are [{ game, entrants }] with their ids as saved, before any merging
export function peopleSums(lists, { folded = new Map(), guessed = new Map(), profiles = {}, dqNights = new Map(), dayOf } = {}) {
  const personOf = personFinder(folded);
  const games = new Map(), ids = new Set(), accounts = new Set(), withAccount = new Set(), everyone = new Set();
  for (const { game, entrants, startAt } of lists) for (const entrant of entrants) for (const player of entrant.players) {
    const name = entrant.name ?? player.tag;
    if (player.id == null && name == null) continue;
    const id = player.id == null ? `name:${name}` : String(player.id);
    const person = personOf(id);
    ids.add(id);
    // merging the ids of one account or a confirmed group first, so what's left after it is the guessing
    accounts.add(guessed.has(id) ? id : String(folded.get(id) ?? id));
    everyone.add(person);
    if (startAt != null && dqNights.get(person)?.has(dayOf(startAt))) continue;
    if (!games.has(game)) games.set(game, new Set());
    games.get(game).add(person);
    if (profiles[id]) withAccount.add(person);
  }
  const counted = new Set();
  const byGame = [...games].sort((a, b) => b[1].size - a[1].size).map(([game, people]) => {
    const before = counted.size;
    for (const person of people) counted.add(person);
    return { game, people: people.size, adds: counted.size - before };
  });
  return {
    total: counted.size, byGame, ids: ids.size, sameAccount: ids.size - accounts.size,
    guessedGuests: accounts.size - everyone.size, dqOnly: everyone.size - counted.size, withAccount: withAccount.size,
  };
}

// what a sweep needs to count these parts of a series: every saved folder in them and every game
function sourcesOf(dir, parts, { doubles, savedDoubles, folded, dqNights, dayOf }) {
  const folders = parts.flatMap((part) => part.folders);
  // file by file, since that order decides which of two tournaments on one date gets listed first
  const read = (...files) => files.flatMap((file) => readFolders(dir, [file], folders));
  const hasMisc = parts.some((part) => part.misc);
  const readMisc = (file) => (hasMisc ? readJSON(path.join(dir, file), []) : []);
  const nights = uniqueBy([...read('tournaments-events.json', 'offweek-tournaments.json'), ...readMisc('misc-tournaments.json')], 'id');
  const startOf = new Map(nights.map((t) => [String(t.id), t.startAt]));
  const lists = [
    ...LISTS.flatMap(({ file, game }) => read(file).map((row) => ({ ...row, game }))),
    // a misc bracket's standings name players with no entrant list behind them
    ...readMisc('misc-standings.json').map((row) => ({ ...row, game: 'NASB', entrants: row.standings })),
  ].map((row) => ({ ...row, startAt: row.startAt ?? startOf.get(String(row.tournamentId)) })).filter((row) => row.startAt != null);
  // doubles go with their night's part, and any left over with the last part
  const isHere = (row) => hasMisc || startOf.has(String(row.tournamentId));
  const ownDoubles = doubles.filter(isHere);
  const standings = read('standings.json', 'offweek-standings.json').filter((row) => row.standings.length);
  const charRows = read('chars-by-event.jsonl', 'offweek-chars-by-event.jsonl').filter((row) => !isDoubles(row));
  return {
    tournaments: nights,
    rows: doublesAttendance(ownDoubles, lists, { folded, dayOf, leaveOut: dqNights }),
    brackets: [...nights.flatMap(playedBrackets), ...standings, ...ownDoubles],
    charRows: uniqueBy(charRows, 'eventId'),
    dayOf,
    lists: [...lists, ...savedDoubles.filter(isHere)],
  };
}

// the whole of a series, whatever a page narrows it to
export function wholeSeries(dir, { folded, guessed, profiles, dqNights, dayOf }) {
  const doubles = loadSeriesDoubles(dir, { folded }).filter((row) => row.entrants.length || row.standings.length);
  // the same doubles with the ids they were saved under, for the sums
  const savedDoubles = loadSeriesDoubles(dir).filter((row) => row.entrants.length);
  const options = { doubles, savedDoubles, folded, dqNights, dayOf };
  const sources = sourcesOf(dir, PARTS, options);
  let before = Object.fromEntries(COUNTS.map((key) => [key, 0]));
  const parts = PARTS.map((part, i) => {
    const upTo = totalsOf(sourcesOf(dir, PARTS.slice(0, i + 1), options));
    const adds = Object.fromEntries(COUNTS.map((key) => [key, upTo[key] - before[key]]));
    before = upTo;
    return { label: part.label, ...adds };
  });
  return {
    sources, totals: before, parts, nights: sources.tournaments, everyone: attendanceRanking(sources.rows),
    sums: peopleSums(sources.lists, { folded, guessed, profiles, dqNights, dayOf }),
  };
}
