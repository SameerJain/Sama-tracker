// the profile link of every saved player, which is how two ids turn out to be one account
// usage: node --env-file=.env series/backfill/slugs.mjs [--plan]
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { lookUpMany, startggEvery } from '../scrape/lookups.mjs';
import { EVENT_FOLDERS, everySeries, readJSON, readRows, ROOT, writeJSON } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { isProfileSlug, loadPlayerAliases } from '../stats/players.mjs';

const BATCH_SIZE = 20;
const REQUEST_GAP = 4000;
const SOURCE_FILE = /^(?:doubles\.json|attendance(?:-.*)?\.json|(?:.*-)?standings\.json|(?:.*-)?chars-by-event\.jsonl)$/;

export function collectPlayerIds(value, ids = new Set()) {
  if (!value || typeof value !== 'object') return ids;
  for (const [key, child] of Object.entries(value)) {
    if (['players', 'wPlayers', 'lPlayers'].includes(key) && Array.isArray(child)) {
      for (const player of child) if (/^\d+$/.test(player?.id)) ids.add(String(player.id));
    } else collectPlayerIds(child, ids);
  }
  return ids;
}

function savedPlayerIds(dir) {
  const ids = new Set();
  for (const folder of EVENT_FOLDERS.map((name) => path.join(dir, name)).filter(existsSync)) {
    const sources = readdirSync(folder).filter((name) => SOURCE_FILE.test(name));
    for (const file of sources) collectPlayerIds(readRows(path.join(folder, file)), ids);
  }
  return ids;
}

export function backfillPlan(root = ROOT) {
  const { profiles } = loadPlayerAliases(root);
  const series = everySeries(root).map(({ slug, dir }) => {
    const file = path.join(dir, 'player-slugs.json');
    return { slug, ids: savedPlayerIds(dir), file, cache: readJSON(file, {}) };
  });
  const ids = [...new Set(series.flatMap((s) => [...s.ids]))].sort((a, b) => Number(a) - Number(b));
  const missing = ids.filter((id) => profiles[id] === undefined);
  const batches = Math.ceil(missing.length / BATCH_SIZE);
  return { series, profiles, ids, missing, batches, seconds: batches * REQUEST_GAP / 1000 };
}

function checkpoint(series, profiles) {
  for (const { ids, file, cache } of series) {
    for (const id of ids) if (profiles[id] !== undefined) cache[id] = profiles[id];
    writeJSON(file, cache, '\n');
  }
}

// null for someone start.gg says has no account. an answer that leaves the account out isn't that
function profileOf(id, player) {
  if (player === null || player.user === null || player.user?.slug === null) return null;
  if (isProfileSlug(player.user?.slug)) return player.user.slug;
  throw new Error(`missing account response for ${id}`);
}

export async function backfillSlugs(root = ROOT, { api = startggEvery(REQUEST_GAP), onProgress = () => {} } = {}) {
  const { series, profiles, missing } = backfillPlan(root);
  // copy shared hits even when no request is needed for this series
  checkpoint(series, profiles);
  const lookup = { api, size: BATCH_SIZE, name: 'PlayerProfiles', field: 'player', body: 'id user { slug }' };
  await lookUpMany(missing, lookup, (players, completed) => {
    Object.assign(profiles, Object.fromEntries(players.map(([id, player]) => [id, profileOf(id, player)])));
    checkpoint(series, profiles);
    onProgress({ completed, total: missing.length });
  });
}

export async function run(args, root = ROOT) {
  if (args.some((arg) => arg !== '--plan')) throw new Error('usage: backfill-slugs.mjs [--plan]');
  const { series, profiles, ids, missing, batches, seconds } = backfillPlan(root);
  for (const each of series) {
    const uncached = [...each.ids].filter((id) => profiles[id] === undefined).length;
    console.log(`[${each.slug}] ${each.ids.size} saved players; ${uncached} uncached`);
  }
  const pace = `${Math.ceil(seconds / 60)} minutes at ${REQUEST_GAP / 1000}s/request, plus response time and retries`;
  console.log(`${ids.length} unique players; ${missing.length} uncached; ${batches} batches of up to ${BATCH_SIZE} (${pace})`);
  if (args.includes('--plan')) return;
  await backfillSlugs(root, { onProgress: ({ completed, total }) => console.log(`Profiles saved: ${completed}/${total}`) });
}

asScript(import.meta.url, run);
