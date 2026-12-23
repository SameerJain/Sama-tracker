import assert from 'node:assert/strict';
import test from 'node:test';
import { run } from '../../scripts/check.js';
import { quiet } from '../helpers/series-startgg.js';
import { putFiles, tempFolder } from '../helpers/temp-folder.js';

test('the file check names what won\'t parse, and fails the run', (t) => {
  const said = quiet(t);
  const root = tempFolder(t, { 'src/deep/good.js': 'const a = 1;', 'test/good.js': '', 'docs/bad.js': 'const = ;' });
  run([], root);
  assert.equal(said.at(-1), 'checked 2 files');
  putFiles(root, { 'scripts/bad.js': 'const = ;' });
  assert.throws(() => run([], root), /1 file\(s\) failed --check/);
  assert.match(said.at(-1), /syntax error in .*bad\.js/);
});
