// what a shared link shows: the page's title, its words and a picture of its numbers
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { previewPage, previewTags, renderAllPreviews, renderPreviews, savePreview } from '../../series/page/preview.mjs';
import { shareTags } from '../../series/page/share.mjs';
import { BUILT, readPage } from '../helpers/built-pages.js';
import { quiet } from '../helpers/series-startgg.js';
import { tempFolder } from '../helpers/temp-folder.js';

const tags = (more) => previewTags({
  title: 'UB Smash: 186 events since 2019', description: '186 events.', siteName: 'University at Buffalo Smash',
  siteUrl: 'https://ub-smash.vercel.app', file: 'index.html', version: '186', ...more,
});

test('every page has its tags, and the picture they point at is there', () => {
  for (const file of BUILT) {
    const html = readPage(file);
    const head = html.slice(0, html.indexOf('</head>'));
    for (const tag of [
      /name="description" content="[^"]+"/, /property="og:title" content="[^"]+"/,
      /name="twitter:card" content="summary_large_image"/,
    ]) {
      assert.match(head, tag, file);
    }
    const [, image] = head.match(/property="og:image" content="https:\/\/[^/"]+\/([^"?]+)/);
    assert.ok(existsSync(path.join(path.dirname(file), image)), `${file} points at ${image}`);
  }
});

test('the tags use full addresses, since a crawler has no page to resolve them against', () => {
  assert.match(tags(), /property="og:url" content="https:\/\/ub-smash\.vercel\.app\/"/);
  assert.match(tags(), /property="og:image" content="https:\/\/ub-smash\.vercel\.app\/images\/previews\/index\.png\?v=186"/);
  const melee = tags({ file: 'melee.html' });
  assert.match(melee, /og:url" content="https:\/\/ub-smash\.vercel\.app\/melee\.html"/);
  assert.match(melee, /previews\/melee\.png/);
  // a series with no address yet still gets its words, and no picture it can't point at
  const words = tags({ siteUrl: undefined });
  assert.match(words, /name="description"[\s\S]*og:title/);
  assert.doesNotMatch(words, /og:image|og:url|twitter:card/);
});

test('a name with a quote can\'t break out of its tag or the picture', () => {
  assert.match(tags({ title: 'A "B" <C>' }), /content="A &quot;B&quot; &lt;C&gt;"/);
  const page = previewPage({ name: 'A <b>', sub: 'x & y', tiles: [['Sets', '<1>']], host: 'h', color: '#000', icon: null });
  for (const text of ['<h1>A &lt;b&gt;</h1>', '<p>x &amp; y</p>', '<b>&lt;1&gt;</b><span>Sets</span>'])
    assert.ok(page.includes(text), text);
  assert.doesNotMatch(page, /<img/);
});

test('a long series name gets smaller type so it fits the picture', () => {
  const size = (name) => Number(previewPage({ name, tiles: [], host: 'h', color: '#000' }).match(/h1\{font-size:(\d+)px/)[1]);
  assert.ok(size('Monday Night SmashBall @ Heart of the Game') < size('UB Smash'));
});

test('a page\'s title and picture have the numbers that page is about', (t) => {
  const root = tempFolder(t);
  const share = (more) => {
    const { title } = shareTags({
      cfg: { title: 'Club' }, series: { name: 'The Club' }, slug: 's', root, htmlFile: 'index.html',
      countedNights: [{ startAt: 1_700_000_000 }],
      ...more,
    });
    const picture = readFileSync(path.join(root, 'series/.previews/s/index.html'), 'utf8');
    return [title, [...picture.matchAll(/<b>([^<]*)<\/b><span>([^<]*)<\/span>/g)].map(([, value, label]) => `${label} ${value}`)];
  };
  const shown = { nights: 3, sets: 1234, uniqueEntrants: 9 }, biggest = [{ attendees: 8 }];
  assert.deepEqual(share({ shown, biggest, biggestInPerson: [{ attendees: 5 }] }), [
    'Club: 3 events since 2023', ['Events 3', 'Players ~9', 'Sets 1,234', 'Biggest in-person crowd 5'],
  ]);
  assert.equal(share({ shown, biggest, biggestInPerson: [] })[1].at(-1), 'Biggest crowd 8');
  const nasb = { played: [{ startAt: 1_640_000_000 }, {}], entries: 7, board: [1, 2, 3], biggest: [{ entrants: 4 }] };
  assert.deepEqual(share({ nasb }), ['Club: 2 brackets since 2021', ['Brackets 2', 'Players ~3', 'Entries 7', 'Biggest bracket 4']]);
});

test('a preview\'s source only gets rewritten when its numbers changed', (t) => {
  const dir = tempFolder(t);
  const file = path.join(dir, 's/index.html');
  savePreview('s', 'index.html', 'one', dir);
  utimesSync(file, 1, 1);
  savePreview('s', 'index.html', 'one', dir);
  assert.equal(statSync(file).mtimeMs, 1000);
  savePreview('s', 'index.html', 'two', dir);
  assert.equal(readFileSync(file, 'utf8'), 'two');
});

test('rendering only redoes pictures older than their numbers, in its own browser profile', (t) => {
  quiet(t);
  const dir = tempFolder(t, { 'browser.exe': '', 's/new.html': 'n', 's/same.html': 's' });
  const out = tempFolder(t, { 'images/previews/same.png': 'old' });
  const samePng = path.join(out, 'images/previews/same.png');
  utimesSync(samePng, Date.now() / 1000 + 60, Date.now() / 1000 + 60);
  const runs = [];
  const options = {
    dir, browsers: [undefined, path.join(dir, 'browser.exe')],
    run: (browser, args) => {
      runs.push([browser, args]);
      writeFileSync(args.find((arg) => arg.startsWith('--screenshot=')).slice('--screenshot='.length), 'png');
    },
  };
  assert.equal(renderPreviews('s', out, options), 1);
  const [[browser, args]] = runs;
  assert.equal(browser, options.browsers[1]);
  assert.ok(
    args.some((arg) => arg.startsWith('--user-data-dir=')) && args.includes('--window-size=1200,630') && args.at(-1).endsWith('new.html'),
  );
  assert.equal(readFileSync(samePng, 'utf8'), 'old');
  // nothing's stale now, so no browser opens
  renderAllPreviews({ s: { outDir: '' }, nobody: { outDir: '' } }, out, options);
  assert.equal(runs.length, 1);
});

test('a picture that won\'t render never fails the build, and gets tried again next time', (t) => {
  const said = quiet(t);
  const dir = tempFolder(t, { 'browser.exe': '', 's/index.html': 'n' }), out = tempFolder(t);
  assert.equal(renderPreviews('s', out, { dir, browsers: [path.join(dir, 'missing.exe')] }), 0);
  assert.match(said.at(-1), /no browser found/);
  // one that runs and writes nothing
  let tries = 0;
  const render = () => renderPreviews('s', out, { dir, browsers: [path.join(dir, 'browser.exe')], run: () => { tries++; } });
  assert.deepEqual([render(), render(), tries], [0, 0, 2]);
  assert.match(said.join('\n'), /didn't render/);
});
