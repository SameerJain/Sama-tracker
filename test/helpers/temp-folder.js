// a folder of its own for one test, gone once the test is
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const written = (file, value) => {
  if (typeof value === 'string') return value;
  return file.endsWith('.jsonl') ? value.map((row) => `${JSON.stringify(row)}\n`).join('') : JSON.stringify(value);
};

// files are by path, with a string kept as it is and anything else saved as json
export function putFiles(folder, files) {
  for (const [name, value] of Object.entries(files)) {
    const file = path.join(folder, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, written(name, value));
  }
}

export function tempFolder(t, files = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'series-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  putFiles(folder, files);
  return folder;
}
