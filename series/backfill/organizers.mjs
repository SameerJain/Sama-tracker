// who owns each night on start.gg, for the About card and the series table. only asks about nights it has no answer
// for, and a night nobody owns saves null, so most runs cost nothing
// usage: node --env-file=.env series/backfill/organizers.mjs
import path from 'node:path';
import { lookUpMany, startggEvery } from '../scrape/lookups.mjs';
import { NIGHT_FILES } from '../scrape/night-files.mjs';
import { EVENT_FOLDERS, everySeries, readJSON, ROOT, writeJSON } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';

const BATCH_SIZE = 20;
const EVENT_LISTS = ['tournaments.json', NIGHT_FILES.nights, NIGHT_FILES.offNights, 'misc-tournaments.json'];

function savedNightIds(dir) {
  const nights = EVENT_FOLDERS.flatMap((folder) => EVENT_LISTS.flatMap((file) => readJSON(path.join(dir, folder, file), [])));
  return [...new Set(nights.filter((night) => night?.id != null).map((night) => String(night.id)))];
}

async function saveOwners(dir, api, onProgress) {
  const file = path.join(dir, 'organizers.json');
  const organizers = readJSON(file, {});
  const missing = savedNightIds(dir).filter((id) => organizers[id] === undefined);
  const lookup = { api, size: BATCH_SIZE, name: 'TournamentOwners', field: 'tournament', body: 'id owner { id player { gamerTag } }' };
  await lookUpMany(missing, lookup, (nights, completed) => {
    for (const [id, night] of nights) organizers[id] = night?.owner?.player?.gamerTag ?? null;
    writeJSON(file, organizers, '\n');
    onProgress({ completed, total: missing.length });
  });
  return { organizers, asked: missing.length };
}

// where each TO's name links. one of their nights is enough, so a TO only costs a request the first time. a renamed TO
// keeps the saved tag as its key, since that's the name the page prints
async function saveLinks(dir, organizers, api) {
  const file = path.join(dir, 'organizer-profiles.json');
  const profiles = readJSON(file, {});
  const nightOf = new Map();
  for (const [id, tag] of Object.entries(organizers)) {
    if (tag && profiles[tag] === undefined && !nightOf.has(tag)) nightOf.set(tag, id);
  }
  const tagOf = new Map([...nightOf].map(([tag, id]) => [id, tag]));
  const lookup = { api, size: BATCH_SIZE, name: 'TournamentOwnerLinks', field: 'tournament', body: 'id owner { id slug }' };
  await lookUpMany([...tagOf.keys()], lookup, (nights) => {
    for (const [id, night] of nights) profiles[tagOf.get(id)] = night?.owner?.slug ?? null;
    writeJSON(file, profiles, '\n');
  });
}

export async function backfillOrganizers(root = ROOT, { api = startggEvery(), onProgress = () => {} } = {}) {
  let total = 0;
  for (const { slug, dir } of everySeries(root)) {
    const { organizers, asked } = await saveOwners(dir, api, (progress) => onProgress({ slug, ...progress }));
    await saveLinks(dir, organizers, api);
    total += asked;
  }
  return total;
}

export const run = (_args, root = ROOT) => backfillOrganizers(root, {
  onProgress: ({ slug, completed, total }) => console.log(`[${slug}] organizers: ${completed}/${total}`),
});

asScript(import.meta.url, run);
