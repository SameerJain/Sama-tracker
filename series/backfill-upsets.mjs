// estimate, without requests or writes: node series/backfill-upsets.mjs [slug] --estimate
// fetch/resume: node --env-file=.env series/backfill-upsets.mjs [slug] --fetch --players 10
// explicit frequent-player set sample: add --candidates 100; omit it for every saved singles set
// discover actual page counts first: use --probe instead of --fetch (only missing first pages)
// rebuild reports from the existing cache only: node series/backfill-upsets.mjs [slug] --offline
// melee: add --game melee to any of these, for the sets the melee pages rank
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSetHistory, setRequestGap } from '../src/startgg.js';
import { isDoubles } from './shared/compute.mjs';
import { loadPlayerAliases, loadPlayerIdentities } from './shared/players.mjs';
import { collectLocalCandidates, rankGlobalUpsets } from './shared/global-upsets.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CACHE_FILE = path.join(ROOT, 'research_notes/global-player-history.json');
const GAP_MS = 1500;
const GAMES = { ultimate: 'Ultimate', melee: 'Melee' };
const readJson = (file, fallback) => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
const readJsonl = (file) => fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line)) : [];
const epoch = () => Math.floor(Date.now() / 1000);

export function parseArgs(args) {
  const options = { players: Infinity, candidates: Infinity, fetch: false, probe: false, offline: false, estimate: false, slug: null, game: 'Ultimate' };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (['--players', '--candidates'].includes(arg)) {
      const n = Number(args[++i]);
      if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`${arg} needs a positive integer`);
      options[arg.slice(2)] = n;
    } else if (arg === '--game') {
      options.game = GAMES[String(args[++i]).toLowerCase()];
      if (!options.game) throw new Error('--game needs ultimate or melee');
    } else if (['--fetch', '--probe', '--offline', '--estimate', '--help'].includes(arg)) options[arg.slice(2)] = true;
    else if (!arg.startsWith('-') && !options.slug) options.slug = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if ([options.fetch, options.probe, options.offline, options.estimate].filter(Boolean).length > 1) throw new Error('Pick one of --fetch, --probe, --offline or --estimate');
  return options;
}

export function loadLocalRows(researchDir, game = 'Ultimate') {
  // the rows buildSite ranks for melee.html: the series' own file, and its melee folder if it has one
  if (game === 'Melee') {
    return ['', 'melee'].flatMap((sub) => readJsonl(path.join(researchDir, sub, 'chars-by-event.jsonl')))
      .filter((row) => row.game === 'Melee' && row.games && !isDoubles(row));
  }
  // melee and one-offs are separate datasets, not silently included in the competitive ultimate view
  return ['', 'pre-rebrand'].flatMap((sub) => ['chars-by-event.jsonl', 'offweek-chars-by-event.jsonl']
    .flatMap((file) => readJsonl(path.join(researchDir, sub, file))))
    .filter((row) => row.game === 'Ultimate');
}

// each game keeps its own job and report, so a melee run never writes over ultimate's
export const outputsOf = (slug, game = 'Ultimate') => (game === 'Melee'
  ? { job: `${slug}:melee`, report: 'global-upsets-melee.json' }
  : { job: slug, report: 'global-upsets.json' });

export function makePlan(localRows, cache = {}, options = {}) {
  const aliases = cache.aliases ?? {};
  // a guest merged by name has no history of its own to wait on, the same as in rankGlobalUpsets
  const guessed = new Set(cache.guessed ?? []);
  const { candidates } = collectLocalCandidates(localRows, aliases);
  const appearances = new Map();
  for (const set of candidates) for (const side of [set.winner, set.loser]) appearances.set(side.playerId, (appearances.get(side.playerId) ?? 0) + 1);
  const rawAppearances = new Map();
  for (const set of collectLocalCandidates(localRows).candidates) {
    for (const side of [set.winner, set.loser]) rawAppearances.set(side.playerId, (rawAppearances.get(side.playerId) ?? 0) + 1);
  }
  // reuse the most common participants first, without pretending local frequency measures strength
  candidates.sort((a, b) =>
    Math.min(appearances.get(b.winner.playerId), appearances.get(b.loser.playerId)) - Math.min(appearances.get(a.winner.playerId), appearances.get(a.loser.playerId))
    || (b.startAt ?? 0) - (a.startAt ?? 0) || a.setId.localeCompare(b.setId));
  const limit = options.candidates ?? Infinity;
  const selected = candidates.slice(0, limit), remaining = candidates.slice(limit);
  const roots = new Set(candidates.flatMap((set) => [set.winner.playerId, set.loser.playerId]));
  const selectedRoots = new Set(selected.flatMap((set) => [set.winner.playerId, set.loser.playerId]));
  const allIds = new Set(roots), selectedIds = new Set(selectedRoots);
  for (const [alias, root] of Object.entries(aliases)) {
    if (guessed.has(alias)) continue;
    if (roots.has(String(root))) allIds.add(alias);
    if (selectedRoots.has(String(root))) selectedIds.add(alias);
  }
  const players = cache.players ?? {};
  const priority = (id) => appearances.get(String(aliases[id] ?? id)) ?? 0;
  const order = (a, b) => Number(Boolean(players[b] && !players[b].complete)) - Number(Boolean(players[a] && !players[a].complete)) || priority(b) - priority(a) || Number(a) - Number(b);
  const allPlayerIds = [...allIds].sort(order);
  const selectedPlayerIds = [...selectedIds].sort(order);
  const pendingPlayerIds = selectedPlayerIds.filter((id) => !players[id]?.complete);
  const remainingPlayerIds = allPlayerIds.filter((id) => !selectedIds.has(id) && !players[id]?.complete);
  const knownRemainingPages = pendingPlayerIds.reduce((sum, id) => {
    const entry = players[id];
    return sum + (entry?.totalPages == null ? 0 : Math.max(0, Math.max(1, entry.totalPages) - new Set(entry.pagesFetched ?? []).size));
  }, 0);
  const unknownIds = pendingPlayerIds.filter((id) => players[id]?.totalPages == null);
  // known local sets are only a floor; nobody's global page count can be inferred from them
  const minimumUnknownPages = unknownIds.reduce((sum, id) => sum + Math.max(1, Math.ceil((rawAppearances.get(id) ?? 0) / 40)), 0);
  return {
    totalCandidateSets: candidates.length, selectedSetIds: selected.map((set) => set.setId), remainingSetIds: remaining.map((set) => set.setId),
    selection: `All saved completed non-DQ ${options.game ?? 'Ultimate'} singles by default. With --candidates N: first N sets by the smaller participant appearance count (descending), then newest night, then set id. Appearances prioritize cache reuse, not upset strength.`,
    sample: selected.length < candidates.length,
    allPlayerIds, selectedPlayerIds, pendingPlayerIds, remainingPlayerIds,
    cost: {
      pageSize: 40, requestGapMs: GAP_MS, knownRemainingPages, unknownPlayerHistories: unknownIds.length,
      minimumRequests: knownRemainingPages + unknownIds.length,
      localSetPageFloor: knownRemainingPages + minimumUnknownPages,
      localSetPageFloorMinutes: (knownRemainingPages + minimumUnknownPages) * GAP_MS / 60000,
      note: 'Not a total-time estimate. The local-set workload floor assumes saved sets remain API-accessible. Uncached global page counts are unknown. Complexity splits, retries and network time add requests; no history page limit is imposed.',
    },
  };
}

export async function fetchPlayerHistory(playerId, cache, { fetchPage = getSetHistory, checkpoint = async () => {}, discoverOnly = false } = {}) {
  cache.players ??= {};
  const id = String(playerId);
  if (cache.players[id]?.complete) return cache.players[id];
  const entry = cache.players[id] ??= { sets: [], totalPages: null, pagesFetched: [], complete: false, startedAt: epoch() };
  if (discoverOnly && entry.totalPages != null) return entry;
  const fetched = new Set(entry.pagesFetched);
  let page = 1;
  // an empty page in the middle is legitimate; only totalPages tells us when to stop
  while (page <= Math.max(1, entry.totalPages ?? 1)) {
    if (fetched.has(page)) { page++; continue; }
    const result = await fetchPage(id, page);
    if (!Number.isInteger(result.totalPages) || result.totalPages < 0 || !Array.isArray(result.sets)) throw new Error(`Invalid history page for ${id}, page ${page}`);
    entry.totalPages = Math.max(entry.totalPages ?? 0, result.totalPages);
    entry.sets = [...new Map([...entry.sets, ...result.sets].map((set) => [String(set.id), set])).values()];
    fetched.add(page);
    entry.pagesFetched = [...fetched].sort((a, b) => a - b);
    entry.fetchedAt = epoch();
    entry.complete = Array.from({ length: Math.max(1, entry.totalPages) }, (_, i) => i + 1).every((n) => fetched.has(n));
    await checkpoint();
    if (discoverOnly) return entry;
    page++;
  }
  return entry;
}

async function saveJson(file, value, pretty = false) {
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, pretty ? 2 : undefined) + '\n');
  for (let tries = 1; ; tries++) {
    try { fs.renameSync(temp, file); return; }
    catch (err) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code) || tries >= 20) throw err;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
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

export async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args);
  if (options.help) {
    console.log('node series/backfill-upsets.mjs [slug] [--estimate | --offline | --probe | --fetch] [--game ultimate|melee] [--players N] [--candidates N]\nDefault: estimate only, Ultimate, all candidates and players. --game melee selects the sets the melee pages rank and writes global-upsets-melee.json, in the same history cache. --players bounds newly attempted player histories, never their pages. --candidates is an explicitly labeled frequency-prioritized set sample. --probe fetches only missing first pages to learn totalPages, leaving multi-page histories incomplete. --offline writes cached reports; --fetch resumes every remaining page and writes reports.');
    return;
  }
  const registry = readJson(path.join(ROOT, 'series/series.json'), {});
  if (options.slug && !registry[options.slug]) throw new Error(`Unknown series: ${options.slug}`);
  const slugs = options.slug ? [options.slug] : Object.keys(registry);
  const cache = readJson(CACHE_FILE, { schemaVersion: 1, players: {}, jobs: {} });
  if (cache.schemaVersion !== 1) throw new Error('Unsupported global player history cache version');
  // the melee pages count people by these ids, so a guest's set waits on the account it joined and that account gets fetched
  const people = options.game === 'Melee' ? loadPlayerIdentities() : loadPlayerAliases();
  cache.aliases = Object.fromEntries(people.folded);
  cache.guessed = [...(people.guessed?.keys() ?? [])];
  cache.jobs ??= {};
  const jobOf = (slug) => outputsOf(slug, options.game).job;
  const rows = new Map(slugs.map((slug) => [slug, loadLocalRows(path.join(ROOT, registry[slug].researchDir), options.game)]));
  const plans = slugs.map((slug) => makePlan(rows.get(slug), cache, options));
  for (const [i, slug] of slugs.entries()) console.log(JSON.stringify(describe(slug, plans[i], options), null, 2));
  if (slugs.length > 1) {
    const pending = [...new Set(plans.flatMap((plan) => plan.pendingPlayerIds))];
    const unknown = pending.filter((id) => cache.players[id]?.totalPages == null);
    const knownPages = pending.reduce((sum, id) => sum + (cache.players[id]?.totalPages == null ? 0 : Math.max(0, Math.max(1, cache.players[id].totalPages) - new Set(cache.players[id].pagesFetched).size)), 0);
    console.log(JSON.stringify({
      series: 'combined; shared cache, deduplicated players',
      allSourcePlayerIds: new Set(plans.flatMap((plan) => plan.allPlayerIds)).size,
      selectedSourcePlayerIds: new Set(plans.flatMap((plan) => plan.selectedPlayerIds)).size,
      pendingSourcePlayerIds: pending.length,
      nextBatchPlayers: Math.min(options.players, options.probe ? unknown.length : pending.length),
      knownRemainingPages: knownPages, unknownGlobalHistories: unknown.length,
      minimumRemainingRequests: knownPages + unknown.length,
    }, null, 2));
  }
  if (!options.fetch && !options.probe && !options.offline) return;
  const checkpoint = () => saveJson(CACHE_FILE, cache);
  for (const slug of slugs) cache.jobs[jobOf(slug)] = makePlan(rows.get(slug), cache, options);
  if (options.fetch || options.probe) {
    if (!process.env.STARTGG_TOKEN) throw new Error('STARTGG_TOKEN is required for --fetch or --probe');
    setRequestGap(GAP_MS);
    // one shared batch across both series, so --players N never silently doubles its budget
    const pending = [...new Set(slugs.flatMap((slug) => cache.jobs[jobOf(slug)].pendingPlayerIds))];
    const batch = pending.filter((id) => !options.probe || cache.players[id]?.totalPages == null).slice(0, options.players);
    await checkpoint();
    for (const [i, id] of batch.entries()) {
      try {
        const entry = await fetchPlayerHistory(id, cache, { checkpoint, discoverOnly: options.probe });
        console.log(`player ${id}: ${entry.sets.length} sets, ${entry.pagesFetched.length}/${entry.totalPages} pages, ${entry.complete ? 'complete' : 'incomplete'} (${i + 1}/${batch.length})`);
        delete entry.lastError;
      } catch (err) {
        cache.players[id] ??= { sets: [], pagesFetched: [], totalPages: null, complete: false };
        cache.players[id].lastError = { at: epoch(), message: err.message };
        await checkpoint();
        console.error(`player ${id}: ${err.message}; saved progress, stopping this batch`);
        process.exitCode = 1;
        break;
      }
    }
  }
  for (const slug of slugs) {
    const plan = makePlan(rows.get(slug), cache, options);
    cache.jobs[jobOf(slug)] = plan;
    const chosen = new Set(plan.selectedSetIds);
    const selectedRows = rows.get(slug).map((row) => ({ ...row, sets: (row.sets ?? []).filter((set) => chosen.has(String(set.id))) }));
    const report = rankGlobalUpsets(selectedRows, cache);
    report.generatedAt = epoch();
    report.series = slug;
    report.candidatePool = {
      label: plan.sample ? 'Sample of saved local singles; not all local upsets' : 'All saved eligible local singles; ranking limited to cached history coverage',
      selection: plan.selection, totalSets: plan.totalCandidateSets, selectedSets: chosen.size,
      remainingSets: plan.remainingSetIds.length, selectedPlayers: plan.selectedPlayerIds.length,
      pendingPlayers: plan.pendingPlayerIds.length, remainingPlayersOutsidePool: plan.remainingPlayerIds.length,
    };
    report.cache = {
      file: 'research_notes/global-player-history.json', immutable: false,
      note: 'Completed player snapshots are reused, not refreshed. Paging is resumable but start.gg pagination is not transactional. Cache expansion can change rankings; never use these estimates as official reputation.',
    };
    await saveJson(path.join(ROOT, registry[slug].researchDir, outputsOf(slug, options.game).report), report, true);
    console.log(`${slug}: evaluated ${report.coverage.evaluated}/${plan.totalCandidateSets} saved candidate sets; ${report.top.length} displayed upsets`);
  }
  await checkpoint();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(err.message); process.exitCode = 1; });
}
