import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

const directory = mkdtempSync(join(tmpdir(), 'sama-store-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { guildLocal, state, syncToDisk, writeHeartbeat } = await import('../src/store.js');
after(() => rmSync(directory, { recursive: true, force: true }));

test('state answers "in", keys and descriptors for the server it\'s in, and the root outside one', () => {
  state.players = { root: 1 };
  assert.equal('players' in state, true);
  assert.equal('nothingLikeThis' in state, false);
  assert.ok(Object.keys(state).includes('players'));
  assert.deepEqual(Object.getOwnPropertyDescriptor(state, 'players').value, { root: 1 });
  guildLocal.run('g1', () => {
    // nothing's saved for this server yet, so asking doesn't make an entry, and it reads what the root has
    assert.deepEqual(Object.getOwnPropertyDescriptor(state, 'players').value, { root: 1 });
    state.players = { here: 1 };
    assert.deepEqual(Object.getOwnPropertyDescriptor(state, 'players').value, { here: 1 });
    assert.equal('players' in state, true);
    // a bot-wide key isn't the server's
    assert.equal('deploy' in state, true);
    assert.ok(Object.keys(state).includes('deploy'));
    assert.deepEqual({ ...state }.players, { here: 1 });
    // a key the server's copy doesn't have reads as there and empty, so spreading state can't throw
    delete state.players;
    const gone = Object.getOwnPropertyDescriptor(state, 'players');
    assert.equal(gone.value, undefined);
    assert.equal(gone.configurable, true);
    assert.equal('players' in state, false);
  });
  assert.deepEqual(state.players, { root: 1 });
});

test('a file that won\'t sync to disk doesn\'t stop a save', () => {
  const file = join(directory, 'sync-me');
  writeFileSync(file, 'x');
  assert.equal(syncToDisk(file, () => {}), true);
  assert.equal(syncToDisk(file, () => { throw new Error('windows says no'); }), false);
  assert.equal(syncToDisk(join(directory, 'not-there')), false);
});

test('a heartbeat that can\'t be written is logged, since it only ever says how long the bot was off', (t) => {
  const said = [];
  t.mock.method(console, 'error', (line) => said.push(line));
  mkdirSync(join(directory, 'heartbeat'));
  writeHeartbeat(123);
  rmSync(join(directory, 'heartbeat'), { recursive: true });
  assert.match(said[0], /couldn't write the heartbeat/);
});

const startWith = (files) => {
  const dir = mkdtempSync(join(tmpdir(), 'sama-store-start-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', "const { state } = await import('./src/store.js'); console.log(JSON.stringify(state.players));"], { encoding: 'utf8', env: { ...process.env, STATE_DIR: dir } });
  rmSync(dir, { recursive: true, force: true });
  return res;
};

test('a broken state file falls back to the backup, and only quits when both are unreadable', () => {
  const fine = startWith({ 'state.json': '{"players":{"a":1}}' });
  assert.equal(fine.status, 0);
  assert.match(fine.stdout, /"a":1/);
  const backup = startWith({ 'state.json': '{oops', 'state.json.bak': '{"players":{"b":2}}' });
  assert.equal(backup.status, 0);
  assert.match(backup.stdout, /"b":2/);
  assert.match(backup.stderr, /trying .*\.bak/);
  const neither = startWith({ 'state.json': '{oops', 'state.json.bak': '{oops' });
  assert.equal(neither.status, 1);
  assert.match(neither.stderr, /fix or delete it/);
});

test('a key with the wrong shape falls back to its default, whatever kind of default it has', () => {
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { cleanState } = await import('./src/store.js');
    const out = cleanState({ players: [], posted: {}, deploy: 'text', weeklyRecap: { sent: 1 }, channelId: 5 });
    console.log(JSON.stringify([out.players, out.posted, out.deploy, out.weeklyRecap, out.channelId]));
  `], { encoding: 'utf8', env: { ...process.env, STATE_DIR: mkdtempSync(join(tmpdir(), 'sama-store-shape-')) } });
  assert.equal(res.status, 0, res.stderr);
  const [players, posted, deploy, weeklyRecap, channelId] = JSON.parse(res.stdout);
  assert.deepEqual(players, {});
  assert.deepEqual(posted, []);
  assert.equal(deploy, null);
  assert.deepEqual(weeklyRecap, { sent: 1 });
  assert.equal(channelId, null);
});
