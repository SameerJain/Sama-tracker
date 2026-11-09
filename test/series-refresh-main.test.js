// one tick of the scheduled refresh, every way it can go. nothing here touches start.gg, Vercel or the repo's own files
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setRequestGap } from '../src/startgg/queue.js';
import { deploy, entry, main, runSeries } from '../series/refresh.mjs';

const CFG = { outDir: 'nowhere', schedule: { everyDays: 2, tz: 'America/New_York' } };
const registry = { a: CFG, b: CFG };
const hub = { outDir: 'web', url: 'https://hub.example' };

// a run that records what it was asked to do, with no network and no real series
function harness(t, { state = {}, run, ship, buildStatus = 0, online = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'series-tick-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const stateFile = join(dir, 'state.json');
  writeFileSync(stateFile, JSON.stringify(state));
  const log = [];
  t.mock.method(console, 'log', (...line) => log.push(line.join(' ')));
  t.mock.method(console, 'error', (...line) => log.push(line.map((each) => each?.message ?? each).join(' ')));
  const calls = { run: [], ship: [], lookups: 0, hubBuilds: 0 };
  const token = process.env.STARTGG_TOKEN;
  process.env.STARTGG_TOKEN = 'test-token';
  t.after(() => { if (token === undefined) delete process.env.STARTGG_TOKEN; else process.env.STARTGG_TOKEN = token; });
  const deps = {
    registry, hub, stateFile,
    run: run ?? (async (slug, cfg, options) => {
      calls.run.push({ slug, options });
      await options.beforeBuild?.();
      options.onBuilt?.({ newTournaments: 1, refreshed: 2 });
      return { newTournaments: 1, refreshed: 2, events: 10 };
    }),
    ship: ship ?? (async (slug, cfg, options) => { calls.ship.push({ slug, options }); return slug === 'web-hub' ? null : 5; }),
    steps: [['one', async () => { calls.lookups++; }], ['two', async () => { calls.lookups++; throw new Error('lookup broke'); }]],
    network: async () => online,
    buildHub: () => { calls.hubBuilds++; return { status: buildStatus, ...(buildStatus && buildStatus !== 3 ? {} : buildStatus === 3 ? { error: new Error('timed out') } : {}) }; },
  };
  const saved = () => JSON.parse(readFileSync(stateFile, 'utf8'));
  return { deps, calls, log, saved, stateFile, dir };
}
const justNow = Date.now();

test('a tick with everything due scrapes each series, then the hub, and saves it all', async (t) => {
  const { deps, calls, log, saved } = harness(t);
  assert.equal(await main([], deps), 0);
  assert.deepEqual(calls.run.map((each) => each.slug), ['a', 'b']);
  assert.equal(calls.hubBuilds, 1);
  assert.deepEqual(calls.ship.map((each) => each.slug), ['web-hub']);
  const state = saved();
  assert.equal(state.a.events, 10);
  assert.equal(state.a.pendingDeploy, false);
  assert.equal(state.a.newTournaments, 1);
  assert.equal(state['web-hub'].pendingDeploy, false);
  // a lookup failing is logged and the rest still run
  assert.equal(calls.lookups, 4);
  assert.match(log.join('\n'), /\[players\] two failed, trying again next run: lookup broke/);
});

test('nothing due is nothing done, and says how to force it', async (t) => {
  const { deps, calls, log } = harness(t, { state: { a: { lastRun: justNow }, b: { lastRun: justNow } } });
  assert.equal(await main([], deps), 0);
  assert.equal(calls.run.length + calls.ship.length + calls.hubBuilds, 0);
  assert.match(log.join('\n'), /nothing due\. use --now to force/);
  assert.match(log.join('\n'), /schedule: skip/);
});

test('--now runs what isn\'t due, and naming a series runs only that one', async (t) => {
  const { deps, calls } = harness(t, { state: { a: { lastRun: justNow }, b: { lastRun: justNow } } });
  assert.equal(await main(['--now', 'b'], deps), 0);
  assert.deepEqual(calls.run.map((each) => each.slug), ['b']);
});

test('a series nobody\'s heard of stops before doing anything', async (t) => {
  const { deps, calls, log } = harness(t);
  assert.equal(await main(['nope'], deps), 1);
  assert.equal(calls.run.length, 0);
  assert.match(log.join('\n'), /unknown series "nope" \(known: a, b\)/);
});

test('one series failing leaves the other and the hub to go ahead, and counts in a row', async (t) => {
  const { deps, calls, log, saved } = harness(t, {
    state: { a: { failures: 2 } },
    run: async (slug, cfg, options) => {
      calls_.push(slug);
      if (slug === 'a') throw new Error('start.gg is down');
      options.onBuilt?.({ newTournaments: 0, refreshed: 0 });
      return { newTournaments: 0, refreshed: 0 };
    },
  });
  assert.equal(await main([], deps), 1);
  assert.deepEqual(calls_.splice(0), ['a', 'b']);
  const state = saved();
  assert.equal(state.a.failures, 3);
  assert.equal(state.a.lastError.message, 'start.gg is down');
  assert.equal(state.b.failures, undefined);
  assert.equal(calls.hubBuilds, 1);
  assert.match(log.join('\n'), /\[a\] failed, 3 in a row/);
});
const calls_ = [];

test('a failed deploy keeps the scrape, and the next tick only redoes the deploy', async (t) => {
  let tick = 0;
  const { deps, calls, saved } = harness(t, {
    run: async (slug, cfg, options) => {
      options.onBuilt?.({ newTournaments: 3, refreshed: 0 });
      if (slug === 'a') throw new Error('vercel said no');
      return { newTournaments: 3, refreshed: 0, events: 7 };
    },
  });
  assert.equal(await main([], deps), 1);
  let state = saved();
  assert.equal(state.a.pendingDeploy, true);
  assert.ok(state.a.lastRun > 0);
  assert.equal(state.a.failures, 1);
  // next tick it isn't due, since the scrape stands. only the deploy goes again
  deps.run = async () => { tick++; throw new Error('should not scrape'); };
  assert.equal(await main([], deps), 0);
  assert.equal(tick, 0);
  assert.deepEqual(calls.ship.filter((each) => each.slug === 'a').length, 1);
  state = saved();
  assert.equal(state.a.pendingDeploy, false);
  assert.equal(state.a.failures, undefined);
  assert.equal(state.a.events, 5);
});

test('a deploy that fails again stays pending, and a dry run or --no-deploy leaves it alone', async (t) => {
  const { deps, calls, saved } = harness(t, {
    state: { a: { lastRun: justNow, pendingDeploy: true }, b: { lastRun: justNow } },
    ship: async () => { throw new Error('still no'); },
  });
  assert.equal(await main([], deps), 1);
  assert.equal(saved().a.pendingDeploy, true);
  assert.equal(saved().a.failures, 1);
  const shipped = [];
  deps.ship = async (slug) => { shipped.push(slug); return null; };
  assert.equal(await main(['--no-deploy'], deps), 0);
  assert.equal(await main(['--dry-run'], deps), 0);
  assert.equal(shipped.length, 0);
  assert.equal(calls.run.length, 0);
  // and when it finally goes through with no count to save, the old one stands
  writeFileSync(deps.stateFile, JSON.stringify({ a: { lastRun: justNow, pendingDeploy: true, events: 9 }, b: { lastRun: justNow } }));
  assert.equal(await main([], deps), 0);
  assert.equal(saved().a.events, 9);
});

test('--no-deploy builds without anything left pending, and the hub still rebuilds', async (t) => {
  const { deps, calls, saved } = harness(t, {
    run: async (slug, cfg, options) => {
      options.onBuilt?.({ newTournaments: 0, refreshed: 0 });
      assert.equal(options.noDeploy, true);
      return { newTournaments: 0, refreshed: 0 };
    },
  });
  assert.equal(await main(['--no-deploy'], deps), 0);
  assert.equal(saved().a.pendingDeploy, false);
  assert.equal(calls.hubBuilds, 1);
  assert.equal(calls.ship[0].options.noDeploy, true);
  assert.equal(saved()['web-hub'].lastRun, undefined);
});

test('a dry run plans it all and writes nothing', async (t) => {
  const { deps, calls, saved } = harness(t, {
    run: async (slug, cfg, options) => {
      calls_.push(options.beforeBuild);
      return { newTournaments: 0, refreshed: 0 };
    },
  });
  assert.equal(await main(['--dry-run'], deps), 0);
  assert.deepEqual(calls_.splice(0), [null, null]);
  assert.deepEqual(saved(), {});
  assert.equal(calls.hubBuilds, 0);
  assert.equal(calls.ship[0].options.dryRun, true);
  // a failure in a dry run is reported and not saved
  deps.run = async () => { throw new Error('nope'); };
  deps.ship = async () => { throw new Error('nope'); };
  assert.equal(await main(['--dry-run'], deps), 1);
  assert.deepEqual(saved(), {});
});

test('--deploy-only deploys what\'s built, with nothing scraped and the hub included', async (t) => {
  const { deps, calls, saved } = harness(t, { state: { a: { pendingDeploy: true, events: 4 } } });
  assert.equal(await main(['--deploy-only'], deps), 0);
  assert.equal(calls.run.length, 0);
  assert.equal(calls.hubBuilds, 0);
  assert.deepEqual(calls.ship.map((each) => each.slug), ['a', 'b', 'web-hub']);
  assert.equal(calls.ship[0].options.before, 4);
  assert.equal(saved().a.pendingDeploy, false);
  // one failing leaves the rest to go
  deps.ship = async (slug) => { if (slug === 'b') throw new Error('b broke'); return null; };
  assert.equal(await main(['--deploy-only'], deps), 1);
  assert.equal(saved().b.failures, 1);
  assert.equal(saved().a.events, 5);
});

test('--force lets a build through that lost events', async (t) => {
  const { deps, calls } = harness(t, { state: { a: { events: 100 } } });
  await main(['--deploy-only', '--force'], deps);
  assert.equal(calls.ship[0].options.before, null);
});

test('with no token it stops right away, and with no network it waits for the next tick', async (t) => {
  const noToken = harness(t);
  delete process.env.STARTGG_TOKEN;
  assert.equal(await main([], noToken.deps), 1);
  assert.equal(noToken.calls.run.length, 0);
  assert.equal(noToken.saved().a.lastError.message, 'no STARTGG_TOKEN, run it with --env-file=.env');
  const offline = harness(t, { online: false });
  assert.equal(await main([], offline.deps), 1);
  assert.equal(offline.calls.run.length, 0);
  assert.match(offline.log.join('\n'), /no network, trying again next tick/);
  // being offline isn't the series' fault, so it doesn't count against it
  assert.equal(offline.saved().a, undefined);
});

test('a hub that won\'t build fails without touching the series, and doesn\'t deploy', async (t) => {
  const { deps, calls, saved, log } = harness(t, { buildStatus: 1 });
  assert.equal(await main([], deps), 1);
  assert.equal(calls.ship.length, 0);
  assert.equal(saved().a.pendingDeploy, false);
  assert.equal(saved()['web-hub'].lastError.message, 'build failed for web-hub');
  assert.ok(log.length);
  const timedOut = harness(t, { buildStatus: 3 });
  assert.equal(await main([], timedOut.deps), 1);
  assert.equal(timedOut.saved()['web-hub'].lastError.message, 'build failed for web-hub: timed out');
});

test('a hub deploy that failed goes again next tick on its own, and one with no address is only mentioned', async (t) => {
  const { deps, calls, saved } = harness(t, {
    state: { a: { lastRun: justNow }, b: { lastRun: justNow }, 'web-hub': { pendingDeploy: true } },
    ship: async (slug) => { calls_.push(slug); throw new Error('hub deploy broke'); },
  });
  assert.equal(await main([], deps), 1);
  assert.deepEqual(calls_.splice(0), ['web-hub']);
  assert.equal(saved()['web-hub'].pendingDeploy, true);
  assert.equal(saved()['web-hub'].failures, 1);
  assert.equal(calls.hubBuilds, 0);
  const noAddress = harness(t);
  noAddress.deps.hub = { outDir: 'web' };
  assert.equal(await main([], noAddress.deps), 0);
  assert.match(noAddress.log.join('\n'), /no HUB\.url yet/);
  assert.equal(noAddress.calls.ship.length, 0);
});

test('a broken state file only costs a scrape, and --status says what happened', async (t) => {
  const { deps, calls, log, stateFile } = harness(t);
  writeFileSync(stateFile, '{oops');
  assert.equal(await main([], deps), 0);
  assert.equal(calls.run.length, 2);
  assert.match(log.join('\n'), /starting over on refresh-state\.json/);
  writeFileSync(stateFile, JSON.stringify({ a: { lastRun: 1_700_000_000_000, events: 12, pendingDeploy: true, failures: 2, lastError: { at: 1_700_000_000_000, message: 'it broke' } }, b: {} }));
  log.length = 0;
  assert.equal(await main(['--status'], deps), 0);
  const said = log.join('\n');
  assert.match(said, /a: last run 11\/14\/2023.*12 events live, DEPLOY PENDING/);
  assert.match(said, /2 failed in a row.*: it broke/);
  assert.match(said, /b: last run never/);
  assert.match(said, /web-hub: last run never/);
});

test('only one run at a time gets the lock, and it\'s given back however the run ends', async (t) => {
  const { deps, dir, log } = harness(t, { state: { a: { lastRun: justNow }, b: { lastRun: justNow } } });
  const lockFile = join(dir, 'refresh.lock');
  assert.equal(await entry([], { lockFile, ...deps }), 0);
  assert.ok(!existsSync(lockFile));
  // another run is going: this very process, so it's alive
  writeFileSync(lockFile, JSON.stringify({ pid: process.pid, at: Date.now() }));
  log.length = 0;
  assert.equal(await entry([], { lockFile, ...deps }), 0);
  assert.match(log.join('\n'), /another run is going, leaving it to finish/);
  assert.ok(existsSync(lockFile));
  // looking at it doesn't need the lock
  log.length = 0;
  assert.equal(await entry(['--status'], { lockFile, ...deps }), 0);
  assert.match(log.join('\n'), /a: last run/);
  assert.equal(await entry(['--dry-run'], { lockFile, ...deps }), 0);
  rmSync(lockFile);
  // something throwing past main still gives it back, and reads as a failure
  assert.equal(await entry([], { lockFile, ...deps, stateFile: null }), 1);
  assert.match(log.join('\n'), /refresh stopped, trying again next tick/);
  assert.ok(!existsSync(lockFile));
});

test('it runs as a script', () => {
  const res = spawnSync(process.execPath, ['series/refresh.mjs', '--status'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /web-hub: last run/);
  const bad = spawnSync(process.execPath, ['series/refresh.mjs', '--dry-run', 'nope'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
});

test('a deploy says what it did, and goes nowhere on a dry run or --no-deploy', async (t) => {
  const said = [];
  t.mock.method(console, 'log', (line) => said.push(line));
  assert.equal(await deploy('s', { outDir: 'x' }, { dryRun: true }), null);
  assert.match(said.at(-1), /skipped \(dry run\)/);
  assert.equal(await deploy('s', { outDir: 'x' }, { noDeploy: true }), null);
  assert.match(said.at(-1), /skipped \(--no-deploy\)/);
  const dir = mkdtempSync(join(tmpdir(), 'series-deploy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.vercel'));
  writeFileSync(join(dir, '.vercel', 'project.json'), '{}');
  writeFileSync(join(dir, 'index.html'), '<!DOCTYPE html><html><button type="button" class="viewtile clickable" data-k="metric:events"><span>Events</span><b>42</b></button></html>');
  const cfg = { outDir: dir, url: 'https://x.example' };
  assert.equal(await deploy('s', cfg, { send: async () => 'live' }), 42);
  assert.match(said.at(-1), /https:\/\/x\.example is serving this build/);
  await deploy('s', cfg, { send: async () => 'protected' });
  assert.match(said.at(-1), /deploy: protected/);
  await assert.rejects(deploy('s', cfg, { before: 100, send: async () => 'live' }), /counts 42 events and the live site has 100/);
});

const saved = (dir, file, value) => {
  mkdirSync(join(dir, file, '..'), { recursive: true });
  writeFileSync(join(dir, file), JSON.stringify(value));
};
const placed = (name) => [{ placement: 1, entrant: { name, participants: [{ player: { id: 1, gamerTag: name } }] } }];

test('a scrape gets every part of a night, extras failing on their own included', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'series-scrape-'));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); setRequestGap(800); });
  setRequestGap(0);
  process.env.STARTGG_TOKEN = 'test-token';
  const logged = [];
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', (...line) => logged.push(line.map((each) => each?.message ?? each).join(' ')));
  const now = Math.floor(Date.now() / 1000);
  const ult = (id, name) => ({ id, name, slug: `e/${id}`, numEntrants: 4, videogame: { id: 1386, displayName: 'Ultimate' } });
  const nasb = { id: 70, name: 'NASB', slug: 'e/70', numEntrants: 4, videogame: { id: 39281, displayName: 'Nickelodeon All-Star Brawl' } };
  const off = { id: 3, name: 'UB Smash Club', slug: 't/3', startAt: now - 86400, venueAddress: '45 Lee Rd', events: [] };
  const offEvents = [ult(31, 'Redemption'), ult(32, 'Redemption 2'), nasb];
  const main1 = { id: 4, name: 'Smash Royale #4', slug: 't/4', startAt: now - 2 * 86400, venueAddress: '45 Lee Rd' };
  saved(dir, 'tournaments-events.json', [{ ...main1, events: [ult(41, 'Ultimate Singles')] }]);
  saved(dir, 'tournaments.json', [main1]);
  saved(dir, 'offweek-tournaments.json', [{ ...off, id: 5 }]);
  saved(dir, 'attendance-offweek.json', []);
  saved(dir, 'misc-tournaments.json', [{ id: 6, name: 'Old misc', slug: 't/6', startAt: now - 3 * 86400, events: [{ ...nasb, id: 71 }] }]);
  saved(dir, 'misc-standings.json', [{ eventId: 71, standings: [] }]);
  writeFileSync(join(dir, 'build.mjs'), '');
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('tournaments(query')) return reply({ tournaments: { pageInfo: { totalPages: 1 }, nodes: variables.filter.beforeDate <= now + 86400 ? [off] : [] } });
    if (query.includes('numAttendees')) return reply({ tournament: variables.id === 6 ? { id: 6, startAt: now - 3 * 86400, events: [{ ...nasb, id: 71 }] } : variables.id === 5 ? { id: 5, name: 'Off again', events: [] } : { ...main1, events: [] } });
    if (query.includes('standings(query')) return reply({ event: { standings: { nodes: variables.id === 32 ? [] : placed('A') } } });
    if (query.includes('entrants(query')) return reply({ event: { entrants: { pageInfo: { totalPages: 1 }, nodes: [] } } });
    if (query.includes('sets(page')) return reply({ event: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } });
    if (query.includes('tournament(id')) return reply({ tournament: { events: variables.id === 3 ? offEvents : [] } });
    throw new Error(`no fake for ${query.slice(0, 60)}`);
  };
  const cfg = {
    researchDir: dir, build: join(dir, 'build.mjs'), outDir: dir, mainEventRe: 'ultimate singles', skipGames: [], standingsMinEntrants: 0, charEventsRes: [], entrantsEventsRes: [], recheckDays: 45,
    discover: { states: ['NY'], venues: ['45 Lee Rd'], nameRe: 'smash royale' }, offWeekNameRe: 'ub smash', oneOffNameRe: 'never matches', extraGames: [{ id: 24, name: 'Rivals', folder: 'rivals' }, { id: 25, name: 'Bad', folder: 'bad/\0' }],
  };
  const built = [];
  const stats = await runSeries('s', cfg, { dryRun: false, noDeploy: true, lastRunMs: Date.now() - 86400_000, onBuilt: (each) => built.push(each) });
  assert.equal(built.length, 1);
  assert.equal(stats.newTournaments, 1);
  // a saved night's brackets stand when start.gg answers with none
  assert.equal(JSON.parse(readFileSync(join(dir, 'tournaments-events.json'), 'utf8'))[0].events[0].id, 41);
  // a redemption bracket with results saves them, one without doesn't
  const standings = JSON.parse(readFileSync(join(dir, 'standings.json'), 'utf8')).map((row) => row.eventId);
  assert.ok(standings.includes(31));
  assert.ok(!standings.includes(32));
  // the misc result from before it had any got replaced, and one that's new got added
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'misc-standings.json'), 'utf8')).map((row) => [row.eventId, row.standings.length]), [[71, 1], [70, 1]]);
  assert.ok(existsSync(join(dir, 'rivals', 'done.json')));
  // an extra game failing doesn't stop the page
  assert.match(logged.join('\n'), /\[s\] Bad failed, trying again next run/);
  // a build that fails says so, and reports why when it can
  await assert.rejects(runSeries('s', { ...cfg, extraGames: [], build: join(dir, 'missing.mjs') }, { dryRun: false, noDeploy: true, lastRunMs: Date.now() }), /build failed for s/);
});
