import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { stateDir } from '../helpers/bot.js';
import { quiet } from '../helpers/series-startgg.js';
import { mockApi } from '../helpers/startgg.js';
import { putFiles, tempFolder } from '../helpers/temp-folder.js';
import { fetchHistories, main, trackedPlayers } from '../../scripts/backtest.js';

const page = (totalPages = 1) => ({ pageInfo: { totalPages }, nodes: [] });
function fakeStartGG(pages) {
  const asked = [];
  mockApi(({ query, variables }) => {
    asked.push({ id: variables.id, page: variables.page });
    // a player whose event history won't load still gets their sets counted
    if (variables.id === 'u-bad') throw new Error('no');
    return query.includes('user(id') ? { user: { player: { sets: page() }, events: page() } } : { player: { sets: page(pages) } };
  });
  return asked;
}

test('the backtest finds tracked players in single-server and multi-server state files, each once', (t) => {
  const { a, b, c, d } = {
    a: { playerId: 1, tag: 'A' }, b: { tag: 'no player id' }, c: { playerId: 2, tag: 'C' }, d: { playerId: 1, tag: 'A again' },
  };
  const folder = tempFolder(t, { 'tracked.json': { players: { a, b }, guilds: { g: { players: { c, d } }, empty: {} } }, 'none.json': {} });
  const file = join(folder, 'tracked.json');
  assert.deepEqual(trackedPlayers(file).map((p) => p.tag).sort(), ['A again', 'C']);
  assert.deepEqual(trackedPlayers(join(folder, 'none.json')), []);
});

test('fetching a history reads every page, and an account\'s events are optional', async (t) => {
  const asked = fakeStartGG(2);
  quiet(t);
  const histories = await fetchHistories([
    { playerId: 1, userId: 'u1', tag: 'A', slug: 'user/a' }, { playerId: 2, tag: 'B', slug: 'user/b' },
  ]);
  assert.deepEqual([...histories.keys()], ['1', '2']);
  assert.deepEqual(histories.get('1').player, { playerId: 1, userId: 'u1', tag: 'A', slug: 'user/a' });
  assert.equal(histories.get('2').events, null);
  assert.ok(asked.filter((each) => each.id === 1 && each.page).length >= 2);
  const bad = await fetchHistories([{ playerId: 3, userId: 'u-bad', tag: 'C' }]);
  assert.equal(bad.get('3').events, null);
});

test('the backtest loads a saved file or fetches and saves one, and needs a token for that', async (t) => {
  const said = quiet(t);
  const folder = tempFolder(t, { 'saved.json': {}, 'state-file.json': { players: { a: { playerId: 1, tag: 'A' } } } });
  await main(['--load', join(folder, 'saved.json')]);
  assert.match(said.at(-1), /had anything to predict with/);
  delete process.env.STARTGG_TOKEN;
  t.after(() => { process.env.STARTGG_TOKEN = 'test-token'; });
  await assert.rejects(main([]), /STARTGG_TOKEN isn't set/);
  process.env.STARTGG_TOKEN = 'test-token';
  fakeStartGG();
  const out = join(folder, 'out.json');
  await main(['--state', join(folder, 'state-file.json'), '--save', out]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(out, 'utf8'))), ['1']);
  // no --save, and the state file comes from the bot's own folder
  putFiles(stateDir, { 'state.json': { players: {} } });
  await main([]);
});

test('the spanish check runs as a script and finds nothing missing', () => {
  const res = spawnSync(process.execPath, ['scripts/spanish.js'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Everything has spanish\./);
});

test('the backtest runs as a script', (t) => {
  const folder = tempFolder(t, { 'saved.json': {} });
  assert.equal(spawnSync(process.execPath, ['scripts/backtest.js', '--load', join(folder, 'saved.json')], { encoding: 'utf8' }).status, 0);
  const bad = spawnSync(process.execPath, ['scripts/backtest.js', '--load', join(folder, 'nope.json')], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
});
