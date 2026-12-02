import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LINK_PREVIEWS, previewPage, previewTags, renderPreviews, savePreview } from '../series/shared/preview.mjs';
import { tosSentence } from '../series/shared/history.mjs';
import { backfillOrganizers } from '../series/backfill-organizers.mjs';

const tempDir = () => mkdtempSync(path.join(tmpdir(), 'series-preview-test-'));
const tags = (overrides = {}) => previewTags({ title: 'UB Smash: 186 events since 2019', description: '186 events.', siteName: 'University at Buffalo Smash', siteUrl: 'https://ub-smash.vercel.app', file: 'index.html', version: '186', ...overrides });

test('while link previews are off, no page has anything for a shared link to show but its title', { skip: LINK_PREVIEWS }, () => {
  for (const dir of ['monday-night-smashball', 'ub-smash-royale', 'web']) {
    const pages = readdirSync(dir).filter((file) => file.endsWith('.html'));
    assert.ok(pages.length > 0, dir);
    for (const file of pages) {
      const html = readFileSync(path.join(dir, file), 'utf8');
      const head = html.slice(0, html.indexOf('</head>'));
      assert.doesNotMatch(head, /property="og:|name="twitter:|name="description"/, `${dir}/${file}`);
      assert.match(head, /<title>[^<]+<\/title>/, `${dir}/${file}`);
    }
    assert.equal(existsSync(path.join(dir, 'images', 'previews')), false, dir);
  }
});

// a link pasted in Discord shows the page's title, its words and a picture of its numbers
test('while link previews are on, every page has its tags and the picture they point at is there', { skip: !LINK_PREVIEWS }, () => {
  for (const dir of ['monday-night-smashball', 'ub-smash-royale', 'web']) {
    const pages = readdirSync(dir).filter((file) => file.endsWith('.html'));
    assert.ok(pages.length > 0, dir);
    for (const file of pages) {
      const html = readFileSync(path.join(dir, file), 'utf8');
      const head = html.slice(0, html.indexOf('</head>'));
      assert.match(head, /name="description" content="[^"]+"/, `${dir}/${file}`);
      assert.match(head, /property="og:title" content="[^"]+"/, `${dir}/${file}`);
      assert.match(head, /name="twitter:card" content="summary_large_image"/, `${dir}/${file}`);
      const image = head.match(/property="og:image" content="https:\/\/[^/"]+\/([^"?]+)/)?.[1];
      assert.ok(image && existsSync(path.join(dir, image)), `${dir}/${file} points at ${image}`);
    }
  }
});

test('link preview tags use full addresses, since a crawler has no page to resolve them against', () => {
  assert.match(tags(), /property="og:url" content="https:\/\/ub-smash\.vercel\.app\/"/);
  assert.match(tags(), /property="og:image" content="https:\/\/ub-smash\.vercel\.app\/images\/previews\/index\.png\?v=186"/);
  assert.match(tags(), /name="twitter:card" content="summary_large_image"/);
  const melee = tags({ file: 'melee.html' });
  assert.match(melee, /og:url" content="https:\/\/ub-smash\.vercel\.app\/melee\.html"/);
  assert.match(melee, /previews\/melee\.png/);
});

test('a series with no address yet still gets its words, and no picture it can\'t point at', () => {
  const html = tags({ siteUrl: undefined });
  assert.match(html, /name="description"/);
  assert.match(html, /og:title/);
  assert.doesNotMatch(html, /og:image|og:url|twitter:card/);
});

test('a name with a quote can\'t break out of its tag or the picture', () => {
  assert.match(tags({ title: 'A "B" <C>' }), /content="A &quot;B&quot; &lt;C&gt;"/);
  const page = previewPage({ name: 'A <b>', sub: 'x & y', tiles: [['Sets', '<1>']], host: 'h', color: '#000', icon: null });
  assert.match(page, /<h1>A &lt;b&gt;<\/h1>/);
  assert.match(page, /<p>x &amp; y<\/p>/);
  assert.match(page, /<b>&lt;1&gt;<\/b><span>Sets<\/span>/);
  assert.doesNotMatch(page, /<img/);
});

test('a long series name gets smaller type so it fits the picture', () => {
  const size = (name) => Number(previewPage({ name, tiles: [], host: 'h', color: '#000' }).match(/h1\{font-size:(\d+)px/)[1]);
  assert.ok(size('Monday Night SmashBall @ Heart of the Game') < size('UB Smash'));
});

test('a preview\'s source only gets rewritten when its numbers changed', () => {
  const dir = tempDir();
  savePreview('s', 'index.html', 'one', dir);
  const file = path.join(dir, 's', 'index.html');
  utimesSync(file, new Date(1000), new Date(1000));
  savePreview('s', 'index.html', 'one', dir);
  assert.equal(statSync(file).mtimeMs, 1000);
  savePreview('s', 'index.html', 'two', dir);
  assert.equal(readFileSync(file, 'utf8'), 'two');
  assert.notEqual(statSync(file).mtimeMs, 1000);
});

test('rendering only redoes pictures older than their numbers, in its own browser profile', () => {
  const dir = tempDir(), out = tempDir();
  const browser = path.join(dir, 'browser.exe');
  writeFileSync(browser, '');
  savePreview('s', 'new.html', 'n', dir);
  savePreview('s', 'same.html', 's', dir);
  const samePng = path.join(out, 'images/previews/same.png');
  mkdirSync(path.dirname(samePng), { recursive: true });
  writeFileSync(samePng, 'old');
  const later = new Date(Date.now() + 60000);
  utimesSync(samePng, later, later);
  const runs = [];
  const run = (exe, args) => {
    runs.push({ exe, args });
    writeFileSync(args.find((a) => a.startsWith('--screenshot=')).slice('--screenshot='.length), 'png');
  };
  assert.equal(renderPreviews('s', out, { dir, browsers: [undefined, browser], run }), 1);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].exe, browser);
  assert.ok(runs[0].args.some((a) => a.startsWith('--user-data-dir=')));
  assert.ok(runs[0].args.includes('--window-size=1200,630'));
  assert.ok(runs[0].args.at(-1).endsWith('new.html'));
  assert.equal(readFileSync(samePng, 'utf8'), 'old');
  // nothing's stale now, so no browser opens
  assert.equal(renderPreviews('s', out, { dir, browsers: [browser], run }), 0);
  assert.equal(runs.length, 1);
});

test('a picture that won\'t render never fails the build, and gets tried again next time', (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const dir = tempDir(), out = tempDir();
  const browser = path.join(dir, 'browser.exe');
  writeFileSync(browser, '');
  savePreview('s', 'index.html', 'n', dir);
  // no browser at all
  assert.equal(renderPreviews('s', out, { dir, browsers: [path.join(dir, 'missing.exe')] }), 0);
  assert.match(errors.mock.calls.at(-1).arguments[0], /no browser found/);
  // one that runs and writes nothing
  let tries = 0;
  const run = () => { tries++; };
  assert.equal(renderPreviews('s', out, { dir, browsers: [browser], run }), 0);
  assert.match(errors.mock.calls.at(-1).arguments[0], /didn't render/);
  assert.equal(renderPreviews('s', out, { dir, browsers: [browser], run }), 0);
  assert.equal(tries, 2);
  // a series nothing's been saved for does nothing
  assert.equal(renderPreviews('nobody', out, { dir, browsers: [browser], run }), 0);
});

test('the TOs sentence goes most events first and counts each night once', () => {
  const organizers = { 1: 'A', 2: 'B', 3: 'B', 4: 'C', 5: null };
  assert.equal(tosSentence([1, 2, 3, 3, 3, 4, 5, 6], organizers), 'The TOs who ran these events on start.gg are B, A and C.');
  assert.equal(tosSentence([1, '1'], organizers), 'The TO who ran these events on start.gg is A.');
  assert.equal(tosSentence([2, 1], organizers), 'The TOs who ran these events on start.gg are A and B.');
  // a night with no known owner leaves the sentence out
  assert.equal(tosSentence([5, 6], organizers), null);
  // the page hands in the links, which still go most events first
  assert.equal(tosSentence([1, 2, 3], organizers, (tag) => `<a>${tag}</a>`), 'The TOs who ran these events on start.gg are <a>B</a> and <a>A</a>.');
});

function organizerRoot(known = {}) {
  const root = tempDir();
  const dir = path.join(root, 'notes');
  mkdirSync(path.join(root, 'series'), { recursive: true });
  mkdirSync(path.join(dir, 'melee'), { recursive: true });
  writeFileSync(path.join(root, 'series/series.json'), JSON.stringify({ s: { researchDir: 'notes' } }));
  writeFileSync(path.join(dir, 'tournaments.json'), JSON.stringify([{ id: 1 }, { id: 2 }]));
  writeFileSync(path.join(dir, 'offweek-tournaments.json'), JSON.stringify([{ id: 3 }]));
  writeFileSync(path.join(dir, 'melee/tournaments-events.json'), JSON.stringify([{ id: 4 }, { id: 1 }]));
  writeFileSync(path.join(dir, 'organizers.json'), JSON.stringify(known));
  return { root, file: path.join(dir, 'organizers.json') };
}
const fakeApi = (answer) => {
  const asked = [];
  return { asked, aliases: (group) => group.join(','), query: async (text) => {
    const ids = text.match(/\{ ([\d,]+) \}/)[1].split(',');
    asked.push(ids);
    return Object.fromEntries(ids.map((id) => [`t${id}`, answer(id)]));
  } };
};

test('the organizer backfill asks about every saved night once, and saves who nobody owns', async () => {
  const { root, file } = organizerRoot({ 1: 'Known' });
  const api = fakeApi((id) => (id === '2' ? { owner: { slug: 'user/two', player: { gamerTag: 'Two' } } } : id === '3' ? { owner: null } : null));
  assert.equal(await backfillOrganizers(root, { api }), 3);
  // then one night for each TO, for the link on their name
  assert.deepEqual(api.asked, [['2', '3', '4'], ['1', '2']]);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { 1: 'Known', 2: 'Two', 3: null, 4: null });
  assert.deepEqual(JSON.parse(readFileSync(file.replace('organizers.json', 'organizer-profiles.json'), 'utf8')), { Known: null, Two: 'user/two' });
  // nothing left to ask, so nothing costs a request
  assert.equal(await backfillOrganizers(root, { api }), 0);
  assert.equal(api.asked.length, 2);
  assert.ok(!existsSync(`${file}.tmp`));
});

test('the organizer backfill stops on a reply missing a night, instead of saving it as nobody\'s', async () => {
  const { root, file } = organizerRoot({ 1: 'Known', 2: 'Two', 3: 'Three' });
  const api = { aliases: (group) => group.join(','), query: async () => ({}) };
  await assert.rejects(backfillOrganizers(root, { api }), /missing tournament response for 4/);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { 1: 'Known', 2: 'Two', 3: 'Three' });
});
