import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// the refresh goes through the bot's start.gg queue, so a fake fetch answers it the way it answers the bot
const { belongsToSeries, dueNow, runSeries } = await import('../series/refresh.mjs');
const { setRequestGap } = await import('../src/startgg/queue.js');
setRequestGap(0);
const directory = mkdtempSync(join(tmpdir(), 'sama-refresh-'));
const originalFetch = globalThis.fetch;
const originalToken = process.env.STARTGG_TOKEN;
after(() => {
  globalThis.fetch = originalFetch;
  if (originalToken === undefined) delete process.env.STARTGG_TOKEN;
  else process.env.STARTGG_TOKEN = originalToken;
  rmSync(directory, { recursive: true, force: true });
});

const write = (name, value) => writeFileSync(join(directory, name), typeof value === 'string' ? value : JSON.stringify(value));
const read = (name) => JSON.parse(readFileSync(join(directory, name), 'utf8'));
const lines = (name) => readFileSync(join(directory, name), 'utf8').trim().split('\n').map((line) => JSON.parse(line));

const day = 86400;
const now = Math.floor(Date.now() / 1000);
const ultimate = { id: 1386, displayName: 'Ultimate' };
const tag = (n) => ({ name: `P${n}`, participants: [{ player: { id: n, gamerTag: `P${n}` } }] });
// a night the scan saved the day before it ran, with the 18 entrants registered by then
const early = {
  id: 966964, name: 'SMASH ROYALE #49', slug: 'tournament/smash-royale-49', city: 'Buffalo', addrState: 'NY', venueName: null,
  venueAddress: 'Clemens Hall, Buffalo, NY', numAttendees: 21, startAt: now - day, endAt: now, isOnline: false,
};
const singles = { id: 1738930, name: 'Ultimate Singles', slug: 'tournament/smash-royale-49/event/ultimate-singles', numEntrants: 18, videogame: ultimate };

test('a series comes due every 2 calendar days, whatever time the ticks land', () => {
  const cfg = { schedule: { everyDays: 2, tz: 'America/New_York' } };
  const at = (text) => Date.parse(text);
  const last = at('2026-11-03T05:10:00-05:00');
  assert.equal(dueNow(cfg, null).due, true);
  assert.equal(dueNow(cfg, last, at('2026-11-03T23:05:00-05:00')).due, false);
  assert.equal(dueNow(cfg, last, at('2026-11-04T23:05:00-05:00')).due, false);
  // earlier in the day than the last run, so short of 48 hours, and still due
  assert.equal(dueNow(cfg, last, at('2026-11-05T05:05:00-05:00')).due, true);
  // late at night last time, so its date, not its hour, is what counts
  const late = at('2026-11-03T23:50:00-05:00');
  assert.equal(dueNow(cfg, late, at('2026-11-04T23:59:00-05:00')).due, false);
  assert.equal(dueNow(cfg, late, at('2026-11-05T00:05:00-05:00')).due, true);
  // days away, like a laptop left shut, runs on the first tick back
  assert.equal(dueNow(cfg, last, at('2026-11-20T14:00:00-05:00')).due, true);
  // the night the clocks change is still one calendar day
  const beforeChange = at('2026-10-31T05:05:00-04:00');
  assert.equal(dueNow(cfg, beforeChange, at('2026-11-01T23:05:00-05:00')).due, false);
  assert.equal(dueNow(cfg, beforeChange, at('2026-11-02T05:05:00-05:00')).due, true);
});

test('the recheck gives a night saved before it ran start.gg\'s counts, events and attendance from after it, melee included', async (t) => {
  t.mock.method(console, 'log', () => {});
  process.env.STARTGG_TOKEN = 'test-token';
  write('tournaments-events.json', [{ ...early, events: [singles] }]);
  write('tournaments.json', [{ ...early, owner: { id: 7 } }]);
  write('attendance-ultimate.json', [{ eventId: singles.id, tournamentId: early.id, entrants: Array.from({ length: 18 }, (_, i) => tag(i + 1)) }]);
  write('standings.json', [{ tournamentId: early.id, eventId: singles.id, numEntrants: 18, numAttendees: 21, standings: [] }]);
  write('noop-build.mjs', '');

  const melee = { id: 1738932, name: 'Melee Singles', slug: 'tournament/smash-royale-49/event/melee-singles', numEntrants: 9, videogame: { id: 1, displayName: 'Melee' } };
  const asked = [];
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('tournaments(query')) return reply({ tournaments: { pageInfo: { total: 0, totalPages: 1 }, nodes: [] } });
    if (query.includes('numAttendees')) {
      asked.push('tournament');
      return reply({ tournament: { ...early, numAttendees: 48, events: [{ ...singles, numEntrants: 40 }, melee] } });
    }
    if (query.includes('standings(')) return reply({ event: { standings: { nodes: [{ placement: 1, entrant: tag(1) }] } } });
    if (query.includes('entrants(')) {
      asked.push(`entrants ${variables.id}`);
      return reply({ event: { entrants: { pageInfo: { totalPages: 1 }, nodes: Array.from({ length: 40 }, (_, i) => ({ id: i, ...tag(i + 1) })) } } });
    }
    if (query.includes('sets(')) return reply({ event: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } });
    throw new Error(`no fake for ${query.slice(0, 60)}`);
  };

  const cfg = {
    researchDir: directory, build: join(directory, 'noop-build.mjs'), outDir: directory,
    discover: { states: ['NY'], venues: ['Clemens'], nameRe: 'smash royale' },
    mainEventRe: 'ultimate singles', skipGames: [], standingsMinEntrants: 0,
    charEventsRes: ['ultimate singles', 'melee singles'], entrantsEventsRes: ['ultimate singles'], recheckDays: 45,
  };
  const stats = await runSeries('test-series', cfg, { dryRun: false, noDeploy: true, lastRunMs: Date.now() - day * 1000 });
  assert.deepEqual(stats, { newTournaments: 0, refreshed: 1 });
  assert.deepEqual(asked, ['tournament', `entrants ${singles.id}`, `entrants ${melee.id}`]);

  // the counts and the event added after the scan, with what only the first scrape had kept
  const [saved] = read('tournaments-events.json');
  assert.equal(saved.numAttendees, 48);
  assert.deepEqual(saved.events.map((e) => [e.name, e.numEntrants]), [['Ultimate Singles', 40], ['Melee Singles', 9]]);
  assert.deepEqual(read('tournaments.json'), [{ ...early, numAttendees: 48, owner: { id: 7 } }]);
  // everyone who entered, not the 18 registered when it was saved
  assert.equal(read('attendance-ultimate.json').find((row) => row.eventId === singles.id).entrants.length, 40);
  const standings = read('standings.json').find((row) => row.eventId === singles.id);
  assert.deepEqual([standings.numEntrants, standings.numAttendees, standings.standings[0].name], [40, 48, 'P1']);
  assert.deepEqual(lines('chars-by-event.jsonl').map((row) => [row.eventName, row.numEntrants]), [['Ultimate Singles', 40], ['Melee Singles', 9]]);
  // melee players count toward attendance, from a file of their own so the ultimate bracket's list stays as it is
  assert.deepEqual(read('attendance-melee.json').map((row) => [row.eventId, row.tournamentId, row.entrants.length]), [[melee.id, early.id, 40]]);
});

test('a night start.gg no longer has keeps what was saved', async (t) => {
  t.mock.method(console, 'log', () => {});
  process.env.STARTGG_TOKEN = 'test-token';
  write('tournaments-events.json', [{ ...early, events: [singles] }]);
  write('tournaments.json', [early]);
  write('attendance-ultimate.json', []);
  write('standings.json', []);
  globalThis.fetch = async (_url, options) => {
    const { query } = JSON.parse(options.body);
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('tournaments(query')) return reply({ tournaments: { pageInfo: { total: 0, totalPages: 1 }, nodes: [] } });
    if (query.includes('numAttendees')) return reply({ tournament: null });
    throw new Error(`nothing else should be asked: ${query.slice(0, 60)}`);
  };
  const cfg = {
    researchDir: directory, build: join(directory, 'noop-build.mjs'), outDir: directory,
    discover: { states: ['NY'], venues: ['Clemens'], nameRe: 'smash royale' },
    mainEventRe: 'ultimate singles', skipGames: [], standingsMinEntrants: 0, charEventsRes: [], entrantsEventsRes: ['ultimate singles'], recheckDays: 45,
  };
  assert.deepEqual(await runSeries('test-series', cfg, { dryRun: false, noDeploy: true, lastRunMs: Date.now() }), { newTournaments: 0, refreshed: 0 });
  assert.deepEqual(read('tournaments-events.json'), [{ ...early, events: [singles] }]);
  assert.deepEqual(read('tournaments.json'), [early]);
});

test('a side bracket saves everyone in it, except the filler a TO added so it would run', async (t) => {
  process.env.STARTGG_TOKEN = 'test-token';
  const { isSideBracket, savesSideResults, sideRow } = await import('../series/shared/nights.mjs');
  setRequestGap(0);
  const entrant = (name) => ({ id: name, name, participants: [{ player: { id: name.length, gamerTag: name } }] });
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: { event: { entrants: { pageInfo: { totalPages: 1 }, nodes: [entrant('Real'), entrant('filler'), entrant('filler2')] } } } }) });
  const row = await sideRow({ id: 1 }, { id: 2, name: 'Amateur Bracket' });
  assert.deepEqual(row.entrants.map((e) => e.name), ['Real']);
  assert.deepEqual([row.eventId, row.tournamentId, row.eventName], [2, 1, 'Amateur Bracket']);
  const ultimateBracket = { id: 3, name: 'Redemption Bracket', numEntrants: 6, videogame: { id: 1386 } };
  assert.equal(isSideBracket(ultimateBracket, new Set(['9'])), true);
  assert.equal(isSideBracket(ultimateBracket, new Set(['3'])), false);
  assert.equal(isSideBracket({ ...ultimateBracket, videogame: { id: 1 } }, new Set()), false);
  // results are kept however few played, as long as somebody could win
  assert.equal(savesSideResults(ultimateBracket), true);
  assert.equal(savesSideResults({ ...ultimateBracket, numEntrants: 1 }), false);
  assert.equal(savesSideResults({ ...ultimateBracket, name: 'The Bull Pen' }), false);
  assert.equal(savesSideResults({ ...ultimateBracket, name: 'Melee Singles', videogame: { id: 1 } }), true);
});

test('a night from before the rebrand saves like the refresh saves one, by whether it was an on or off week', async (t) => {
  t.mock.method(console, 'log', () => {});
  process.env.STARTGG_TOKEN = 'test-token';
  const { scrapeOnWeek, scrapeOffWeek, scrapeMeleeNight } = await import('../series/shared/nights.mjs');
  setRequestGap(0);
  const asked = [];
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('standings(')) {
      asked.push(`standings ${variables.id}`);
      return reply({ event: { standings: { nodes: [{ placement: 1, entrant: tag(1) }] } } });
    }
    if (query.includes('entrants(')) {
      asked.push(`entrants ${variables.id}`);
      return reply({ event: { entrants: { pageInfo: { totalPages: 1 }, nodes: [{ id: 1, ...tag(1) }] } } });
    }
    if (query.includes('sets(')) {
      asked.push(`sets ${variables.id}`);
      return reply({ event: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } });
    }
    throw new Error(`no fake for ${query.slice(0, 60)}`);
  };
  const empty = () => ({ nights: [], standings: [], attendance: [], melee: [], side: [], chars: [], offNights: [], offAttendance: [], offChars: [], offStandings: [] });
  const event = (id, name, numEntrants, videogame = ultimate) => ({ id, name, numEntrants, slug: `event/${id}`, videogame });
  const night = (id, events) => ({ id, name: `Night ${id}`, slug: `tournament/${id}`, startAt: 1000, numAttendees: 30, events });

  // the main bracket and redemption and melee standings, never a side bracket or another game
  const on = empty();
  const events = [event(1, 'Ultimate Singles', 40), event(2, 'Redemption Bracket', 18), event(3, 'The Bull Pen', 12), event(4, 'Melee Singles', 9, { id: 1 }), event(5, 'Nickelodeon All-stars', 8, { id: 999 })];
  assert.equal(await scrapeOnWeek(night(100, events), on), true);
  assert.deepEqual(on.nights.map((each) => each.id), [100]);
  assert.deepEqual(on.standings.map((row) => row.eventId), [1, 2, 4]);
  assert.deepEqual(on.attendance.map((row) => row.eventId), [1]);
  assert.deepEqual(on.chars.map((row) => row.eventId), [1]);
  assert.deepEqual(on.melee.map((row) => row.eventId), [4]);
  // the night's other ultimate brackets count toward who came, and nothing else
  assert.deepEqual(on.side.map((row) => [row.eventId, row.tournamentId]), [[2, 100], [3, 100]]);
  assert.deepEqual([on.offNights.length, on.offAttendance.length, on.offChars.length], [0, 0, 0]);
  // a tiny online night still crowned someone, and a redemption bracket that size has a winner too
  const tiny = empty();
  await scrapeOnWeek(night(101, [event(13, 'Ultimate Singles', 4), event(14, 'Redemption Bracket', 3), event(17, 'Redemption Bracket', 1)]), tiny);
  assert.deepEqual(tiny.standings.map((row) => row.eventId), [13, 14]);

  // everyone counts toward attendance, and only a real singles bracket joins the rivalries layer
  const off = empty();
  assert.equal(await scrapeOffWeek(night(200, [event(6, 'Ultimate Singles - Gentleman to Anything', 23), event(7, 'Redemption Bracket', 0)]), off), true);
  assert.equal(await scrapeOffWeek(night(201, [event(8, 'Ultimate Doubles', 13), event(9, 'Melee Singles', 5, { id: 1 })]), off), true);
  assert.equal(await scrapeOffWeek(night(202, [event(10, 'Ultimate Singles', 20)]), off), true);
  assert.deepEqual(off.offNights.map((each) => [each.id, each.events]), [[200, undefined], [201, undefined], [202, undefined]]);
  assert.deepEqual(off.offAttendance.map((row) => row.eventIds), [[6], [8], [10]]);
  assert.deepEqual(off.offChars.map((row) => row.eventId), [10]);
  // each one's winner goes by its main bracket, whatever the format
  assert.deepEqual(off.offStandings.map((row) => row.eventId), [6, 8, 10]);
  assert.deepEqual(off.melee.map((row) => row.eventId), [9]);
  assert.deepEqual(off.nights, []);

  // nothing of ultimate to count, the way melee-only club nights stay out
  const melee = empty();
  assert.equal(await scrapeOffWeek(night(300, [event(11, 'Melee', 8, { id: 1 })]), melee), false);
  assert.deepEqual(melee, empty());
  assert.equal(await scrapeOnWeek(night(301, [event(12, 'Ultimate Doubles', 8)]), melee), false);
  assert.deepEqual(melee, empty());
  // a night of melee saves its brackets, however small, with no ultimate to find
  assert.equal(await scrapeMeleeNight(night(302, [event(15, 'Melee Singles', 4, { id: 1 }), event(16, 'Melee Doubles', 0, { id: 1 })]), melee), true);
  assert.deepEqual([melee.nights.length, melee.standings.map((row) => row.eventId), melee.melee.map((row) => row.eventId), melee.chars.map((row) => row.eventId)], [1, [15], [15], [15]]);
  assert.equal(await scrapeMeleeNight(night(303, [event(17, 'Ultimate Singles', 9)]), empty()), false);
});

test('the refresh sorts new nights into their own places and keeps the kept-apart ones current', async (t) => {
  t.mock.method(console, 'log', () => {});
  process.env.STARTGG_TOKEN = 'test-token';
  setRequestGap(0);
  const { readNights } = await import('../series/shared/nights.mjs');
  const { mkdirSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'sama-refresh-kept-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'noop-build.mjs'), '');
  const at = (id, name, numAttendees = 10) => ({ id, name, slug: `tournament/${id}`, venueAddress: 'Student Union, Buffalo', numAttendees, startAt: now - day, endAt: now, isOnline: false });
  const ult = (id, name, numEntrants = 12) => ({ id, name, slug: `event/${id}`, numEntrants, videogame: ultimate });
  const mel = (id, name, numEntrants = 8) => ({ id, name, slug: `event/${id}`, numEntrants, videogame: { id: 1, displayName: 'Melee' } });
  const nights = { 1: at(1, 'Midweek Melee at UB #9'), 2: at(2, 'SGA Student Tournament'), 3: at(3, 'UB Smash Club - Squads'), 4: at(4, 'Melee @ UB Smash Club #2'), 5: at(5, 'Another Tournament') };
  const eventsOf = { 1: [mel(11, 'Melee Singles')], 2: [ult(12, 'Ultimate Singles')], 3: [ult(13, 'Squad Strike')], 4: [mel(14, 'Melee Singles')], 5: [ult(15, 'Ultimate Singles')] };
  let attendees = 10;
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('tournaments(query')) return reply({ tournaments: { pageInfo: { total: 5, totalPages: 1 }, nodes: Object.values(nights) } });
    if (query.includes('numAttendees')) return reply({ tournament: { ...nights[variables.id], numAttendees: attendees, events: eventsOf[variables.id] } });
    if (query.includes('tournament(id')) return reply({ tournament: { events: eventsOf[variables.id] } });
    if (query.includes('standings(')) return reply({ event: { standings: { nodes: [{ placement: 1, entrant: tag(1) }] } } });
    if (query.includes('entrants(')) return reply({ event: { entrants: { pageInfo: { totalPages: 1 }, nodes: [{ id: 1, ...tag(1) }] } } });
    if (query.includes('sets(')) return reply({ event: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } });
    throw new Error(`no fake for ${query.slice(0, 60)}`);
  };
  const cfg = {
    researchDir: dir, build: join(dir, 'noop-build.mjs'), outDir: dir,
    discover: { states: ['NY'], venues: ['Student Union'], nameRe: 'smash royale' },
    mainEventRe: 'ultimate singles', skipGames: [], standingsMinEntrants: 0, charEventsRes: ['ultimate singles'], entrantsEventsRes: ['ultimate singles'], recheckDays: 45,
    offWeekNameRe: 'ub smash', meleeNameRe: 'melee', oneOffNameRe: 'sga|student tournament',
  };
  const stats = await runSeries('test-series', cfg, { dryRun: false, noDeploy: true, lastRunMs: Date.now() - day * 1000 });
  assert.equal(stats.newTournaments, 4);
  const ids = (rows) => rows.map((each) => each.id);
  assert.deepEqual(ids(readNights(join(dir, 'melee')).nights), [1, 4]);
  assert.deepEqual(ids(readNights(join(dir, 'one-offs')).nights), [2]);
  const main = readNights(dir);
  assert.deepEqual(ids(main.offNights), [3]);
  assert.deepEqual(main.offStandings.map((row) => row.eventId), [13]);
  assert.deepEqual(main.nights, []);

  // found again it isn't added twice, and a recent one gets start.gg's latest numbers
  attendees = 25;
  await runSeries('test-series', cfg, { dryRun: false, noDeploy: true, lastRunMs: Date.now() });
  const melee = readNights(join(dir, 'melee'));
  assert.deepEqual(melee.nights.map((each) => [each.id, each.numAttendees]), [[1, 25], [4, 25]]);
  assert.deepEqual(melee.standings.map((row) => row.tournamentId).sort(), [1, 4]);
  assert.deepEqual(ids(readNights(join(dir, 'one-offs')).nights), [2]);
  assert.ok(mkdirSync);
});

test('a series taking everything at its venues sorts each new night by what it is, and leaves out what is not smash', async (t) => {
  t.mock.method(console, 'log', () => {});
  process.env.STARTGG_TOKEN = 'test-token';
  setRequestGap(0);
  const { readNights } = await import('../series/shared/nights.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'sama-refresh-all-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'noop-build.mjs'), '');
  const CLUB_TO = 77;
  writeFileSync(join(dir, 'tournaments.json'), JSON.stringify([{ id: 900, name: 'Smash Royale #1', startAt: now - 30 * day, owner: { id: CLUB_TO } }]));
  writeFileSync(join(dir, 'tournaments-events.json'), JSON.stringify([]));
  const at = (id, name, owner = 5, venueAddress = 'Student Union, Buffalo, NY') => ({ id, name, slug: `tournament/${id}`, venueAddress, numAttendees: 10, startAt: now - day, endAt: now, isOnline: false, owner: { id: owner } });
  const ult = (id, name, numEntrants = 12) => ({ id, name, slug: `event/${id}`, numEntrants, videogame: ultimate });
  const mel = (id) => ({ id, name: 'Melee', slug: `event/${id}`, numEntrants: 8, videogame: { id: 1, displayName: 'Melee' } });
  const other = (id) => ({ id, name: 'Brawlhalla 1v1', slug: `event/${id}`, numEntrants: 8, videogame: { id: 50, displayName: 'Brawlhalla' } });
  const nights = {
    1: at(1, 'Smash Royale #51', CLUB_TO), 2: at(2, 'Bull Run Melee Night'), 3: at(3, 'Engineering Society Smash Night'), 4: at(4, 'Wild New Format', CLUB_TO),
    5: at(5, 'Dance Marathon Brawlhalla'), 6: at(6, 'Smash at Another College', 5, 'Student Union, Albany, NY'), 7: at(7, 'UB Smash Online Special', 5, ''), 8: at(8, 'Far Away Weekly', 5, '1 Main St, Albany, NY'), 9: at(9, 'UB Nickelodeon Night'),
  };
  const eventsOf = { 1: [ult(11, 'Ultimate Singles')], 2: [mel(12)], 3: [ult(13, 'Smash Tournament')], 4: [ult(14, 'Items')], 5: [other(15)], 6: [ult(16, 'Ultimate Singles')], 7: [ult(17, 'Ultimate Singles')], 8: [ult(18, 'Ultimate Singles')], 9: [{ id: 19, name: 'NASB', numEntrants: 8, videogame: { id: 39281, displayName: 'Nickelodeon All-Star Brawl' } }] };
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('tournaments(query')) return reply({ tournaments: { pageInfo: { total: 8, totalPages: 1 }, nodes: variables.filter.name ? [nights[7]] : Object.values(nights).filter((each) => each.id !== 7) } });
    if (query.includes('numAttendees')) return reply({ tournament: { ...nights[variables.id], events: eventsOf[variables.id] } });
    if (query.includes('tournament(id')) return reply({ tournament: { events: eventsOf[variables.id] } });
    if (query.includes('standings(')) return reply({ event: { standings: { nodes: [{ placement: 1, entrant: tag(1) }] } } });
    if (query.includes('entrants(')) return reply({ event: { entrants: { pageInfo: { totalPages: 1 }, nodes: [{ id: 1, ...tag(1) }] } } });
    if (query.includes('sets(')) return reply({ event: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } });
    throw new Error(`no fake for ${query.slice(0, 60)}`);
  };
  const cfg = {
    researchDir: dir, build: join(dir, 'noop-build.mjs'), outDir: dir,
    discover: { states: ['NY'], venues: ['Student Union'], nameRe: 'smash royale #\\d+', cityRe: 'buffalo|amherst', nameHereRe: '\\bub\\b', names: ['UB'] },
    mainEventRe: 'ultimate singles', skipGames: [], standingsMinEntrants: 0, charEventsRes: ['ultimate singles'], entrantsEventsRes: ['ultimate singles'], recheckDays: 45,
    offWeekNameRe: 'ub smash', meleeNameRe: 'melee', oneOffNameRe: 'sga',
  };
  const stats = await runSeries('test-series', cfg, { dryRun: false, noDeploy: true, lastRunMs: Date.now() - day * 1000 });
  const ids = (rows) => rows.map((each) => each.id);
  const main = readNights(dir);
  // the royale, then a recognized club name; an organizer alone proves no category
  assert.deepEqual(ids(main.nights).filter((id) => id !== 900), [1]);
  assert.deepEqual(ids(main.offNights).sort(), [7]);
  // a melee night and another group's event, whatever it called itself or its bracket
  assert.deepEqual(ids(readNights(join(dir, 'melee')).nights), [2]);
  const oneOffs = readNights(join(dir, 'one-offs'));
  assert.deepEqual(ids(oneOffs.nights), [3, 4]);
  assert.deepEqual(oneOffs.standings.map((row) => row.eventId), [13, 14]);
  // brawlhalla, another college's student union and a tournament elsewhere never got in
  const misc = JSON.parse(readFileSync(join(dir, 'misc-tournaments.json'), 'utf8'));
  assert.deepEqual(ids(misc), [9]);
  assert.equal(stats.newTournaments, 6);
});

test('University at Buffalo discovery rejects other UBs, ambiguous acronyms and conflicting locations', () => {
  const cfg = JSON.parse(readFileSync(new URL('../series/series.json', import.meta.url), 'utf8'))['ub-smash-royale'];
  const belongs = (extra) => belongsToSeries({ name: 'UB Smash', venueAddress: '', ...extra }, cfg);
  assert.equal(belongs({ venueAddress: 'Student Union, Buffalo, NY' }), true);
  assert.equal(belongs({ venueAddress: '45 Lee Rd', city: 'Amherst', addrState: 'NY' }), true);
  assert.equal(belongs({ name: 'University at Buffalo student tournament' }), true);
  assert.equal(belongs({ name: 'UB Smash Online Special', isOnline: true }), true);
  assert.equal(belongs({ name: 'UB tournament', isOnline: true }), false);
  assert.equal(belongs({ name: 'UB Smash', city: 'Baltimore', addrState: 'MD', isOnline: true }), false);
  assert.equal(belongs({ name: 'UB Smash', venueAddress: 'Student Union, Albany, NY' }), false);
  assert.equal(belongs({ name: 'University at Buffalo', city: 'Barcelona', isOnline: true }), false);
  assert.equal(belongs({ name: 'UB Smash', venueAddress: 'Student Union, Buffalo, MN', addrState: 'MN' }), false);
  assert.equal(belongs({ name: 'UB Smash', venueAddress: 'Student Union, Buffalo' }), false);
  assert.equal(belongs({ name: 'Student tournament', owner: { id: 77 } }), false);
});

test('a cached NASB-only night gaining Ultimate is classified and scraped outside the discovery window', async (t) => {
  t.mock.method(console, 'log', () => {});
  process.env.STARTGG_TOKEN = 'test-token';
  setRequestGap(0);
  const dir = mkdtempSync(join(tmpdir(), 'sama-refresh-promoted-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'noop-build.mjs'), '');
  const nasb = { id: 20, name: 'NASB', numEntrants: 8, videogame: { id: 39281, displayName: 'Nickelodeon All-Star Brawl' } };
  const night = { ...early, id: 10, name: 'Smash Royale #10', startAt: now - 30 * day, endAt: now - 29 * day, events: [nasb] };
  writeFileSync(join(dir, 'misc-tournaments.json'), JSON.stringify([night]));
  globalThis.fetch = async (_url, options) => {
    const { query } = JSON.parse(options.body);
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('tournaments(query')) return reply({ tournaments: { pageInfo: { totalPages: 1 }, nodes: [] } });
    if (query.includes('numAttendees')) return reply({ tournament: { ...night, events: [nasb, singles] } });
    if (query.includes('standings(')) return reply({ event: { standings: { nodes: [{ placement: 1, entrant: tag(1) }] } } });
    if (query.includes('entrants(')) return reply({ event: { entrants: { pageInfo: { totalPages: 1 }, nodes: [{ id: 1, ...tag(1) }] } } });
    if (query.includes('sets(')) return reply({ event: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } });
    throw new Error(`no fake for ${query.slice(0, 60)}`);
  };
  const cfg = {
    researchDir: dir, build: join(dir, 'noop-build.mjs'), outDir: dir,
    discover: { venues: ['Clemens'], nameRe: 'smash royale' }, mainEventRe: 'ultimate singles', skipGames: [],
    charEventsRes: ['ultimate singles'], entrantsEventsRes: ['ultimate singles'], recheckDays: 45,
    oneOffNameRe: 'sga', meleeNameRe: 'melee', offWeekNameRe: 'ub smash',
  };
  await runSeries('test-series', cfg, { dryRun: false, noDeploy: true });
  const readAt = (file) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
  assert.deepEqual(readAt('tournaments-events.json').map((r) => r.id), [10]);
  assert.deepEqual(readAt('tournaments.json').map((r) => r.id), [10]);
  assert.equal(readAt('attendance-ultimate.json')[0].entrants[0].players[0].tag, 'P1');
  await runSeries('test-series', cfg, { dryRun: false, noDeploy: true });
  assert.equal(readAt('tournaments-events.json').length, 1);
  assert.equal(readAt('misc-tournaments.json').length, 1);
});

test('scheduled refresh captures doubles entrants and sets, then corrects nonempty cached results', async (t) => {
  t.mock.method(console, 'log', () => {});
  process.env.STARTGG_TOKEN = 'test-token';
  setRequestGap(0);
  const dir = mkdtempSync(join(tmpdir(), 'sama-refresh-doubles-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'noop-build.mjs'), '');
  const doubles = { ...singles, id: 25, name: 'Ultimate Doubles' };
  const night = { ...early, events: [singles, doubles] };
  writeFileSync(join(dir, 'tournaments-events.json'), JSON.stringify([night]));
  let first = 1;
  const team = () => ({ name: 'Team', participants: [tag(first).participants[0], tag(first + 1).participants[0]] });
  const pages = [];
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('tournaments(query')) return reply({ tournaments: { pageInfo: { totalPages: 1 }, nodes: [] } });
    if (query.includes('numAttendees')) return reply({ tournament: night });
    if (query.includes('standings(')) return reply({ event: { standings: { nodes: [{ placement: 1, entrant: variables.id === 25 ? team() : tag(1) }] } } });
    if (query.includes('entrants(')) return reply({ event: { entrants: { pageInfo: { totalPages: 1 }, nodes: [{ id: 1, ...(variables.id === 25 ? team() : tag(1)) }] } } });
    if (query.includes('sets(')) { if (variables.id === 25) pages.push(variables.perPage); return reply({ event: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } }); }
    throw new Error(`no fake for ${query.slice(0, 60)}`);
  };
  const cfg = { researchDir: dir, build: join(dir, 'noop-build.mjs'), outDir: dir, discover: { venues: ['Clemens'], nameRe: 'smash royale' }, mainEventRe: 'ultimate singles', skipGames: [], charEventsRes: [], entrantsEventsRes: ['ultimate singles'] };
  await runSeries('test-series', cfg, { dryRun: false, noDeploy: true });
  const result = () => JSON.parse(readFileSync(join(dir, 'doubles.json'), 'utf8')).events.find((r) => r.eventId === 25);
  assert.deepEqual(result().standings[0].players.map((p) => p.id), [1, 2]);
  first = 3;
  await runSeries('test-series', cfg, { dryRun: false, noDeploy: true });
  assert.deepEqual(result().standings[0].players.map((p) => p.id), [3, 4]);
  assert.deepEqual(result().entrants[0].players.map((p) => p.id), [3, 4]);
  assert.deepEqual(pages, [30, 30]);
});
