// saved data, read and written so one bad moment can't lose it. the archive job runs with nobody watching
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// the repo. scripts take a root of their own that starts as this one, so a test can run them on a temp folder
export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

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
// over everything it had, so those throw and the next run tries again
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

// some files are saved with a line break at the end, and keep it so a run that changed nothing shows no change
export const writeJSON = (file, value, end = '') => writeAtomic(file, JSON.stringify(value, null, 2) + end);

// one run at a time, in case one by hand lands on top of another. a lock whose run has died, or is older than the job's 2 hour
// limit, gets replaced. gives back the release, or null if a run is going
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
