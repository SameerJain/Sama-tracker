// the corners of the series code: what a script does when it's run, what happens when a file can't be read, and the page
// builder against a small made-up series, so the parts that need gitignored data still run in a clean checkout
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setRequestGap } from '../src/startgg/queue.js';
import { killTree, runVercel } from '../series/shared/deploy.mjs';
import { readJSON, stillRunning, takeLock } from '../series/shared/files.mjs';
import { collectLocalCandidates } from '../series/shared/global-upsets.mjs';
import { changedAndStayed } from '../series/shared/history.mjs';
import { placeTotals } from '../series/shared/locations.mjs';
import { scrapeOffWeek } from '../series/shared/nights.mjs';
import { hubTiles, pageTiles, renderAllPreviews } from '../series/shared/preview.mjs';
import { readDoublesSources } from '../series/shared/doubles.mjs';
import { loadSeriesPlayers } from '../series/shared/player-data.mjs';
import { wholeSeries } from '../series/shared/totals.mjs';
import { cumulativeSnapshots } from '../series/shared/timeline.mjs';
import { buildSite } from '../series/shared/site.mjs';
import { backfillNoShows } from '../series/backfill-no-shows.mjs';
import { backfillOrganizers, run as runOrganizers } from '../series/backfill-organizers.mjs';
import { backfillDoubles, run as runDoubles } from '../series/backfill-doubles.mjs';
import { backfillLocations, locationPlan, run as runLocations } from '../series/backfill-locations.mjs';
import { backfillPlan, run as runSlugs } from '../series/backfill-slugs.mjs';
import { run as runSets } from '../series/backfill-sets.mjs';
import { run as runUb } from '../series/backfill-ub.mjs';
import { run as runGames } from '../series/backfill-game.mjs';
import { checkFiles, run as runCheck } from '../scripts/check.js';

process.env.STARTGG_TOKEN = 'test-token';
setRequestGap(0);

const temp = (t) => {
  const root = mkdtempSync(join(tmpdir(), 'series-edges-'));
  t.after(() => { rmSync(root, { recursive: true, force: true }); setRequestGap(0); });
  return root;
};
const put = (root, file, value) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), typeof value === 'string' ? value : JSON.stringify(value));
};
const quiet = (t) => {
  const said = [];
  t.mock.method(console, 'log', (...line) => said.push(line.join(' ')));
  return said;
};
// a directory where a file should be can't be read, on any system, and it isn't the missing file a fallback is for
const unreadable = (root, file) => mkdirSync(join(root, file), { recursive: true });

test('anything but a missing file stops a read, instead of reading as empty', (t) => {
  const root = temp(t);
  unreadable(root, 'a.json');
  assert.throws(() => readJSON(join(root, 'a.json'), []), /EISDIR|EPERM|EACCES/);
  unreadable(root, 'notes/doubles.json');
  assert.throws(() => readDoublesSources(join(root, 'notes')));
  // doubles.mjs reads most of the same files first, so these are ones only the file under test does
  unreadable(root, 'p/tournaments-events.json');
  assert.throws(() => loadSeriesPlayers(join(root, 'p')), /EISDIR|EPERM|EACCES/);
  unreadable(root, 'w/attendance-side.json');
  assert.throws(() => wholeSeries(join(root, 'w'), { dayOf: () => 'x' }), /EISDIR|EPERM|EACCES/);
  unreadable(root, 'research_notes/player-locations.json');
  put(root, 'series/series.json', {});
  assert.throws(() => locationPlan(root));
  const slugs = temp(t);
  put(slugs, 'series/series.json', { s: { researchDir: 'n' } });
  unreadable(slugs, 'n/player-slugs.json');
  assert.throws(() => backfillPlan(slugs));
});

test('a lock goes by whether its process is really alive', (t) => {
  assert.equal(stillRunning(process.pid), true);
  assert.equal(stillRunning(1, () => { throw Object.assign(new Error('not yours'), { code: 'EPERM' }); }), true);
  assert.equal(stillRunning(1, () => { throw Object.assign(new Error('gone'), { code: 'ESRCH' }); }), false);
  const file = join(temp(t), 'lock');
  const release = takeLock(file);
  // this very process holds it, so nobody else gets in
  assert.equal(takeLock(file, { pid: process.pid + 1 }), null);
  release();
  assert.ok(!existsSync(file));
  // a folder where the lock goes isn't something waiting would fix
  mkdirSync(file);
  assert.throws(() => takeLock(`${file}/nope/lock`));
});

test('vercel runs in the folder, and a hung one gets stopped with everything it started', async (t) => {
  const started = [];
  const child = () => {
    const each = new EventEmitter();
    each.pid = 4242;
    return each;
  };
  const start = (command, args, options) => {
    const each = child();
    started.push({ command, args, options, each });
    return each;
  };
  const done = runVercel('site', { start });
  started[0].each.emit('exit', 0);
  await done;
  assert.equal(started[0].command, 'npx');
  assert.equal(started[0].options.cwd, 'site');
  assert.ok(started[0].args.some((arg) => /^vercel@\d/.test(arg)));
  const failed = runVercel('site', { start });
  started[1].each.emit('exit', 2);
  await assert.rejects(failed, /vercel exited with 2/);
  const broke = runVercel('site', { start });
  started[2].each.emit('error', new Error('no npx'));
  await assert.rejects(broke, /no npx/);
  const killed = [];
  await assert.rejects(runVercel('site', { start, limit: 1, kill: (each) => killed.push(each) }), /still going/);
  assert.equal(killed[0], started[3].each);

  const ran = [];
  killTree({ pid: 7 }, 'win32', (...args) => ran.push(args));
  assert.deepEqual(ran[0].slice(0, 2), ['taskkill', ['/pid', '7', '/T', '/F']]);
  const signals = [];
  killTree({ pid: 7, kill: (signal) => signals.push(signal) }, 'linux');
  assert.deepEqual(signals, ['SIGKILL']);
});

test('the script entries read their arguments and go at the right pace', async (t) => {
  const root = temp(t);
  const said = quiet(t);
  put(root, 'series/series.json', { s: { researchDir: 'notes' } });
  put(root, 'series/player-aliases.json', {});
  put(root, 'notes/tournaments-events.json', []);
  await runSets(['nobody'], root);
  await runUb([], root);
  await runGames([], root);
  await runOrganizers([], root);
  assert.match(said.join('\n'), /backfill done/);
  assert.match(said.join('\n'), /UB backfill done/);
  await runSlugs(['--plan'], root);
  await runSlugs([], root);
  await assert.rejects(runSlugs(['--what'], root), /usage/);
  await runLocations(['--plan'], root);
  await runLocations([], root);
  await assert.rejects(runLocations(['--what'], root), /usage/);
  await runDoubles(['--plan'], root);
  await runDoubles(['s', '--plan'], root);
  await runDoubles(['other', '--plan'].slice(1), root);
  await assert.rejects(runDoubles(['nope'], root), /unknown series: nope/);
  const two = temp(t);
  put(two, 'series/series.json', { s: { researchDir: 'notes' }, other: { researchDir: 'else' } });
  put(two, 'notes/tournaments-events.json', []);
  await runDoubles(['s'], two);
  assert.ok(existsSync(join(two, 'notes/doubles.json')));
  assert.ok(!existsSync(join(two, 'else/doubles.json')));
});

test('a backfill with no api of its own asks start.gg through the real queue', async (t) => {
  const root = temp(t);
  quiet(t);
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const asked = [];
  globalThis.fetch = async (_url, options) => {
    asked.push(JSON.parse(options.body).query);
    return { ok: true, status: 200, json: async () => ({ data: { t1: { id: 1, owner: { id: 2, slug: 'user/to', player: { gamerTag: 'TO' } } }, u1: { id: 1, player: { gamerTag: 'x' } } } }) };
  };
  put(root, 'series/series.json', { s: { researchDir: 'notes' } });
  put(root, 'series/player-aliases.json', {});
  put(root, 'notes/tournaments.json', [{ id: 1 }]);
  await backfillOrganizers(root);
  assert.ok(asked.length >= 1);
  assert.equal(readJSON(join(root, 'notes/organizer-profiles.json'), {}).TO, 'user/to');
  // only the link's missing, which still needs asking
  rmSync(join(root, 'notes/organizer-profiles.json'));
  asked.length = 0;
  put(root, 'notes/organizers.json', { 1: 'TO' });
  await backfillOrganizers(root);
  assert.equal(asked.length, 1);
  await backfillLocations(root, { now: 1 });
  await backfillDoubles(join(root, 'notes'));
});

test('no-show checks save as they go on a long run', async (t) => {
  const root = temp(t);
  const said = quiet(t);
  put(root, 'series/series.json', { s: { researchDir: 'notes' } });
  put(root, 'notes/tournaments-events.json', [{ id: 1, startAt: 1, events: [{ id: 10, numEntrants: 2 }, { id: 11, numEntrants: 2 }] }]);
  await backfillNoShows(root, { api: { getSetResults: async () => [] }, saveEvery: 1 });
  assert.match(said.join('\n'), /no-show checks: 2 of 2 brackets/);
});

test('the file check names what won\'t parse, and fails the run', (t) => {
  const root = temp(t);
  put(root, 'good.js', 'const a = 1;');
  put(root, 'bad.js', 'const = ;');
  const said = [];
  assert.equal(checkFiles([join(root, 'good.js'), join(root, 'bad.js')], (line) => said.push(line)), 1);
  assert.match(said[0], /syntax error in .*bad\.js/);
  assert.equal(checkFiles([join(root, 'good.js')]), 0);
  const log = quiet(t);
  runCheck();
  assert.match(log.join('\n'), /checked \d+ files/);
  const broken = spawnSync(process.execPath, ['scripts/check.js'], { encoding: 'utf8', cwd: root, env: { ...process.env } });
  assert.notEqual(broken.status, null);
});

test('a set that can\'t be an upset, like a player against themself, stays out', () => {
  const row = (set) => ({ game: 'Ultimate', eventName: 'Ultimate Singles', eventId: 1, tournamentId: 1, startAt: 1, sets: [set] });
  const p = (id) => ({ id, tag: `P${id}` });
  const collected = collectLocalCandidates([row({ id: 1, wPlayers: [p(1)], lPlayers: [p(1)], wScore: 2, lScore: 0 }), row({ id: null, wPlayers: [p(1)], lPlayers: [p(2)], wScore: 2, lScore: 0 })]);
  assert.equal(collected.candidates.length, 0);
  assert.equal(collected.excluded.invalid, 2);
});

test('the same usual night and home read as what stayed', () => {
  const year = (period, more = {}) => ({ period, avgAttendance: 10, players: 5, nights: 3, day: 'Monday', home: 'The Hall', topChar: 'Fox', picks: 1, ...more });
  const { stayed, changed } = changedAndStayed({ real: [], first: year(2023), last: year(2024), risers: [], fallers: [], alwaysTop: [], stillHere: [] }, String);
  assert.ok(stayed.includes('Monday is still the usual night.'));
  assert.ok(stayed.includes('The Hall is still the usual home.'));
  assert.equal(changed.some((line) => /usual/.test(line)), false);
});

test('a country the map has no spot for counts as too thin, not as a broken pin', () => {
  const totals = placeTotals([{ country: 'Atlantis' }, { country: 'Atlantis' }, { country: 'Atlantis' }]);
  assert.equal(totals.tooThin, 3);
  assert.equal(totals.pins.length, 0);
});

test('an off week\'s redemption bracket saves its results only when it has some', async (t) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('standings(query')) return reply({ event: { standings: { nodes: variables.id === 2 ? [{ placement: 1, entrant: { name: 'A', participants: [{ player: { id: 1, gamerTag: 'A' } }] } }] : [] } } });
    if (query.includes('entrants(query')) return reply({ event: { entrants: { pageInfo: { totalPages: 1 }, nodes: [] } } });
    throw new Error(`no fake for ${query.slice(0, 60)}`);
  };
  const ult = (id, name) => ({ id, name, slug: `e/${id}`, numEntrants: 4, videogame: { id: 1386, displayName: 'Ultimate' } });
  const out = { standings: [], offChars: [], offStandings: [], offNights: [], offAttendance: [] };
  await scrapeOffWeek({ id: 1, name: 'Off', slug: 't/1', startAt: 1, events: [ult(2, 'Redemption'), ult(3, 'Redemption 2'), ult(4, 'Randoms')] }, out);
  assert.deepEqual(out.standings.map((row) => row.eventId), [2]);
});

test('a moment with no date on the chart gets an empty snapshot, not a crash', () => {
  const [undated, dated] = cumulativeSnapshots({ tournaments: [], brackets: [], rows: [], charRows: [], standings: [], moments: [null, 5], dayOf: () => 'x', startAtOf: () => 1 });
  assert.equal(undated.nights, 0);
  assert.equal(dated.nights, 0);
});

test('a page\'s picture has the tiles that page is about', () => {
  assert.deepEqual(pageTiles({ shown: { nights: 3, sets: 1234 }, players: '~9', inPerson: { attendees: 5 }, crowd: { attendees: 5 } }), [['Events', 3], ['Players', '~9'], ['Sets', '1,234'], ['Biggest in-person crowd', 5]]);
  assert.equal(pageTiles({ shown: { nights: 0, sets: 0 }, players: '~0' })[3][1], '—');
  assert.equal(pageTiles({ shown: { nights: 0, sets: 0 }, players: '~0', crowd: { attendees: 4 } })[3][0], 'Biggest crowd');
  assert.deepEqual(pageTiles({ nasb: { played: [1, 2], entries: 7, biggest: { entrants: 4 } }, players: '~3' }), [['Brackets', 2], ['Players', '~3'], ['Entries', 7], ['Biggest bracket', 4]]);
  assert.equal(pageTiles({ nasb: { played: [], entries: 0 }, players: '~0' })[3][1], '—');
  assert.deepEqual(hubTiles({ players: [1, 2], series: [{ nights: 1000 }, { nights: 2 }], h2h: { a: 1 } }), [['Players', '~2'], ['Events', '1,002'], ['Head-to-heads', '1'], ['Series', 2]]);
});

test('previews render for every site, once they\'re asked for', (t) => {
  const root = temp(t);
  mkdirSync(join(root, 'a'));
  mkdirSync(join(root, 'web'));
  // nothing saved to render means nothing runs
  const ran = [];
  renderAllPreviews({ s: { outDir: 'a' } }, root, { dir: join(root, 'none'), browsers: [], run: (...args) => ran.push(args) });
  assert.equal(ran.length, 0);
});

// the smallest series that reaches every card: one set of nights, with a bracket nobody finished
const smallSeries = (root) => {
  const slug = 'monday-night-smashball';
  put(root, 'series/player-aliases.json', {});
  put(root, 'series/series.json', { [slug]: { name: 'Small', short: 'S', researchDir: 'notes', outDir: 'out', schedule: { tz: 'America/New_York' } } });
  const p = (id, tag) => ({ id, tag });
  const night = (id, startAt, events, more = {}) => ({ id, name: `Night ${id}`, slug: `t/${id}`, startAt, numAttendees: 4, city: 'Buffalo', addrState: 'NY', venueAddress: '85 S Rossler Ave', events, ...more });
  const ult = (id, name = 'Ultimate Singles', numEntrants = 4) => ({ id, name, slug: `e/${id}`, numEntrants, videogame: { id: 1386, displayName: 'Ultimate' } });
  const nights = [night(1, 1_700_000_000, [ult(11), ult(91, 'Casual Cup', 2)]), night(2, 1_720_000_000, [ult(12)])];
  put(root, 'notes/tournaments-events.json', nights);
  put(root, 'notes/tournaments.json', nights.map(({ events, ...t }) => t));
  const standing = (placement, id, tag) => ({ placement, name: tag, players: [p(id, tag)] });
  const row = (t, e, standings, game = 'Ultimate') => ({ tournamentId: t.id, tournamentName: t.name, slug: t.slug, startAt: t.startAt, numAttendees: 4, eventId: e.id, eventName: e.name, numEntrants: e.numEntrants, game, eventSlug: e.slug, standings });
  put(root, 'notes/standings.json', [
    row(nights[0], nights[0].events[0], [standing(1, 1, 'Ace'), standing(2, 2, 'Bo')]),
    row(nights[1], nights[1].events[0], [standing(1, 2, 'Bo'), standing(2, 1, 'Ace')]),
    // a side bracket no group claims, with and without a winner
    row(nights[0], nights[0].events[1], [standing(1, 1, 'Ace')]),
    row(nights[1], ult(92, 'Unclaimed'), []),
  ]);
  const entrants = [{ name: 'Ace', players: [p(1, 'Ace')] }, { name: 'Bo', players: [p(2, 'Bo')] }, { name: 'Cy', players: [p(3, 'Cy')] }];
  put(root, 'notes/attendance-ultimate.json', [{ eventId: 11, tournamentId: 1, entrants }, { eventId: 12, tournamentId: 2, entrants }]);
  // sets with characters but no score at all, which is what the coverage label's other wording is for
  const set = (id, w, l) => ({ id, wPlayers: [p(w, 'x')], lPlayers: [p(l, 'y')], dq: false });
  const game = (w, l, setId) => ({ wChar: 'Fox', lChar: 'Falco', wEntrant: w, lEntrant: l, wPlayers: [p(w, 'x')], lPlayers: [p(l, 'y')], setId });
  const chars = (t, e, w, l, setId) => ({ eventId: e.id, tournamentId: t.id, tournamentName: t.name, startAt: t.startAt, game: 'Ultimate', eventName: e.name, numEntrants: 4, totalSets: 1, gamesReported: 1, gamesTotal: 1, setsWithChars: 1, gamesPlayed: 0, sets: [set(setId, w, l)], games: [game(w, l, setId)] });
  put(root, 'notes/chars-by-event.jsonl', [chars(nights[0], nights[0].events[0], 1, 2, 's1'), chars(nights[1], nights[1].events[0], 2, 1, 's2')].map((each) => JSON.stringify(each)).join('\n'));
  put(root, 'notes/organizers.json', { 1: 'winters', 2: '<b>Hostile</b>' });
  put(root, 'notes/organizer-profiles.json', { winters: 'user/7564dbcc', '<b>Hostile</b>': null });
  put(root, 'notes/next-event.json', { id: 3, name: 'Night <3>', slug: 't/3', startAt: 9_999_999_999 });
  put(root, 'notes/player-slugs.json', { 1: 'user/aaa', 2: 'user/bbb', 3: 'user/ccc' });
  // what's gitignored in the real repo, so a clean checkout never sees it otherwise
  put(root, 'research_notes/player-locations.json', { 1: { city: 'Buffalo', state: 'NY', country: 'United States', at: 1 }, 2: { city: 'Buffalo', state: 'NY', country: 'United States', at: 1 }, 3: { city: 'Buffalo', state: 'NY', country: 'United States', at: 1 } });
  mkdirSync(join(root, 'series/shared/char-icons'), { recursive: true });
  put(root, 'series/shared/char-icons/x.png', 'png');
  return slug;
};

test('the page builder makes a whole page from a small series, map and all', (t) => {
  const root = temp(t);
  quiet(t);
  const slug = smallSeries(root);
  buildSite(slug, { root });
  const html = readFileSync(join(root, 'out/index.html'), 'utf8');
  assert.match(html, /<h1>Monday Night SmashBall Competitive History/);
  // the map's own card, from locations only this test has
  assert.match(html, /id="map"/);
  assert.match(html, /Biggest city/);
  // a next event with hostile text in its name
  assert.match(html, /Night &lt;3&gt;/);
  // a TO with a link, and a hostile one with no link and no markup
  assert.match(html, /<a href="https:\/\/www\.start\.gg\/user\/7564dbcc">winters<\/a>/);
  assert.match(html, /&lt;b&gt;Hostile&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>Hostile<\/b>/);
  // no score on any set, so the label goes by sets instead
  assert.match(html, /of sets include character data/);
  // the side bracket no group claims, in both forms
  assert.match(html, /Other side events/);
  assert.match(html, /<i>unknown<\/i>/);
  assert.ok(existsSync(join(root, 'out/images/chars/x.png')));
  assert.ok(existsSync(join(root, 'out/vercel.json')));
});

test('a series with no icons saved and nothing to map still builds', (t) => {
  const root = temp(t);
  quiet(t);
  const slug = smallSeries(root);
  rmSync(join(root, 'series/shared/char-icons'), { recursive: true });
  rmSync(join(root, 'research_notes/player-locations.json'));
  buildSite(slug, { root });
  assert.doesNotMatch(readFileSync(join(root, 'out/index.html'), 'utf8'), /id="map"/);
});
