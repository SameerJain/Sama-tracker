// saves the start.gg histories the upset lists are ranked by. it can take hours, so it's run by hand:
// estimate, without requests or writes: node series/backfill/upsets.mjs [slug] [--game melee] --estimate
// fetch/resume: node --env-file=.env series/backfill/upsets.mjs [slug] [--game melee] --fetch --players 10
// explicit frequent-player set sample: add --candidates 100; omit it for every saved singles set
// discover actual page counts first: use --probe instead of --fetch (only missing first pages)
// rebuild reports from the existing cache only: node series/backfill/upsets.mjs [slug] --offline
import path from 'node:path';
import { getSetHistory } from '../../src/startgg/index.js';
import { setRequestGap } from '../../src/startgg/queue.js';
import { secondsNow } from '../../src/time.js';
import { REQUEST_GAP } from '../scrape/lookups.mjs';
import { everySeries, readJSON, ROOT, writeAtomic, writeJSON } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { rankGlobalUpsets } from '../stats/global-upsets.mjs';
import { loadPlayerAliases, loadPlayerIdentities } from '../stats/players.mjs';
import { loadLocalRows, makePlan, pagesLeft } from './upset-plan.mjs';

const CACHE_FILE = 'series/data/global-player-history.json';
const GAMES = { ultimate: 'Ultimate', melee: 'Melee' };
const MODES = ['fetch', 'probe', 'offline', 'estimate'];
const USAGE = 'node series/backfill/upsets.mjs [slug] [--estimate | --offline | --probe | --fetch] [--game ultimate|melee] '
  + '[--players N] [--candidates N]\n'
  + 'Default: estimate only, Ultimate, all candidates and players. --game melee selects the sets the melee pages rank and writes '
  + 'global-upsets-melee.json, in the same history cache. --players bounds newly attempted player histories, never their pages. '
  + '--candidates is an explicitly labeled frequency-prioritized set sample. --probe fetches only missing first pages to learn '
  + 'totalPages, leaving multi-page histories incomplete. --offline writes cached reports; --fetch resumes every remaining page and '
  + 'writes reports.';

export function parseArgs(args) {
  const options = { players: Infinity, candidates: Infinity, slug: null, game: 'Ultimate', help: false };
  for (const mode of MODES) options[mode] = false;
  const rest = [...args];
  while (rest.length) {
    const arg = rest.shift();
    const name = arg.replace('--', '');
    if (['--players', '--candidates'].includes(arg)) {
      options[name] = Number(rest.shift());
      if (!Number.isSafeInteger(options[name]) || options[name] <= 0) throw new Error(`${arg} needs a positive integer`);
    } else if (arg === '--game') {
      options.game = GAMES[String(rest.shift()).toLowerCase()];
      if (!options.game) throw new Error('--game needs ultimate or melee');
    } else if (arg.startsWith('--') && [...MODES, 'help'].includes(name)) options[name] = true;
    else if (!arg.startsWith('-') && !options.slug) options.slug = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (MODES.filter((mode) => options[mode]).length > 1) throw new Error('Pick one of --fetch, --probe, --offline or --estimate');
  return options;
}

// each game keeps its own job and report, so a melee run never writes over ultimate's
export const outputsOf = (slug, game = 'Ultimate') => (game === 'Melee'
  ? { job: `${slug}:melee`, report: 'global-upsets-melee.json' }
  : { job: slug, report: 'global-upsets.json' });

// everything start.gg has on one player, saved a page at a time so a stopped run picks up where it was
export async function fetchPlayerHistory(id, cache, { fetchPage = getSetHistory, checkpoint = () => {}, discoverOnly = false } = {}) {
  const entry = cache.players[id] ??= { sets: [], totalPages: null, pagesFetched: [], complete: false, startedAt: secondsNow() };
  if (entry.complete || (discoverOnly && entry.totalPages != null)) return entry;
  // an empty page in the middle is legitimate. only totalPages says when to stop
  for (let page = 1; page <= Math.max(1, entry.totalPages ?? 1); page++) {
    if (entry.pagesFetched.includes(page)) continue;
    const { sets, totalPages } = await fetchPage(id, page);
    const isValid = Number.isInteger(totalPages) && totalPages >= 0 && Array.isArray(sets);
    if (!isValid) throw new Error(`Invalid history page for ${id}, page ${page}`);
    entry.totalPages = Math.max(entry.totalPages ?? 0, totalPages);
    entry.sets = [...new Map([...entry.sets, ...sets].map((set) => [String(set.id), set])).values()];
    entry.pagesFetched = [...entry.pagesFetched, page].sort((a, b) => a - b);
    entry.fetchedAt = secondsNow();
    entry.complete = entry.pagesFetched.length === Math.max(1, entry.totalPages);
    checkpoint();
    if (discoverOnly) break;
  }
  return entry;
}

function readCache(root, game) {
  const cache = readJSON(path.join(root, CACHE_FILE), { schemaVersion: 1, players: {}, jobs: {} });
  if (cache.schemaVersion !== 1) throw new Error('Unsupported global player history cache version');
  // the melee pages count people by these ids, so a guest's set waits on the account it joined and that account gets fetched
  const people = game === 'Melee' ? loadPlayerIdentities(root) : loadPlayerAliases(root);
  cache.aliases = Object.fromEntries(people.folded);
  cache.guessed = [...(people.guessed?.keys() ?? [])];
  return cache;
}

function describe(slug, plan, options) {
  const batch = plan.pendingPlayerIds.slice(0, options.players);
  return {
    series: slug, game: options.game, totalCandidateSets: plan.totalCandidateSets, selectedCandidateSets: plan.selectedSetIds.length,
    candidatePool: plan.sample ? 'Explicit sampled candidate pool' : 'All saved eligible candidate sets',
    uniquePlayersIncludingAliases: plan.allPlayerIds.length, selectedPlayers: plan.selectedPlayerIds.length,
    uncachedSelectedPlayers: plan.pendingPlayerIds.length, nextBatchPlayers: batch.length,
    remainingPlayersOutsidePool: plan.remainingPlayerIds.length, cost: plan.cost,
    nextPlayerIds: batch.slice(0, 10),
  };
}

const everyone = (plans, list) => [...new Set(plans.flatMap((plan) => plan[list]))];

function describeAll(plans, players, options) {
  const pending = everyone(plans, 'pendingPlayerIds');
  const { known, unknownIds } = pagesLeft(pending, players);
  return {
    series: 'combined; shared cache, deduplicated players',
    allSourcePlayerIds: everyone(plans, 'allPlayerIds').length,
    selectedSourcePlayerIds: everyone(plans, 'selectedPlayerIds').length,
    pendingSourcePlayerIds: pending.length,
    nextBatchPlayers: Math.min(options.players, options.probe ? unknownIds.length : pending.length),
    knownRemainingPages: known, unknownGlobalHistories: unknownIds.length,
    minimumRemainingRequests: known + unknownIds.length,
  };
}

// gives back whether everyone asked about came through. one that won't load stops the batch, with what it has saved
async function fetchBatch(ids, cache, { checkpoint, discoverOnly }) {
  for (const [i, id] of ids.entries()) {
    try {
      const entry = await fetchPlayerHistory(id, cache, { checkpoint, discoverOnly });
      console.log(`player ${id}: ${entry.sets.length} sets, ${entry.pagesFetched.length}/${entry.totalPages} pages, `
        + `${entry.complete ? 'complete' : 'incomplete'} (${i + 1}/${ids.length})`);
      delete entry.lastError;
    } catch (err) {
      cache.players[id].lastError = { at: secondsNow(), message: err.message };
      checkpoint();
      console.error(`player ${id}: ${err.message}; saved progress, stopping this batch`);
      return false;
    }
  }
  return true;
}

function reportOf({ slug, rows }, plan, cache) {
  const chosen = new Set(plan.selectedSetIds);
  const selectedRows = rows.map((row) => ({ ...row, sets: (row.sets ?? []).filter((set) => chosen.has(String(set.id))) }));
  return {
    ...rankGlobalUpsets(selectedRows, cache), generatedAt: secondsNow(), series: slug,
    candidatePool: {
      label: plan.sample ? 'Sample of saved local singles; not all local upsets'
        : 'All saved eligible local singles; ranking limited to cached history coverage',
      selection: plan.selection, totalSets: plan.totalCandidateSets, selectedSets: chosen.size,
      remainingSets: plan.remainingSetIds.length, selectedPlayers: plan.selectedPlayerIds.length,
      pendingPlayers: plan.pendingPlayerIds.length, remainingPlayersOutsidePool: plan.remainingPlayerIds.length,
    },
    cache: {
      file: CACHE_FILE, immutable: false,
      note: 'Completed player snapshots are reused, not refreshed. Paging is resumable but start.gg pagination is not transactional. '
        + 'Cache expansion can change rankings; never use these estimates as official reputation.',
    },
  };
}

// gives back the exit code
export async function main(args, root = ROOT) {
  const options = parseArgs(args);
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  const chosen = everySeries(root).filter(({ slug }) => !options.slug || slug === options.slug);
  if (options.slug && !chosen.length) throw new Error(`Unknown series: ${options.slug}`);
  const series = chosen.map(({ slug, dir }) => ({ slug, dir, rows: loadLocalRows(dir, options.game), ...outputsOf(slug, options.game) }));
  const cache = readCache(root, options.game);
  const plans = series.map(({ rows }) => makePlan(rows, cache, options));
  for (const [i, { slug }] of series.entries()) console.log(JSON.stringify(describe(slug, plans[i], options), null, 2));
  if (series.length > 1) console.log(JSON.stringify(describeAll(plans, cache.players, options), null, 2));
  if (!options.fetch && !options.probe && !options.offline) return 0;

  const checkpoint = () => writeAtomic(path.join(root, CACHE_FILE), `${JSON.stringify(cache)}\n`);
  for (const [i, { job }] of series.entries()) cache.jobs[job] = plans[i];
  let isDone = true;
  if (!options.offline) {
    if (!process.env.STARTGG_TOKEN) throw new Error('STARTGG_TOKEN is required for --fetch or --probe');
    setRequestGap(REQUEST_GAP);
    // one shared batch across both series, so --players N never silently doubles its budget
    const pending = everyone(plans, 'pendingPlayerIds').filter((id) => !options.probe || cache.players[id]?.totalPages == null);
    checkpoint();
    isDone = await fetchBatch(pending.slice(0, options.players), cache, { checkpoint, discoverOnly: options.probe });
  }
  for (const each of series) {
    const plan = cache.jobs[each.job] = makePlan(each.rows, cache, options);
    const report = reportOf(each, plan, cache);
    writeJSON(path.join(each.dir, each.report), report, '\n');
    console.log(`${each.slug}: evaluated ${report.coverage.evaluated}/${plan.totalCandidateSets} saved candidate sets; `
      + `${report.top.length} displayed upsets`);
  }
  checkpoint();
  return isDone ? 0 : 1;
}

asScript(import.meta.url, async (args) => { process.exitCode = await main(args); });
