// the scripts that fill in what older scrapes never saved, each run on a folder of its own
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { run as runDoubles } from '../../series/backfill/doubles.mjs';
import { backfillGames, run as runGames } from '../../series/backfill/game.mjs';
import { run as runLocations } from '../../series/backfill/locations.mjs';
import { backfillMisc } from '../../series/backfill/misc.mjs';
import { backfillOrganizers, run as runOrganizers } from '../../series/backfill/organizers.mjs';
import { backfillSets, run as runSets } from '../../series/backfill/sets.mjs';
import { backfillSides } from '../../series/backfill/sides.mjs';
import { run as runSlugs } from '../../series/backfill/slugs.mjs';
import { rescrapeTop8 } from '../../series/backfill/top8.mjs';
import { backfillUb, run as runUb } from '../../series/backfill/ub.mjs';
import { asScript } from '../../series/shared/script.mjs';
import { setRequestGap } from '../../src/startgg/queue.js';
import { entrant, event, fakeSeries, MELEE, NASB, night, placed, quiet, wonSet } from '../helpers/series-startgg.js';
import { mockApi } from '../helpers/startgg.js';
import { putFiles, tempFolder } from '../helpers/temp-folder.js';

const DAY = 86400;
const UB = 'series/data/ub-smash-royale';
const RIVALS = { id: 24, displayName: 'Rivals' };

function repo(t, files, registry = { s: { researchDir: 'notes' } }) {
  const root = tempFolder(t, { 'series/series.json': registry, 'series/player-aliases.json': {}, ...files });
  const text = (file) => readFileSync(path.join(root, file), 'utf8');
  return {
    root, said: quiet(t), put: (more) => putFiles(root, more), has: (file) => existsSync(path.join(root, file)),
    read: (file) => JSON.parse(text(file)), lines: (file) => text(file).trim().split('\n').map((line) => JSON.parse(line)),
  };
}

test('a script runs its main only when started directly, and a failure sets the exit code', (t) => {
  let ran = null;
  for (const argv of [['node', '/elsewhere.mjs', '--a'], ['node']]) asScript('file:///x/script.mjs', (args) => { ran = args; }, argv);
  assert.equal(ran, null);
  const folder = tempFolder(t, {
    'run.mjs': `import { asScript } from ${JSON.stringify(pathToFileURL('series/shared/script.mjs').href)};
asScript(import.meta.url, (args) => { if (args[0] === 'bad') throw new Error('it broke'); console.log('ran', args.join(',')); });`,
  });
  const start = (...args) => spawnSync(process.execPath, [path.join(folder, 'run.mjs'), ...args], { encoding: 'utf8' });
  const good = start('a', 'b'), bad = start('bad');
  assert.deepEqual([good.status, good.stdout.trim()], [0, 'ran a,b']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /it broke/);
});

test('each script reads its arguments', async (t) => {
  t.after(() => setRequestGap(0));
  const files = { 'notes/tournaments-events.json': [] };
  const { root, said } = repo(t, files);
  await runSets(['nobody'], root);
  for (const run of [runUb, runGames, runOrganizers]) await run([], root);
  assert.match(said.join('\n'), /backfill done[\s\S]*UB backfill done/);
  for (const run of [runSlugs, runLocations]) {
    await run(['--plan'], root);
    await run([], root);
    await assert.rejects(run(['--what'], root), /usage/);
  }
  await assert.rejects(runDoubles(['nope'], root), /unknown series: nope/);
  const two = repo(t, files, { s: { researchDir: 'notes' }, other: { researchDir: 'else' } });
  await runDoubles(['--plan'], two.root);
  assert.equal(two.has('notes/doubles.json'), false);
  await runDoubles(['s'], two.root);
  assert.deepEqual([two.has('notes/doubles.json'), two.has('else/doubles.json')], [true, false]);
});

test('top 8s get asked for again, a row that failed stays as it was, and the end says what came back thin', async (t) => {
  // enough of them for a line about how far along it is
  const full = Array.from({ length: 21 }, (_, i) => ({ eventId: 100 + i, standings: [] }));
  const kept = [{ eventId: 6, standings: [{ placement: 3 }] }];
  const { root, read, put } = repo(t, {
    'series/data/a/standings.json': [
      { eventId: 1, standings: [{ placement: 9 }] }, { eventId: 2, numEntrants: 4, standings: [] }, { eventId: 3, standings: [] }, ...full,
    ],
    'series/data/a/deep/offweek-standings.json': [{ eventId: 5, standings: [] }],
    'series/data/a/other.json': [{ eventId: 99 }],
    'series/data/b/standings.json': kept,
  });
  const eight = placed(1, 2, 3, 4, 5, 6, 7, 8);
  const answers = (id) => {
    if (id === 6) throw new Error('down');
    return { 2: placed(1), 3: [], 8: placed(1) }[id] ?? eight;
  };
  const asked = fakeSeries({ standings: answers });
  const said = [];
  const result = await rescrapeTop8(root, (line) => said.push(line));
  assert.equal(asked.includes('standings 99'), false);
  for (const file of ['standings.json', 'deep/offweek-standings.json']) assert.equal(read(`series/data/a/${file}`)[0].standings.length, 8);
  assert.deepEqual(read('series/data/b/standings.json'), kept);
  assert.deepEqual(result, { files: 3, touched: 2, total: 26, updated: 25, failed: [6], empty: [3], short: [2] });
  const log = said.join('\n');
  for (const line of ['25 events done', 'failed event ids: 6', 'empty standings (1): 3', 'fewer than 8 (1): 2 (1 of 4 entrants)'])
    assert.ok(log.includes(line), line);
  // nothing went wrong, so nothing extra is said
  rmSync(path.join(root, 'series/data/a'), { recursive: true });
  put({ 'series/data/b/standings.json': [{ eventId: 7, numEntrants: 8, standings: [] }] });
  said.length = 0;
  assert.deepEqual(await rescrapeTop8(root, (line) => said.push(line)), {
    files: 1, touched: 1, total: 1, updated: 1, failed: [], empty: [], short: [],
  });
  assert.doesNotMatch(said.join('\n'), /failed event ids|empty standings|fewer than 8/);
  put({ 'series/data/b/standings.json': [{ eventId: 8, standings: [] }] });
  await rescrapeTop8(root, (line) => said.push(line));
  assert.match(said.at(-1), /8 \(1 of \? entrants\)/);
});

test('side brackets and small results fill in once, and a rerun asks nothing', async (t) => {
  const { root, read, has } = repo(t, {
    'notes/tournaments-events.json': [
      night(10, 5, [event(1), event(2, 'Redemption', 3), event(3, 'Melee', 2, MELEE)]), night(11, 1),
    ],
    'notes/attendance-ultimate.json': [{ eventId: 1 }],
    // a folder with no nights is skipped, and one with nothing new writes nothing
    'notes/one-offs/tournaments-events.json': [],
    'notes/pre-rebrand/tournaments-events.json': [night(12, 0, [event(4, 'Other', 4, { id: 43868 })])],
  });
  const asked = fakeSeries({
    entrants: () => [entrant(1), { ...entrant(2), participants: [{ player: { id: 2, gamerTag: 'filler 2' } }] }],
    standings: () => placed(1),
  });
  await backfillSides(root);
  assert.deepEqual(read('notes/attendance-side.json').map((row) => [row.eventId, row.entrants.map((each) => each.name)]), [[2, ['P1']]]);
  assert.deepEqual(read('notes/standings.json').map((row) => row.eventId), [2, 3]);
  assert.equal(has('notes/pre-rebrand/attendance-side.json'), false);
  asked.length = 0;
  await backfillSides(root);
  assert.deepEqual(asked, []);
});

test('NASB results save once each, and a bracket that never ran is skipped', async (t) => {
  const bracket = (id, numEntrants) => event(id, 'NASB Singles', numEntrants, NASB);
  const { root, read, said } = repo(t, {
    [`${UB}/tournaments-events.json`]: [night(1, 1, [bracket(1, 4), bracket(2, 1)])],
    [`${UB}/pre-rebrand/tournaments-events.json`]: [night(2, 2, [bracket(3, 4)])],
    [`${UB}/one-offs/tournaments-events.json`]: [],
  });
  const asked = fakeSeries({ standings: (id) => (id === 1 ? placed(1) : []) });
  await backfillMisc(root);
  assert.deepEqual(read(`${UB}/misc-standings.json`).map((row) => [row.eventId, row.standings.length]), [[1, 1], [3, 0]]);
  assert.match(said.join('\n'), /results saved[\s\S]*no results reported/);
  asked.length = 0;
  await backfillMisc(root);
  assert.deepEqual(asked, []);
});

test('UB nights in a nights.json save the way the refresh does, skipping what\'s done and what\'s gone', async (t) => {
  const { root, read, has } = repo(t, {
    [`${UB}/pre-rebrand/nights.json`]: ['on', 'off', 'on', 'on'].map((week, i) => ({ id: i + 1, week, name: `Night ${i + 1}` })),
    [`${UB}/pre-rebrand/done.json`]: { 4: 'on' },
    [`${UB}/melee/nights.json`]: [{ id: 5, week: 'melee', name: 'no melee in it' }],
  });
  const nights = { 1: night(1, DAY, [event(11)]), 2: night(2, 2 * DAY, [event(12, 'Doubles')]), 5: night(5, 5 * DAY, [event(15)]) };
  fakeSeries({
    tournament: (id) => nights[id] ?? null, events: () => [event(21, 'Random')],
    standings: () => placed(1), entrants: () => [entrant(1), entrant(2)], sets: () => [wonSet(1)],
  });
  await backfillUb(root);
  // 3 is gone from start.gg, so it gets asked about again next run
  assert.deepEqual(read(`${UB}/pre-rebrand/done.json`), { 1: 'on', 2: 'off', 4: 'on' });
  assert.deepEqual(read(`${UB}/melee/done.json`), { 5: 'nothing to save' });
  assert.ok(has(`${UB}/pre-rebrand/standings.json`));
});

test('off weeks saved before their winners were get the main bracket\'s results, and one with no bracket waits', async (t) => {
  const { root, read } = repo(t, {
    [`${UB}/offweek-tournaments.json`]: [night(1, 1), night(2, 2), night(3, 3)],
    [`${UB}/offweek-standings.json`]: [{ tournamentId: 3, eventId: 30, startAt: 3, standings: [] }],
  });
  fakeSeries({ events: (id) => (id === 1 ? [event(11, 'Squad Strike')] : []), standings: () => placed(1) });
  await backfillUb(root);
  assert.deepEqual(read(`${UB}/offweek-standings.json`).map((row) => row.tournamentId), [1, 3]);
});

test('set results fill in for what\'s missing, with a note when the count moved, and only for the series asked', async (t) => {
  const row = (eventId, more) => ({ eventId, eventName: 'Singles', startAt: DAY, ...more });
  const { root, lines, said } = repo(
    t,
    {
      'notes/chars-by-event.jsonl': [
        row(1), row(2, { sets: [{ id: 'a', wScore: 2 }] }), row(3, { sets: [], setsCheckedAt: 1 }),
        row(4, { sets: [], setsCheckedAt: DAY * 3 }), row(5, { sets: [{ id: 'old' }], totalSets: 9 }), row(6), row(7),
        row(8),
      ],
      'elsewhere/chars-by-event.jsonl': [row(9)],
    },
    { s: { researchDir: 'notes' }, other: { researchDir: 'elsewhere' } },
  );
  const asked = fakeSeries({ sets: () => [wonSet(1)] });
  await backfillSets(root, 's');
  assert.deepEqual(asked, [1, 3, 5, 6, 7, 8].map((id) => `sets ${id}`));
  assert.equal(lines('notes/chars-by-event.jsonl')[1].sets[0].id, 'a');
  assert.match(said.join('\n'), /first scrape had 9/);
});

test('off-week singles brackets get their sets once, and a night it can\'t place is left out', async (t) => {
  const list = (tournamentId, brackets) => ({
    tournamentId, eventIds: Object.keys(brackets).map(Number), events: Object.values(brackets), meleeCheckedAt: 1,
  });
  const offChars = 'notes/offweek-chars-by-event.jsonl';
  const { root, put, lines, has } = repo(t, {
    'notes/offweek-tournaments.json': [night(1, DAY)],
    'notes/attendance-offweek.json': [
      list(1, { 10: 'Ultimate Singles', 11: 'Squad Strike', 12: 'Ultimate Singles', 13: null }), list(999, { 20: 'Ultimate Singles' }),
    ],
    [offChars]: [{ eventId: 12, startAt: DAY, sets: [{ id: 'x', wScore: 2 }] }, { eventId: 10, startAt: DAY, sets: [] }],
  });
  fakeSeries({ sets: () => [wonSet(1)] });
  await backfillSets(root);
  assert.deepEqual(lines(offChars).map((row) => [row.eventId, row.sets.length]), [[10, 1], [12, 1]]);
  assert.equal(lines(offChars)[0].game, 'Ultimate');
  // nothing to do, or no off weeks at all, writes no file
  rmSync(path.join(root, offChars));
  put({ 'notes/attendance-offweek.json': [list(1, { 11: 'Squad Strike' })] });
  await backfillSets(root);
  rmSync(path.join(root, 'notes/offweek-tournaments.json'));
  await backfillSets(root);
  assert.equal(has(offChars), false);
});

test('melee entrants fill in for main nights and off weeks, and each off week only gets asked once', async (t) => {
  const melee = (id, numEntrants = 3) => event(id, 'Melee', numEntrants, MELEE);
  const offWeek = (tournamentId, more) => ({ tournamentId, eventIds: [], events: [], ...more });
  const { root, read } = repo(t, {
    'notes/tournaments-events.json': [night(1, 1, [melee(1), melee(2, 0), event(3)]), night(2, 2)],
    'notes/attendance-melee.json': [{ eventId: 9, tournamentId: 9, entrants: [] }],
    'notes/offweek-tournaments.json': [night(5, 5), night(6, 6)],
    'notes/attendance-offweek.json': [offWeek(5), offWeek(6), offWeek(7), offWeek(5, { meleeCheckedAt: 3 })],
  });
  const asked = fakeSeries({ entrants: () => [entrant(1)], events: (id) => (id === 5 ? [melee(50), melee(9)] : []) });
  await backfillSets(root);
  assert.deepEqual(read('notes/attendance-melee.json').map((row) => row.eventId), [9, 1, 50]);
  // 7 isn't a night anyone saved
  assert.deepEqual(read('notes/attendance-offweek.json').map((row) => Boolean(row.meleeCheckedAt)), [true, true, false, true]);
  asked.length = 0;
  await backfillSets(root);
  assert.deepEqual(asked, []);
});

test('extra games save their brackets, and --icons fetches a roster once from start.gg\'s own image host', async (t) => {
  const { root, read, has, said } = repo(t, {
    'notes/tournaments-events.json': [night(1, 1, [event(2, 'Rivals', 4, RIVALS), event(3, 'Rivals 2', 4, RIVALS)])],
    'series/page/char-icons.json': {},
    'series/page/char-icons/24-ori.png': 'already here',
  }, { s: { researchDir: 'notes', extraGames: [{ id: 24, name: 'Rivals', folder: 'rivals' }] }, plain: { researchDir: 'plain' } });
  const icon = (name, url, type = 'stockIcon') => ({ name, images: [{ type, url }] });
  let characters = [
    icon('Ori', 'https://images.start.gg/ori.png'), icon('Absa', 'https://images.start.gg/absa.png', 'portrait'),
    icon('Kragg', 'https://images.start.gg/kragg.png'), icon('Evil', 'https://evil.example/x.png'), { name: 'Bare' },
  ];
  fakeSeries({
    sets: (id) => (id === 2 ? [wonSet(1)] : []), standings: () => placed(1), entrants: () => [entrant(1)], characters: () => characters,
  });
  const api = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (url, options) => {
    if (options?.body) return api(url, options);
    fetched.push(url);
    return url.includes('kragg') ? { ok: false, status: 404 } : { ok: true, arrayBuffer: async () => Buffer.from('png') };
  };
  await backfillGames(root, ['--icons']);
  assert.deepEqual(fetched, ['https://images.start.gg/absa.png', 'https://images.start.gg/kragg.png']);
  assert.deepEqual(read('series/page/char-icons.json'), { 'Rivals|Ori': '24-ori.png', 'Rivals|Absa': '24-absa.png' });
  assert.equal(readFileSync(path.join(root, 'series/page/char-icons/24-ori.png'), 'utf8'), 'already here');
  const log = said.join('\n');
  for (const line of [
    'no icon for Kragg: 404', 'no icon for Evil', 'no icon for Bare', 'no sets played: Night 1',
    'Rivals: 2 checked, 1 saved',
  ]) {
    assert.ok(log.includes(line), line);
  }
  assert.ok(has('notes/rivals/standings.json'));
  // without --icons nothing asks for a roster
  said.length = 0;
  await backfillGames(root);
  assert.doesNotMatch(said.join('\n'), /roster/);
  // a game with no characters on start.gg is an empty roster, not a failure
  characters = null;
  await backfillGames(root, ['--icons']);
  assert.match(said.join('\n'), /Rivals roster \(0\)/);
});

const organizerFiles = (known) => ({
  'notes/tournaments.json': [{ id: 1 }, { id: 2 }], 'notes/offweek-tournaments.json': [{ id: 3 }],
  'notes/melee/tournaments-events.json': [{ id: 4 }, { id: 1 }], 'notes/organizers.json': known,
});

test('the organizer backfill asks about every saved night once, and saves who nobody owns', async (t) => {
  const { root, read } = repo(t, organizerFiles({ 1: 'Known' }));
  const owners = { t2: { owner: { slug: 'user/two', player: { gamerTag: 'Two' } } }, t3: { owner: null } };
  const asked = [];
  const api = {
    aliases: (group) => group.join(','),
    query: async (text) => {
      const ids = text.match(/\{ ([\d,]+) \}/)[1].split(',');
      asked.push(ids);
      return Object.fromEntries(ids.map((id) => [`t${id}`, owners[`t${id}`] ?? null]));
    },
  };
  assert.equal(await backfillOrganizers(root, { api }), 3);
  // then one night for each TO, for the link on their name
  assert.deepEqual(asked, [['2', '3', '4'], ['1', '2']]);
  assert.deepEqual(read('notes/organizers.json'), { 1: 'Known', 2: 'Two', 3: null, 4: null });
  assert.deepEqual(read('notes/organizer-profiles.json'), { Known: null, Two: 'user/two' });
  // nothing left to ask, so nothing costs a request
  assert.equal(await backfillOrganizers(root, { api }), 0);
  assert.equal(asked.length, 2);
});

test('the organizer backfill stops on a reply missing a night, instead of saving it as nobody\'s', async (t) => {
  const known = { 1: 'Known', 2: 'Two', 3: 'Three' };
  const { root, read } = repo(t, organizerFiles(known));
  const api = { aliases: (group) => group.join(','), query: async () => ({}) };
  await assert.rejects(backfillOrganizers(root, { api }), /missing tournament response for 4/);
  assert.deepEqual(read('notes/organizers.json'), known);
});

test('a lookup given no api asks start.gg through the bot\'s own queue', async (t) => {
  t.after(() => setRequestGap(0));
  const { root, read } = repo(t, { 'notes/tournaments.json': [{ id: 1 }] });
  mockApi(() => ({ t1: { id: 1, owner: { id: 2, slug: 'user/to', player: { gamerTag: 'TO' } } } }));
  await backfillOrganizers(root);
  assert.deepEqual(read('notes/organizer-profiles.json'), { TO: 'user/to' });
});
