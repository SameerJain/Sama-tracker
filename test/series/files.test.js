// saved data, which one bad moment must never lose
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { readJSON, retrying, stillRunning, takeLock, writeAtomic, writeJSON } from '../../series/shared/files.mjs';
import { tempFolder } from '../helpers/temp-folder.js';

test('a missing file reads as empty, and a broken or unreadable one stops the run instead', (t) => {
  const dir = tempFolder(t, { 'broken.json': '[{"id":1},{"id"' });
  const at = (file) => path.join(dir, file);
  assert.deepEqual(readJSON(at('nope.json'), []), []);
  assert.throws(() => readJSON(at('broken.json'), []), /broken\.json is not valid JSON, not touching it/);
  assert.equal(readFileSync(at('broken.json'), 'utf8'), '[{"id":1},{"id"');
  // a folder where a file should be can't be read on any system, and it isn't the missing file a fallback is for
  assert.throws(() => readJSON(dir, []), /EISDIR|EPERM|EACCES/);
});

test('a saved file has a line break at the end only when asked for one', (t) => {
  const file = path.join(tempFolder(t), 'saved.json');
  const saved = () => readFileSync(file, 'utf8');
  writeJSON(file, { a: [1] });
  assert.equal(saved(), JSON.stringify({ a: [1] }, null, 2));
  writeJSON(file, { a: [1] }, '\n');
  assert.ok(saved().endsWith('}\n'));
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
  const file = path.join(tempFolder(t), 'collection.lock');
  const holder = () => JSON.parse(readFileSync(file, 'utf8')).pid;
  const take = (pid, now, isRunning) => takeLock(file, { pid, now, isRunning: () => isRunning });
  take(5, 1000);
  assert.equal(take(6, 2000, true), null);
  // its run has died
  const second = take(6, 3000, false);
  assert.equal(holder(), 6);
  // still there, but past anything the job allows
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
