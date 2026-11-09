// the upset backfill's command line, on a temp folder with a fake start.gg
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setRequestGap } from '../src/startgg/queue.js';
import { main } from '../series/backfill-upsets.mjs';

const p = (id) => ({ id, tag: `P${id}` });
const set = (id, w, l) => ({ id, wPlayers: [p(w)], lPlayers: [p(l)], wScore: 2, lScore: 1, dq: false });
const row = (eventId, game, sets) => ({ eventId, tournamentId: eventId, tournamentName: `T${eventId}`, eventName: `${game} Singles`, game, startAt: 1_700_000_000, sets, games: [] });

function repo(t, registry = { s: { researchDir: 'notes' } }) {
  const root = mkdtempSync(join(tmpdir(), 'series-upsets-'));
  t.after(() => { rmSync(root, { recursive: true, force: true }); setRequestGap(800); });
  const put = (file, value) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), typeof value === 'string' ? value : JSON.stringify(value));
  };
  put('series/series.json', registry);
  put('series/player-aliases.json', {});
  mkdirSync(join(root, 'research_notes'));
  const lines = [row(1, 'Ultimate', [set('a', 1, 2), set('b', 2, 3)]), row(2, 'Melee', [set('c', 1, 2)])];
  for (const { researchDir } of Object.values(registry)) put(`${researchDir}/chars-by-event.jsonl`, lines.map((each) => JSON.stringify(each)).join('\n'));
  const log = [];
  t.mock.method(console, 'log', (line) => log.push(String(line)));
  t.mock.method(console, 'error', (line) => log.push(String(line)));
  return { root, put, log, read: (file) => JSON.parse(readFileSync(join(root, file), 'utf8')), has: (file) => existsSync(join(root, file)) };
}
function fakeStartGG(t, { failFor = null } = {}) {
  const original = globalThis.fetch;
  const token = process.env.STARTGG_TOKEN;
  process.env.STARTGG_TOKEN = 'test-token';
  setRequestGap(0);
  t.after(() => { globalThis.fetch = original; if (token === undefined) delete process.env.STARTGG_TOKEN; else process.env.STARTGG_TOKEN = token; });
  const asked = [];
  globalThis.fetch = async (_url, options) => {
    const { variables } = JSON.parse(options.body);
    asked.push(String(variables.id));
    if (String(variables.id) === failFor) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'that player broke' }] }) };
    return { ok: true, status: 200, json: async () => ({ data: { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } } }) };
  };
  return asked;
}

test('--help says how to use it, and an unknown series or cache version stops it', async (t) => {
  const { root, log, put } = repo(t);
  assert.equal(await main(['--help'], root), 0);
  assert.match(log[0], /backfill-upsets\.mjs \[slug\]/);
  await assert.rejects(main(['nope'], root), /Unknown series: nope/);
  put('research_notes/global-player-history.json', { schemaVersion: 2 });
  await assert.rejects(main(['--estimate'], root), /Unsupported global player history cache version/);
});

test('an estimate reports what each series needs and writes nothing, with several series summed up', async (t) => {
  const { root, log, has } = repo(t, { s: { researchDir: 'notes' }, o: { researchDir: 'other' } });
  assert.equal(await main(['--estimate'], root), 0);
  const reports = log.map((line) => JSON.parse(line));
  assert.deepEqual(reports.map((each) => each.series), ['s', 'o', 'combined; shared cache, deduplicated players']);
  assert.equal(reports[0].candidatePool, 'All saved eligible candidate sets');
  assert.equal(reports[2].pendingSourcePlayerIds, 3);
  assert.equal(has('research_notes/global-player-history.json'), false);
  log.length = 0;
  // one series alone has no sum, and a sample says it's a sample
  assert.equal(await main(['s', '--candidates', '1'], root), 0);
  assert.equal(log.length, 1);
  assert.equal(JSON.parse(log[0]).candidatePool, 'Explicit sampled candidate pool');
});

test('known pages count toward the combined total', async (t) => {
  const { root, log, put } = repo(t, { s: { researchDir: 'notes' }, o: { researchDir: 'other' } });
  put('research_notes/global-player-history.json', { schemaVersion: 1, players: { 1: { totalPages: 5, pagesFetched: [1, 2], sets: [], complete: false }, 2: { totalPages: 0, pagesFetched: [], sets: [], complete: false } } });
  assert.equal(await main(['--estimate'], root), 0);
  const combined = JSON.parse(log.at(-1));
  // 3 left of the first player's 5, and one for a player start.gg said had none, since it still takes asking once
  assert.equal(combined.knownRemainingPages, 4);
  assert.equal(combined.unknownGlobalHistories, 1);
});

test('--offline ranks what\'s cached without asking anyone', async (t) => {
  const { root, read, has } = repo(t);
  const asked = fakeStartGG(t);
  assert.equal(await main(['--offline'], root), 0);
  assert.equal(asked.length, 0);
  const report = read('notes/global-upsets.json');
  assert.equal(report.series, 's');
  assert.match(report.candidatePool.label, /All saved eligible local singles/);
  assert.ok(has('research_notes/global-player-history.json'));
  // melee keeps its own job and report
  assert.equal(await main(['--offline', '--game', 'melee'], root), 0);
  assert.ok(has('notes/global-upsets-melee.json'));
  // a sample's report says so
  assert.equal(await main(['--offline', '--candidates', '1'], root), 0);
  assert.match(read('notes/global-upsets.json').candidatePool.label, /Sample of saved local singles/);
});

test('--fetch needs a token', async (t) => {
  const { root } = repo(t);
  const token = process.env.STARTGG_TOKEN;
  delete process.env.STARTGG_TOKEN;
  t.after(() => { if (token !== undefined) process.env.STARTGG_TOKEN = token; });
  await assert.rejects(main(['--fetch'], root), /STARTGG_TOKEN is required/);
});

test('--fetch saves each player\'s history up to the batch, and --probe only asks about who it doesn\'t know', async (t) => {
  const { root, read, log } = repo(t);
  const asked = fakeStartGG(t);
  assert.equal(await main(['--fetch', '--players', '1'], root), 0);
  assert.equal(asked.length, 1);
  const cache = read('research_notes/global-player-history.json');
  assert.equal(Object.keys(cache.players).length, 1);
  assert.match(log.join('\n'), /player \d+: 0 sets/);
  asked.length = 0;
  assert.equal(await main(['--probe'], root), 0);
  assert.equal(asked.length, 2);
});

test('a player that won\'t load saves what it has, stops the batch and fails the run', async (t) => {
  const { root, read, log } = repo(t);
  // player 2 is in the most sets, so they go first
  const asked = fakeStartGG(t, { failFor: '2' });
  assert.equal(await main(['--fetch'], root), 1);
  assert.deepEqual(asked, ['2']);
  const cache = read('research_notes/global-player-history.json');
  assert.match(cache.players[2].lastError.message, /./);
  assert.match(log.join('\n'), /player 2: .*saved progress, stopping this batch/);
  // the report still gets written from what's there
  assert.ok(read('notes/global-upsets.json').generatedAt > 0);
});

test('it runs as a script', () => {
  const res = spawnSync(process.execPath, ['series/backfill-upsets.mjs', '--help'], { encoding: 'utf8' });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /backfill-upsets\.mjs/);
  const bad = spawnSync(process.execPath, ['series/backfill-upsets.mjs', '--what'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Unknown argument/);
});
