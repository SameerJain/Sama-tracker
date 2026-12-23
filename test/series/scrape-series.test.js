// one series scraped, built and left ready to deploy, on a temp folder with a fake start.gg
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runSeries } from '../../series/refresh.mjs';
import { readNights } from '../../series/scrape/night-files.mjs';
import { readRows } from '../../series/shared/files.mjs';
import { entrant, event, fakeSeries, MELEE, NASB, night, placed, quiet } from '../helpers/series-startgg.js';
import { putFiles, tempFolder } from '../helpers/temp-folder.js';

const DAY = 86400;
const now = Math.floor(Date.now() / 1000);
const yesterday = now - DAY;
const idsOf = (rows) => rows.map((row) => row.id);
const eventIdsOf = (rows) => rows.map((row) => row.eventId);
const entered = (count) => Array.from({ length: count }, (_, i) => entrant(i + 1));

const SETTINGS = {
  discover: { venues: ['Student Union'], nameRe: 'smash royale' }, mainEventRe: 'ultimate singles', skipGames: [],
  standingsMinEntrants: 0, charEventsRes: ['ultimate singles'], entrantsEventsRes: ['ultimate singles'], recheckDays: 45,
};
// a night at the union, as the search finds it
const union = (id, name, events, more) =>
  night(id, yesterday, events, { name, venueAddress: 'Student Union, Buffalo, NY', isOnline: false, ...more });

// a series in a folder of its own. run is one run of it, ending at the build
function openSeries(t, files, settings) {
  const dir = tempFolder(t, { 'build.mjs': '', ...files });
  const cfg = { ...SETTINGS, researchDir: dir, build: path.join(dir, 'build.mjs'), outDir: dir, ...settings };
  const said = quiet(t);
  return {
    dir, said,
    read: (file) => readRows(path.join(dir, file)),
    run: (more) => runSeries('s', cfg, { dryRun: false, noDeploy: true, lastRunMs: Date.now() - DAY * 1000, ...more }),
  };
}
// a start.gg with these nights, where every bracket has one player in it
const withNights = (nights, more) => fakeSeries({
  found: () => nights.map(({ events, ...each }) => each), tournament: (id) => nights.find((each) => each.id === id) ?? null,
  events: (id) => nights.find((each) => each.id === id).events,
  standings: () => placed(1), entrants: () => [entrant(1)], sets: () => [], ...more,
});

test('a night saved before it ran gets start.gg\'s counts, events and attendance from after it, melee included', async (t) => {
  const singles = event(20, 'Ultimate Singles', 18);
  const early = union(1, 'Smash Royale #49', [singles], { numAttendees: 21 });
  const { events, ...listed } = early;
  const { run, read } = openSeries(t, {
    'tournaments-events.json': [early], 'tournaments.json': [{ ...listed, owner: { id: 7 } }],
    'attendance-ultimate.json': [{ eventId: 20, tournamentId: 1, entrants: entered(18) }],
    'standings.json': [{ tournamentId: 1, eventId: 20, numEntrants: 18, numAttendees: 21, standings: [] }],
  }, { charEventsRes: ['ultimate singles', 'melee singles'] });
  const late = { ...early, numAttendees: 48, events: [{ ...singles, numEntrants: 40 }, event(21, 'Melee Singles', 9, MELEE)] };
  const asked = withNights([late], { found: () => [], entrants: () => entered(40) });
  assert.deepEqual(await run(), { newTournaments: 0, refreshed: 1 });
  assert.deepEqual(asked.filter((each) => /tournament|entrants/.test(each)), ['tournament 1', 'entrants 20', 'entrants 21']);

  // the counts and the event added after the scan, with what only the first scrape had kept
  const [saved] = read('tournaments-events.json');
  assert.deepEqual(
    [saved.numAttendees, saved.events.map((each) => [each.name, each.numEntrants])],
    [
      48,
      [['Ultimate Singles', 40], ['Melee Singles', 9]],
    ],
  );
  assert.deepEqual(read('tournaments.json'), [{ ...listed, numAttendees: 48, owner: { id: 7 } }]);
  // everyone who entered, not the 18 registered when it was saved
  assert.equal(read('attendance-ultimate.json')[0].entrants.length, 40);
  const [standings] = read('standings.json');
  assert.deepEqual([standings.numEntrants, standings.numAttendees, standings.standings[0].name], [40, 48, 'P1']);
  assert.deepEqual(
    read('chars-by-event.jsonl').map((row) => [row.eventName, row.numEntrants]),
    [['Ultimate Singles', 40], ['Melee Singles', 9]],
  );
  // melee players count toward attendance, from a file of their own so the ultimate bracket's list stays as it is
  assert.deepEqual(read('attendance-melee.json').map((row) => [row.eventId, row.tournamentId, row.entrants.length]), [[21, 1, 40]]);
});

test('a night start.gg no longer has keeps what was saved, and so do its brackets when the answer has none', async (t) => {
  const gone = union(1, 'Smash Royale #49', [event(20)]);
  const { run, read } = openSeries(t, { 'tournaments-events.json': [gone], 'tournaments.json': [gone] });
  fakeSeries({ found: () => [], tournament: () => null });
  assert.deepEqual(await run(), { newTournaments: 0, refreshed: 0 });
  assert.deepEqual([read('tournaments-events.json'), read('tournaments.json')], [[gone], [gone]]);
  withNights([{ ...gone, events: [] }], { found: () => [] });
  await run();
  assert.deepEqual(read('tournaments-events.json')[0].events, [event(20)]);
});

test('new nights go in their own places, and the kept-apart ones stay current', async (t) => {
  const { dir, run } = openSeries(t, {}, { offWeekNameRe: 'ub smash', meleeNameRe: 'melee', oneOffNameRe: 'sga|student tournament' });
  const nights = [
    union(1, 'Midweek Melee at UB #9', [event(11, 'Melee Singles', 8, MELEE)]),
    union(2, 'SGA Student Tournament', [event(12)]),
    union(3, 'UB Smash Club - Squads', [event(13, 'Squad Strike')]),
    union(4, 'Melee @ UB Smash Club #2', [event(14, 'Melee Singles', 8, MELEE)]),
    union(5, 'Another Tournament', [event(15)]),
  ];
  withNights(nights);
  assert.equal((await run()).newTournaments, 4);
  assert.deepEqual(idsOf(readNights(path.join(dir, 'melee')).nights), [1, 4]);
  assert.deepEqual(idsOf(readNights(path.join(dir, 'one-offs')).nights), [2]);
  const main = readNights(dir);
  assert.deepEqual([idsOf(main.nights), idsOf(main.offNights), eventIdsOf(main.offStandings)], [[], [3], [13]]);

  // found again it isn't added twice, and a recent one gets start.gg's latest numbers
  withNights(nights.map((each) => ({ ...each, numAttendees: 25 })));
  await run();
  const melee = readNights(path.join(dir, 'melee'));
  assert.deepEqual(melee.nights.map((each) => [each.id, each.numAttendees]), [[1, 25], [4, 25]]);
  assert.deepEqual(melee.standings.map((row) => row.tournamentId), [1, 4]);
  assert.deepEqual(idsOf(readNights(path.join(dir, 'one-offs')).nights), [2]);
});

test('a series taking everything at its venues sorts each night by what it is, and leaves out what isn\'t smash', async (t) => {
  const { dir, run, read } = openSeries(
    t,
    { 'tournaments.json': [{ id: 900, name: 'Smash Royale #1', startAt: now - 30 * DAY, owner: { id: 77 } }] },
    {
      discover: {
        ...SETTINGS.discover, nameRe: 'smash royale #\\d+', scope: 'university-at-buffalo',
        knownOnlineNameRe: '^ub smash', names: ['UB'],
      },
      offWeekNameRe: 'ub smash', meleeNameRe: 'melee', oneOffNameRe: 'sga',
    },
  );
  const club = { owner: { id: 77 } };
  const nights = [
    union(1, 'Smash Royale #51', [event(11)], club),
    union(2, 'Bull Run Melee Night', [event(12, 'Melee', 8, MELEE)]),
    union(3, 'Engineering Society Smash Night', [event(13, 'Smash Tournament')]),
    union(4, 'Wild New Format', [event(14, 'Items')], club),
    union(5, 'Dance Marathon Brawlhalla', [event(15, 'Brawlhalla 1v1', 8, { id: 50, displayName: 'Brawlhalla' })]),
    union(6, 'Smash at Another College', [event(16)], { venueAddress: 'Student Union, Albany, NY' }),
    union(7, 'UB Smash Online Special', [event(17)], { venueAddress: '', isOnline: true }),
    union(8, 'Far Away Weekly', [event(18)], { venueAddress: '1 Main St, Albany, NY' }),
    union(9, 'UB Nickelodeon Night', [event(19, 'NASB', 8, NASB)]),
  ];
  // the online night only comes up by name
  withNights(nights, { found: (_, { filter }) => nights.filter((each) => each.isOnline === Boolean(filter.name)) });
  const stats = await run();
  const main = readNights(dir), oneOffs = readNights(path.join(dir, 'one-offs'));
  // the royale, then a recognized club name. an organizer alone proves no category
  assert.deepEqual([idsOf(main.nights), idsOf(main.offNights)], [[1], [7]]);
  // a melee night and another group's event, whatever it called itself or its bracket
  assert.deepEqual(idsOf(readNights(path.join(dir, 'melee')).nights), [2]);
  assert.deepEqual([idsOf(oneOffs.nights), eventIdsOf(oneOffs.standings)], [[3, 4], [13, 14]]);
  // brawlhalla, another college's student union and a tournament elsewhere never got in
  assert.deepEqual(idsOf(read('misc-tournaments.json')), [9]);
  assert.equal(stats.newTournaments, 6);
});

test('a night saved for its NASB bracket alone joins the series once it has a Smash one, however old it is', async (t) => {
  const before = night(10, now - 30 * DAY, [event(20, 'NASB', 8, NASB)], { name: 'Smash Royale #10' });
  const { run, read } = openSeries(
    t,
    { 'misc-tournaments.json': [before] },
    { oneOffNameRe: 'sga', meleeNameRe: 'melee', offWeekNameRe: 'ub smash' },
  );
  withNights([{ ...before, events: [...before.events, event(21)] }], { found: () => [] });
  for (const _ of [1, 2]) {
    await run();
    assert.deepEqual(
      [idsOf(read('tournaments-events.json')), idsOf(read('tournaments.json')), idsOf(read('misc-tournaments.json'))],
      [[10], [10], [10]],
    );
  }
  assert.equal(read('attendance-ultimate.json')[0].entrants[0].players[0].tag, 'P1');
});

test('a night\'s doubles get their teams and sets, and a TO\'s fix replaces what was saved', async (t) => {
  const teams = event(25, 'Ultimate Doubles');
  const saved = union(1, 'Smash Royale #49', [event(20), teams]);
  const { run, read } = openSeries(t, { 'tournaments-events.json': [saved] });
  const pages = [];
  for (const pair of [[1, 2], [3, 4]]) {
    withNights([saved], {
      found: () => [], standings: (id) => (id === 25 ? [{ placement: 1, entrant: entrant(...pair) }] : placed(1)),
      entrants: (id) => (id === 25 ? [entrant(...pair)] : [entrant(1)]),
      sets: (id, { perPage }) => {
        if (id === 25) pages.push(perPage);
        return [];
      },
    });
    await run();
    const { events: [row] } = read('doubles.json');
    assert.deepEqual([row.standings[0].players.map((each) => each.id), row.entrants[0].players.map((each) => each.id)], [pair, pair]);
  }
  assert.deepEqual(pages, [30, 30]);
});

test('every extra fails on its own, with the page still built', async (t) => {
  const off = union(3, 'UB Smash Club', [event(31, 'Redemption', 4), event(32, 'Redemption 2', 4), event(33, 'NASB', 4, NASB)]);
  const old = union(6, 'Old misc', [event(71, 'NASB', 4, NASB)]);
  const { dir, run, read, said } = openSeries(
    t,
    {
      'offweek-tournaments.json': [union(5, 'Off again', [])], 'misc-tournaments.json': [old],
      'misc-standings.json': [{ eventId: 71, standings: [] }],
      'tournaments-events.json': [union(4, 'Smash Royale #4', [event(41)])],
    },
    {
      offWeekNameRe: 'ub smash', oneOffNameRe: 'never matches',
      extraGames: [{ id: 24, name: 'Rivals', folder: 'rivals' }, { id: 25, name: 'Bad', folder: 'bad/\0' }],
    },
  );
  const nights = [off, old, union(5, 'Off again', []), union(4, 'Smash Royale #4', [event(41)])];
  withNights(nights, { found: () => [off], standings: (id) => (id === 32 ? [] : placed(1)) });
  const built = [];
  assert.equal((await run({ onBuilt: (stats) => built.push(stats) })).newTournaments, 1);
  assert.equal(built.length, 1);
  // a redemption bracket with results saves them, and one without doesn't
  assert.deepEqual(eventIdsOf(read('standings.json')).sort(), [31, 41]);
  // the misc result from before it had any got replaced, and one that's new got added
  assert.deepEqual(read('misc-standings.json').map((row) => [row.eventId, row.standings.length]), [[71, 1], [33, 1]]);
  assert.ok(existsSync(path.join(dir, 'rivals/done.json')));
  assert.match(said.join('\n'), /\[s\] Bad failed, trying again next run/);
});

test('the lookups and the next event land before the build, and a failed deploy keeps the scrape', async (t) => {
  const { dir, run, read } = openSeries(t, {
    'organizer-profiles.json': { TO: 'user/to', Nobody: null },
    'build.mjs': 'import { readdirSync, writeFileSync } from "node:fs";\n'
      + 'const folder = new URL(".", import.meta.url);\nwriteFileSync(new URL("saw.json", folder), JSON.stringify(readdirSync(folder)));',
  });
  const next = union(7, 'Smash Royale 7', [event(70)], { startAt: now + 3 * DAY, owner: { slug: 'user/to' } });
  // the scan for new nights only reaches a day ahead, so this isn't one to scrape yet
  withNights([next], { found: (_, { filter }) => [next].filter((each) => each.startAt <= filter.beforeDate) });
  const built = [];
  await assert.rejects(run({
    noDeploy: false, beforeBuild: async () => putFiles(dir, { 'lookups-ran': '' }), onBuilt: (stats) => built.push(stats),
  }), /not deploying/);
  const saw = read('saw.json');
  assert.ok(saw.includes('next-event.json') && saw.includes('lookups-ran'), saw.join(' '));
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'next-event.json'), 'utf8')).id, 7);
  // the scrape counts as done, so the next tick only has the deploy to redo
  assert.equal(built.length, 1);
});

test('a saved file that can\'t be read stops the run before it saves over anything, and a failed build says so', async (t) => {
  const { dir, run } = openSeries(t, { 'tournaments-events.json': '[{"id":1,' });
  await assert.rejects(run(), /not valid JSON/);
  assert.equal(readFileSync(path.join(dir, 'tournaments-events.json'), 'utf8'), '[{"id":1,');
  fakeSeries({ found: () => [] });
  await assert.rejects(openSeries(t, { 'build.mjs': 'process.exit(1);' }).run(), /build failed for s/);
});

test('a dry run asks nothing and writes nothing', async (t) => {
  const { run, said } = openSeries(t);
  const asked = fakeSeries({});
  assert.deepEqual(await run({ dryRun: true }), { newTournaments: 0, refreshed: 0 });
  assert.deepEqual(asked, []);
  assert.match(said.join('\n'), /candidates: 0 \(dry run, skipped scan\)[\s\S]*dry run: no writes[\s\S]*deploy: skipped \(dry run\)/);
});
