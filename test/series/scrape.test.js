// what the scrape asks start.gg for, which nights are a series', and what gets saved of each
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { scrapeExtraGame } from '../../series/scrape/extra-games.mjs';
import { belongsToSeries, findNextEvent } from '../../series/scrape/discover.mjs';
import { mergeJsonl, mergeRows, noNights } from '../../series/scrape/night-files.mjs';
import { scrapeMeleeNight, scrapeOffWeek, scrapeOnWeek } from '../../series/scrape/nights.mjs';
import { getCharGames, getEvents, searchTournaments, setResults } from '../../series/scrape/scrape.mjs';
import { readRegistry, readRows } from '../../series/shared/files.mjs';
import { entrant, event, fakeSeries, MELEE, night, placed, ULT, wonSet } from '../helpers/series-startgg.js';
import { tempFolder } from '../helpers/temp-folder.js';

const eventIdsOf = (rows) => rows.map((row) => row.eventId);

test('the scrape pages through an event, and a page start.gg calls too complex comes back as smaller pages', async () => {
  const played = {
    games: [
      {
        winnerId: 1,
        selections: [{ entrant: { id: 1 }, character: { name: 'Fox' } }, { entrant: { id: 2 }, character: { name: 'Falco' } }],
      },
    ],
  };
  const asked = [];
  // 25 sets in all, 10 a page. page 2 at 10 is too much, so it goes as two pages of 5
  globalThis.fetch = async (_url, options) => {
    const { variables: { page, perPage } } = JSON.parse(options.body);
    asked.push(`${page}x${perPage}`);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (perPage === 10 && page === 2)
      return reply({
        errors: [{ message: 'Your query complexity is too high. A maximum of 1000 objects may be returned by each request.' }],
      });
    const ids = Array.from({ length: perPage }, (_, i) => (page - 1) * perPage + i + 1).filter((id) => id <= 25);
    const nodes = ids.map((id) => ({ ...wonSet(id), ...played }));
    return reply({ data: { event: { sets: { pageInfo: { totalPages: Math.ceil(25 / perPage) }, nodes } } } });
  };
  const result = await getCharGames(77, 10);
  assert.equal(result.totalSets, 25);
  assert.deepEqual(result.sets.map((set) => Number(set.id)), Array.from({ length: 25 }, (_, i) => i + 1));
  assert.deepEqual(asked.toSorted(), ['1x10', '2x10', '3x10', '3x5', '4x5']);
  assert.equal(result.games.length, 25);
  assert.deepEqual(result.sets[0], {
    id: '1', wPlayers: [{ id: 1, tag: 'P1' }], lPlayers: [{ id: 2, tag: 'P2' }], wScore: 2, lScore: 0, dq: false,
  });
});

test('a search start.gg answers with no list fails, so the refresh tries again instead of finding nothing', async () => {
  const answering = (tournaments) => { globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: { tournaments } }) }); };
  answering(null);
  await assert.rejects(searchTournaments({ after: 1, before: 2 }), /no tournament list/);
  answering({ pageInfo: { totalPages: 0 }, nodes: [] });
  assert.deepEqual(await searchTournaments({ after: 1, before: 2 }), []);
});

test('a set saves as its winner, loser and score, with a DQ marked and one missing a side left out', () => {
  const side = (id, value) => ({ entrant: entrant(id), standing: { stats: { score: { value } } } });
  const set = (id, winnerId, ...slots) => ({ id, winnerId, slots });
  assert.deepEqual(setResults([
    set(1, 7, side(6, 1), side(7, 3)), set(2, 7, side(7, 0), side(6, -1)), set(3, 7, side(7, null), side(6, null)),
    set(4, 7, side(7, 2), null), set(5, 7, side(7, 2)),
  ]).map((row) => [row.id, row.wPlayers[0].tag, row.lPlayers[0].tag, row.wScore, row.lScore, row.dq]), [
    ['1', 'P7', 'P6', 3, 1, false], ['2', 'P7', 'P6', 0, -1, true], ['3', 'P7', 'P6', null, null, false],
  ]);
});

test('the scrape says the token is missing instead of sending a request start.gg would turn down', async (t) => {
  delete process.env.STARTGG_TOKEN;
  t.after(() => { process.env.STARTGG_TOKEN = 'test-token'; });
  const asked = fakeSeries({});
  await assert.rejects(getEvents(1), /missing STARTGG_TOKEN/);
  await assert.rejects(getCharGames(1), /missing STARTGG_TOKEN/);
  assert.deepEqual(asked, []);
});

test('University at Buffalo discovery rejects other UBs, ambiguous acronyms and conflicting locations', () => {
  const cfg = readRegistry()['ub-smash-royale'];
  const ours = [
    { venueAddress: 'Student Union, Buffalo, NY' }, { venueAddress: '45 Lee Rd', city: 'Amherst', addrState: 'NY' },
    { name: 'University at Buffalo student tournament' }, { name: 'UB Smash Online Special', isOnline: true },
  ];
  const others = [
    { name: 'UB tournament', isOnline: true },
    { city: 'Baltimore', addrState: 'MD', isOnline: true },
    { venueAddress: 'Student Union, Albany, NY' },
    { name: 'University at Buffalo', city: 'Barcelona', isOnline: true },
    { venueAddress: 'Student Union, Buffalo, MN', addrState: 'MN' },
    { venueAddress: 'Student Union, Buffalo' },
    { name: 'Student tournament', owner: { id: 77 } },
  ];
  const belongs = (tournament) => belongsToSeries({ name: 'UB Smash', venueAddress: '', ...tournament }, cfg);
  assert.deepEqual(ours.filter((each) => !belongs(each)), []);
  assert.deepEqual(others.filter(belongs), []);
});

test('the next event is the soonest of the series from a known TO with a Smash bracket up', async () => {
  const cfg = { discover: { venues: ['Clemens'], nameRe: 'smash royale' } };
  const upcoming = (id, startAt, more) => ({
    id, name: `Smash Royale ${id}`, slug: `tournament/${id}`, startAt, venueAddress: '45 Lee Rd, Clemens Hall',
    owner: { id: 1, slug: 'user/to' },
    ...more,
  });
  const found = [
    upcoming(4, 4000), upcoming(3, 3000),
    // already started, somewhere else, a venue's other game, and a stranger's name that fits the series
    upcoming(1, 500), upcoming(5, 1500, { venueAddress: 'Elsewhere' }), upcoming(2, 2000),
    upcoming(6, 1200, { name: 'Smash Royale FREE PRIZES at scam.example', owner: { slug: 'user/stranger' } }),
  ];
  const known = new Set(['user/to']);
  fakeSeries({ found: () => found, events: (id) => [event(9, 'Main', 0, id === 2 ? { id: 43868 } : ULT)] });
  assert.deepEqual(await findNextEvent(cfg, 1000, known), {
    id: 3, name: 'Smash Royale 3', slug: 'tournament/3', startAt: 3000, isOnline: false, venueName: null,
    venueAddress: '45 Lee Rd, Clemens Hall', city: null, addrState: null,
  });
  // nobody known means nothing shows, however good it looks
  assert.equal(await findNextEvent(cfg, 1000), null);
});

test('an on week saves its main bracket, redemption and melee, and who came to the rest', async () => {
  fakeSeries({ standings: () => placed(1), entrants: () => [entrant(1)], sets: () => [] });
  const out = noNights();
  assert.equal(await scrapeOnWeek(night(100, 1000, [
    event(1, 'Ultimate Singles', 40), event(2, 'Redemption Bracket', 18), event(3, 'The Bull Pen'), event(4, 'Melee Singles', 9, MELEE),
    event(5, 'Nickelodeon All-stars', 8, { id: 999 }),
  ]), out), true);
  assert.deepEqual(out.nights.map((each) => each.id), [100]);
  assert.deepEqual([out.standings, out.attendance, out.chars, out.melee].map(eventIdsOf), [[1, 2, 4], [1], [1], [4]]);
  // the night's other ultimate brackets count toward who came, and nothing else
  assert.deepEqual(
    out.side.map((row) => [row.eventId, row.tournamentId, row.eventName]),
    [[2, 100, 'Redemption Bracket'], [3, 100, 'The Bull Pen']],
  );
  // a tiny online night still crowned someone, and a redemption bracket that size has a winner too
  const tiny = noNights();
  await scrapeOnWeek(night(101, 1000, [event(13, 'Ultimate Singles', 4), event(14, 'Redemption', 3), event(17, 'Redemption', 1)]), tiny);
  assert.deepEqual(eventIdsOf(tiny.standings), [13, 14]);
  assert.equal(await scrapeOnWeek(night(102, 1000, [event(12, 'Ultimate Doubles', 8)]), tiny), false);
});

test('an off week saves who came and its winner, and only a real singles bracket joins the rivalries', async () => {
  fakeSeries({ standings: (id) => (id === 12 ? [] : placed(1)), entrants: () => [entrant(1)], sets: () => [] });
  const out = noNights();
  for (const [id, events] of Object.entries({
    200: [event(6, 'Ultimate Singles - Gentleman to Anything', 23), event(7, 'Redemption Bracket', 0)],
    201: [event(8, 'Ultimate Doubles', 13), event(9, 'Melee Singles', 5, MELEE)],
    // a redemption bracket's results are only worth saving when it has some
    202: [event(10, 'Ultimate Singles', 20), event(11, 'Redemption', 4), event(12, 'Redemption 2', 4)],
  })) assert.equal(await scrapeOffWeek(night(Number(id), 1000, events), out), true);
  assert.deepEqual(out.offNights.map((each) => [each.id, each.events]), [[200, undefined], [201, undefined], [202, undefined]]);
  assert.deepEqual(out.offAttendance.map((row) => row.eventIds), [[6], [8], [10, 11, 12]]);
  // each one's winner goes by its main bracket, whatever the format
  assert.deepEqual([out.offChars, out.offStandings, out.melee, out.standings, out.nights].map(eventIdsOf), [
    [10], [6, 8, 10], [9], [11], [],
  ]);
});

test('a night of melee is its own kind, and saves its brackets however small', async () => {
  fakeSeries({ standings: () => placed(1), entrants: () => [entrant(1)], sets: () => [] });
  const out = noNights();
  // nothing of ultimate to count, the way melee-only club nights stay out of the off weeks
  assert.equal(await scrapeOffWeek(night(300, 1000, [event(11, 'Melee', 8, MELEE)]), out), false);
  assert.equal(await scrapeMeleeNight(night(303, 1000, [event(17)]), out), false);
  assert.deepEqual(out, noNights());
  const events = [event(15, 'Melee Singles', 4, MELEE), event(16, 'Melee Doubles', 0, MELEE)];
  assert.equal(await scrapeMeleeNight(night(302, 1000, events), out), true);
  assert.deepEqual([out.nights.length, ...[out.standings, out.melee, out.chars].map(eventIdsOf)], [1, [15], [15], [15]]);
});

test('an entry a TO added so a bracket would run isn\'t anybody', async () => {
  const named = (name) => ({ name, participants: [{ player: { id: 5, gamerTag: name } }] });
  fakeSeries({ standings: () => placed(1), entrants: () => ['Real', 'filler', 'Filler 2'].map(named), sets: () => [] });
  const out = noNights();
  await scrapeOnWeek(night(1, 1000, [event(1), event(2, 'Amateur Bracket')]), out);
  assert.deepEqual(out.side[0].entrants.map((each) => each.name), ['Real']);
});

test('an empty answer never replaces results that were saved', (t) => {
  const row = (eventId, results) => ({ eventId, ...results });
  assert.deepEqual(mergeRows(
    [row(1, { standings: [1] }), row(2, { standings: [] }), row(3, { entrants: ['a'] })],
    [row(1, { standings: [] }), row(2, { standings: [2] }), row(3, { entrants: ['b'] }), row(4, { standings: [] })], 'eventId',
  ), [row(1, { standings: [1] }), row(2, { standings: [2] }), row(3, { entrants: ['b'] }), row(4, { standings: [] })]);
  const file = path.join(tempFolder(t, { 'sets.jsonl': [row(1, { startAt: 1, sets: ['a'] })] }), 'sets.jsonl');
  mergeJsonl(file, [row(2, { startAt: 2, sets: ['b'] }), row(1, { startAt: 1, sets: [] })]);
  assert.deepEqual(readRows(file).map((each) => each.sets), [['a'], ['b']]);
});

test('an extra game\'s bracket counts once a real set was played, and one that\'s settled is never asked about again', async (t) => {
  const SF6 = { id: 43868, displayName: 'Street Fighter 6' };
  const sf6 = (id, numEntrants) => event(id, 'Street Fighter 6', numEntrants, SF6);
  const now = 2_000_000_000, old = now - 400 * 86400;
  const dir = tempFolder(t, {
    'tournaments-events.json': [
      night(1, old, [sf6(10, 4), event(90, 'Ultimate Singles', 30)]),
      night(2, old + 1, [sf6(20, 1), sf6(21, 0)]),
      night(3, old + 2, [sf6(30, 3)]),
      night(4, old + 3, [sf6(40, 4)]),
      night(5, now + 86400, [sf6(50, 6)]),
    ],
  });
  const asked = fakeSeries({
    // start.gg ties everyone in a bracket nobody finished
    standings: (id) => placed(1, 2, 3).map((row) => (id === 40 ? { ...row, placement: 4 } : row)),
    entrants: () => [entrant(1)], sets: (id) => (id === 30 ? [] : [wonSet(id)]),
  });
  const scrape = (options) => scrapeExtraGame(dir, { id: SF6.id, folder: 'sf6' }, { now, ...options });
  const read = (file) => readRows(path.join(dir, 'sf6', file));
  assert.deepEqual(await scrape(), { checked: 3, brackets: 2 });
  // a lone entrant, an empty bracket, a night still to come and the ultimate bracket never get asked about
  assert.deepEqual(asked.filter((each) => each.startsWith('sets')), ['sets 10', 'sets 30', 'sets 40']);
  assert.deepEqual(
    read('standings.json').map((row) => [row.eventId, row.game, row.standings.length]),
    [[10, 'Street Fighter 6', 3], [40, 'Street Fighter 6', 0]],
  );
  assert.deepEqual([read('attendance-melee.json'), read('chars-by-event.jsonl')].map(eventIdsOf), [[10, 40], [10, 40]]);
  assert.deepEqual(read('done.json'), { 10: 'played', 30: 'no sets played', 40: 'played' });
  // each night's crowd is its own bracket, and it keeps only that game's events
  assert.deepEqual(
    read('tournaments-events.json').map((row) => [row.id, row.numAttendees, row.events.map((each) => each.id)]),
    [[1, 4, [10]], [4, 4, [40]]],
  );
  asked.length = 0;
  assert.deepEqual(await scrape(), { checked: 0, brackets: 2 });
  assert.deepEqual(asked, []);
  // a night recent enough to still be changing gets asked about again, and an empty answer then doesn't unplay it
  fakeSeries({ sets: () => [] });
  assert.deepEqual(await scrape({ now: old + 5, recheckDays: 30 }), { checked: 3, brackets: 2 });
});
