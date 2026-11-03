// shared player totals come from saved research, before any view or generated download narrows it
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { attendanceNights, attendanceRanking, dstr, isDoubles, mostUsedChars, nightsAttended, winnersFromStandings } from './compute.mjs';
import { loadSeriesDoubles } from './doubles.mjs';

// same as nights.mjs, without importing its scraper and request queue
const MAIN_BRACKET_RE = /ultimate:? singles|^smash ultimate$/i;
const OFFWEEK_SINGLES_RE = /ultimate:? singles|off week singles|^smash ultimate$/i;
const NOT_SINGLES_RE = /redemption|gentleman|anything/i;
const dayOf = (ts) => new Date(ts * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const byDate = (a, b) => a.startAt - b.startAt || (a.id ?? a.eventId) - (b.id ?? b.eventId);

function readSaved(dir, file, fallback = []) {
  let text;
  try {
    text = readFileSync(path.join(dir, file), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
  return file.endsWith('.jsonl')
    ? text.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line))
    : JSON.parse(text);
}

function unique(rows, key) {
  const seen = new Set();
  return rows.filter((row) => {
    const id = String(row[key]);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function loadSeriesPlayers(dir, { folded = new Map(), dqNights = new Map() } = {}) {
  const dirs = [dir, path.join(dir, 'pre-rebrand')];
  const read = (file) => dirs.flatMap((folder) => readSaved(folder, file));
  const savedTournaments = unique(dirs.flatMap((folder) => [
    ...(readSaved(folder, 'tournaments-events.json', null) ?? readSaved(folder, 'tournaments.json')),
    ...readSaved(folder, 'offweek-tournaments.json'),
  ]), 'id').sort(byDate);
  const tournamentOf = new Map(savedTournaments.map((t) => [String(t.id), t]));
  const included = (row) => tournamentOf.has(String(row.tournamentId));
  const dated = (row) => ({ ...row, startAt: row.startAt ?? tournamentOf.get(String(row.tournamentId)).startAt });
  const ultimate = (row) => row.game == null || row.game === 'Ultimate';
  const main = (row) => ultimate(row) && !/redemption/i.test(row.eventName) && MAIN_BRACKET_RE.test(row.eventName);
  const mainStandings = read('standings.json');
  const offStandings = read('offweek-standings.json');
  const savedStandings = unique([
    ...mainStandings.filter(main),
    ...offStandings.filter((row) => ultimate(row) && !/redemption/i.test(row.eventName)),
  ].filter(included), 'eventId').map(dated).sort(byDate);
  const singles = (row, re) => row.game === 'Ultimate' && !isDoubles(row) && !NOT_SINGLES_RE.test(row.eventName) && re.test(row.eventName);
  const mainCharRows = read('chars-by-event.jsonl').filter(included);
  const offCharRows = read('offweek-chars-by-event.jsonl').filter(included);
  const doubleRows = loadSeriesDoubles(dir, { folded }).filter(included).filter((r) => r.entrants?.length);
  const bracketRows = [...read('attendance-ultimate.json'), ...read('attendance-offweek.json'), ...doubleRows].filter(included).map(dated).sort(byDate);
  // brackets that count who was there and nothing else: melee, and side brackets like redemption
  const meleeRows = [...read('attendance-melee.json'), ...read('attendance-side.json')].filter(included).map(dated).sort(byDate);
  const doublesEvents = new Set([...mainStandings, ...offStandings, ...mainCharRows, ...offCharRows, ...bracketRows]
    .filter((row) => row.eventId != null && isDoubles(row)).map((row) => String(row.eventId)));
  const standings = savedStandings.filter((row) => !doublesEvents.has(String(row.eventId)) && !isDoubles(row));
  const charRows = unique([
    ...mainCharRows.filter((row) => singles(row, MAIN_BRACKET_RE)),
    ...offCharRows.filter((row) => singles(row, OFFWEEK_SINGLES_RE)),
  ].filter((row) => !doublesEvents.has(String(row.eventId))), 'eventId').map(dated).sort(byDate);

  const aliases = new Map();
  const foldPlayers = (players = [], name) => players.map((p) => {
    const id = p.id == null ? p.id : folded.get(String(p.id)) ?? String(p.id);
    if (id != null) {
      if (!aliases.has(id)) aliases.set(id, new Set());
      for (const tag of [p.tag, players.length === 1 ? name : null]) if (tag) aliases.get(id).add(tag);
    }
    return { ...p, id };
  });
  for (const row of [...bracketRows, ...meleeRows]) {
    row.entrants = row.entrants.map((e) => ({ ...e, players: foldPlayers(e.players, e.name) }));
  }
  for (const row of savedStandings) {
    row.standings = row.standings.map((s) => ({ ...s, players: foldPlayers(s.players, s.name) }));
  }
  for (const row of charRows) {
    for (const key of ['games', 'sets']) {
      row[key] = (row[key] ?? []).map((s) => ({ ...s, wPlayers: foldPlayers(s.wPlayers), lPlayers: foldPlayers(s.lPlayers) }));
    }
  }

  // membership keeps each original tournament id; attendance alone merges the date
  // a date someone only got DQed on isn't a night they came
  const played = (row) => ({ ...row, entrants: row.entrants.map((e) => ({ ...e, players: (e.players ?? []).filter((p) => !dqNights.get(String(p.id))?.has(dayOf(row.startAt))) })).filter((e) => e.players.length) });
  const tournamentRows = [...bracketRows, ...meleeRows].map(played).sort(byDate);
  const entrantRows = nightsAttended(bracketRows.map(played), meleeRows.map(played), (tid) => dayOf(tournamentOf.get(String(tid)).startAt));
  const attendance = attendanceRanking(entrantRows).map((p) => ({ id: p.id, tag: p.tag, eventsEntered: p.events }));
  const used = mostUsedChars(charRows.flatMap((row) => row.games));
  const winners = winnersFromStandings(standings).map((w) => ({
    id: w.id, tag: w.tag, aliases: [...new Set([...w.names, ...(aliases.get(w.id) ?? [])])],
    wins: w.wins, top8: w.top8, seconds: w.seconds, thirds: w.thirds, fourths: w.fourths, fifths: w.fifths, sevenths: w.sevenths,
    first: dstr(w.firstDate), last: dstr(w.lastDate), mostUsedCharacter: used[w.id] ?? null,
  }));
  const winnerOf = new Map();
  for (const row of standings) {
    const w = row.standings.find((s) => s.placement === 1);
    if (w) winnerOf.set(String(row.tournamentId), { tag: w.players?.[0]?.tag ?? w.name });
  }
  const tournaments = savedTournaments.map((t) => ({
    ...t, date: dayOf(t.startAt), url: 'https://www.start.gg/' + t.slug, attendees: t.numAttendees,
    winner: winnerOf.get(String(t.id)) ?? null,
  }));
  const crowds = attendanceNights(savedTournaments, [...bracketRows, ...meleeRows], dayOf);
  // event id -> [event slug, tournament id]. a set's page only opens under its event's path, and off-week
  // tournaments keep no events list, so theirs come from the standings
  const eventSlugs = {};
  for (const t of savedTournaments) for (const e of t.events ?? []) if (e.slug) eventSlugs[e.id] = [e.slug, t.id];
  for (const s of [...mainStandings, ...offStandings]) if (s.eventSlug) eventSlugs[s.eventId] = [s.eventSlug, s.tournamentId];
  return { tournaments, crowds, entrantRows, tournamentRows, standings, charRows, winners, attendance, eventSlugs, retention: { distinctPlayers: attendance.length } };
}
