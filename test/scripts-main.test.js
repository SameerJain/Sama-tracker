import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

const directory = mkdtempSync(join(tmpdir(), 'sama-scripts-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { fetchHistories, main, trackedPlayers } = await import('../scripts/backtest.js');
const { setRequestGap } = await import('../src/startgg/queue.js');
after(() => rmSync(directory, { recursive: true, force: true }));
setRequestGap(0);

const fakeStartGG = (t, pages = 1) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const asked = [];
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    asked.push({ id: variables.id, page: variables.page });
    // a player whose event history won't load still gets their sets counted
    if (variables.id === 'u-bad') return { ok: false, status: 400, text: async () => 'no', json: async () => ({ errors: [{ message: 'no' }] }) };
    if (/user\(id/.test(query)) return { ok: true, status: 200, json: async () => ({ data: { user: { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } }, events: { pageInfo: { totalPages: 1 }, nodes: [] } } } }) };
    return { ok: true, status: 200, json: async () => ({ data: { player: { sets: { pageInfo: { totalPages: pages }, nodes: [] } } } }) };
  };
  return asked;
};

test('the backtest finds tracked players in single-server and multi-server state files, each once', () => {
  const file = join(directory, 'tracked.json');
  writeFileSync(file, JSON.stringify({ players: { a: { playerId: 1, tag: 'A' }, b: { tag: 'no player id' } }, guilds: { g: { players: { c: { playerId: 2, tag: 'C' }, d: { playerId: 1, tag: 'A again' } } }, empty: {} } }));
  assert.deepEqual(trackedPlayers(file).map((p) => p.tag).sort(), ['A again', 'C']);
  writeFileSync(file, '{}');
  assert.deepEqual(trackedPlayers(file), []);
});

test('fetching a history reads every page, and an account\'s events are optional', async (t) => {
  const asked = fakeStartGG(t, 2);
  t.mock.method(console, 'error', () => {});
  const histories = await fetchHistories([{ playerId: 1, userId: 'u1', tag: 'A', slug: 'user/a' }, { playerId: 2, tag: 'B', slug: 'user/b' }]);
  assert.deepEqual([...histories.keys()], ['1', '2']);
  assert.deepEqual(histories.get('1').player, { playerId: 1, userId: 'u1', tag: 'A', slug: 'user/a' });
  assert.equal(histories.get('2').events, null);
  assert.ok(asked.filter((each) => each.id === 1 && each.page).length >= 2);
  const bad = await fetchHistories([{ playerId: 3, userId: 'u-bad', tag: 'C' }]);
  assert.equal(bad.get('3').events, null);
});

test('the backtest loads a saved file or fetches and saves one, and needs a token for that', async (t) => {
  const said = [];
  t.mock.method(console, 'log', (line) => said.push(line));
  t.mock.method(console, 'error', () => {});
  const saved = join(directory, 'saved.json');
  writeFileSync(saved, '{}');
  await main(['--load', saved]);
  assert.match(said.at(-1), /had anything to predict with/);
  const token = process.env.STARTGG_TOKEN;
  delete process.env.STARTGG_TOKEN;
  t.after(() => { if (token === undefined) delete process.env.STARTGG_TOKEN; else process.env.STARTGG_TOKEN = token; });
  await assert.rejects(main([]), /STARTGG_TOKEN isn't set/);
  process.env.STARTGG_TOKEN = 'test-token';
  fakeStartGG(t);
  const stateFile = join(directory, 'state-file.json');
  writeFileSync(stateFile, JSON.stringify({ players: { a: { playerId: 1, tag: 'A' } } }));
  const out = join(directory, 'out.json');
  await main(['--state', stateFile, '--save', out]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(out, 'utf8'))), ['1']);
  // no --save, and the state file comes from the bot's own folder
  writeFileSync(join(directory, 'state.json'), JSON.stringify({ players: {} }));
  await main([]);
});

test('the spanish check runs as a script and finds nothing missing', () => {
  const res = spawnSync(process.execPath, ['scripts/spanish.js'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Everything has spanish\./);
});

test('the backtest runs as a script', () => {
  const saved = join(directory, 'script-load.json');
  writeFileSync(saved, '{}');
  assert.equal(spawnSync(process.execPath, ['scripts/backtest.js', '--load', saved], { encoding: 'utf8' }).status, 0);
  const bad = spawnSync(process.execPath, ['scripts/backtest.js', '--load', join(directory, 'nope.json')], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
});
