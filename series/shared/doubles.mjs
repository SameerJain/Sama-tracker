import { readFileSync } from 'node:fs';
import path from 'node:path';
import { card, dstr, esc, scrollTable } from './page.mjs';

const DOUBLES_RE = /doubles|dubs|2v2/i;
const GAMES = new Map([[1, 'Melee'], [1386, 'Ultimate']]);
const byDate = (a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity)
  || String(a.eventId).localeCompare(String(b.eventId), 'en', { numeric: true });
const dateOf = (ts) => new Date(ts * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

function readSaved(dir, file, fallback = []) {
  try {
    const text = readFileSync(path.join(dir, file), 'utf8');
    return file.endsWith('.jsonl') ? text.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line)) : JSON.parse(text);
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

// a pooled off-week list only belongs to one event when it names just one
function eventAttendance(row) {
  if (row.eventId != null) return row;
  if (row.eventIds?.length === 1) return { ...row, eventId: row.eventIds[0], eventName: row.events?.[0] };
  return null;
}

function readDoublesSources(dir) {
  const folders = ['', 'pre-rebrand', 'melee', 'one-offs'].map((folder) => path.join(dir, folder));
  const read = (file) => folders.flatMap((folder) => readSaved(folder, file));
  const saved = readSaved(dir, 'doubles.json', { events: [], tournaments: [] });
  return {
    tournaments: [...(saved.tournaments ?? []), ...read('tournaments.json'), ...read('offweek-tournaments.json'), ...read('tournaments-events.json')],
    standings: [...read('standings.json'), ...read('offweek-standings.json')],
    sets: [...read('chars-by-event.jsonl'), ...read('offweek-chars-by-event.jsonl')],
    entrants: [...read('attendance-ultimate.json'), ...read('attendance-melee.json'), ...read('attendance-offweek.json')].map(eventAttendance).filter(Boolean),
    saved: Array.isArray(saved) ? saved : saved.events ?? [],
  };
}

function canonicalPlayers(players = [], folded = new Map()) {
  const seen = new Set();
  return players.filter(Boolean).map((p) => {
    let id = p.id == null ? null : String(p.id);
    const visited = new Set();
    while (id != null && folded.has(id) && !visited.has(id)) {
      visited.add(id);
      id = String(folded.get(id));
    }
    return { ...p, id, tag: p.tag ?? p.gamerTag ?? null };
  }).filter((p) => {
    const key = p.id ?? (p.tag ? `name:${p.tag}` : null);
    if (key == null || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => String(a.id ?? a.tag).localeCompare(String(b.id ?? b.tag), 'en', { numeric: true }));
}

function teamOf(entry, gameId, folded) {
  const players = canonicalPlayers(entry.players, folded);
  const playerIds = players.map((p) => p.id);
  // names without ids can be shown, but aren't enough to merge teams across events
  const id = players.length > 1 && playerIds.every((pid) => pid != null) ? `${gameId}:${playerIds.join('+')}` : null;
  return { ...entry, id, players, playerIds, name: entry.name || players.map((p) => p.tag || p.id).join(' / ') || 'Team not named' };
}

function gameIdOf(event) {
  const id = event.videogame?.id ?? event.gameId;
  if (id != null) return GAMES.has(Number(id)) ? Number(id) : null;
  const name = event.game ?? event.videogame?.displayName ?? '';
  if (/melee/i.test(name)) return 1;
  if (/ultimate/i.test(name)) return 1386;
  return null;
}

function mergeList(rows, field, key) {
  const entries = new Map();
  for (const row of rows) for (const entry of row[field] ?? []) {
    const id = key(entry);
    if (id == null) continue;
    entries.set(id, { ...entries.get(id), ...entry });
  }
  return [...entries.values()];
}

function extractDoubles(tournaments, standings = [], sets = [], { folded = new Map(), saved = [], entrants = [] } = {}) {
  if (!Array.isArray(saved)) saved = saved.events ?? [];
  const evidence = new Map();
  for (const row of [...standings, ...sets, ...entrants, ...saved]) {
    if (row.eventId == null) continue;
    const key = String(row.eventId);
    if (!evidence.has(key)) evidence.set(key, []);
    evidence.get(key).push(row);
  }
  const events = new Map();
  const add = (t, e) => {
    if (e.id == null) return;
    const key = String(e.id);
    const prior = events.get(key);
    events.set(key, { t: { ...prior?.t, ...t }, e: { ...prior?.e, ...e } });
  };
  for (const t of tournaments) for (const e of t.events ?? []) add(t, e);
  // old standings and the backfill can know an event missing from the tournament snapshot
  for (const [key, rows] of evidence) {
    const known = events.get(key);
    const metadata = Object.assign({}, ...rows);
    const tournament = tournaments.find((t) => String(t.id) === String(metadata.tournamentId));
    add({ id: metadata.tournamentId, name: metadata.tournamentName, slug: metadata.tournamentSlug ?? metadata.slug, startAt: metadata.startAt, ...tournament, ...known?.t }, {
      id: metadata.eventId, name: metadata.eventName, slug: metadata.eventSlug, gameId: metadata.gameId,
      game: metadata.game, startAt: metadata.startAt, numEntrants: metadata.numEntrants, ...known?.e,
    });
  }

  const out = [];
  for (const [key, { t, e }] of events) {
    const sources = [...(evidence.get(key) ?? [])];
    // embedded saved results are evidence too; event state alone never is
    if (e.standings || e.sets || e.entrants) sources.unshift({ ...e, eventId: e.id });
    const gameId = gameIdOf(e);
    if (gameId == null) continue;
    const teams = sources.flatMap((r) => [...(r.standings ?? []), ...(r.entrants ?? []), ...(r.sets ?? []).flatMap((s) => [{ players: s.wPlayers }, { players: s.lPlayers }])]);
    if (!DOUBLES_RE.test(e.name ?? '') && !teams.some((team) => team.players?.length > 1)) continue;
    const finalSources = sources.filter((r) => !r.projected);
    const placed = mergeList(finalSources, 'standings', (s) => {
      const team = teamOf(s, gameId, folded);
      return team.id ?? s.name;
    }).filter((s) => Number.isInteger(s.placement) && s.placement >= 1)
      .map((s) => teamOf(s, gameId, folded)).sort((a, b) => a.placement - b.placement || a.name.localeCompare(b.name));
    const results = mergeList(sources, 'sets', (s) => s.id == null ? null : String(s.id))
      .filter((s) => s.wPlayers?.length > 1 && s.lPlayers?.length > 1)
      .map((s) => ({ ...s, wPlayers: canonicalPlayers(s.wPlayers, folded), lPlayers: canonicalPlayers(s.lPlayers, folded) }));
    const entrySources = sources.filter((s) => Array.isArray(s.entrants));
    const entries = mergeList(entrySources, 'entrants', (s) => teamOf(s, gameId, folded).id ?? s.name)
      .map((s) => ({ ...s, players: canonicalPlayers(s.players, folded) }));
    const winners = placed.filter((s) => s.placement === 1);
    const row = {
      eventId: e.id, eventName: e.name ?? '', eventSlug: e.slug ?? null,
      eventUrl: e.slug ? `https://www.start.gg/${e.slug.replace(/^\//, '')}` : null,
      tournamentId: t.id ?? null, tournamentName: t.name ?? '', tournamentSlug: t.slug ?? null,
      startAt: e.startAt ?? t.startAt ?? null, endAt: t.endAt ?? null,
      gameId, game: GAMES.get(gameId), numEntrants: e.numEntrants ?? null,
      standings: placed, winners: winners.length === 1 ? winners : [], sets: results, entrants: entries,
      standingsCollected: finalSources.some((s) => Array.isArray(s.standings)),
      setsCollected: sources.some((s) => Array.isArray(s.sets)), entrantsCollected: entrySources.length > 0,
      recordedSets: results.length,
      status: placed.length || results.length ? 'Saved results' : 'No saved results',
    };
    row.teamRecords = doublesTeams([row]);
    out.push(row);
  }
  return out.sort(byDate);
}

function doublesTeams(rows) {
  const teams = new Map();
  const events = new Set();
  const get = (entry, row) => {
    const team = teamOf(entry, row.gameId, new Map());
    if (!team.id) return null;
    if (!teams.has(team.id)) teams.set(team.id, {
      id: team.id, gameId: row.gameId, game: row.game, playerIds: team.playerIds, players: team.players,
      name: team.name, names: [], eventIds: [], wins: 0, placements: [], setWins: 0, setLosses: 0, recordedSets: 0,
    });
    const record = teams.get(team.id);
    if (!record.names.includes(team.name)) record.names.push(team.name);
    if (!record.eventIds.some((id) => String(id) === String(row.eventId))) record.eventIds.push(row.eventId);
    return record;
  };
  for (const row of [...rows].sort(byDate)) {
    if (events.has(String(row.eventId))) continue;
    events.add(String(row.eventId));
    for (const entry of row.entrants ?? []) get(entry, row);
    for (const standing of row.standings ?? []) {
      const record = get(standing, row);
      if (!record) continue;
      record.placements.push({ eventId: row.eventId, placement: standing.placement });
      if (row.winners?.some((w) => w.id === record.id)) record.wins++;
    }
    const seen = new Set();
    for (const set of row.sets ?? []) {
      if (seen.has(String(set.id))) continue;
      seen.add(String(set.id));
      const winner = get({ players: set.wPlayers }, row), loser = get({ players: set.lPlayers }, row);
      if (!winner || !loser || winner.id === loser.id) continue;
      winner.recordedSets++;
      loser.recordedSets++;
      if (set.dq || set.wScore === -1 || set.lScore === -1) continue;
      winner.setWins++;
      loser.setLosses++;
    }
  }
  return [...teams.values()].map((team) => ({ ...team, events: team.eventIds.length }))
    .sort((a, b) => b.wins - a.wins || b.setWins - a.setWins || b.events - a.events || a.game.localeCompare(b.game) || a.name.localeCompare(b.name));
}

// existing rows must be dated; the caller chooses which views and nights join this list
function doublesAttendance(rows, otherRows = [], { folded = new Map(), dayOf = dateOf } = {}) {
  const nights = new Map();
  for (const row of [...otherRows, ...rows.filter((r) => r.entrants?.length)]) {
    const date = row.startAt == null ? null : dayOf(row.startAt);
    const key = date ?? `tournament:${row.tournamentId ?? row.eventId}`;
    if (!nights.has(key)) nights.set(key, {
      eventId: row.eventId, tournamentId: row.tournamentId, startAt: row.startAt ?? null,
      date, eventIds: [], tournamentIds: [], entrants: [], people: new Set(),
    });
    const night = nights.get(key);
    for (const [field, id] of [['eventIds', row.eventId], ['tournamentIds', row.tournamentId]]) {
      if (id != null && !night[field].some((old) => String(old) === String(id))) night[field].push(id);
    }
    for (const entrant of row.entrants ?? []) for (const p of canonicalPlayers(entrant.players, folded)) {
      const id = p.id ?? `name:${p.tag}`;
      if (night.people.has(id)) continue;
      night.people.add(id);
      night.entrants.push({ name: p.tag ?? p.id, players: [p] });
    }
  }
  return [...nights.values()].map(({ people, ...night }) => night).sort(byDate);
}

function loadSeriesDoubles(dir, options = {}) {
  const sources = readDoublesSources(dir);
  return extractDoubles(sources.tournaments, sources.standings, sources.sets, { ...sources, ...options });
}

// one game's events, teams and partner wins. the two games share nothing, so each gets its own tables
function doublesTables(rows) {
  const link =(slug, name) => slug ? `<a href="https://www.start.gg/${esc(slug.replace(/^\//, ''))}">${esc(name)}</a>` : esc(name);
  const result = (row, name) => link(row.eventSlug ?? row.tournamentSlug, name);
  const dated = (row) => row.startAt == null ? 'Date not listed' : dstr(row.startAt);
  const events = [...rows].sort(byDate).map((row) => {
    const top = row.standings.filter((s) => s.placement <= 8).map((s) => result(row, `${s.placement}. ${s.name}`)).join('<br>');
    return '<tr>'
      + `<td>${row.startAt == null ? 'Date not listed' : dstr(row.startAt)}</td>`
      + `<td>${link(row.tournamentSlug, row.tournamentName)}</td><td>${link(row.eventSlug, row.eventName)}</td>`
      + `<td>${row.winners.length ? result(row, row.winners[0].name) : 'Winner not saved'}</td>`
      + `<td>${top || 'Placements not saved'}</td><td>${row.setsCollected ? result(row, row.recordedSets) : 'Not collected'}</td></tr>`;
  }).join('');
  const teams = doublesTeams(rows).map((team) => {
    const sources = rows.filter((r) => team.eventIds.includes(r.eventId));
    const links = sources.map((r) => result(r, `${dated(r)} · ${r.eventName}`)).join('<br>');
    return '<tr>' + `<td>${esc(team.name)}</td><td>${team.wins}</td><td>${team.events}</td>`
      + `<td>${team.setWins}–${team.setLosses}</td><td>${team.recordedSets}</td><td>${links}</td></tr>`;
  }).join('');
  const partners = new Map();
  for (const row of rows) for (const winner of row.winners) for (const p of winner.players) {
    const record = partners.get(p.id) ?? { tag: p.tag, wins: [] };
    record.wins.push(row);
    partners.set(p.id, record);
  }
  const credited = [...partners.values()].sort((a, b) => b.wins.length - a.wins.length || String(a.tag).localeCompare(String(b.tag))).map((p) => `<tr><td>${esc(p.tag)}</td><td>${p.wins.length}</td><td>${p.wins.map((r) => result(r, `${dated(r)} · ${r.winners[0].name}`)).join('<br>')}</td></tr>`).join('');
  return scrollTable('<th>Date</th><th class="tx">Tournament</th><th class="tx">Event</th><th class="tx">Winning team</th><th class="wr">Saved placements (top 8)</th><th class="lo">Recorded sets</th>', events)
    + (teams ? '<h4>Team wins and set records</h4>' + scrollTable('<th class="tx">Team</th><th>Team wins</th><th class="lo">Events recorded</th><th>Set W–L</th><th class="lo">Recorded sets</th><th class="wr">Sources</th>', teams) : '')
    + (credited ? '<h4>Doubles wins by partner</h4><p>Each partner is credited here. These wins never join singles totals.</p>' + scrollTable('<th class="tx">Player</th><th>Doubles wins</th><th class="wr">Winning teams / sources</th>', credited) : '');
}

function doublesCard(rows) {
  const games = ['Ultimate', 'Melee'].map((game) => [game, rows.filter((r) => r.game === game)]).filter(([, list]) => list.length);
  return card('doubles', 'Doubles',
    '<p>Doubles results are separate from singles. Wins belong to the team, not to either player’s singles record. A new partner is a different team.</p>'
    + '<p>Only saved standings and sets appear below. A listed event or entrant count does not prove a bracket was played. Team set records exclude DQs; recorded set counts include them. Teams without both player IDs are shown in placements but are not merged into team records.</p>'
    + (games.length ? games.map(([game, list]) => `<h3>${game} doubles</h3>${doublesTables(list)}`).join('') : '<p>No saved doubles events listed.</p>'));
}

export { extractDoubles, doublesTeams, doublesAttendance, doublesCard, loadSeriesDoubles, readDoublesSources };
