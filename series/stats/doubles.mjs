// each doubles bracket a series ran, put together from every saved file that knows something about it
import path from 'node:path';
import { readFolders, readJSON, SMASH_FOLDERS } from '../shared/files.mjs';
import { dstr } from './dates.mjs';
import { byDate, canonicalPlayers, doublesTeams, teamOf } from './doubles-teams.mjs';

const DOUBLES_RE = /doubles|dubs|2v2/i;
const GAMES = new Map([[1, 'Melee'], [1386, 'Ultimate']]);

// a pooled off-week list only belongs to one event when it names just one
function eventAttendance(row) {
  if (row.eventId == null && row.eventIds?.length === 1) return { ...row, eventId: row.eventIds[0], eventName: row.events?.[0] };
  return row;
}

export function readDoublesSources(dir) {
  // the other games' folders never have doubles in them
  const read = (...files) => files.flatMap((file) => readFolders(dir, [file], SMASH_FOLDERS));
  const saved = readJSON(path.join(dir, 'doubles.json'), {});
  return {
    tournaments: [...saved.tournaments ?? [], ...read('tournaments.json', 'offweek-tournaments.json', 'tournaments-events.json')],
    standings: read('standings.json', 'offweek-standings.json'),
    sets: read('chars-by-event.jsonl', 'offweek-chars-by-event.jsonl'),
    entrants: read('attendance-ultimate.json', 'attendance-melee.json', 'attendance-offweek.json')
      .map(eventAttendance).filter((row) => row.eventId != null),
    saved: saved.events ?? [],
  };
}

function gameIdOf(event) {
  const id = event.videogame?.id ?? event.gameId;
  if (id != null) return GAMES.has(Number(id)) ? Number(id) : null;
  const name = event.game ?? event.videogame?.displayName ?? '';
  if (/melee/i.test(name)) return 1;
  return /ultimate/i.test(name) ? 1386 : null;
}

// the same entry in several files is one, with the later files' fields over the earlier ones'
function mergeList(rows, field, keyOf) {
  const entries = new Map();
  for (const row of rows) for (const entry of row[field] ?? []) {
    const key = keyOf(entry);
    if (key != null) entries.set(key, { ...entries.get(key), ...entry });
  }
  return [...entries.values()];
}

// what each event is, by id, from the nights that list it and from what was saved about it. old standings and the backfill
// can know an event missing from the tournament snapshot
function everyEvent(tournaments, rowsOf) {
  const events = new Map();
  const add = (t, event) => {
    const known = events.get(String(event.id));
    events.set(String(event.id), { t: { ...known?.t, ...t }, event: { ...known?.event, ...event } });
  };
  for (const t of tournaments) for (const event of t.events ?? []) if (event.id != null) add(t, event);
  for (const [id, rows] of rowsOf) {
    const known = events.get(id);
    const saved = Object.assign({}, ...rows);
    const tournament = tournaments.find((t) => String(t.id) === String(saved.tournamentId));
    add({
      id: saved.tournamentId, name: saved.tournamentName, slug: saved.tournamentSlug ?? saved.slug, startAt: saved.startAt,
      ...tournament, ...known?.t,
    }, {
      id: saved.eventId, name: saved.eventName, slug: saved.eventSlug, gameId: saved.gameId, game: saved.game,
      startAt: saved.startAt, numEntrants: saved.numEntrants, ...known?.event,
    });
  }
  return events;
}

const teamsNamed = (row) => [
  ...row.standings ?? [], ...row.entrants ?? [],
  ...(row.sets ?? []).flatMap((set) => [{ players: set.wPlayers }, { players: set.lPlayers }]),
];

// one event as the page and its doubles.json download have it
function doublesRow(t, event, rows, folded) {
  const gameId = gameIdOf(event);
  const isTeams = DOUBLES_RE.test(event.name ?? '') || rows.flatMap(teamsNamed).some((team) => team.players?.length > 1);
  if (gameId == null || !isTeams) return null;

  const teamKey = (entry) => teamOf(entry, gameId, folded).id ?? entry.name;
  const fold = (players) => canonicalPlayers(players, folded);
  const final = rows.filter((row) => !row.projected);
  const standings = mergeList(final, 'standings', teamKey)
    .filter((standing) => Number.isInteger(standing.placement) && standing.placement >= 1)
    .map((standing) => teamOf(standing, gameId, folded)).sort((a, b) => a.placement - b.placement || a.name.localeCompare(b.name));
  const sets = mergeList(rows, 'sets', (set) => (set.id == null ? null : String(set.id)))
    .filter((set) => set.wPlayers?.length > 1 && set.lPlayers?.length > 1)
    .map((set) => ({ ...set, wPlayers: fold(set.wPlayers), lPlayers: fold(set.lPlayers) }));
  const entrants = mergeList(rows, 'entrants', teamKey).map((entrant) => ({ ...entrant, players: fold(entrant.players) }));
  const winners = standings.filter((standing) => standing.placement === 1);
  const row = {
    eventId: event.id, eventName: event.name ?? '', eventSlug: event.slug ?? null,
    eventUrl: event.slug ? `https://www.start.gg/${event.slug}` : null,
    tournamentId: t.id ?? null, tournamentName: t.name ?? '', tournamentSlug: t.slug ?? null,
    startAt: event.startAt ?? t.startAt ?? null, endAt: t.endAt ?? null,
    gameId, game: GAMES.get(gameId), numEntrants: event.numEntrants ?? null,
    standings, winners: winners.length === 1 ? winners : [], sets, entrants,
    standingsCollected: final.some((source) => Array.isArray(source.standings)),
    setsCollected: rows.some((source) => Array.isArray(source.sets)),
    entrantsCollected: rows.some((source) => Array.isArray(source.entrants)),
    recordedSets: sets.length, status: standings.length || sets.length ? 'Saved results' : 'No saved results',
  };
  return { ...row, teamRecords: doublesTeams([row]) };
}

export function extractDoubles({ tournaments = [], standings = [], sets = [], entrants = [], saved = [] }, folded) {
  const known = [...standings, ...sets, ...entrants, ...saved].filter((row) => row.eventId != null);
  const rowsOf = Map.groupBy(known, (row) => String(row.eventId));
  return [...everyEvent(tournaments, rowsOf)]
    .map(([id, { t, event }]) => doublesRow(t, event, rowsOf.get(id) ?? [], folded))
    .filter(Boolean).sort(byDate);
}

export const loadSeriesDoubles = (dir, { folded } = {}) => extractDoubles(readDoublesSources(dir), folded);

// everyone there each date, doubles on top of the rows a page already has. leaveOut has the dates someone only got DQed on
export function doublesAttendance(rows, otherRows, { folded, dayOf = dstr, leaveOut = new Map() } = {}) {
  const nights = new Map();
  for (const row of [...otherRows, ...rows.filter((each) => each.entrants.length)]) {
    const date = row.startAt == null ? null : dayOf(row.startAt);
    const key = date ?? `tournament:${row.tournamentId}`;
    if (!nights.has(key)) {
      const { eventId, tournamentId, startAt = null } = row;
      nights.set(key, { eventId, tournamentId, startAt, date, entrants: new Map() });
    }
    const { entrants } = nights.get(key);
    for (const entrant of row.entrants) for (const player of canonicalPlayers(entrant.players, folded)) {
      const id = player.id ?? `name:${player.tag}`;
      if (!entrants.has(id) && !leaveOut.get(id)?.has(date)) entrants.set(id, { name: player.tag, players: [player] });
    }
  }
  return [...nights.values()].map((night) => ({ ...night, entrants: [...night.entrants.values()] })).sort(byDate);
}
