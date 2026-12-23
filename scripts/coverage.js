// every line gets a test. this runs the page build and the whole suite under V8's own coverage, so it counts what they
// launch too, and fails if a file got less covered than test/coverage-baseline.json says or a new file isn't whole. a file
// nothing loads counts as all uncovered. the baseline is what was left when this started, and it can only come down:
// run with --update after covering something, or --list to see which lines are left. usage: npm run coverage [-- --update]
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJSON, ROOT, writeJSON } from '../series/shared/files.mjs';
import { asScript } from '../series/shared/script.mjs';

const BASELINE = 'test/coverage-baseline.json';
// made by a build or not code
const NOT_SOURCE = new Set(['lib', 'data', 'images', 'assets', 'node_modules', 'char-icons']);
const STEPS = [[process.execPath, ['scripts/check.js']], [process.execPath, ['series/build-all.mjs']], [process.execPath, ['--test']]];

// which lines no part of a run reached. V8 nests its ranges, so the widest paints first and what's inside paints over it
export function uncoveredLines(source, ranges) {
  const ran = new Uint8Array(source.length).fill(1);
  for (const { startOffset, endOffset, count } of [...ranges].sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset)) {
    ran.fill(count > 0 ? 1 : 0, startOffset, endOffset);
  }
  const missing = [];
  let start = 0;
  for (const [index, line] of source.split('\n').entries()) {
    const text = line.trim();
    const from = start;
    start += line.length + 1;
    if (!text || text.startsWith('//')) continue;
    if (![...line].some((character, i) => character.trim() && ran[from + i])) missing.push(index + 1);
  }
  return missing;
}

// a line is only uncovered if no run reached it
export function mergeRuns(runs) {
  const merged = {};
  for (const { path: file, uncovered } of runs) {
    merged[file] = merged[file] ? merged[file].filter((line) => uncovered.includes(line)) : [...uncovered];
  }
  return merged;
}

export function sourceFiles(root) {
  return globSync('{src,series,scripts}/**/*.{js,mjs}', { cwd: root })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !file.split('/').some((folder) => NOT_SOURCE.has(folder)))
    .sort();
}

// one record per file per process, from a folder NODE_V8_COVERAGE wrote. a module imported with a query is the same file
export function readRuns(dir, root) {
  const texts = new Map();
  const textOf = (file) => {
    if (!texts.has(file)) texts.set(file, existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : null);
    return texts.get(file);
  };
  const reports = readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => readJSON(path.join(dir, name)));
  return reports.flatMap((report) => report.result).flatMap(({ url, functions }) => {
    if (!url.startsWith('file:')) return [];
    const file = path.relative(root, fileURLToPath(url)).replaceAll('\\', '/');
    if (file.startsWith('..') || file.startsWith('node_modules/') || textOf(file) == null) return [];
    return [{ path: file, uncovered: uncoveredLines(textOf(file), functions.flatMap((each) => each.ranges)) }];
  });
}

// every source file's uncovered lines. one no run loaded has all of them, which is what a run that skipped all of it reads as
function uncoveredByFile(dir, root) {
  const merged = mergeRuns(readRuns(dir, root));
  const nothingRan = [{ startOffset: 0, endOffset: Infinity, count: 0 }];
  const linesOf = (file) => merged[file] ?? uncoveredLines(readFileSync(path.join(root, file), 'utf8'), nothingRan);
  return Object.fromEntries(sourceFiles(root).map((file) => [file, linesOf(file)]));
}

export function compareToBaseline(current, baseline) {
  const files = [...new Set([...Object.keys(current), ...Object.keys(baseline)])].sort();
  const worse = [], better = [];
  let remaining = 0;
  for (const file of files) {
    const was = baseline[file] ?? 0;
    const now = current[file]?.length ?? 0;
    remaining += now;
    if (now > was) worse.push({ path: file, was, now, lines: current[file] });
    else if (now < was) better.push({ path: file, was, now });
  }
  return { worse, better, remaining };
}

// only ever comes down, so nothing gets written in to let a change through
export function updatedBaseline(current, baseline) {
  const next = {};
  for (const [file, was] of Object.entries(baseline)) {
    const now = Math.min(was, current[file]?.length ?? 0);
    if (now > 0) next[file] = now;
  }
  return next;
}

const runStep = (command, args, env, root) => spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });

// what the process should exit with
export function main(args, { root = ROOT, run = runStep, log = console.log, steps = STEPS } = {}) {
  if (args.includes('--plan')) {
    log(`${sourceFiles(root).length} source files`);
    return 0;
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'v8-coverage-'));
  try {
    const env = { ...process.env, NODE_V8_COVERAGE: dir };
    for (const [command, stepArgs] of steps) {
      if (run(command, stepArgs, env, root).status !== 0) {
        log(`${[command, ...stepArgs].join(' ')} failed, so coverage wasn't checked`);
        return 1;
      }
    }
    const current = uncoveredByFile(dir, root);
    const baselineFile = path.join(root, BASELINE);
    const baseline = readJSON(baselineFile, {});
    const { worse, better, remaining } = compareToBaseline(current, baseline);
    for (const { path: file, was, now, lines } of worse) log(`${file}: ${now} lines not covered, was ${was}. lines ${lines.join(', ')}`);
    if (worse.length) return 1;
    for (const { path: file, was, now } of better) log(`${file}: ${was} down to ${now}`);
    if (args.includes('--list')) {
      for (const [file, lines] of Object.entries(current)) if (lines.length) log(`${file}: ${lines.join(', ')}`);
    }
    if (args.includes('--update')) writeJSON(baselineFile, updatedBaseline(current, baseline), '\n');
    log(remaining ? `${remaining} lines left to cover, none got worse` : 'every line is covered');
    return 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

asScript(import.meta.url, (args) => {
  process.exitCode = main(args);
});
