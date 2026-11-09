import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { setRequestGap } from '../src/startgg/queue.js';
import { asScript } from '../series/shared/script.mjs';
import { retrying } from '../series/shared/files.mjs';
import { rescrapeTop8 } from '../series/backfill-top8.mjs';
import { backfillSides } from '../series/backfill-sides.mjs';
import { backfillMisc } from '../series/backfill-misc.mjs';
import { backfillUb } from '../series/backfill-ub.mjs';
import { backfillSets } from '../series/backfill-sets.mjs';
import { backfillGames } from '../series/backfill-game.mjs';

process.env.STARTGG_TOKEN = 'test-token';
setRequestGap(0);

const repo = (t, registry = { s: { researchDir: 'notes' } }) => {
  const root = mkdtempSync(join(tmpdir(), 'series-backfills-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  t.mock.method(console, 'log', () => {});
  const put = (file, value) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), typeof value === 'string' ? value : JSON.stringify(value));
  };
  put('series/series.json', registry);
  const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
  const lines = (file) => readFileSync(join(root, file), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  return { root, put, read, lines, has: (file) => existsSync(join(root, file)) };
};
const placed = (...tags) => tags.map((tag, i) => ({ placement: i + 1, entrant: { name: tag, participants: [{ player: { id: i + 1, gamerTag: tag } }] } }));
const entrants = (...tags) => tags.map((tag, i) => ({ id: i + 1, name: tag, participants: [{ player: { id: i + 1, gamerTag: tag } }] }));
const slot = (id, score) => ({ entrant: { id, participants: [{ player: { id: id * 10, gamerTag: `P${id}` } }] }, standing: { stats: { score: { value: score } } } });
const set = (id) => ({ id, winnerId: 1, slots: [slot(1, 2), slot(2, 0)], games: [] });
// answers by what the query asks for. anything else throws, so a script asking for something new fails loudly
const fakeStartGG = (t, answers) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const asked = [];
  globalThis.fetch = async (url, options) => {
    if (!options?.body) return answers.file(url);
    const { query, variables } = JSON.parse(options.body);
    asked.push(variables?.id);
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('standings(query')) {
      const answer = answers.standings?.(variables.id);
      if (answer instanceof Error) throw answer;
      return reply({ event: { standings: { nodes: answer ?? [] } } });
    }
    if (query.includes('entrants(query')) return reply({ event: { entrants: { pageInfo: { totalPages: 1 }, nodes: answers.entrants?.(variables.id) ?? [] } } });
    if (query.includes('sets(page')) return reply({ event: { sets: { pageInfo: { totalPages: 1 }, nodes: answers.sets?.(variables.id) ?? [] } } });
    if (query.includes('numAttendees')) return reply({ tournament: answers.tournament?.(variables.id) ?? null });
    if (query.includes('tournament(id')) return reply({ tournament: { events: answers.events?.(variables.id) ?? [] } });
    if (query.includes('videogame(id')) return reply({ videogame: { characters: answers.characters?.() ?? [] } });
    throw new Error(`no fake for ${query.slice(0, 70)}`);
  };
  return asked;
};

test('a script runs its main only when started directly, and a failure sets the exit code', async (t) => {
  const url = 'file:///x/script.mjs';
  let ran = null;
  asScript(url, (args) => { ran = args; }, ['node', '/elsewhere.mjs', '--a']);
  assert.equal(ran, null);
  asScript(url, (args) => { ran = args; }, ['node']);
  assert.equal(ran, null);
  const script = join(mkdtempSync(join(tmpdir(), 'series-script-')), 'run.mjs');
  t.after(() => rmSync(dirname(script), { recursive: true, force: true }));
  writeFileSync(script, `import { asScript } from ${JSON.stringify(pathToFileURL(join(process.cwd(), 'series/shared/script.mjs')).href)};
asScript(import.meta.url, (args) => { if (args[0] === 'bad') throw new Error('it broke'); console.log('ran', args.join(',')); });`);
  const good = spawnSync(process.execPath, [script, 'a', 'b'], { encoding: 'utf8' });
  assert.equal(good.status, 0);
  assert.match(good.stdout, /ran a,b/);
  const bad = spawnSync(process.execPath, [script, 'bad'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /it broke/);
});

test('a locked file gets a few more tries, and anything else fails right away', () => {
  let tries = 0;
  const locked = () => { const err = new Error('locked'); err.code = 'EBUSY'; return err; };
  assert.equal(retrying(() => { if (++tries < 3) throw locked(); return 'done'; }), 'done');
  assert.equal(tries, 3);
  tries = 0;
  assert.throws(() => retrying(() => { tries++; throw Object.assign(new Error('gone'), { code: 'ENOENT' }); }), /gone/);
  assert.equal(tries, 1);
});

test('top 8 rescrape updates every standings file, keeps a row it couldn\'t ask about, and says what came back thin', async (t) => {
  const { root, put, read } = repo(t);
  put('research_notes/a/standings.json', [{ eventId: 1, standings: [{ placement: 9 }] }, { eventId: 2, numEntrants: 4, standings: [] }, { eventId: 3, standings: [] }, { eventId: 4, standings: [{ placement: 7 }] }]);
  put('research_notes/a/deep/offweek-standings.json', [{ eventId: 5, standings: [] }]);
  put('research_notes/a/other.json', [{ eventId: 99 }]);
  put('research_notes/b/standings.json', [{ eventId: 6, standings: [{ placement: 3 }] }]);
  const eight = placed('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h');
  const asked = fakeStartGG(t, { standings: (id) => ({ 1: eight, 2: placed('x'), 3: [], 5: eight, 6: new Error('down') }[id] ?? eight) });
  const said = [];
  const result = await rescrapeTop8(root, (line) => said.push(line), { every: 2 });
  assert.equal(asked.includes(99), false);
  assert.equal(read('research_notes/a/standings.json')[0].standings.length, 8);
  assert.equal(read('research_notes/a/deep/offweek-standings.json')[0].standings.length, 8);
  // the one that failed is left as it was, and its file isn't touched
  assert.deepEqual(read('research_notes/b/standings.json'), [{ eventId: 6, standings: [{ placement: 3 }] }]);
  assert.deepEqual(result, { files: 3, touched: 2, total: 6, updated: 5, failed: [6], empty: [3], short: [2] });
  const log = said.join('\n');
  assert.match(log, /failed event ids: 6/);
  assert.match(log, /empty standings \(1\): 3/);
  assert.match(log, /fewer than 8 \(1\): 2 \(1 of 4 entrants\)/);
  assert.match(log, /2 events done/);
  // nothing went wrong, so nothing extra is said
  put('research_notes/b/standings.json', [{ eventId: 7, numEntrants: 8, standings: [] }]);
  rmSync(join(root, 'research_notes/a'), { recursive: true });
  said.length = 0;
  fakeStartGG(t, { standings: () => eight });
  assert.deepEqual(await rescrapeTop8(root, (line) => said.push(line)), { files: 1, touched: 1, total: 1, updated: 1, failed: [], empty: [], short: [] });
  assert.doesNotMatch(said.join('\n'), /failed event ids|empty standings|fewer than 8/);
  // a short entry with no entrant count still prints
  put('research_notes/b/standings.json', [{ eventId: 8, standings: [] }]);
  said.length = 0;
  fakeStartGG(t, { standings: () => placed('x') });
  await rescrapeTop8(root, (line) => said.push(line));
  assert.match(said.join('\n'), /8 \(1 of \? entrants\)/);
});

test('side brackets and small results fill in once, and a rerun asks nothing', async (t) => {
  const { root, put, read, has } = repo(t);
  const ultimate = { id: 1386 }, melee = { id: 1 };
  put('notes/tournaments-events.json', [{ id: 10, name: 'N', startAt: 5, events: [
    { id: 1, name: 'Ultimate Singles', numEntrants: 8, videogame: ultimate },
    { id: 2, name: 'Redemption', numEntrants: 3, videogame: ultimate },
    { id: 3, name: 'Melee', numEntrants: 2, videogame: melee },
  ] }, { id: 11, name: 'Bare', startAt: 1 }]);
  put('notes/attendance-ultimate.json', [{ eventId: 1 }]);
  // a folder with no nights is skipped, and one with nothing new writes nothing
  put('notes/one-offs/tournaments-events.json', []);
  put('notes/pre-rebrand/tournaments-events.json', [{ id: 12, name: 'Old', startAt: 0, events: [{ id: 4, name: 'Other', numEntrants: 4, videogame: { id: 43868 } }] }]);
  const asked = fakeStartGG(t, { entrants: () => entrants('A', 'filler', 'filler 2'), standings: () => placed('A') });
  await backfillSides(root);
  assert.deepEqual(read('notes/attendance-side.json').map((row) => [row.eventId, row.entrants.map((e) => e.name)]), [[2, ['A']]]);
  assert.deepEqual(read('notes/standings.json').map((row) => row.eventId), [2, 3]);
  assert.equal(has('notes/pre-rebrand/attendance-side.json'), false);
  asked.length = 0;
  await backfillSides(root);
  assert.equal(asked.length, 0);
});

test('NASB results save once each, and a bracket that never ran is skipped', async (t) => {
  const { root, put, read } = repo(t);
  const nasb = { id: 34230, displayName: 'Nickelodeon All-Star Brawl' };
  const event = (id, numEntrants) => ({ id, name: 'NASB Singles', numEntrants, videogame: nasb, slug: `e/${id}` });
  put('research_notes/ub-smash-royale/tournaments-events.json', [{ id: 1, name: 'A', startAt: 1, events: [event(1, 4), event(2, 1)] }]);
  put('research_notes/ub-smash-royale/pre-rebrand/tournaments-events.json', [{ id: 2, name: 'B', startAt: 2, events: [event(3, 4)] }]);
  put('research_notes/ub-smash-royale/one-offs/tournaments-events.json', []);
  const said = [];
  fakeStartGG(t, { standings: (id) => (id === 1 ? placed('A') : []) });
  await backfillMisc(root, (...line) => said.push(line.join(' ')));
  assert.deepEqual(read('research_notes/ub-smash-royale/misc-standings.json').map((row) => [row.eventId, row.standings.length]), [[1, 1], [3, 0]]);
  assert.match(said.join('\n'), /results saved/);
  assert.match(said.join('\n'), /no results reported/);
  said.length = 0;
  const asked = fakeStartGG(t, {});
  await backfillMisc(root, (...line) => said.push(line.join(' ')));
  assert.equal(asked.length, 0);
});

test('UB nights in a nights.json save the way the refresh does, skipping what\'s done and what\'s gone', async (t) => {
  const { root, put, read, has } = repo(t);
  const base = 'research_notes/ub-smash-royale';
  const ult = (id, name = 'Ultimate Singles') => ({ id, name, slug: `e/${id}`, numEntrants: 4, videogame: { id: 1386 } });
  const night = (id, events) => ({ id, name: `Night ${id}`, slug: `t/${id}`, startAt: 86400 * id, numAttendees: 4, events });
  put(`${base}/pre-rebrand/nights.json`, [{ id: 1, week: 'on', name: 'one' }, { id: 2, week: 'off', name: 'two' }, { id: 3, week: 'on', name: 'gone' }, { id: 4, week: 'on', name: 'done' }]);
  put(`${base}/pre-rebrand/done.json`, { 4: 'on' });
  put(`${base}/melee/nights.json`, [{ id: 5, week: 'melee', name: 'no melee in it' }]);
  const nights = { 1: night(1, [ult(11)]), 2: night(2, [ult(12, 'Doubles')]), 5: night(5, [ult(15)]) };
  fakeStartGG(t, { tournament: (id) => nights[id] ?? null, standings: () => placed('A'), entrants: () => entrants('A', 'B'), sets: () => [set(1)], events: () => [ult(21, 'Random')] });
  await backfillUb(root);
  const done = read(`${base}/pre-rebrand/done.json`);
  assert.equal(done[1], 'on');
  assert.equal(done[4], 'on');
  // gone from start.gg gets asked about again next run
  assert.equal(done[3], undefined);
  assert.equal(read(`${base}/melee/done.json`)[5], 'nothing to save');
  assert.ok(has(`${base}/pre-rebrand/standings.json`));
});

test('off weeks saved before their winners were get the main bracket\'s top 4, and one with no bracket waits', async (t) => {
  const { root, put, read } = repo(t);
  const base = 'research_notes/ub-smash-royale';
  put(`${base}/offweek-tournaments.json`, [{ id: 1, name: 'Off', slug: 't/1', startAt: 1 }, { id: 2, name: 'Empty', slug: 't/2', startAt: 2 }, { id: 3, name: 'Had it', slug: 't/3', startAt: 3 }]);
  put(`${base}/offweek-standings.json`, [{ tournamentId: 3, eventId: 30, startAt: 3, standings: [] }]);
  fakeStartGG(t, { events: (id) => (id === 1 ? [{ id: 11, name: 'Squad Strike', slug: 'e/11', numEntrants: 6, videogame: { id: 1386, displayName: 'Ultimate' } }] : []), standings: () => placed('A') });
  await backfillUb(root);
  assert.deepEqual(read(`${base}/offweek-standings.json`).map((row) => row.tournamentId), [1, 3]);
});

test('set results fill in for what\'s missing, with a note when the count moved, and only for the series asked', async (t) => {
  const { root, put, lines } = repo(t, { s: { researchDir: 'notes' }, other: { researchDir: 'elsewhere' } });
  const row = (eventId, more) => ({ eventId, eventName: 'Singles', startAt: 86400, ...more });
  put('notes/chars-by-event.jsonl', [row(1), row(2, { sets: [{ id: 'a', wScore: 2 }] }), row(3, { sets: [], setsCheckedAt: 1 }), row(4, { sets: [], setsCheckedAt: 86400 * 3 }), row(5, { sets: [{ id: 'old' }], totalSets: 9 }), row(6), row(7), row(8)].map((each) => JSON.stringify(each)).join('\n'));
  const said = [];
  t.mock.method(console, 'log', (line) => said.push(line));
  const asked = fakeStartGG(t, { sets: () => [set(1)] });
  await backfillSets(root, 's', { saveEvery: 2 });
  const rows = lines('notes/chars-by-event.jsonl');
  assert.deepEqual(rows.filter((each) => each.setsCheckedAt > 86400 * 3).map((each) => each.eventId), [1, 3, 5, 6, 7, 8]);
  assert.equal(rows[1].sets[0].id, 'a');
  assert.match(said.join('\n'), /first scrape had 9/);
  assert.equal(asked.includes(undefined), false);
});

test('off-week singles brackets get their sets once, and a night it can\'t place is left out', async (t) => {
  const { root, put, lines, has } = repo(t);
  put('notes/offweek-tournaments.json', [{ id: 1, name: 'Off', startAt: 86400 }]);
  put('notes/attendance-offweek.json', [
    { tournamentId: 1, eventIds: [10, 11, 12, 13], events: ['Ultimate Singles', 'Squad Strike', 'Ultimate Singles', undefined], meleeCheckedAt: 1 },
    { tournamentId: 999, eventIds: [20], events: ['Ultimate Singles'], meleeCheckedAt: 1 },
  ]);
  put('notes/offweek-chars-by-event.jsonl', `${JSON.stringify({ eventId: 12, startAt: 86400, sets: [{ id: 'x', wScore: 2 }] })}\n${JSON.stringify({ eventId: 10, startAt: 86400, sets: [] })}\n`);
  fakeStartGG(t, { sets: () => [set(1)] });
  await backfillSets(root, null, { saveEvery: 1 });
  const rows = lines('notes/offweek-chars-by-event.jsonl');
  assert.deepEqual(rows.map((row) => row.eventId), [10, 12]);
  assert.equal(rows[0].sets.length, 1);
  assert.equal(rows[0].game, 'Ultimate');
  // a series with no off weeks has no file made for it
  rmSync(join(root, 'notes/offweek-tournaments.json'));
  rmSync(join(root, 'notes/offweek-chars-by-event.jsonl'));
  await backfillSets(root);
  assert.equal(has('notes/offweek-chars-by-event.jsonl'), false);
  // and nothing to do writes nothing
  put('notes/offweek-tournaments.json', [{ id: 1, name: 'Off', startAt: 86400 }]);
  put('notes/attendance-offweek.json', [{ tournamentId: 1, eventIds: [11], events: ['Squad Strike'], meleeCheckedAt: 1 }]);
  await backfillSets(root);
  assert.equal(has('notes/offweek-chars-by-event.jsonl'), false);
});

test('melee entrants fill in for main nights and off weeks, and each off week only gets asked once', async (t) => {
  const { root, put, read } = repo(t);
  const melee = (id, numEntrants = 3) => ({ id, name: 'Melee', numEntrants, videogame: { id: 1 } });
  put('notes/tournaments-events.json', [{ id: 1, name: 'A', startAt: 1, events: [melee(1), melee(2, 0), { id: 3, numEntrants: 3, videogame: { id: 1386 } }] }, { id: 2, name: 'B', startAt: 2 }]);
  put('notes/attendance-melee.json', [{ eventId: 9, tournamentId: 9, entrants: [] }]);
  put('notes/offweek-tournaments.json', [{ id: 5, name: 'Off', startAt: 5 }, { id: 6, name: 'Off2', startAt: 6 }]);
  put('notes/attendance-offweek.json', [
    { tournamentId: 5, eventIds: [], events: [] }, { tournamentId: 6, eventIds: [], events: [] },
    { tournamentId: 7, eventIds: [], events: [] }, { tournamentId: 5, eventIds: [], events: [], meleeCheckedAt: 3 },
  ]);
  const asked = fakeStartGG(t, { entrants: () => entrants('A'), events: (id) => (id === 5 ? [melee(50), melee(9)] : []) });
  await backfillSets(root, null, { saveEvery: 1 });
  assert.deepEqual(read('notes/attendance-melee.json').map((row) => row.eventId), [9, 1, 50]);
  const off = read('notes/attendance-offweek.json');
  assert.ok(off[0].meleeCheckedAt && off[1].meleeCheckedAt);
  assert.equal(off[2].meleeCheckedAt, undefined);
  asked.length = 0;
  await backfillSets(root);
  assert.equal(asked.length, 0);
});

test('extra games save their brackets, and --icons fetches a roster once from start.gg\'s own image host', async (t) => {
  const { root, put, read, has } = repo(t, { s: { researchDir: 'notes', extraGames: [{ id: 24, name: 'Rivals', folder: 'rivals' }] }, plain: { researchDir: 'plain' } });
  put('notes/tournaments-events.json', [{ id: 1, name: 'N', slug: 't/1', startAt: 1, numAttendees: 5, events: [{ id: 2, name: 'Rivals', numEntrants: 4, videogame: { id: 24, displayName: 'Rivals' } }, { id: 3, name: 'Rivals 2', numEntrants: 4, videogame: { id: 24, displayName: 'Rivals' } }] }]);
  put('series/shared/char-icons.json', {});
  mkdirSync(join(root, 'series/shared/char-icons'), { recursive: true });
  put('series/shared/char-icons/24-ori.png', 'already here');
  const said = [];
  t.mock.method(console, 'log', (line) => said.push(line));
  const fetched = [];
  fakeStartGG(t, {
    sets: (id) => (id === 2 ? [set(1)] : []),
    standings: () => placed('A'), entrants: () => entrants('A'),
    characters: () => [
      { name: 'Ori', images: [{ type: 'stockIcon', url: 'https://images.start.gg/ori.png' }] },
      { name: 'Absa', images: [{ type: 'portrait', url: 'https://images.start.gg/absa.png' }] },
      { name: 'Kragg', images: [{ type: 'stockIcon', url: 'https://images.start.gg/kragg.png' }] },
      { name: 'Evil', images: [{ type: 'stockIcon', url: 'https://evil.example/x.png' }] },
      { name: 'Bare' },
    ],
    file: async (url) => { fetched.push(url); return url.includes('kragg') ? { ok: false, status: 404 } : { ok: true, arrayBuffer: async () => Buffer.from('png') }; },
  });
  await backfillGames(root, ['--icons']);
  assert.deepEqual(fetched, ['https://images.start.gg/absa.png', 'https://images.start.gg/kragg.png']);
  const index = read('series/shared/char-icons.json');
  assert.deepEqual(index, { 'Rivals|Ori': '24-ori.png', 'Rivals|Absa': '24-absa.png' });
  assert.equal(readFileSync(join(root, 'series/shared/char-icons/24-ori.png'), 'utf8'), 'already here');
  const log = said.join('\n');
  assert.match(log, /no icon for Kragg: 404/);
  assert.match(log, /no icon for Evil/);
  assert.match(log, /no icon for Bare/);
  assert.match(log, /no sets played: N/);
  assert.match(log, /Rivals: 2 checked, 1 saved/);
  assert.ok(has('notes/rivals/standings.json'));
  // without --icons nothing asks for a roster
  said.length = 0;
  await backfillGames(root, []);
  assert.doesNotMatch(said.join('\n'), /roster/);
  // a game with no characters on start.gg is an empty roster, not a failure
  fakeStartGG(t, { characters: () => null });
  await backfillGames(root, ['--icons']);
  assert.match(said.join('\n'), /Rivals roster \(0\)/);
});
