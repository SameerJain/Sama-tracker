import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readJSON, takeLock, writeAtomic } from '../series/shared/files.mjs';
import { checkBuilt, checkNotShrunk, deployFolder, eventsOnPage, liveMatches } from '../series/shared/deploy.mjs';
import { nextEventCard } from '../series/shared/page.mjs';
import { setRequestGap } from '../src/startgg/queue.js';

const { findNextEvent, mergeJsonl, mergeRows, runSeries, waitForNetwork } = await import('../series/refresh.mjs');

const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'series-updater-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const PAGE = '<!DOCTYPE html><html><body></body></html>';
const site = (t, page = PAGE) => {
  const dir = temp(t);
  mkdirSync(join(dir, '.vercel'));
  writeFileSync(join(dir, '.vercel', 'project.json'), '{}');
  writeFileSync(join(dir, 'index.html'), page);
  return dir;
};

test('a missing file is the fallback, and a broken one stops the run instead of reading as empty', (t) => {
  const dir = temp(t);
  assert.deepEqual(readJSON(join(dir, 'nope.json'), []), []);
  const file = join(dir, 'saved.json');
  writeFileSync(file, '[{"id":1},{"id"');
  assert.throws(() => readJSON(file, []), /not valid JSON, not touching it/);
  assert.equal(readFileSync(file, 'utf8'), '[{"id":1},{"id"');
});

test('a write that fails leaves the old file whole and no temp file behind', (t) => {
  const dir = temp(t);
  const file = join(dir, 'saved.json');
  writeAtomic(file, 'first');
  writeAtomic(file, 'second');
  assert.equal(readFileSync(file, 'utf8'), 'second');
  // a folder sitting where the file should go can't be renamed over
  const blocked = join(dir, 'blocked');
  mkdirSync(blocked);
  assert.throws(() => writeAtomic(blocked, 'third'));
  assert.ok(!existsSync(`${blocked}.${process.pid}.tmp`));
});

test('only one run holds the lock, and a dead or stuck run gives it up', (t) => {
  const file = join(temp(t), 'refresh.lock');
  const release = takeLock(file, { now: 1000, pid: 5 });
  assert.equal(typeof release, 'function');
  assert.equal(takeLock(file, { now: 2000, pid: 6, isRunning: () => true }), null);
  // its run has died
  const second = takeLock(file, { now: 3000, pid: 6, isRunning: () => false });
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).pid, 6);
  // still there, but past anything the task allows
  const third = takeLock(file, { now: 3000 + 4 * 3600_000, pid: 7, isRunning: () => true });
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).pid, 7);
  // the run it replaced finishing late doesn't take the new one's lock away
  second();
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).pid, 7);
  third();
  assert.ok(!existsSync(file));
  // a lock cut off mid-write has no run behind it
  writeFileSync(file, '{"pi');
  assert.equal(typeof takeLock(file, { now: 1, pid: 8 }), 'function');
});

test('an empty answer never replaces results that were saved', () => {
  const saved = [{ eventId: 1, standings: [{ placement: 1 }] }, { eventId: 2, standings: [] }, { eventId: 3, entrants: [{ name: 'a' }] }];
  const merged = mergeRows(saved, [{ eventId: 1, standings: [] }, { eventId: 2, standings: [{ placement: 2 }] }, { eventId: 3, entrants: [{ name: 'b' }] }, { eventId: 4, standings: [] }], 'eventId');
  assert.deepEqual(merged, [{ eventId: 1, standings: [{ placement: 1 }] }, { eventId: 2, standings: [{ placement: 2 }] }, { eventId: 3, entrants: [{ name: 'b' }] }, { eventId: 4, standings: [] }]);
});

test('a bracket that comes back with no sets keeps the sets it had', (t) => {
  const file = join(temp(t), 'chars.jsonl');
  writeFileSync(file, `${JSON.stringify({ eventId: 1, startAt: 1, sets: [{ id: 'a' }] })}\n`);
  mergeJsonl(file, [{ eventId: 1, startAt: 1, sets: [] }, { eventId: 2, startAt: 2, sets: [{ id: 'b' }] }]);
  const rows = readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(rows.map((row) => row.sets[0].id), ['a', 'b']);
});

test('a page that was cut off, or a folder with no project link, never deploys', (t) => {
  checkBuilt(site(t));
  assert.throws(() => checkBuilt(site(t, '<!DOCTYPE html><html><body><table>')), /index\.html is cut off/);
  const unlinked = site(t);
  rmSync(join(unlinked, '.vercel'), { recursive: true });
  assert.throws(() => checkBuilt(unlinked), /deploy as a new project/);
  const empty = site(t);
  rmSync(join(empty, 'index.html'));
  assert.throws(() => checkBuilt(empty), /no index\.html/);
});

test('a build that lost a lot of events stays off the live site', (t) => {
  const tile = (n) => `<button type="button" class="viewtile clickable" data-k="metric:events"><span>Events held</span><b>${n}</b></button>`;
  assert.equal(eventsOnPage(tile('1,234')), 1234);
  assert.equal(eventsOnPage(PAGE), null);
  assert.equal(checkNotShrunk(site(t, tile(183)), null), 183);
  assert.equal(checkNotShrunk(site(t, tile(170)), 183), 170);
  assert.throws(() => checkNotShrunk(site(t, tile(100)), 183), /counts 100 events and the live site has 183/);
  // the hub has no count to go by
  assert.equal(checkNotShrunk(site(t), 183), null);
});

test('a failed deploy is tried again, and it only counts once the site serves what was built', async (t) => {
  const dir = site(t);
  const log = () => {};
  let runs = 0;
  const flaky = async () => { if (++runs < 3) throw new Error('network'); };
  assert.equal(await deployFolder('s', dir, 'https://x', { run: flaky, live: async () => 'live', wait: async () => {}, log }), 'live');
  assert.equal(runs, 3);
  runs = 0;
  await assert.rejects(deployFolder('s', dir, 'https://x', { run: async () => { runs++; throw new Error('login expired'); }, wait: async () => {}, log }), /after 3 tries: login expired/);
  assert.equal(runs, 3);
  // vercel said yes, and the site never changed
  runs = 0;
  await assert.rejects(deployFolder('s', dir, 'https://x', { run: async () => { runs++; }, live: async () => null, wait: async () => {}, log }), /isn't serving this build/);
  assert.equal(runs, 3);
  // a broken build doesn't get as far as asking
  runs = 0;
  await assert.rejects(deployFolder('s', site(t, 'nope'), 'https://x', { run: async () => { runs++; } }), /cut off/);
  assert.equal(runs, 0);
});

test('the live check waits out an old copy and a dropped connection, and can tell protected from missing', async (t) => {
  const dir = site(t);
  const answer = (body, status = 200) => ({ status, ok: status < 400, arrayBuffer: async () => Buffer.from(body) });
  const replies = [() => { throw new Error('reset'); }, () => answer('old build'), () => answer(PAGE)];
  assert.equal(await liveMatches('https://x', dir, { fetchPage: async () => replies.shift()(), wait: async () => {} }), 'live');
  assert.equal(await liveMatches('https://x', dir, { fetchPage: async () => answer('', 401), wait: async () => {} }), 'protected');
  assert.equal(await liveMatches('https://x', dir, { fetchPage: async () => answer('old build'), wait: async () => {}, checks: 2 }), null);
});

test('it waits for the network after a laptop wakes, and gives up instead of hanging', async () => {
  let asks = 0;
  const wait = async () => {};
  assert.equal(await waitForNetwork({ fetchPage: async () => { if (++asks < 3) throw new Error('offline'); return {}; }, wait }), true);
  assert.equal(asks, 3);
  assert.equal(await waitForNetwork({ fetchPage: async () => { throw new Error('offline'); }, wait, tries: 2 }), false);
});

test('the next event card says what, when and where, and nothing at all without a link', () => {
  // 2026-11-09 7pm in Buffalo
  const startAt = 1794268800;
  const now = startAt - 1000;
  const next = { id: 1, name: 'Monday Night SmashBall 186', slug: 'tournament/mnsb-186', startAt, venueName: null, venueAddress: '85 S Rossler Ave, Buffalo, NY 14206, USA' };
  const card = nextEventCard(next, { now });
  assert.match(card, /<p class="nextevent-name">Monday Night SmashBall 186<\/p>/);
  assert.match(card, /Monday, November 9, 2026/);
  assert.match(card, /7:00 PM EST/);
  assert.match(card, /<a href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=85%20S%20Rossler[^"]*">85 S Rossler Ave, Buffalo, NY 14206, USA<\/a>/);
  assert.match(card, /<a class="nextevent-go" href="https:\/\/www\.start\.gg\/tournament\/mnsb-186">Register on start\.gg<\/a>/);
  assert.match(card, new RegExp(`data-until="${startAt}"`));
  assert.equal(nextEventCard(null, { now }), '');
  assert.equal(nextEventCard({ ...next, slug: '' }, { now }), '');
  // already started
  assert.equal(nextEventCard(next, { now: startAt }), '');
  // a room's name goes above its address, from start.gg or the series' own list, and N/A means it doesn't know
  assert.match(nextEventCard({ ...next, venueName: ' The Hall ' }, { now }), /<b>The Hall<\/b><br><a /);
  const leeRd = { ...next, venueAddress: '45 Lee Rd, Amherst' };
  assert.match(nextEventCard(leeRd, { now, homeNames: { '45 Lee Rd': 'Clemens Hall' } }), /<b>Clemens Hall<\/b>/);
  assert.doesNotMatch(nextEventCard(leeRd, { now, homeNames: { '45 Lee Rd': 'N/A' } }), /N\/A/);
  // online says so, a city is better than nothing, and knowing nothing leaves the row off
  assert.match(nextEventCard({ ...next, isOnline: true }, { now }), /<dd>Online<\/dd>/);
  assert.match(nextEventCard({ ...next, venueAddress: null, city: 'Buffalo', addrState: 'NY' }, { now }), />Buffalo, NY<\/a>/);
  assert.doesNotMatch(nextEventCard({ ...next, venueAddress: null }, { now }), /Location/);
  // anyone can name a tournament or a venue anything
  const hostile = nextEventCard({ ...next, name: '<script>alert(1)</script>', venueName: '<img src=x>', venueAddress: '"><script>' }, { now });
  assert.doesNotMatch(hostile, /<script>|<img/);
});

const upcoming = (id, startAt, name = `Smash Royale ${id}`, owner = 'user/to') => ({ id, name, slug: `tournament/${id}`, startAt, venueAddress: '45 Lee Rd, Clemens Hall', owner: { id: 1, slug: owner } });
const fakeStartGG = (nodes, eventsOf) => async (_url, options) => {
  const { query, variables } = JSON.parse(options.body);
  const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
  // the scan for new nights only reaches a day ahead, so an event further out isn't one to scrape yet
  if (query.includes('tournaments(query')) return reply({ tournaments: { pageInfo: { total: nodes.length, totalPages: 1 }, nodes: nodes.filter((each) => each.startAt <= variables.filter.beforeDate) } });
  if (query.includes('tournament(id')) return reply({ tournament: { events: eventsOf(variables.id) } });
  throw new Error(`no fake for ${query.slice(0, 60)}`);
};

test('the next event is the soonest of the series with a Smash bracket up', async (t) => {
  const original = globalThis.fetch;
  process.env.STARTGG_TOKEN = 'test-token';
  setRequestGap(0);
  t.after(() => { globalThis.fetch = original; setRequestGap(800); });
  const cfg = { discover: { venues: ['Clemens'], nameRe: 'smash royale' } };
  const smash = [{ id: 9, videogame: { id: 1386 } }];
  const known = new Set(['user/to']);
  globalThis.fetch = fakeStartGG([
    upcoming(4, 4000), upcoming(3, 3000),
    // already started, somewhere else, a venue's other game, and a stranger's name that fits the series
    upcoming(1, 500), { ...upcoming(5, 1500), venueAddress: 'Elsewhere' }, upcoming(2, 2000), upcoming(6, 1200, 'Smash Royale FREE PRIZES at scam.example', 'user/stranger'),
  ], (id) => (id === 2 ? [{ id: 8, videogame: { id: 43868 } }] : smash));
  assert.deepEqual(await findNextEvent(cfg, 1000, known), { id: 3, name: 'Smash Royale 3', slug: 'tournament/3', startAt: 3000, isOnline: false, venueName: null, venueAddress: '45 Lee Rd, Clemens Hall', city: null, addrState: null });
  // nobody known means nothing shows, however good it looks
  assert.equal(await findNextEvent(cfg, 1000), null);
  // nothing posted yet means nothing to show
  globalThis.fetch = fakeStartGG([], () => smash);
  assert.equal(await findNextEvent(cfg, 1000, known), null);
});

test('the lookups and the next event land before the build, and a failed deploy keeps the scrape', async (t) => {
  const dir = temp(t);
  const original = globalThis.fetch;
  process.env.STARTGG_TOKEN = 'test-token';
  setRequestGap(0);
  t.mock.method(console, 'log', () => {});
  t.after(() => { globalThis.fetch = original; setRequestGap(800); });
  const buildSaw = join(dir, 'build-saw.json');
  const script = join(dir, 'build.mjs');
  writeFileSync(script, `import { existsSync, writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(buildSaw)}, JSON.stringify({ next: existsSync(${JSON.stringify(join(dir, 'next-event.json'))}), lookups: existsSync(${JSON.stringify(join(dir, 'lookups-ran'))}) }));`);
  const future = Math.floor(Date.now() / 1000) + 86400 * 3;
  writeFileSync(join(dir, 'organizer-profiles.json'), JSON.stringify({ TO: 'user/to', Nobody: null }));
  globalThis.fetch = fakeStartGG([upcoming(7, future)], () => [{ id: 9, videogame: { id: 1386 } }]);
  const cfg = {
    researchDir: dir, build: script, outDir: dir, discover: { venues: ['Clemens'], nameRe: 'smash royale' },
    mainEventRe: 'ultimate singles', skipGames: [], standingsMinEntrants: 0, charEventsRes: [], entrantsEventsRes: [], recheckDays: 45,
  };
  const built = [];
  await assert.rejects(runSeries('test-series', cfg, {
    dryRun: false, noDeploy: false, lastRunMs: Date.now(),
    beforeBuild: async () => writeFileSync(join(dir, 'lookups-ran'), ''),
    onBuilt: (stats) => built.push(stats),
  }), /not deploying/);
  assert.deepEqual(JSON.parse(readFileSync(buildSaw, 'utf8')), { next: true, lookups: true });
  assert.equal(JSON.parse(readFileSync(join(dir, 'next-event.json'), 'utf8')).id, 7);
  // the scrape counts as done, so the next tick only has the deploy to redo
  assert.equal(built.length, 1);
});

test('a saved file that can\'t be read stops the run before it saves over anything', async (t) => {
  const dir = temp(t);
  const file = join(dir, 'tournaments-events.json');
  writeFileSync(file, '[{"id":1,');
  await assert.rejects(runSeries('test-series', { researchDir: dir, discover: { nameRe: 'x', venues: [] } }, { dryRun: false, noDeploy: true }), /not valid JSON/);
  assert.equal(readFileSync(file, 'utf8'), '[{"id":1,');
});

test('corners stay pointy everywhere, and only real circles and map pins are round', () => {
  for (const file of ['series/shared/page.mjs', 'series/shared/player-map.mjs', 'series/shared/character-picker.mjs', 'series/shared/preview.mjs', 'web/styles.css']) {
    for (const [, value] of readFileSync(file, 'utf8').matchAll(/border-radius:([^;}'"!]+)/g)) {
      const px = value.match(/^(\d+)px$/);
      assert.ok(px ? Number(px[1]) <= 2 : /^(0|50%|50% 50% 50% 0)$/.test(value.trim()), `${file}: ${value}`);
    }
  }
  assert.doesNotMatch(readFileSync('series/shared/charts.mjs', 'utf8'), /\brx="([3-9]|\d\d)"/);
});

const builtPages = () => ['monday-night-smashball', 'ub-smash-royale'].flatMap((folder) => (existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith('.html')).map((file) => `${folder}/${file}`) : []));

test('no built page has a broken value, a link to nowhere or a table with no rows', () => {
  for (const file of builtPages()) {
    const html = readFileSync(file, 'utf8');
    for (const broken of [/start\.gg\/(undefined|null)\b/, />\s*(undefined|null|NaN|Infinity)\s*</, /\[object Object\]/, /Invalid Date/]) assert.doesNotMatch(html, broken, file);
    // the top winners tables fill in as the history plays, and say when they're empty
    const empty = [...html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/g)].filter(([table]) => !/<td/.test(table) && !/runs-winners/.test(table));
    assert.equal(empty.length, 0, `${file}: ${empty[0]?.[0].slice(0, 120)}`);
  }
});

test('a page shared anywhere stays readable and usable on every screen', (t) => {
  if (!builtPages().length) return t.skip('not built here');
  for (const file of builtPages()) {
    const html = readFileSync(file, 'utf8');
    assert.match(html, /<meta name="viewport" content="width=device-width,initial-scale=1">/, file);
    // nobody gets stopped from zooming in
    assert.doesNotMatch(html, /user-scalable|maximum-scale/, file);
    assert.match(html, /@media \(pointer:coarse\)\{\.tablefilter[^}]*font-size:16px\}/, file);
  }
  // a browser with storage blocked, like some in-app ones, still gets to press Follow
  const hub = readFileSync('web/app.js', 'utf8');
  for (const line of hub.split('\n').filter((each) => each.includes('localStorage.setItem') && !/try \{/.test(each) && !/^\s*(if|else)/.test(each.trim()))) assert.fail(`unguarded: ${line.trim()}`);
});

test('the scripts on a page never read the address, so nothing in a shared link can reach the page', () => {
  const page = readFileSync('series/shared/page.mjs', 'utf8') + readFileSync('series/shared/site.mjs', 'utf8') + readFileSync('series/shared/timeline.mjs', 'utf8') + readFileSync('series/shared/player-map.mjs', 'utf8') + readFileSync('series/shared/character-picker.mjs', 'utf8');
  assert.doesNotMatch(page, /location\.(search|hash|href)|document\.(URL|referrer)/);
  assert.doesNotMatch(readFileSync('web/app.js', 'utf8'), /location\.(search|hash)|document\.(URL|referrer)/);
});

test('MNSB opens like UB Smash, in its own colors, with its TOs linked', (t) => {
  if (!existsSync('monday-night-smashball/index.html') || !existsSync('ub-smash-royale/index.html')) return t.skip('not built here');
  const mnsb = readFileSync('monday-night-smashball/index.html', 'utf8');
  const ub = readFileSync('ub-smash-royale/index.html', 'utf8');
  assert.match(mnsb, /<h1>Monday Night SmashBall Competitive History and Data Analysis on Start\.gg<\/h1>/);
  assert.match(mnsb, /class="lede">Every Monday Night SmashBall tournament/);
  // the same order at the top of the page: numbers, then the options, then the history
  for (const page of [mnsb, ub]) {
    assert.ok(page.indexOf('id="numbers"') !== -1 && page.indexOf('id="numbers"') < page.indexOf('id="viewswitch"'));
    assert.ok(page.indexOf('id="viewswitch"') < page.indexOf('id="runs"'));
  }
  const accent = (page, view) => page.match(new RegExp(`body\\[data-view="${view}"\\]\\{[^}]*--accent:(#[0-9a-f]+)`))?.[1];
  assert.equal(mnsb.match(/<body data-view="([^"]+)"/)[1], 'ultimate');
  assert.ok(accent(mnsb, 'ultimate'));
  assert.notEqual(accent(mnsb, 'ultimate'), accent(ub, 'all'));
  // every game on the MNSB toggle reads as its own color
  const colors = ['ultimate', 'melee', 'sf6', 'rivals'].map((view) => accent(mnsb, view));
  assert.equal(new Set(colors).size, 4);

  for (const [folder, page] of [['monday-night-smashball', mnsb], ['ub-smash-royale', ub]]) {
    const profiles = JSON.parse(readFileSync(`research_notes/${folder}/organizer-profiles.json`, 'utf8'));
    const about = page.slice(page.indexOf('id="about"'));
    const sentence = about.match(/The TOs? who ran these events[^\n]*?<\/p>/)[0];
    const shown = Object.entries(profiles).filter(([tag, slug]) => slug && sentence.includes(`>${tag}</a>`));
    assert.ok(shown.length > 0, folder);
    for (const [tag, slug] of shown) assert.ok(sentence.includes(`<a href="https://www.start.gg/${slug}">${tag}</a>`), tag);
  }
});
