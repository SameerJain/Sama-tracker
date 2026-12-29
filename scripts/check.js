// parses every source and test file with node itself, which finds a typo before npm test spends a minute finding it
import { execFileSync } from 'node:child_process';
import { globSync } from 'node:fs';
import path from 'node:path';
import { asScript } from '../series/shared/script.mjs';

// one process reads them all, since starting node for each took minutes. it only parses, nothing in them runs
const PARSE = `
  import { readFileSync } from 'node:fs';
  import { SourceTextModule } from 'node:vm';
  const bad = JSON.parse(readFileSync(0, 'utf8')).filter((file) => {
    try { new SourceTextModule(readFileSync(file, 'utf8')); } catch { return true; }
  });
  console.log(JSON.stringify(bad));`;
const FLAGS = ['--experimental-vm-modules', '--no-warnings', '--input-type=module', '--eval', PARSE];

export function run(_args, root = '.') {
  const files = globSync(['src/**/*.js', 'test/**/*.js', 'scripts/*.js'], { cwd: root }).map((file) => path.join(root, file));
  const failed = JSON.parse(execFileSync(process.execPath, FLAGS, { input: JSON.stringify(files) }));
  for (const file of failed) console.error(`syntax error in ${file}`);
  if (failed.length) throw new Error(`${failed.length} file(s) don't parse`);
  console.log(`checked ${files.length} files`);
}

asScript(import.meta.url, run);
