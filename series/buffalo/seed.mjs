// starts the archive off with what the series pages already have saved, without asking start.gg. the collection replaces their
// partial top 8s with whole standings
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { MELEE, ULTIMATE } from '../../src/startgg/queue.js';
import { NIGHT_FILES } from '../scrape/night-files.mjs';
import { everySeries, readJSON, readRows, SMASH_FOLDERS, writeJSON } from '../shared/files.mjs';

// a row saved without its game goes by its bracket's name, and an unknown game must not become Ultimate
function gameOf(row, folder) {
  let id = null;
  if (/ultimate/i.test(row.game ?? row.eventName ?? '')) id = ULTIMATE;
  if (/melee/i.test(row.game ?? row.eventName ?? folder)) id = MELEE;
  return { id, displayName: row.game };
}

const newRecord = (row, night, folder, slug) => ({
  tournament: {
    id: row.tournamentId,
    name: row.tournamentName ?? night?.name,
    slug: row.slug ?? night?.slug,
    startAt: row.startAt ?? night?.startAt,
    city: night?.city,
    venueName: night?.venueName,
    isOnline: night?.isOnline ?? false,
  },
  event: { id: row.eventId, name: row.eventName, slug: row.eventSlug, numEntrants: row.numEntrants, videogame: gameOf(row, folder) },
  entrants: [],
  standings: [],
  sets: [],
  games: [],
  complete: false,
  // the name every saved bracket has had since the data lived in research_notes/
  source: `research_notes/${slug}`,
});

// one record for each bracket a folder has anything about, put together from every file that names it
function savedBrackets(dir, folder, slug) {
  const inFolder = (file) => readRows(path.join(dir, folder, file));
  const nights = new Map(inFolder('tournaments.json').map((night) => [String(night.id), night]));
  const records = new Map();
  const recordOf = (row) => {
    const id = String(row.eventId);
    if (!records.has(id)) records.set(id, newRecord(row, nights.get(String(row.tournamentId)), folder, slug));
    const { tournament, event } = records.get(id);
    if (row.tournamentName) tournament.name = row.tournamentName;
    if (row.startAt) tournament.startAt = row.startAt;
    if (row.eventName) event.name = row.eventName;
    if (row.numEntrants) event.numEntrants = row.numEntrants;
    if (row.game) event.videogame = gameOf(row, folder);
    return records.get(id);
  };
  const addFrom = (key, fields, game) => {
    for (const row of inFolder(NIGHT_FILES[key]).filter((each) => each.eventId != null)) {
      const record = recordOf(row);
      for (const field of fields) record[field] = row[field] ?? [];
      if (game) record.event.videogame.id = game;
    }
  };
  addFrom('standings', ['standings']);
  addFrom('offStandings', ['standings']);
  addFrom('attendance', ['entrants'], ULTIMATE);
  addFrom('melee', ['entrants'], MELEE);
  addFrom('side', ['entrants']);
  addFrom('chars', ['sets', 'games']);
  addFrom('offChars', ['sets', 'games']);
  return [...records.values()];
}

function saveRecord(file, record) {
  const old = readJSON(file, null);
  if (!old) {
    writeJSON(file, record);
    return;
  }
  const { videogame } = record.event;
  // one seeded before with the wrong game gets that put right, and keeps everything else it has
  if (!old.complete && old.source === record.source && old.event.videogame?.id !== videogame.id) {
    writeJSON(file, { ...old, event: { ...old.event, videogame } });
  }
}

export function seedSeries(root) {
  const archive = path.join(root, 'src/buffalo/events');
  mkdirSync(archive, { recursive: true });
  for (const { slug, dir } of everySeries(root)) {
    const profiles = readJSON(path.join(dir, 'player-slugs.json'), {});
    // brackets in its extra games only come from the collection
    for (const record of SMASH_FOLDERS.flatMap((folder) => savedBrackets(dir, folder, slug))) {
      for (const player of [...record.entrants, ...record.standings].flatMap((entry) => entry.players ?? [])) {
        if (profiles[player.id]) player.slug = profiles[player.id];
      }
      saveRecord(path.join(archive, `${record.event.id}.json`), record);
    }
  }
}
