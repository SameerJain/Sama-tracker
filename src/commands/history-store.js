import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';

// how long a copy is worth adding to. past this everything gets read again, to pick up edits to old sets
export const KEEP_MS = 6 * 60 * 60_000;
// state.json is on the same disk and a full one couldn't save, so the oldest copies go past this
const MAX_BYTES = 100 * 1024 * 1024;
let db;

// a damaged or unwritable cache must never take down a report or touch the bot's state
function optional(run) {
  try {
    return run();
  } catch (err) {
    console.warn('Using in-memory report history:', err.message);
    closeHistory();
  }
}

export function openHistory(directory) {
  optional(() => {
    mkdirSync(directory, { recursive: true });
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    db = new DatabaseSync(join(directory, 'history.sqlite'));
    db.exec('CREATE TABLE IF NOT EXISTS history (key TEXT PRIMARY KEY, at INTEGER, data BLOB)');
  });
}

export function closeHistory() {
  db?.close();
  db = null;
}

export function readHistory(key) {
  return optional(() => {
    const row = db?.prepare('SELECT data FROM history WHERE key = ? AND at > ?').get(key, Date.now() - KEEP_MS);
    return row && deserialize(row.data);
  });
}

export function writeHistory(key, snapshot) {
  if (!db) return;
  optional(() => {
    db.prepare('INSERT OR REPLACE INTO history VALUES (?, ?, ?)').run(key, snapshot.at, serialize(snapshot));
    db.prepare(`DELETE FROM history WHERE at <= ? OR key IN (
      SELECT key FROM (SELECT key, SUM(LENGTH(data)) OVER (ORDER BY at DESC, key) AS bytes FROM history) WHERE bytes > ?
    )`).run(Date.now() - KEEP_MS, MAX_BYTES);
  });
}
