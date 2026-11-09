// usage: node --env-file=.env series/backfill-slugs.mjs [--plan]
import { readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadPlayerAliases } from './shared/players.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BATCH_SIZE = 20;
const REQUEST_GAP = 4000;
const FOLDERS = ['', 'pre-rebrand', 'melee', 'one-offs', 'sf6', 'rivals'];
const SOURCE_FILE = /^(?:doubles\.json|attendance(?:-.*)?\.json|(?:.*-)?standings\.json|(?:.*-)?chars-by-event\.jsonl)$/;

function readJson(file, fallback) {
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch (err) { if (err.code === 'ENOENT') return fallback; throw err; }
}

function collectPlayerIds(value, ids = new Set()) {
  if (!value || typeof value !== 'object') return ids;
  for (const [key, child] of Object.entries(value)) {
    if (['players', 'wPlayers', 'lPlayers'].includes(key) && Array.isArray(child)) {
      for (const player of child) {
        if (player?.id != null && /^\d+$/.test(String(player.id))) ids.add(String(player.id));
      }
    } else if (child && typeof child === 'object') collectPlayerIds(child, ids);
  }
  return ids;
}

function savedPlayerIds(dir) {
  const ids = new Set();
  for (const sub of FOLDERS) {
    const folder = path.join(dir, sub);
    let files;
    try { files = readdirSync(folder); }
    catch (err) { if (err.code === 'ENOENT') continue; throw err; }
    for (const file of files.filter((name) => SOURCE_FILE.test(name))) {
      const text = readFileSync(path.join(folder, file), 'utf8');
      const rows = file.endsWith('.jsonl') ? text.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line)) : JSON.parse(text);
      collectPlayerIds(rows, ids);
    }
  }
  return ids;
}

function backfillPlan(root = ROOT) {
  const registry = readJson(path.join(root, 'series/series.json'));
  const { profiles } = loadPlayerAliases(root);
  const series = Object.entries(registry).map(([slug, config]) => {
    const dir = path.join(root, config.researchDir);
    const ids = savedPlayerIds(dir);
    const file = path.join(dir, 'player-slugs.json');
    return { slug, ids, file, cache: readJson(file, {}) };
  });
  const ids = [...new Set(series.flatMap((s) => [...s.ids]))].sort((a, b) => Number(a) - Number(b));
  const missing = ids.filter((id) => profiles[id] === undefined);
  const batches = Math.ceil(missing.length / BATCH_SIZE);
  return { series, profiles, ids, missing, batches, seconds: batches * REQUEST_GAP / 1000 };
}

function checkpoint(series, profiles) {
  for (const entry of series) {
    for (const id of entry.ids) if (profiles[id] !== undefined) entry.cache[id] = profiles[id];
    writeFileSync(`${entry.file}.tmp`, JSON.stringify(entry.cache, null, 2) + '\n');
    renameSync(`${entry.file}.tmp`, entry.file);
  }
}

async function backfillSlugs(root = ROOT, { api, onProgress = () => {} } = {}) {
  const plan = backfillPlan(root);
  if (!api) {
    api = await import('../src/startgg/queue.js');
    api.setRequestGap(REQUEST_GAP);
  }
  const { series, profiles, missing } = plan;
  // copy shared hits even when no request is needed for this series
  checkpoint(series, profiles);
  for (let start = 0; start < missing.length; start += BATCH_SIZE) {
    const group = missing.slice(start, start + BATCH_SIZE);
    const fields = api.aliases(group, 'p', 'player', 'id user { slug }');
    const data = await api.query(`query PlayerProfiles { ${fields} }`);
    const found = {};
    for (const id of group) {
      if (!Object.hasOwn(data ?? {}, `p${id}`)) throw new Error(`missing player response for ${id}`);
      const player = data[`p${id}`];
      if (player != null && String(player.id) !== id) throw new Error(`wrong player response for ${id}`);
      if (player === null || player?.user === null || player?.user?.slug === null) found[id] = null;
      else if (typeof player.user?.slug === 'string' && /^user\/[^/\s]+$/.test(player.user.slug)) found[id] = player.user.slug;
      else throw new Error(`missing account response for ${id}`);
    }
    Object.assign(profiles, found);
    checkpoint(series, profiles);
    onProgress({ completed: Math.min(start + BATCH_SIZE, missing.length), total: missing.length });
  }
  return plan;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--plan')) throw new Error('usage: backfill-slugs.mjs [--plan]');
  const plan = backfillPlan();
  for (const entry of plan.series) {
    console.log(`[${entry.slug}] ${entry.ids.size} saved players; ${[...entry.ids].filter((id) => plan.profiles[id] === undefined).length} uncached`);
  }
  console.log(`${plan.ids.length} unique players; ${plan.missing.length} uncached; ${plan.batches} batches of up to ${BATCH_SIZE} (${Math.ceil(plan.seconds / 60)} minutes at ${REQUEST_GAP / 1000}s/request, plus response time and retries)`);
  if (args.includes('--plan')) return;
  await backfillSlugs(ROOT, { onProgress: ({ completed, total }) => console.log(`Profiles saved: ${completed}/${total}`) });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}

export { collectPlayerIds, savedPlayerIds, backfillPlan, backfillSlugs };
