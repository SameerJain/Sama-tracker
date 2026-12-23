// parses every source and test file with node itself, which finds a typo before npm test spends a minute finding it
import { execFileSync } from 'node:child_process';
import { globSync } from 'node:fs';
import path from 'node:path';
import { asScript } from '../series/shared/script.mjs';

function parses(file) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    return true;
  } catch {
    console.error(`syntax error in ${file}`);
    return false;
  }
}

export function run(_args, root = '.') {
  const files = globSync(['src/**/*.js', 'test/**/*.js', 'scripts/*.js'], { cwd: root }).map((file) => path.join(root, file));
  const failed = files.filter((file) => !parses(file)).length;
  if (failed) throw new Error(`${failed} file(s) failed --check`);
  console.log(`checked ${files.length} files`);
}

asScript(import.meta.url, run);
