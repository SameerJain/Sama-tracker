import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { stateDir } from '../helpers/bot.js';
import * as store from '../../src/store.js';

const { guildLocal, save, state, syncToDisk, writeHeartbeat } = store;
const onDisk = () => JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8')).players;

// how long a save takes decides the gap to the next one, so a busy computer can't change it here
const savesTake = (t, ms) => {
  let now = 0;
  return t.mock.method(performance, 'now', () => (now += ms));
};

// a check posting twenty sets saved twenty times, each a whole rewrite of the file
test('a save writes at once, saves under a second after it share one write, and a clock gone back writes at once', (t) => {
  savesTake(t, 5);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() + 60_000 });
  const before = store.saveCount;
  state.players = { first: 1 };
  save();
  assert.deepEqual(onDisk(), { first: 1 });
  t.mock.timers.tick(200);
  state.players = { second: 1 };
  save();
  state.players = { third: 1 };
  save();
  assert.deepEqual(onDisk(), { first: 1 });
  assert.equal(store.saveCount, before + 1);
  t.mock.timers.tick(800);
  assert.deepEqual(onDisk(), { third: 1 });
  assert.equal(store.saveCount, before + 2);
  t.mock.timers.setTime(Date.now() - 10_000);
  state.players = { back: 1 };
  save();
  assert.deepEqual(onDisk(), { back: 1 });
});

// nothing else runs while a save does, so with a lot of servers one a second left commands no time to answer
test('a slow save waits longer before the next one, ten times what it took', (t) => {
  const took = savesTake(t, 300);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() + 90_000 });
  state.players = { first: 1 };
  save();
  state.players = { second: 1 };
  save();
  t.mock.timers.tick(2999);
  assert.deepEqual(onDisk(), { first: 1 });
  took.mock.restore();
  savesTake(t, 5);
  t.mock.timers.tick(1);
  assert.deepEqual(onDisk(), { second: 1 });
  state.players = { third: 1 };
  save();
  t.mock.timers.tick(1000);
  assert.deepEqual(onDisk(), { third: 1 });
});

test('a waiting save that can\'t write is logged instead of taking the bot down, and the next one tries again', (t) => {
  savesTake(t, 5);
  const said = [];
  t.mock.method(console, 'error', (line) => said.push(line));
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() + 120_000 });
  save();
  // the temp file it writes before renaming can't be made
  mkdirSync(join(stateDir, 'state.json.tmp'));
  state.players = { stuck: 1 };
  save();
  t.mock.timers.tick(1000);
  assert.match(said.join('\n'), /couldn't save state \(/);
  rmSync(join(stateDir, 'state.json.tmp'), { recursive: true });
  t.mock.timers.tick(1000);
  save();
  assert.deepEqual(onDisk(), { stuck: 1 });
});

test('whatever save is still waiting gets written at exit, and one that can\'t be is logged', () => {
  const run = (setup) => {
    const dir = mkdtempSync(join(tmpdir(), 'sama-store-exit-'));
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', `
      const { mkdirSync } = await import('node:fs');
      const { state, save } = await import('./src/store.js');
      state.players = { a: 1 };
      save();
      ${setup}
      state.players = { b: 2 };
      save();
    `], { encoding: 'utf8', env: { ...process.env, STATE_DIR: dir } });
    const saved = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')).players;
    rmSync(dir, { recursive: true, force: true });
    return { res, saved };
  };
  const written = run('');
  assert.equal(written.res.status, 0, written.res.stderr);
  assert.deepEqual(written.saved, { b: 2 });
  const blocked = run(`mkdirSync(process.env.STATE_DIR + '/state.json.tmp');`);
  assert.match(blocked.res.stderr, /couldn't save state on exit/);
  assert.deepEqual(blocked.saved, { a: 1 });
});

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
  const file = join(stateDir, 'sync-me');
  writeFileSync(file, 'x');
  assert.equal(syncToDisk(file, () => {}), true);
  assert.equal(syncToDisk(file, () => { throw new Error('windows says no'); }), false);
  assert.equal(syncToDisk(join(stateDir, 'not-there')), false);
});

test('a heartbeat that can\'t be written is logged, since it only ever says how long the bot was off', (t) => {
  const said = [];
  t.mock.method(console, 'error', (line) => said.push(line));
  mkdirSync(join(stateDir, 'heartbeat'));
  writeHeartbeat(123);
  rmSync(join(stateDir, 'heartbeat'), { recursive: true });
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
  const fine = startWith({ 'state.json': '{"players":{"a":{}}}' });
  assert.equal(fine.status, 0);
  assert.match(fine.stdout, /"a":\{\}/);
  // nothing wrong with it, so there's nothing to say
  assert.equal(fine.stderr, '');
  const backup = startWith({ 'state.json': '{oops', 'state.json.bak': '{"players":{"b":{}}}' });
  assert.equal(backup.status, 0);
  assert.match(backup.stdout, /"b":\{\}/);
  assert.match(backup.stderr, /trying .*\.bak/);
  const neither = startWith({ 'state.json': '{oops', 'state.json.bak': '{oops' });
  assert.equal(neither.status, 1);
  assert.match(neither.stderr, /fix or delete it/);
  // a missing or wrong-shaped main file falls back to the backup too, not to empty defaults
  const missing = startWith({ 'state.json.bak': '{"players":{"c":{}}}' });
  assert.equal(missing.status, 0);
  assert.match(missing.stdout, /"c":\{\}/);
  assert.match(missing.stderr, /trying .*\.bak/);
  const wrongRoot = startWith({ 'state.json': '[]', 'state.json.bak': '{"players":{"d":{}}}' });
  assert.equal(wrongRoot.status, 0);
  assert.match(wrongRoot.stdout, /"d":\{\}/);
  // no files at all is a genuinely new install, and an unreadable one with no usable backup quits
  const fresh = startWith({});
  assert.equal(fresh.status, 0);
  assert.match(fresh.stdout, /^\{\}/);
  const wrongRootAlone = startWith({ 'state.json': '[]' });
  assert.equal(wrongRootAlone.status, 1);
  assert.match(wrongRootAlone.stderr, /fix or delete it/);
  const badBackup = startWith({ 'state.json': '{oops', 'state.json.bak': '[]' });
  assert.equal(badBackup.status, 1);
});

test('a key with the wrong shape falls back to its default, whatever kind of default it has', () => {
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { cleanState } = await import('./src/store.js');
    const out = cleanState({
      players: [], posted: {}, deploy: 'text', weeklyRecap: { sent: 1 }, channelId: 5,
      guilds: { odd: 'text', fine: { players: { 1: null, 2: { tag: 'Kept' } }, tournaments: { 3: 'text' }, links: { 4: 1 } } },
    });
    console.log(JSON.stringify([out.players, out.posted, out.deploy, out.weeklyRecap, out.channelId, out.guilds.fine.players, out.guilds.odd.players,
      ...[undefined, 0, 30].map((days) => cleanState({ retention: { days } }).retention)]));
  `], { encoding: 'utf8', env: { ...process.env, STATE_DIR: mkdtempSync(join(tmpdir(), 'sama-store-shape-')) } });
  assert.equal(res.status, 0, res.stderr);
  const [players, posted, deploy, weeklyRecap, channelId, kept, odd, ...retention] = JSON.parse(res.stdout);
  assert.deepEqual(retention, [{ days: 90 }, { days: 90 }, { days: 30 }], 'a server\'s data was once kept for good');
  // one entry that isn't an object used to stop every server's bot from starting
  assert.deepEqual([kept, odd], [{ 2: { tag: 'Kept' } }, {}]);
  assert.equal(res.stderr, 'dropped saved data that had the wrong shape: channelId in the main data, players in the main data, posted in the main data, '
    + 'deploy in the main data, everything in server odd, players 1 in server fine, links 4 in server fine, tournaments 3 in server fine\n');
  assert.deepEqual(players, {});
  assert.deepEqual(posted, []);
  assert.equal(deploy, null);
  assert.deepEqual(weeklyRecap, { sent: 1 });
  assert.equal(channelId, null);
});
