import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import test from 'node:test';
import '../helpers/bot.js';

// house rules a reviewer would otherwise have to remember, checked here so CI catches a break. each one looks for a single name or
// address, or runs the code, so laying a file out differently can't trip it
const filesIn = (...patterns) => globSync(patterns).map((file) => file.replaceAll('\\', '/')).sort();
const mentions = (name, files) => files.filter((file) => readFileSync(file, 'utf8').includes(name));

test('all start.gg API traffic goes through src/startgg/queue.js', () => {
  assert.deepEqual(mentions('api.start.gg', filesIn('src/**/*.js')), ['src/startgg/queue.js']);
});

test('all Slippi API traffic goes through src/slippi/', () => {
  const callers = mentions('internal.slippi.gg', filesIn('src/**/*.js'));
  assert.ok(callers.length);
  assert.deepEqual(callers.filter((file) => !file.startsWith('src/slippi/')), []);
});

test('src/format.js stays dependency-free so browsers and series viewers can load it directly', () => {
  assert.doesNotMatch(readFileSync('src/format.js', 'utf8'), /^\s*(import|export\b.*\bfrom)\b/m);
});

test('CHANNEL_ID is only read in store, startup and legacy migration, and everything else uses postsChannelId()', () => {
  assert.deepEqual(mentions('CHANNEL_ID', filesIn('src/**/*.js')), ['src/index.js', 'src/store.js', 'src/tracker/maintenance.js']);
});

test('nothing is said through t() while a module loads, since the language is per server and can change', async () => {
  const { state } = await import('../../src/store.js');
  const { es, nouns } = await import('../../src/i18n/es/index.js');
  state.messages.language = 'es';
  const said = [];
  for (const dictionary of [es, nouns]) {
    for (const [line, spanish] of Object.entries(dictionary)) {
      Object.defineProperty(dictionary, line, { get: () => { said.push(line); return spanish; } });
    }
  }
  const { t } = await import('../../src/i18n/index.js');
  const [anyLine] = Object.keys(es);
  t(anyLine);
  assert.deepEqual(said, [anyLine], 'the dictionary has to notice a line being looked up');
  said.length = 0;
  // src/index.js starts the bot, and the control panel's own scripts need a browser
  const loadable = filesIn('src/**/*.js').filter((file) => file !== 'src/index.js' && !file.startsWith('src/master/page/'));
  for (const file of loadable) await import(`../../${file}`);
  assert.deepEqual(said, []);
});

test('no lint or type-check suppression comments exist in source files', () => {
  const files = filesIn('src/**/*.js', 'series/**/*.mjs', 'scripts/*.js');
  for (const comment of ['@ts-ignore', '@ts-expect-error', '@ts-nocheck', 'eslint-disable', 'oxlint-disable', 'biome-ignore']) {
    assert.deepEqual(mentions(comment, files), [], comment);
  }
});

test('live secrets and private location data are never tracked in git', () => {
  const tracked = execFileSync('git', ['ls-files', '.env', 'series/data/player-locations.json'], { encoding: 'utf8' }).trim();
  assert.equal(tracked, '', `sensitive file tracked in git: ${tracked}`);
});
