import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { compareToBaseline, main, mergeRuns, readRuns, sourceFiles, uncoveredLines, updatedBaseline } from '../scripts/coverage.js';

const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'coverage-gate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('a line counts as run if anything on it ran, and blank lines and comments never count', () => {
  const source = ['const a = 1;', '', '// a note', 'function b() {', '  return 2;', '}', 'const c = 3;'].join('\n');
  const start = source.indexOf('function b');
  const end = source.indexOf('const c');
  assert.deepEqual(uncoveredLines(source, [{ startOffset: 0, endOffset: source.length, count: 1 }]), []);
  assert.deepEqual(uncoveredLines(source, [{ startOffset: 0, endOffset: source.length, count: 1 }, { startOffset: start, endOffset: end, count: 0 }]), [4, 5, 6]);
  // a branch that ran inside a function that didn't can't happen, but a block that ran inside one that was skipped by another run can
  const inner = source.indexOf('  return');
  assert.deepEqual(uncoveredLines(source, [{ startOffset: start, endOffset: end, count: 0 }, { startOffset: inner, endOffset: inner + 11, count: 1 }]), [4, 6]);
  // windows line endings land on the same lines
  assert.deepEqual(uncoveredLines(source.replace(/\n/g, '\r\n'), [{ startOffset: source.replace(/\n/g, '\r\n').indexOf('  return'), endOffset: source.replace(/\n/g, '\r\n').indexOf('}'), count: 0 }]), [5]);
});

test('a line is only uncovered if no run reached it', () => {
  const runs = [{ path: 'src/a.js', uncovered: [1, 2, 3] }, { path: 'src/a.js', uncovered: [2, 3, 4] }, { path: 'src/b.js', uncovered: [] }];
  assert.deepEqual(mergeRuns(runs), { 'src/a.js': [2, 3], 'src/b.js': [] });
});

test('every source file is on the list, and what a build generates or a test itself is not', (t) => {
  const root = temp(t);
  for (const file of ['src/a.js', 'src/deep/b.js', 'series/c.mjs', 'series/shared/d.mjs', 'web/app.js', 'web/lib/generated.js', 'web/data/e.js', 'scripts/f.js', 'test/g.test.js', 'monday-night-smashball/build.mjs', 'monday-night-smashball/data/h.js', 'notes.txt']) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), '');
  }
  writeFileSync(join(root, 'series', 'series.json'), JSON.stringify({ s: { build: 'monday-night-smashball/build.mjs' } }));
  assert.deepEqual(sourceFiles(root), ['monday-night-smashball/build.mjs', 'scripts/f.js', 'series/c.mjs', 'series/shared/d.mjs', 'src/a.js', 'src/deep/b.js', 'web/app.js']);
});

test('reading a coverage folder keeps only this repo\'s files, without their query strings', (t) => {
  const root = temp(t);
  const dir = join(root, 'cov');
  mkdirSync(dir);
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src', 'a.js'), 'const a = 1;\nconst b = 2;\n');
  const url = pathToFileURL(join(root, 'src', 'a.js')).href;
  writeFileSync(join(dir, 'one.json'), JSON.stringify({ result: [
    { url: `${url}?bust=1`, functions: [{ ranges: [{ startOffset: 0, endOffset: 13, count: 0 }] }] },
    { url: 'node:fs', functions: [{ ranges: [] }] },
    { url: pathToFileURL(join(root, 'elsewhere.js')).href, functions: [{ ranges: [] }] },
    // a file that's since been deleted can't be read
    { url: pathToFileURL(join(root, 'src', 'gone.js')).href, functions: [{ ranges: [] }] },
    { url: pathToFileURL(join(root, 'node_modules', 'x', 'y.js')).href, functions: [{ ranges: [] }] },
  ] }));
  writeFileSync(join(dir, 'not-coverage.txt'), 'hello');
  assert.deepEqual(readRuns(dir, root), [{ path: 'src/a.js', uncovered: [1] }]);
});

test('the gate fails only on lines that got worse, and a new file has to be whole', () => {
  const baseline = { 'src/old.js': 5, 'src/done.js': 2, 'src/gone.js': 9 };
  const current = { 'src/old.js': [1, 2, 3, 4, 5], 'src/done.js': [], 'src/new.js': [7] };
  assert.deepEqual(compareToBaseline(current, baseline), {
    worse: [{ path: 'src/new.js', was: 0, now: 1, lines: [7] }],
    better: [{ path: 'src/done.js', was: 2, now: 0 }, { path: 'src/gone.js', was: 9, now: 0 }],
    remaining: 6,
  });
  assert.deepEqual(compareToBaseline({ 'src/old.js': [1, 2, 3, 4, 5, 6] }, baseline).worse, [{ path: 'src/old.js', was: 5, now: 6, lines: [1, 2, 3, 4, 5, 6] }]);
});

test('the baseline only ever comes down, and a finished file leaves it', () => {
  assert.deepEqual(updatedBaseline({ 'src/a.js': [1, 2], 'src/b.js': [], 'src/new.js': [1] }, { 'src/a.js': 5, 'src/b.js': 2, 'src/c.js': 7 }), { 'src/a.js': 2 });
  assert.deepEqual(updatedBaseline({ 'src/a.js': [1, 2, 3] }, { 'src/a.js': 1 }), { 'src/a.js': 1 });
});

const fakeRepo = (t) => {
  const root = temp(t);
  mkdirSync(join(root, 'src'));
  mkdirSync(join(root, 'series'));
  mkdirSync(join(root, 'test'));
  writeFileSync(join(root, 'series', 'series.json'), '{}');
  writeFileSync(join(root, 'src', 'a.js'), 'export const a = 1;\n');
  writeFileSync(join(root, 'src', 'never.js'), 'export const n = 1;\nexport const m = 2;\n');
  return root;
};
// stands in for the build and the tests: only a.js gets loaded
const fakeRun = (root, status = 0) => (command, args, env) => {
  const url = pathToFileURL(join(root, 'src', 'a.js')).href;
  writeFileSync(join(env.NODE_V8_COVERAGE, `${args.join('-').replace(/\W/g, '')}.json`), JSON.stringify({ result: [{ url, functions: [{ ranges: [{ startOffset: 0, endOffset: 20, count: 1 }] }] }] }));
  return { status };
};

test('the gate fails on a file nothing ever loads, and passes once the baseline knows about it', (t) => {
  const root = fakeRepo(t);
  const said = [];
  const log = (line) => said.push(line);
  assert.equal(main([], { root, run: fakeRun(root), log }), 1);
  assert.match(said.join('\n'), /src\/never\.js: 2 lines not covered, was 0/);
  // the baseline can't be raised to let it through
  assert.equal(main(['--update'], { root, run: fakeRun(root), log }), 1);
  writeFileSync(join(root, 'test', 'coverage-baseline.json'), JSON.stringify({ 'src/never.js': 2 }));
  assert.equal(main([], { root, run: fakeRun(root), log }), 0);
  assert.equal(said.at(-1), '2 lines left to cover, none got worse');
});

test('a finished file comes off the baseline with --update, and any failed step fails the gate', (t) => {
  const root = fakeRepo(t);
  const said = [];
  const log = (line) => said.push(line);
  const file = join(root, 'test', 'coverage-baseline.json');
  writeFileSync(file, JSON.stringify({ 'src/never.js': 2, 'src/a.js': 4 }));
  assert.equal(main(['--update'], { root, run: fakeRun(root), log }), 0);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { 'src/never.js': 2 });
  assert.match(said.join('\n'), /src\/a\.js: 4 down to 0/);
  assert.equal(main([], { root, run: fakeRun(root, 1), log }), 1);
  assert.match(said.at(-1), /failed, so coverage wasn't checked/);
});

test('--list says exactly which lines are left, so they can be found', (t) => {
  const root = fakeRepo(t);
  writeFileSync(join(root, 'test', 'coverage-baseline.json'), JSON.stringify({ 'src/never.js': 2 }));
  const said = [];
  assert.equal(main(['--list'], { root, run: fakeRun(root), log: (line) => said.push(line) }), 0);
  assert.ok(said.includes('src/never.js: 1, 2'));
  assert.ok(!said.some((line) => line.startsWith('src/a.js:')));
});

test('every line in the repo covered reads as done', (t) => {
  const root = fakeRepo(t);
  rmSync(join(root, 'src', 'never.js'));
  const said = [];
  assert.equal(main([], { root, run: fakeRun(root), log: (line) => said.push(line) }), 0);
  assert.equal(said.at(-1), 'every line is covered');
});

test('it runs as a script, and only --plan skips the work', () => {
  const res = spawnSync(process.execPath, ['scripts/coverage.js', '--plan'], { encoding: 'utf8' });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /\d+ source files/);
});

test('a real command runs through the real runner', (t) => {
  const root = fakeRepo(t);
  const said = [];
  // no fake: the steps are the repo's own, and in this fake repo they all fail to find anything
  assert.equal(main([], { root, log: (line) => said.push(line), steps: [[process.execPath, ['--version']]] }), 1);
  assert.match(said.join('\n'), /src\/a\.js|src\/never\.js/);
});
