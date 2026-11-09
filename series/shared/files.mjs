// saved data, read and written so one bad moment can't lose it. the refresh runs unattended on a laptop that sleeps, has
// antivirus and can run out of battery mid-write
import fs from 'node:fs';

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

// a missing file is the fallback, and only a missing file. reading a locked or half-written one as empty would have the
// run save over everything it had, so those throw and the run tries again next tick
export function readJSON(file, fallback) {
  let text;
  try {
    text = retrying(() => fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${file} is not valid JSON, not touching it: ${err.message}`);
  }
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

export const writeJSON = (file, value) => writeAtomic(file, JSON.stringify(value, null, 2));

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
export function takeLock(file, { now = Date.now(), isRunning = stillRunning, pid = process.pid } = {}) {
  for (let tries = 0; tries < 2; tries++) {
    try {
      const handle = fs.openSync(file, 'wx');
      fs.writeSync(handle, JSON.stringify({ pid, at: now }));
      fs.closeSync(handle);
      // a run so late its lock got replaced leaves the new one alone
      return () => {
        let held = null;
        try { held = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* already gone */ }
        if (held?.pid === pid) fs.rmSync(file, { force: true });
      };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let held = null;
      try { held = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* half written, so its run died there */ }
      if (held && now - held.at < LOCK_LIMIT_MS && isRunning(held.pid)) return null;
      fs.rmSync(file, { force: true });
    }
  }
  return null;
}
