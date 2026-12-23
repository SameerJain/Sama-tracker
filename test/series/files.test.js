// saved data, which one bad moment must never lose
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  everySeries, readFolders, readJSON, readJSONL, readRegistry, retrying, stillRunning, takeLock, writeAtomic, writeJSON, writeJSONL,
} from '../../series/shared/files.mjs';
import { loadSeriesPlayers } from '../../series/stats/player-data.mjs';
import { readDoublesSources } from '../../series/stats/doubles.mjs';
import { wholeSeries } from '../../series/stats/totals.mjs';
import { tempFolder } from '../helpers/temp-folder.js';

test('a missing file reads as empty, and a broken or unreadable one stops the run instead', (t) => {
  const dir = tempFolder(t, {
    'sets.jsonl': '{"id":1}\n\n{"id":2}\n',
    'broken.jsonl': '{"id":1}\n{"id":',
    'broken.json': '[{"id":1},{"id"',
  });
  const at = (file) => path.join(dir, file);
  assert.deepEqual(readJSON(at('nope.json'), []), []);
  assert.deepEqual(readJSONL(at('nope.jsonl')), []);
  assert.deepEqual(readJSONL(at('sets.jsonl')), [{ id: 1 }, { id: 2 }]);
  assert.throws(() => readJSON(at('broken.json'), []), /broken\.json is not valid JSON, not touching it/);
  assert.throws(() => readJSONL(at('broken.jsonl')), /broken\.jsonl is not valid JSON, not touching it/);
  assert.equal(readFileSync(at('broken.json'), 'utf8'), '[{"id":1},{"id"');
  // a folder where a file should be can't be read on any system, and it isn't the missing file a fallback is for
  for (const file of ['doubles.json', 'p/tournaments-events.json', 'w/attendance-side.json']) mkdirSync(at(file), { recursive: true });
  const cantRead = /EISDIR|EPERM|EACCES/;
  assert.throws(() => readJSON(dir, []), cantRead);
  assert.throws(() => readDoublesSources(dir), cantRead);
  assert.throws(() => loadSeriesPlayers(at('p')), cantRead);
  assert.throws(() => wholeSeries(at('w'), { dayOf: () => 'x' }), cantRead);
});

test('the registry comes from the folder a script was given, and a folder without one stops the script', (t) => {
  assert.throws(() => readRegistry(tempFolder(t)), /no series\/series\.json in/);
  const root = tempFolder(t, { 'series/series.json': { a: { outDir: 'x', researchDir: 'notes/a' } } });
  assert.deepEqual(everySeries(root), [{ slug: 'a', dir: path.join(root, 'notes/a'), outDir: 'x', researchDir: 'notes/a' }]);
  assert.ok(readRegistry()['ub-smash-royale']);
});

test('the same files in several folders read as one list, a folder at a time', (t) => {
  const dir = tempFolder(t, { 'standings.json': [1], 'sets.jsonl': [2, 3], 'melee/standings.json': [4] });
  assert.deepEqual(readFolders(dir, ['standings.json', 'sets.jsonl']), [1, 2, 3, 4]);
  assert.deepEqual(readFolders(dir, ['standings.json'], ['melee', '']), [4, 1]);
});

test('a saved file has a line break at the end only where it always had one', (t) => {
  const file = path.join(tempFolder(t), 'saved.json');
  const saved = () => readFileSync(file, 'utf8');
  writeJSON(file, { a: [1] });
  assert.equal(saved(), JSON.stringify({ a: [1] }, null, 2));
  writeJSON(file, { a: [1] }, '\n');
  assert.ok(saved().endsWith('}\n'));
  writeJSONL(file, [{ a: 1 }, { a: 2 }]);
  assert.equal(saved(), '{"a":1}\n{"a":2}\n');
});

test('a write that fails leaves what was there and no temp file behind', (t) => {
  const dir = tempFolder(t, { saved: 'first' });
  writeAtomic(path.join(dir, 'saved'), 'second');
  assert.equal(readFileSync(path.join(dir, 'saved'), 'utf8'), 'second');
  // a folder sitting where the file should go can't be renamed over
  mkdirSync(path.join(dir, 'blocked'));
  assert.throws(() => writeAtomic(path.join(dir, 'blocked'), 'third'));
  assert.deepEqual(readdirSync(dir), ['blocked', 'saved']);
});

test('a locked file gets a few more tries, and anything else fails right away', () => {
  let tries;
  const failing = (code, times) => () => {
    if (++tries <= times) throw Object.assign(new Error(code), { code });
    return 'done';
  };
  tries = 0;
  assert.equal(retrying(failing('EBUSY', 2)), 'done');
  tries = 0;
  assert.throws(() => retrying(failing('ENOENT', 2)), /ENOENT/);
  assert.equal(tries, 1);
});

test('only one run holds the lock, and a dead or stuck run gives it up', (t) => {
  const file = path.join(tempFolder(t), 'refresh.lock');
  const holder = () => JSON.parse(readFileSync(file, 'utf8')).pid;
  const take = (pid, now, isRunning) => takeLock(file, { pid, now, isRunning: () => isRunning });
  take(5, 1000);
  assert.equal(take(6, 2000, true), null);
  // its run has died
  const second = take(6, 3000, false);
  assert.equal(holder(), 6);
  // still there, but past anything the task allows
  const third = take(7, 3000 + 4 * 3600_000, true);
  assert.equal(holder(), 7);
  // the run it replaced finishing late doesn't take the new one's lock away
  second();
  assert.equal(holder(), 7);
  third();
  assert.ok(!existsSync(file));
  // a lock cut off mid-write has no run behind it
  writeFileSync(file, '{"pi');
  assert.ok(take(8, 1));
  // a folder where the lock goes isn't something waiting would fix
  assert.throws(() => takeLock(path.join(path.dirname(file), 'nope/lock')), /ENOENT/);
});

test('a process counts as running when it\'s there, someone else\'s included', () => {
  const failing = (code) => () => { throw Object.assign(new Error(code), { code }); };
  assert.deepEqual([stillRunning(process.pid), stillRunning(1, failing('EPERM')), stillRunning(1, failing('ESRCH'))], [true, true, false]);
});
