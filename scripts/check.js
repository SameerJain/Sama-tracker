import { execFileSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { asScript } from '../series/shared/script.mjs';

// syntax check every source and test file with node's own parser. no linter, no new
// dependency, just catches a typo before npm test spends a minute finding it
export function checkFiles(files, complain = console.error) {
  let failed = 0;
  for (const file of files) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch {
      failed++;
      complain(`syntax error in ${file}`);
    }
  }
  return failed;
}

export function run() {
  const files = [...globSync('src/**/*.js'), ...globSync('test/*.js'), ...globSync('scripts/*.js')];
  const failed = checkFiles(files);
  if (failed) throw new Error(`${failed} file(s) failed --check`);
  console.log(`checked ${files.length} files`);
}

asScript(import.meta.url, run);
