import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectLocalCandidates, rankGlobalUpsets } from '../series/shared/global-upsets.mjs';
import { upsetTable } from '../series/shared/upset-card.mjs';
import { fetchPlayerHistory, loadLocalRows, makePlan, outputsOf, parseArgs } from '../series/backfill-upsets.mjs';

let sequence = 0;
function played(winner, loser, at, options = {}) {
  const id = options.id ?? String(++sequence);
  return {
    id, state: 3, completedAt: at, winnerId: `w${id}`,
    event: { name: 'Singles', slug: `event/${id}`, videogame: { id: 1386, displayName: 'Ultimate' }, tournament: { name: 'Anywhere' } },
    sides: [
      { id: `w${id}`, name: `P${winner}`, playerIds: [winner], score: 2, seed: null },
      { id: `l${id}`, name: `P${loser}`, playerIds: [loser], score: 0, seed: null },
    ],
    ...options,
  };
}

function local(set, extra = {}) {
  const winner = set.sides.find((side) => side.id === set.winnerId);
  const loser = set.sides.find((side) => side !== winner);
  return {
    eventId: 123, tournamentId: 456, tournamentName: 'Local night', startAt: 10, game: 'Ultimate', eventName: 'Singles',
    sets: [{ id: set.id, wPlayers: winner.playerIds.map((id) => ({ id, tag: `P${id}` })), lPlayers: loser.playerIds.map((id) => ({ id, tag: `P${id}` })), wScore: 2, lScore: 0 }],
    ...extra,
  };
}

const cached = (sets, extra = {}) => ({ sets, complete: true, totalPages: 1, pagesFetched: [1], fetchedAt: 999, ...extra });
function fixture() {
  const before = Array.from({ length: 8 }, (_, i) => played(2, 1, 100 + i));
  const target = played(1, 2, 200);
  return { before, target, rows: [local(target)], histories: { players: { 1: cached([...before, target]), 2: cached([...before, target]) } } };
}

test('the list shows ten, opens to 25 real upsets, and has no arrow when that adds nothing', () => {
  const side = (id) => ({ playerId: id, tag: `Player ${id}`, record: { wins: 1, losses: 1 } });
  const report = (...chances) => ({ coverage: { evaluated: 100 }, top: chances.map((probability, i) => ({ setId: String(i), game: 'Ultimate', completedAt: 1000 + i, winner: side(1), loser: side(2), h2h: { wins: 0, losses: 0 }, botPrediction: { probability } })) });
  const more = (html) => (html.match(/<tr class="upset-more">/g) ?? []).length;
  const rows = (html) => (html.match(/<tr[ >]/g) ?? []).length - 1;
  const low = Array.from({ length: 40 }, (_, i) => 0.01 + i * 0.005);
  const full = upsetTable(report(...low));
  assert.equal(rows(full), 25);
  assert.equal(more(full), 15);
  assert.match(full, /▸ Show 15 more/);
  assert.match(full, /aria-expanded="false"/);
  // winners and opponents only: no records, head-to-heads or pregame chances on the rows
  assert.match(full, /<th class="tx">Winner<\/th><th class="tx">Opponent<\/th>/);
  assert.doesNotMatch(full, /prior record|Prior H2H|Pregame prediction|>Loser</);
  assert.doesNotMatch(full, /<br><small>1–1<\/small>/);
  // the lowest chances lead, whatever order they came in
  const byChance = (tag, probability, i) => ({ setId: String(i), game: 'Ultimate', completedAt: 1000 + i, winner: { playerId: 1, tag, record: { wins: 1, losses: 1 } }, loser: side(2), h2h: { wins: 0, losses: 0 }, botPrediction: { probability } });
  const ordered = upsetTable({ coverage: { evaluated: 100 }, top: [byChance('Ann', 0.2, 0), byChance('Cy', 0.05, 1), byChance('Dee', 0.1, 2)] });
  assert.ok(ordered.indexOf('>Cy<') < ordered.indexOf('>Dee<') && ordered.indexOf('>Dee<') < ordered.indexOf('>Ann<'));
  // only real upsets get opened up: 4 more under 30%, and the rest aren't shown at all
  const some = upsetTable(report(...Array(10).fill(0.1), 0.2, 0.25, 0.26, 0.29, 0.31, 0.4, 0.45));
  assert.equal(rows(some), 14);
  assert.match(some, /▸ Show 4 more/);
  // too few to bother, or nothing past the first ten: no arrow, and no hidden rows
  for (const html of [upsetTable(report(...Array(10).fill(0.1), 0.2, 0.25)), upsetTable(report(...Array(10).fill(0.1), 0.35, 0.4, 0.45)), upsetTable(report(0.1, 0.2))]) {
    assert.equal(more(html), 0);
    assert.doesNotMatch(html, /showmore/);
  }
  assert.equal(rows(upsetTable(report(0.1, 0.2))), 2);
  // a chance of half or more isn't an upset, and no list at all says so plainly
  assert.match(upsetTable(report(0.5, 0.7)), /No upsets to show here yet/);
  assert.match(upsetTable({ coverage: { evaluated: 3 }, top: [] }), /No upsets to show here yet/);
});

test('a guest merged by name does not hold back the person it joined', () => {
  const set = (id, winner, loser, completedAt, wScore = 2, lScore = 0) => ({ id, state: 3, completedAt, winnerId: `e${winner}`, event: { name: 'Ultimate Singles', videogame: { id: 1386, displayName: 'Ultimate' } }, sides: [{ id: `e${winner}`, playerIds: [winner], score: wScore }, { id: `e${loser}`, playerIds: [loser], score: lScore }] });
  const local = [{ game: 'Ultimate', eventId: 1, eventName: 'Ultimate Singles', sets: [{ id: 'target', state: 3, completedAt: 500, wScore: 2, lScore: 1, wPlayers: [{ id: 2, tag: 'B' }], lPlayers: [{ id: 1, tag: 'A' }] }] }];
  const players = {
    1: { complete: true, sets: [set('old', 1, 2, 100), set('target', 2, 1, 500, 2, 1)] },
    2: { complete: true, sets: [set('old', 1, 2, 100), set('target', 2, 1, 500, 2, 1)] },
  };
  assert.equal(rankGlobalUpsets(local, { players, aliases: { 99: '1' } }).coverage.skipped.missingHistory, 1);
  const report = rankGlobalUpsets(local, { players, aliases: { 99: '1' }, guessed: ['99'] });
  assert.equal(report.coverage.skipped.missingHistory, 0);
  assert.equal(report.coverage.evaluated, 1);
});

test('weak winners rank by pre-set global strength, with records and H2H', () => {
  const { rows, histories } = fixture();
  const report = rankGlobalUpsets(rows, histories);
  assert.equal(report.top.length, 1);
  const upset = report.top[0];
  assert.ok(upset.probability < 0.5);
  assert.ok(upset.winner.rating < upset.loser.rating);
  assert.deepEqual(upset.winner.record, { wins: 0, losses: 8, total: 8 });
  assert.deepEqual(upset.h2h, { wins: 0, losses: 8, total: 8 });
  assert.ok(upset.botPrediction.probability < 0.5);
  assert.equal(upset.completedAt, 200);
  assert.equal(upset.winner.history.complete, true);
});

test('future sets, target outcomes, and same-second sets never enter pre-set evidence', () => {
  const { before, target, rows, histories } = fixture();
  const baseline = rankGlobalUpsets(rows, histories).top[0];
  const after = Array.from({ length: 100 }, (_, i) => played(1, 2, 200 + i));
  const expanded = { players: { 1: cached([...after, target, ...before]), 2: cached([...after, ...before, target]) } };
  const result = rankGlobalUpsets(rows, expanded).top[0];
  assert.equal(result.probability, baseline.probability);
  assert.deepEqual(result.winner.record, baseline.winner.record);
  assert.deepEqual(result.h2h, baseline.h2h);
  assert.deepEqual(result.botPrediction, baseline.botPrediction);
});

test('game matching, doubles, DQs and unplayed sets do not change strength', () => {
  const { before, target, rows, histories } = fixture();
  const dirty = [];
  for (let i = 0; i < 20; i++) {
    const melee = played(1, 2, 150 + i);
    melee.event.videogame = { id: 1, displayName: 'Melee' };
    const doubles = played(1, 2, 150 + i);
    doubles.sides[0].playerIds.push(3);
    const dq = played(1, 2, 150 + i);
    dq.sides[1].score = -1;
    dirty.push(melee, doubles, dq, played(1, 2, 150 + i, { state: 2 }));
  }
  const clean = rankGlobalUpsets(rows, histories).top[0];
  const result = rankGlobalUpsets(rows, { players: { 1: cached([...dirty, target, ...before]), 2: cached([...before, target]) } }).top[0];
  assert.equal(result.probability, clean.probability);
  assert.deepEqual(result.h2h, clean.h2h);
  assert.deepEqual(result.winner.record, clean.winner.record);
});

test('game ids are canonical and a Melee event name overrides a mistaken Ultimate tag', () => {
  const { before, target, rows } = fixture();
  const labelVariant = before.map((set) => ({ ...set, event: { ...set.event, videogame: { id: 1386, displayName: 'Super Smash Bros. Ultimate' } } }));
  const mistagged = played(1, 2, 150);
  mistagged.event.name = 'Melee Singles';
  const report = rankGlobalUpsets(rows, { 1: [...labelVariant, mistagged, target], 2: [...labelVariant, target] });
  assert.equal(report.top[0].winner.record.total, 8);
  assert.equal(report.top[0].h2h.total, 8);
});

test('opponent quality matters with equal records against different opponents', () => {
  const strong = Array.from({ length: 12 }, (_, i) => played(3, 4, 50 + i));
  const prior = Array.from({ length: 8 }, (_, i) => [
    played(i % 2 ? 4 : 1, i % 2 ? 1 : 4, 100 + i),
    played(i % 2 ? 3 : 2, i % 2 ? 2 : 3, 100 + i),
  ]).flat();
  const target = played(1, 2, 200);
  const report = rankGlobalUpsets([local(target)], { players: { 1: cached([...prior, target]), 2: cached([...prior, target]), 3: cached(strong) } });
  assert.equal(report.top.length, 1);
  assert.deepEqual(report.top[0].winner.record, report.top[0].loser.record);
  assert.ok(report.top[0].winner.rating < report.top[0].loser.rating);
});

test('same-account ids fold histories and H2H without counting duplicate sets', () => {
  const { before, target, rows } = fixture();
  const aliases = { 11: '1' };
  const aliased = before.map((set) => ({ ...set, sides: set.sides.map((side) => ({ ...side, playerIds: side.playerIds.map((id) => id === 1 ? 11 : id) })) }));
  const result = rankGlobalUpsets(rows, { aliases, players: { 1: cached([target]), 11: cached(aliased), 2: cached([...before, target]) } });
  assert.equal(result.top[0].h2h.total, 8);
  assert.equal(result.top[0].winner.record.total, 8);
  assert.deepEqual(result.top[0].winner.history.sourcePlayerIds, ['1', '11']);
  assert.equal(result.top[0].winner.history.complete, true);
});

test('favorites winning are not called upsets', () => {
  const { before, target, histories } = fixture();
  const favorite = played(2, 1, 200, { id: target.id });
  histories.players[1] = cached([...before, favorite]);
  histories.players[2] = cached([...before, favorite]);
  const report = rankGlobalUpsets([local(favorite)], histories);
  assert.equal(report.top.length, 0);
  assert.equal(report.coverage.evaluated, 1);
});

test('missing history and completion times are counted, never fabricated from the night date', () => {
  const { rows } = fixture();
  const missing = rankGlobalUpsets(rows, {});
  assert.equal(missing.top.length, 0);
  assert.equal(missing.coverage.skipped.missingHistory, 1);
  const undated = rankGlobalUpsets(rows, { players: { 1: cached([played(2, 1, 100)]), 2: cached([played(2, 1, 100)]) } });
  assert.equal(undated.coverage.skipped.missingCompletionTime, 1);
  assert.equal(undated.top.length, 0);
});

test('first appearances and incomplete paging do not manufacture an upset', () => {
  const { target, rows, histories } = fixture();
  assert.equal(rankGlobalUpsets(rows, { players: { 1: cached([target]), 2: cached([target]) } }).coverage.skipped.noPriorHistory, 1);
  histories.players[1].complete = false;
  assert.equal(rankGlobalUpsets(rows, histories).coverage.skipped.incompleteHistory, 1);
});

test('supplied arrays are explicitly partial, not advertised as all available history', () => {
  const { before, target, rows } = fixture();
  const report = rankGlobalUpsets(rows, { 1: [...before, target], 2: [...before, target] });
  assert.equal(report.top.length, 1);
  assert.equal(report.top[0].winner.history.complete, false);
  assert.match(report.method.scope, /cached/i);
  assert.equal(report.coverage.completeHistoryPlayers, 0);
});

test('bot diagnostics use pre-set common opponents and seeds, never target seeds', () => {
  const { before, target, rows } = fixture();
  const shared = [played(3, 1, 150), played(2, 3, 151)];
  shared[0].event.slug = shared[1].event.slug = 'tournament/shared/event/singles';
  shared[0].sides[1].seed = 12;
  shared[0].sides[0].seed = 8;
  shared[1].sides[0].seed = 2;
  shared[1].sides[1].seed = 8;
  target.sides[0].seed = 1;
  target.sides[1].seed = 128;
  const report = rankGlobalUpsets(rows, { 1: [...before, ...shared, target], 2: [...before, ...shared, target] });
  const diagnostic = report.top[0].botPrediction;
  assert.equal(diagnostic.commonOpponents.total, 1);
  assert.equal(diagnostic.commonOpponents.worse, 1);
  assert.equal(diagnostic.seeding.sharedBrackets, 1);
  assert.ok(Math.abs(diagnostic.seeding.ratio - 1 / 6) < 1e-12);
  assert.ok(diagnostic.factors.some((factor) => factor.key === 'common' && factor.share > 0));
});

test('conflicting timestamps or outcomes are excluded instead of choosing a convenient snapshot', () => {
  const { before, target, rows } = fixture();
  const changed = { ...target, completedAt: 99 };
  const report = rankGlobalUpsets(rows, { 1: [...before, target], 2: [...before, changed] });
  assert.equal(report.top.length, 0);
  assert.equal(report.coverage.skipped.conflictingTarget, 1);
  assert.deepEqual(report.coverage.conflictingSetIds, [target.id]);
});

test('the pool the list picks from is sorted by lowest winner probability, independent of input order', () => {
  const history = Array.from({ length: 75 }, (_, i) => played(2, 1, 100 + i * 2));
  const targets = Array.from({ length: 70 }, (_, i) => played(1, 2, 101 + i * 2));
  const histories = { 1: [...history, ...targets], 2: [...history, ...targets] };
  const rows = targets.map((set) => local(set));
  const result = rankGlobalUpsets(rows, histories);
  assert.equal(result.top.length, 60);
  assert.deepEqual(result.top, rankGlobalUpsets(rows.toReversed(), histories).top);
  assert.ok(result.top.every((set, i) => i === 0 || set.probability >= result.top[i - 1].probability));
});

test('local candidate collection folds ids and excludes DQs, teams and duplicates', () => {
  const { target } = fixture();
  const row = local(target);
  const dq = { ...row.sets[0], id: 'dq', lScore: -1 };
  const teams = { ...row.sets[0], id: 'teams', wPlayers: [{ id: 1 }, { id: 3 }] };
  const aliased = { ...row.sets[0], id: 'alias', wPlayers: [{ id: 11 }] };
  const result = collectLocalCandidates([{ ...row, sets: [...row.sets, dq, teams, aliased] }, row], { 11: '1' });
  assert.equal(result.candidates.length, 2);
  assert.equal(result.candidates.find((set) => set.setId === 'alias').winner.playerId, '1');
  assert.equal(result.excluded.dq, 1);
  assert.equal(result.excluded.teams, 1);
  assert.equal(result.excluded.duplicate, 1);
});

test('bounded candidate samples retain remaining candidate and player jobs', () => {
  const rows = [local(played(1, 2, 200)), local(played(1, 2, 201)), local(played(3, 4, 202))];
  const plan = makePlan(rows, {}, { candidates: 1 });
  assert.equal(plan.selectedSetIds.length, 1);
  assert.equal(plan.remainingSetIds.length, 2);
  assert.equal(plan.allPlayerIds.length, 4);
  assert.equal(plan.pendingPlayerIds.length, 2);
  assert.equal(plan.remainingPlayerIds.length, 2);
  assert.equal(plan.sample, true);
  assert.match(plan.selection, /appearances/i);
});

test('cost estimates disclose unknown global pages and reuse completed player caches', () => {
  const rows = [local(played(1, 2, 200))];
  const cache = { players: { 1: cached([]), 2: { complete: false, totalPages: 6, pagesFetched: [1, 2], sets: [] } } };
  const plan = makePlan(rows, cache);
  assert.deepEqual(plan.pendingPlayerIds, ['2']);
  assert.equal(plan.cost.knownRemainingPages, 4);
  assert.equal(plan.cost.unknownPlayerHistories, 0);
  assert.equal(makePlan(rows, {}).cost.unknownPlayerHistories, 2);
  assert.equal(makePlan(rows, {}).cost.minimumRequests, 2);
});

test('local page workload does not charge every guest alias for the canonical history', () => {
  const rows = Array.from({ length: 50 }, (_, i) => local(played(1, 2, 200 + i)));
  const plan = makePlan(rows, { aliases: { 11: '1', 12: '1' } });
  assert.equal(plan.cost.minimumRequests, 4);
  assert.equal(plan.cost.localSetPageFloor, 6);
});

test('paging follows totalPages past short and empty pages and resumes after a failed page', async () => {
  const cache = { players: {} };
  const checkpoints = [];
  let failed = false;
  const page = async (id, n) => {
    if (n === 3 && !failed) { failed = true; throw new Error('interrupted'); }
    return { totalPages: 4, sets: n === 2 ? [] : [played(2, 1, 100 + n, { id: `page${n}` })] };
  };
  const save = async () => checkpoints.push(structuredClone(cache));
  await assert.rejects(fetchPlayerHistory('1', cache, { fetchPage: page, checkpoint: save }), /interrupted/);
  assert.deepEqual(cache.players[1].pagesFetched, [1, 2]);
  assert.equal(cache.players[1].complete, false);
  const calls = [];
  await fetchPlayerHistory('1', cache, { fetchPage: async (id, n) => { calls.push(n); return page(id, n); }, checkpoint: save });
  assert.deepEqual(calls, [3, 4]);
  assert.equal(cache.players[1].complete, true);
  assert.equal(cache.players[1].sets.length, 3);
  assert.ok(checkpoints.length >= 4);
});

test('explicit page discovery learns request cost without mistaking page one for complete history', async () => {
  const cache = { players: {} };
  const calls = [];
  const fetchPage = async (id, page) => { calls.push(page); return { totalPages: 3, sets: [] }; };
  await fetchPlayerHistory('1', cache, { fetchPage, discoverOnly: true });
  assert.deepEqual(calls, [1]);
  assert.equal(cache.players[1].complete, false);
  assert.equal(cache.players[1].totalPages, 3);
  await fetchPlayerHistory('1', cache, { fetchPage });
  assert.deepEqual(calls, [1, 2, 3]);
  assert.equal(cache.players[1].complete, true);
});

test('CLI defaults to all candidates and players, validates bounds, and estimates without a fetch flag', () => {
  const options = parseArgs([]);
  assert.equal(options.game, 'Ultimate');
  assert.equal(options.players, Infinity);
  assert.equal(options.candidates, Infinity);
  assert.equal(options.fetch, false);
  assert.equal(parseArgs(['--players', '5', '--candidates', '50']).players, 5);
  assert.equal(parseArgs(['--probe']).probe, true);
  assert.equal(parseArgs(['--game', 'melee']).game, 'Melee');
  assert.throws(() => parseArgs(['--game', 'brawl']));
  for (const args of [['--players', '0'], ['--candidates', '-1'], ['--players'], ['--unknown']]) {
    assert.throws(() => parseArgs(args));
  }
});

test('the game defaults to Ultimate and --game takes only the games the pages have', () => {
  assert.equal(parseArgs([]).game, 'Ultimate');
  assert.equal(parseArgs(['--game', 'melee', '--fetch']).game, 'Melee');
  assert.equal(parseArgs(['--game', 'Ultimate']).game, 'Ultimate');
  for (const args of [['--game'], ['--game', 'nasb']]) assert.throws(() => parseArgs(args), /ultimate or melee/);
});

test('melee selection reads the rows the melee pages rank, and ultimate selection stays as it was', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'upsets-'));
  try {
    const row = (eventId, game, extra = {}) => JSON.stringify({ eventId, game, eventName: `${game} Singles`, games: [], sets: [], ...extra });
    for (const sub of ['melee', 'pre-rebrand', 'one-offs']) mkdirSync(path.join(dir, sub));
    writeFileSync(path.join(dir, 'chars-by-event.jsonl'), [
      row(1, 'Melee'), row(2, 'Ultimate'),
      row(3, 'Melee', { eventName: 'Melee Doubles' }),
      JSON.stringify({ eventId: 4, game: 'Melee', eventName: 'Melee Singles', sets: [] }),
    ].join('\n'));
    writeFileSync(path.join(dir, 'melee', 'chars-by-event.jsonl'), row(5, 'Melee'));
    writeFileSync(path.join(dir, 'pre-rebrand', 'chars-by-event.jsonl'), [row(6, 'Melee'), row(7, 'Ultimate')].join('\n'));
    writeFileSync(path.join(dir, 'one-offs', 'chars-by-event.jsonl'), [row(8, 'Melee'), row(9, 'Ultimate')].join('\n'));
    writeFileSync(path.join(dir, 'offweek-chars-by-event.jsonl'), [row(10, 'Melee'), row(11, 'Ultimate')].join('\n'));
    const ids = (rows) => rows.map((r) => r.eventId).sort((a, b) => a - b);
    assert.deepEqual(ids(loadLocalRows(dir, 'Melee')), [1, 5]);
    assert.deepEqual(ids(loadLocalRows(dir)), [2, 7, 11]);
    // a series with no melee folder just has its own file's melee
    rmSync(path.join(dir, 'melee'), { recursive: true });
    assert.deepEqual(ids(loadLocalRows(dir, 'Melee')), [1]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('melee plans wait on the account a guest joined, not on the guest', () => {
  const rows = [local(played(1, 99, 200), { game: 'Melee' })];
  const cache = { aliases: { 99: '2', 11: '2' }, guessed: ['99'] };
  const plan = makePlan(rows, cache, { game: 'Melee' });
  // 2 never played melee under its own id, and 11 is a certain merge of it, which the list does wait on
  assert.deepEqual([...plan.allPlayerIds].sort(), ['1', '11', '2']);
  assert.deepEqual([...plan.pendingPlayerIds].sort(), ['1', '11', '2']);
  assert.match(plan.selection, /non-DQ Melee singles/);
  assert.match(makePlan(rows, cache).selection, /non-DQ Ultimate singles/);
});

test('a melee run keeps its own job and report, so ultimate\'s are never written over', () => {
  assert.deepEqual(outputsOf('some-series'), { job: 'some-series', report: 'global-upsets.json' });
  assert.deepEqual(outputsOf('some-series', 'Ultimate'), outputsOf('some-series'));
  const melee = outputsOf('some-series', 'Melee');
  assert.notEqual(melee.job, 'some-series');
  assert.notEqual(melee.report, 'global-upsets.json');
});

test('melee upsets reach the melee list, from melee history only, and not the ultimate one', () => {
  const asMelee = (set) => ({ ...set, event: { ...set.event, name: 'Melee Singles', videogame: { id: 1, displayName: 'Melee' } } });
  const { before, target } = fixture();
  const history = [...before, target].map(asMelee);
  // the same two players in ultimate go the other way, which melee's numbers must not see
  const ultimate = Array.from({ length: 20 }, (_, i) => played(1, 2, 120 + i));
  const rows = [local(asMelee(target), { game: 'Melee', eventName: 'Melee Singles' })];
  const report = rankGlobalUpsets(rows, { players: { 1: cached([...history, ...ultimate]), 2: cached([...history, ...ultimate]) } });
  assert.equal(report.coverage.evaluated, 1);
  assert.equal(report.top.length, 1);
  assert.equal(report.top[0].game, 'Melee');
  assert.deepEqual(report.top[0].winner.record, { wins: 0, losses: 8, total: 8 });
  assert.deepEqual(report.top[0].h2h, { wins: 0, losses: 8, total: 8 });
  assert.ok(report.top[0].botPrediction.probability < 0.5);
  assert.match(upsetTable(report, { game: 'Melee' }), /The biggest upsets out of 1 singles sets/);
  assert.match(upsetTable(report), /No upsets to show here yet/);
});
