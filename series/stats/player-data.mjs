// another series' players, for the card about who plays in both: who won, who came, and the nights behind each number. it
// goes by everything saved, before any view narrows it
import path from 'node:path';
import { MAIN_BRACKET_RE } from '../shared/brackets.mjs';
import { readFolders, readJSON } from '../shared/files.mjs';
import { attendanceRanking, nightsAttended } from './attendance.mjs';
import { byDate, dstr } from './dates.mjs';
import { loadSeriesDoubles } from './doubles.mjs';
import { isDoubles } from './entrants.mjs';
import { winnersFromStandings } from './winners.mjs';

// melee-only nights and casual one-offs are pages of their own
const FOLDERS = ['', 'pre-rebrand'];
const isMainGame = (row) => (row.game ?? 'Ultimate') === 'Ultimate' && !/redemption/i.test(row.eventName);

// the first of each wins, so a series' own files go ahead of its older ones
function uniqueBy(rows, key) {
  const seen = new Set();
  return rows.filter((row) => !seen.has(String(row[key])) && seen.add(String(row[key])));
}

const savedNights = (dir) => uniqueBy(FOLDERS.map((folder) => path.join(dir, folder)).flatMap((folder) => [
  ...readJSON(path.join(folder, 'tournaments-events.json')) ?? readJSON(path.join(folder, 'tournaments.json'), []),
  ...readJSON(path.join(folder, 'offweek-tournaments.json'), []),
]), 'id').sort(byDate);

export function loadSeriesPlayers(dir, { folded = new Map(), dqNights = new Map() } = {}) {
  const read = (...files) => readFolders(dir, files, FOLDERS);
  const tournaments = savedNights(dir);
  const startOf = new Map(tournaments.map((t) => [String(t.id), t.startAt]));
  const atNights = (rows) => rows.filter((row) => startOf.has(String(row.tournamentId)))
    .map((row) => ({ ...row, startAt: row.startAt ?? startOf.get(String(row.tournamentId)) })).sort(byDate);

  // every name someone played under, by the id their accounts fold into
  const aliases = new Map();
  const foldPlayers = (entry) => ({
    ...entry,
    players: (entry.players ?? []).map((player) => {
      if (player.id == null) return player;
      const id = folded.get(String(player.id)) ?? String(player.id);
      if (!aliases.has(id)) aliases.set(id, new Set());
      for (const name of [player.tag, entry.players.length === 1 && entry.name]) if (name) aliases.get(id).add(name);
      return { ...player, id };
    }),
  });
  const foldEntrants = (rows) => atNights(rows).map((row) => ({ ...row, entrants: row.entrants.map(foldPlayers) }));

  const doubles = loadSeriesDoubles(dir, { folded }).filter((row) => row.entrants.length);
  const brackets = foldEntrants([...read('attendance-ultimate.json'), ...read('attendance-offweek.json'), ...doubles]);
  // these say who was there and nothing else
  const others = foldEntrants([...read('attendance-melee.json'), ...read('attendance-side.json')]);

  const mainStandings = read('standings.json').filter((row) => isMainGame(row) && MAIN_BRACKET_RE.test(row.eventName));
  const offWeekStandings = read('offweek-standings.json').filter(isMainGame);
  const results = atNights(uniqueBy([...mainStandings, ...offWeekStandings], 'eventId'))
    .map((row) => ({ ...row, standings: row.standings.map(foldPlayers) }));
  // a bracket called singles is still doubles if any file has teams in it
  const evidence = [...results, ...read('chars-by-event.jsonl', 'offweek-chars-by-event.jsonl'), ...brackets];
  const doublesEvents = new Set(evidence.filter(isDoubles).map((row) => String(row.eventId)));
  const standings = results.filter((row) => !doublesEvents.has(String(row.eventId)));

  // a date someone only got DQed on isn't a night they came
  const withoutNoShows = (rows) => rows.map((row) => ({
    ...row,
    entrants: row.entrants.map((entrant) => ({
      ...entrant, players: entrant.players.filter((player) => !dqNights.get(player.id)?.has(dstr(row.startAt))),
    })).filter((entrant) => entrant.players.length),
  }));
  const dateOf = (tournamentId) => dstr(startOf.get(String(tournamentId)));
  const entrantRows = nightsAttended(withoutNoShows(brackets), withoutNoShows(others), dateOf);
  return {
    tournaments, entrantRows, standings,
    attendance: attendanceRanking(entrantRows).map(({ id, tag, events }) => ({ id, tag, eventsEntered: events })),
    winners: winnersFromStandings(standings).map(({ id, tag, names, wins, top8 }) => ({
      id, tag, aliases: [...new Set([...names, ...aliases.get(id) ?? []])], wins, top8,
    })),
  };
}
