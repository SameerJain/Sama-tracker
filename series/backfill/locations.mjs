// usage: node --env-file=.env series/backfill/locations.mjs [--plan]
// player-locations.json ties start.gg accounts to where people live, and this repo is public, so the file is gitignored
// and only ever read by stats/locations.mjs, which turns it into totals per place
import path from 'node:path';
import { DAY, secondsNow } from '../../src/time.js';
import { lookUpMany, startggEvery } from '../scrape/lookups.mjs';
import { readJSON, ROOT, writeAtomic } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { LOCATIONS_FILE } from '../stats/locations.mjs';
import { backfillPlan } from './slugs.mjs';

// three small objects an account, so 50 stays far under start.gg's 1000
const BATCH_SIZE = 50;
// where people say they live changes slowly, so a season old is current enough, and someone who moves or takes their
// location off start.gg shows that within about three months
const RECHECK_SECONDS = 90 * DAY;

// guests have no account, so there's nothing to ask about them. a new account is asked about right away. old answers,
// oldest first, only ride along in the room a new account's request has left, or go out once there are 50 of them,
// so every request is a full one: about one every other run, with the refresh running every 2 days
export function locationPlan(root = ROOT, now = secondsNow()) {
  const { ids, profiles } = backfillPlan(root);
  const saved = readJSON(path.join(root, LOCATIONS_FILE), {});
  const accounts = ids.filter((id) => profiles[id]);
  const fresh = accounts.filter((id) => !saved[id]);
  const stale = accounts.filter((id) => saved[id] && now - saved[id].at >= RECHECK_SECONDS)
    .sort((a, b) => saved[a].at - saved[b].at);
  const fullRequest = stale.length >= BATCH_SIZE ? BATCH_SIZE : 0;
  const room = fresh.length ? (BATCH_SIZE - (fresh.length % BATCH_SIZE)) % BATCH_SIZE : fullRequest;
  const due = [...fresh, ...stale.slice(0, room)];
  return { saved, accounts, due, batches: Math.ceil(due.length / BATCH_SIZE) };
}

export async function backfillLocations(root = ROOT, { api = startggEvery(), onProgress = () => {}, now = secondsNow() } = {}) {
  const { saved, due } = locationPlan(root, now);
  const lookup = { api, size: BATCH_SIZE, name: 'PlayerLocations', field: 'player', body: 'id user { location { city state country } }' };
  await lookUpMany(due, lookup, (players, completed) => {
    for (const [id, player] of players) {
      const { city, state, country } = player?.user?.location ?? {};
      saved[id] = { at: now, ...(city && { city }), ...(state && { state }), ...(country && { country }) };
    }
    writeAtomic(path.join(root, LOCATIONS_FILE), `${JSON.stringify(saved)}\n`);
    onProgress({ completed, total: due.length });
  });
  return { checked: due.length };
}

export async function run(args, root = ROOT) {
  if (args.some((arg) => arg !== '--plan')) throw new Error('usage: backfill-locations.mjs [--plan]');
  const { accounts, due, batches } = locationPlan(root);
  console.log(`${accounts.length} accounts, ${due.length} to check in ${batches} requests`);
  if (args.includes('--plan')) return;
  await backfillLocations(root, { onProgress: ({ completed, total }) => console.log(`Locations checked: ${completed}/${total}`) });
}

asScript(import.meta.url, run);
