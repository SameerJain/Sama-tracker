// who owns each night on start.gg, for the About card and the series table. only asks about nights it has no answer
// for, and a night nobody owns saves null, so most runs cost nothing
// usage: node --env-file=.env series/backfill-organizers.mjs
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BATCH_SIZE = 20;
const REQUEST_GAP = 1500;
const FOLDERS = ['', 'pre-rebrand', 'melee', 'one-offs', 'sf6'];
const NIGHT_FILES = ['tournaments.json', 'tournaments-events.json', 'offweek-tournaments.json', 'misc-tournaments.json'];

function readJson(file, fallback) {
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch (err) { if (err.code === 'ENOENT') return fallback; throw err; }
}

function savedNightIds(dir) {
  const ids = new Set();
  for (const folder of FOLDERS) {
    for (const file of NIGHT_FILES) {
      for (const night of readJson(path.join(dir, folder, file), [])) if (night?.id != null) ids.add(String(night.id));
    }
  }
  return ids;
}

async function backfillOrganizers(root = ROOT, { api, onProgress = () => {} } = {}) {
  const registry = readJson(path.join(root, 'series/series.json'));
  let asked = 0;
  for (const [slug, config] of Object.entries(registry)) {
    const dir = path.join(root, config.researchDir);
    const file = path.join(dir, 'organizers.json');
    const organizers = readJson(file, {});
    const missing = [...savedNightIds(dir)].filter((id) => organizers[id] === undefined);
    if (missing.length && !api) {
      api = await import('../src/startgg/queue.js');
      api.setRequestGap(REQUEST_GAP);
    }
    for (let start = 0; start < missing.length; start += BATCH_SIZE) {
      const group = missing.slice(start, start + BATCH_SIZE);
      const data = await api.query(`query TournamentOwners { ${api.aliases(group, 't', 'tournament', 'id owner { id player { gamerTag } }')} }`);
      for (const id of group) {
        if (!Object.hasOwn(data ?? {}, `t${id}`)) throw new Error(`missing tournament response for ${id}`);
        organizers[id] = data[`t${id}`]?.owner?.player?.gamerTag ?? null;
      }
      writeFileSync(`${file}.tmp`, JSON.stringify(organizers, null, 2) + '\n');
      renameSync(`${file}.tmp`, file);
      asked += group.length;
      onProgress({ slug, completed: Math.min(start + BATCH_SIZE, missing.length), total: missing.length });
    }
  }
  return asked;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  backfillOrganizers(ROOT, { onProgress: ({ slug, completed, total }) => console.log(`[${slug}] organizers: ${completed}/${total}`) }).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}

export { savedNightIds, backfillOrganizers };
