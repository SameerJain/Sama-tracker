import assert from 'node:assert/strict';
import test from 'node:test';
import { globSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// mechanically enforceable rules moved out of AGENTS.md so CI catches violations automatically
const srcFiles = () => globSync('src/**/*.js').map((f) => f.replaceAll('\\', '/')).sort();
const codeFiles = () => [...globSync('src/**/*.js'), ...globSync('series/**/*.mjs'), ...globSync('scripts/*.js')].map((f) => f.replaceAll('\\', '/')).sort();

const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('all start.gg API traffic goes through src/startgg/queue.js', () => {
  for (const file of srcFiles()) {
    if (file === 'src/startgg/queue.js') continue;
    const code = stripComments(readFileSync(file, 'utf8'));
    assert.doesNotMatch(code, /api\.start\.gg/, `${file} talks to api.start.gg directly; route it through src/startgg/queue.js`);
  }
});

test('all Slippi API traffic goes through src/slippi/', () => {
  for (const file of srcFiles()) {
    if (file === 'src/slippi.js' || file.startsWith('src/slippi/')) continue;
    const code = stripComments(readFileSync(file, 'utf8'));
    assert.doesNotMatch(code, /internal\.slippi\.gg/, `${file} talks to Slippi directly; route it through src/slippi/`);
  }
});

test('src/format.js stays dependency-free so browsers and series viewers can load it directly', () => {
  const code = stripComments(readFileSync('src/format.js', 'utf8'));
  assert.doesNotMatch(code, /^\s*import\b/m, 'src/format.js must not import anything');
});

test('CHANNEL_ID is only read in store, startup and legacy migration', () => {
  const allowed = new Set(['src/store.js', 'src/index.js', 'src/tracker/maintenance.js']);
  for (const file of srcFiles()) {
    if (allowed.has(file)) continue;
    const code = stripComments(readFileSync(file, 'utf8'));
    assert.doesNotMatch(code, /process\.env\.CHANNEL_ID|\bCHANNEL_ID\b/, `${file} reads CHANNEL_ID directly; use postsChannelId()`);
  }
});

test('t() is never evaluated at top-level module scope (server language is dynamic per guild)', () => {
  for (const file of srcFiles()) {
    if (file === 'src/i18n.js' || file.startsWith('src/i18n/')) continue;
    const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
    let depth = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (depth === 0) {
        // top-level const/let/var initializing with t`...` or t('...') freezes the language at import time
        assert.doesNotMatch(line, /^\s*(?:export\s+)?(?:const|let|var)\s+\w+\s*=\s*t(?:\(|`)/, `${file}:${i + 1} evaluates t() at module scope`);
      }
      for (const ch of line) {
        if (ch === '{') depth++;
        else if (ch === '}') depth = Math.max(0, depth - 1);
      }
    }
  }
});

test('no lint or type-check suppression comments exist in source files', () => {
  for (const file of codeFiles()) {
    const raw = readFileSync(file, 'utf8');
    assert.doesNotMatch(raw, /@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable|oxlint-disable|biome-ignore/, `${file} contains a suppression comment`);
  }
});

test('live secrets and private location data are never tracked in git', () => {
  const tracked = execFileSync('git', ['ls-files', '.env', 'research_notes/player-locations.json'], { encoding: 'utf8' }).trim();
  assert.equal(tracked, '', `sensitive file tracked in git: ${tracked}`);
});
