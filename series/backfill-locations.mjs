// usage: node --env-file=.env series/backfill-locations.mjs [--plan]
// player-locations.json ties start.gg accounts to where people live, and this repo is public, so the file is gitignored
// and only ever read by shared/locations.mjs, which turns it into totals per place
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { backfillPlan } from './backfill-slugs.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
// three small objects an account, so 50 stays far under start.gg's 1000
const BATCH_SIZE = 50;
const REQUEST_GAP = 1500;
// where people say they live changes slowly, so a season old is current enough, and someone who moves or takes their
// location off start.gg shows that within about three months
const RECHECK_SECONDS = 90 * 86400;
export const LOCATIONS_FILE = 'research_notes/player-locations.json';

function readSaved(root) {
  try { return JSON.parse(readFileSync(path.join(root, LOCATIONS_FILE), 'utf8')); }
  catch (err) { if (err.code === 'ENOENT') return {}; throw err; }
}

function save(root, saved) {
  const file = path.join(root, LOCATIONS_FILE);
  writeFileSync(`${file}.tmp`, JSON.stringify(saved) + '\n');
  renameSync(`${file}.tmp`, file);
}

// guests have no account, so there's nothing to ask about them. a new account is asked about right away. old answers,
// oldest first, only ride along in the room a new account's request has left, or go out once there are 50 of them,
// so every request is a full one: about one every other run, with the refresh running every 2 days
export function locationPlan(root = ROOT, now = Math.floor(Date.now() / 1000)) {
  const { ids, profiles } = backfillPlan(root);
  const saved = readSaved(root);
  const accounts = ids.filter((id) => profiles[id]);
  const fresh = accounts.filter((id) => !saved[id]);
  const stale = accounts.filter((id) => saved[id] && now - saved[id].at >= RECHECK_SECONDS).sort((a, b) => saved[a].at - saved[b].at);
  const room = fresh.length ? (BATCH_SIZE - (fresh.length % BATCH_SIZE)) % BATCH_SIZE : stale.length >= BATCH_SIZE ? BATCH_SIZE : 0;
  const due = [...fresh, ...stale.slice(0, room)];
  return { saved, accounts, due, batches: Math.ceil(due.length / BATCH_SIZE) };
}

export async function backfillLocations(root = ROOT, { api, onProgress = () => {}, now = Math.floor(Date.now() / 1000) } = {}) {
  const { saved, due } = locationPlan(root, now);
  if (!api) {
    api = await import('../src/startgg/queue.js');
    api.setRequestGap(REQUEST_GAP);
  }
  for (let start = 0; start < due.length; start += BATCH_SIZE) {
    const group = due.slice(start, start + BATCH_SIZE);
    const fields = api.aliases(group, 'p', 'player', 'id user { location { city state country } }');
    const data = await api.query(`query PlayerLocations { ${fields} }`);
    for (const id of group) {
      if (!Object.hasOwn(data ?? {}, `p${id}`)) throw new Error(`missing player response for ${id}`);
      const player = data[`p${id}`];
      if (player != null && String(player.id) !== id) throw new Error(`wrong player response for ${id}`);
      const { city, state, country } = player?.user?.location ?? {};
      saved[id] = { at: now, ...(city && { city }), ...(state && { state }), ...(country && { country }) };
    }
    save(root, saved);
    onProgress({ completed: Math.min(start + BATCH_SIZE, due.length), total: due.length });
  }
  return { checked: due.length };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--plan')) throw new Error('usage: backfill-locations.mjs [--plan]');
  const { accounts, due, batches } = locationPlan();
  console.log(`${accounts.length} accounts, ${due.length} to check in ${batches} requests`);
  if (args.includes('--plan')) return;
  await backfillLocations(ROOT, { onProgress: ({ completed, total }) => console.log(`Locations checked: ${completed}/${total}`) });
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((err) => { console.error(err); process.exitCode = 1; });
}
