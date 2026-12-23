// saved data, read and written so one bad moment can't lose it. the refresh runs unattended on a laptop that sleeps, has
// antivirus and can run out of battery mid-write
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// the repo. scripts take a root of their own that starts as this one, so a test can run them on a temp folder
export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

// the folders a series keeps its smash events in, its own first
export const SMASH_FOLDERS = ['', 'pre-rebrand', 'melee', 'one-offs'];
// and every folder it can keep any event in
export const EVENT_FOLDERS = [...SMASH_FOLDERS, 'sf6', 'rivals'];

const LOCKED = new Set(['UNKNOWN', 'EPERM', 'EBUSY', 'EACCES']);
// windows antivirus or sync can hold a file it just saw written for a moment. those wait 200ms and try again, up to 2 seconds
export function retrying(work) {
  for (let tries = 1; ; tries++) {
    try {
      return work();
    } catch (err) {
      if (!LOCKED.has(err.code) || tries >= 10) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

// null for a missing file, and only a missing file. reading a locked or half-written one as empty would have the run save
// over everything it had, so those throw and the run tries again next tick
function readText(file) {
  try {
    return retrying(() => fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

function parse(file, text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${file} is not valid JSON, not touching it: ${err.message}`);
  }
}

export function readJSON(file, fallback) {
  const text = readText(file);
  return text === null ? fallback : parse(file, text);
}

// one JSON value a line. a missing file is no lines
export function readJSONL(file) {
  return (readText(file) ?? '').split('\n').filter((line) => line.trim()).map((line) => parse(file, line));
}

// a saved list, whichever way it's kept
export const readRows = (file) => (file.endsWith('.jsonl') ? readJSONL(file) : readJSON(file, []));

// all the rows of these files in each of these folders of a series
export const readFolders = (dir, files, folders = EVENT_FOLDERS) => folders
  .flatMap((folder) => files.flatMap((file) => readRows(path.join(dir, folder, file))));

// every series and where it lives, by slug. nothing here works without it, so a missing one stops the run
export function readRegistry(root = ROOT) {
  const registry = readJSON(path.join(root, 'series/series.json'));
  if (!registry) throw new Error(`no series/series.json in ${root}`);
  return registry;
}

// the same as a list, each with its slug and the folder its saved events are in
export const everySeries = (root = ROOT) => Object.entries(readRegistry(root))
  .map(([slug, config]) => ({ ...config, slug, dir: path.join(root, config.researchDir) }));

// written beside it and renamed over it, so a crash or a full disk leaves the old file whole
export function writeAtomic(file, text) {
  const temp = `${file}.${process.pid}.tmp`;
  try {
    retrying(() => fs.writeFileSync(temp, text));
    retrying(() => fs.renameSync(temp, file));
  } catch (err) {
    fs.rmSync(temp, { force: true });
    throw err;
  }
}

// some files have always been saved with a line break at the end, and keep it so a run that changed nothing shows no change
export const writeJSON = (file, value, end = '') => writeAtomic(file, JSON.stringify(value, null, 2) + end);
export const writeJSONL = (file, rows) => writeAtomic(file, `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`);
// a list, the way readRows reads it back
export const writeRows = (file, rows) => (file.endsWith('.jsonl') ? writeJSONL(file, rows) : writeJSON(file, rows));

// one run at a time. the Windows task won't start a second, but a run by hand can land on top of it. a lock whose run has
// died, or is older than the task's 2 hour limit, gets replaced. gives back the release, or null if a run is going
const LOCK_LIMIT_MS = 3 * 3600_000;
export const stillRunning = (pid, kill = process.kill) => {
  try {
    kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
};

// null when it's gone, or half written because its run died there
function lockHolder(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function takeLock(file, { now = Date.now(), isRunning = stillRunning, pid = process.pid } = {}) {
  for (let tries = 0; tries < 2; tries++) {
    try {
      const handle = fs.openSync(file, 'wx');
      fs.writeSync(handle, JSON.stringify({ pid, at: now }));
      fs.closeSync(handle);
      // a run so late its lock got replaced leaves the new one alone
      return () => {
        if (lockHolder(file)?.pid === pid) fs.rmSync(file, { force: true });
      };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const held = lockHolder(file);
      if (held && now - held.at < LOCK_LIMIT_MS && isRunning(held.pid)) return null;
      fs.rmSync(file, { force: true });
    }
  }
  return null;
}
