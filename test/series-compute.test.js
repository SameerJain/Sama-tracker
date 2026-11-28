import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { aliasMap, attendanceFlow, attendanceHistogram, attendanceRanking, charUsers, cumulativePlayers, crossSeries, favourites, headToHead, headToHeadSets, histogramBuckets, matchupMatrix, nightsAttended, periodRetention, top8Rates, returnRates, seasonality, winSpread, ULTIMATE_ROSTER, wilson, winnersFromStandings } from '../series/shared/compute.mjs';
import { dstr, monthOf, yearOf } from '../series/shared/compute.mjs';
import { academicStartYear, growthLine, hbars, line } from '../series/shared/charts.mjs';
import { clientModal, CLIENT_JS_UI, CLIENT_JS_SORT, CSS_EXTRA, filterInput, scrollTable, seriesSwitcher } from '../series/shared/page.mjs';
import { unifyPlayers } from '../web/build.mjs';

// 55MB and gitignored, so CI builds the pages without it. the logic behind those cards is tested in global-upsets.test.js
const HAS_UPSET_HISTORY = existsSync('research_notes/global-player-history.json');

const row = (eventId, startAt, ids) => ({
  eventId, tournamentId: eventId, startAt, entrants: ids.map((id) => ({ name: 'P' + id, players: [{ id, tag: 'P' + id }] })),
});

test('aliases join by account or confirmed ids, never by appearance counts or matching names', () => {
  const { folded, ghostsOf } = aliasMap({ 1: 'user/abcd1234', 2: 'user/abcd1234', 8: null, 9: 'user/other123' }, [['2', '3']]);
  assert.deepEqual(Object.fromEntries(folded), { 2: '1', 3: '1' });
  assert.deepEqual(Object.fromEntries(ghostsOf), { 1: ['2', '3'] });
  const lists = [row(1, 100, [1, 2, 3, 8, 9])];
  for (const list of lists) for (const entrant of list.entrants) {
    for (const p of entrant.players) { p.id = folded.get(String(p.id)) ?? p.id; p.tag = 'Same tag'; }
  }
  assert.equal(attendanceRanking(lists).length, 3);
  assert.deepEqual(attendanceRanking(lists).map((p) => p.events), [1, 1, 1]);
});

test('confirmed Kaba guest ids resolve the same way in every view, without a frequency threshold', async () => {
  const { loadPlayerAliases } = await import('../series/shared/players.mjs');
  const { folded } = loadPlayerAliases();
  for (const id of ['1521718', '2236908', '2236927']) assert.equal(folded.get(id), '1256099');
  const html = await royalePage('on-weeks.html');
  const table = html.match(/<table[^>]*id="winners-tbl"[^>]*>([\s\S]*?)<\/table>/)[1];
  assert.equal((table.match(/data-k="p1:1256099"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /data-k="p1:(1521718|2236908|2236927)"/);
});

test('attendance flow counts first, second and returning entries in date order', () => {
  // rows arrive out of order on purpose: the 2nd event listed is the earliest
  const flow = attendanceFlow([row(3, 300, [1, 2]), row(1, 100, [1, 2]), row(2, 200, [1, 3])], (r) => r.startAt);
  assert.deepEqual(flow.perEvent.map((r) => [r.first, r.second, r.returning]), [[2, 0, 0], [1, 1, 0], [0, 1, 1]]);
  assert.deepEqual(flow.counts, { 1: 3, 2: 2, 3: 1 });
  assert.equal(flow.perYear.length, 1);
  assert.deepEqual(
    (({ entrants, first, second, returning }) => [entrants, first, second, returning])(flow.perYear[0]),
    [6, 3, 2, 1],
  );
});

test('attendance flow dedupes a player within one event', () => {
  const doubles = { eventId: 1, tournamentId: 1, entrants: [{ name: 'A / B', players: [{ id: 1, tag: 'A' }, { id: 2, tag: 'B' }] }, { name: 'A', players: [{ id: 1, tag: 'A' }] }] };
  const flow = attendanceFlow([doubles], () => 100);
  assert.equal(flow.perEvent[0].entrants, 2);
  assert.equal(flow.perEvent[0].first, 2);
});

test('attendance ranking counts a player once per night across an off week\'s brackets', () => {
  // an off-week row holds every bracket from that night (singles, doubles,
  // squad strike), so a player in two of them still entered one event that night
  const rows = [
    { tournamentId: 1, entrants: [
      { name: 'Ann', players: [{ id: 1, tag: 'Ann' }] },
      { name: 'Ann / Bo', players: [{ id: 1, tag: 'Ann' }, { id: 2, tag: 'Bo' }] },
      { name: 'Cy', players: [{ id: 3, tag: 'Cy' }] },
    ] },
    { tournamentId: 2, entrants: [{ name: 'Ann', players: [{ id: 1, tag: 'Ann' }] }] },
  ];
  const ranked = attendanceRanking(rows, { 1: 2 });
  assert.deepEqual(ranked.map((p) => [p.tag, p.events, p.wins]), [['Ann', 2, 2], ['Bo', 1, 0], ['Cy', 1, 0]]);
  const flow = attendanceFlow(rows, (r) => r.tournamentId * 100);
  assert.deepEqual(flow.perEvent.map((r) => [r.entrants, r.first, r.second]), [[3, 3, 0], [1, 0, 1]]);
});

test('melee players count toward a night once, and only on nights that count', () => {
  const ann = { name: 'Ann', players: [{ id: 1, tag: 'Ann' }] };
  const bo = { name: 'Bo', players: [{ id: 2, tag: 'Bo' }] };
  const cy = { name: 'Cy', players: [{ id: 3, tag: 'Cy' }] };
  const bracket = [
    { eventId: 10, tournamentId: 1, entrants: [ann] },
    { tournamentId: 2, eventIds: [20], events: ['Off Week Singles'], entrants: [ann] },
  ];
  const melee = [
    // Ann played both games the first night, Bo only melee
    { eventId: 11, tournamentId: 1, entrants: [ann, bo] },
    { eventId: 21, tournamentId: 2, entrants: [cy] },
    // a club night with nothing but melee isn't a night of the series
    { eventId: 31, tournamentId: 3, entrants: [ann, bo, cy] },
  ];
  const nights = nightsAttended(bracket, melee);
  assert.deepEqual(nights.map((night) => [night.tournamentId, night.eventId ?? null, night.entrants.length]), [[1, 10, 3], [2, null, 2]]);
  assert.deepEqual(attendanceRanking(nights).map((p) => [p.tag, p.events]), [['Ann', 2], ['Bo', 1], ['Cy', 1]]);
  // the bracket rows stay as they were, for the stats about who entered the ultimate bracket
  assert.deepEqual(bracket[0].entrants, [ann]);
});

test('return rates: first-time rate is per entry, later rates convert from the previous stage', () => {
  const rates = returnRates({ a: 1, b: 2, c: 3, d: 5 });
  assert.equal(rates.distinct, 4);
  assert.equal(rates.totalEntries, 11);
  assert.equal(rates.firstTimeRate, 4 / 11);
  assert.deepEqual(rates.stages.map((s) => s.stage), [1, 2, 3, 5]);
  assert.deepEqual(rates.stages.map((s) => s.players), [4, 3, 2, 1]);
  // it keeps going as far as the most devoted player has, not stopping at 20
  const devoted = returnRates({ a: 1, b: 25, c: 112 });
  assert.deepEqual(devoted.stages.map((s) => s.stage), [1, 2, 3, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110]);
  assert.equal(devoted.stages.at(-1).players, 1);
  assert.equal(devoted.stages.find((s) => s.stage === 20).players, 2);
  assert.equal(rates.stages[0].conversion, null);
  assert.equal(rates.stages[1].conversion, 3 / 4); // second-time rate
  assert.equal(rates.stages[2].conversion, 2 / 3); // third-time rate
  assert.equal(rates.stages[3].conversion, 1 / 2);
  assert.deepEqual(returnRates({}), { distinct: 0, totalEntries: 0, firstTimeRate: 0, stages: returnRates({}).stages });
});

test('the attendance histogram buckets every player once and carries no tiers', () => {
  const entered = [1, 2, 3, 5, 9, 10, 19, 20, 55].map((events) => ({ events }));
  const hist = attendanceHistogram(entered);
  assert.equal(hist.reduce((s, b) => s + b.players, 0), entered.length);
  assert.deepEqual(hist.map((b) => [b.label, b.players]), [['1', 1], ['2', 1], ['3', 1], ['5', 1], ['6–9', 1], ['10–14', 1], ['15–19', 1], ['20–29', 1], ['50–55', 1]]);
  // the downloads go out with these rows as they are, so a tier here would be public
  for (const b of hist) assert.deepEqual(Object.keys(b).sort(), ['label', 'max', 'min', 'players']);
});

test('histogram sections are made from the data, ending at its max', () => {
  // a short series stops at its own max, a long one splits the old 50+ range
  // into 10-wide sections that end at the max instead of an open-ended bucket
  assert.deepEqual(histogramBuckets(3).map((b) => b.label), ['1', '2', '3']);
  assert.equal(histogramBuckets(48).at(-1).label, '40–48');
  assert.deepEqual(histogramBuckets(159).filter((b) => b.min >= 50).map((b) => b.label),
    ['50–59', '60–69', '70–79', '80–89', '90–99', '100–109', '110–119', '120–129', '130–139', '140–149', '150–159']);
  // far bigger attendance widens the sections instead of piling up bars
  assert.equal(histogramBuckets(250).at(-1).label, '240–250');
  assert.equal(histogramBuckets(0).length, 0);
  assert.deepEqual(attendanceHistogram([]), []);
  // the amounts are the section's own player counts, and a section ends at the max
  const hist = attendanceHistogram([{ events: 53 }, { events: 59 }, { events: 105 }, { events: 159 }]);
  assert.deepEqual(hist.map((b) => [b.label, b.players, b.max]), [['50–59', 2, 59], ['100–109', 1, 109], ['150–159', 1, 159]]);
});

test('a date is the one in Buffalo, not utc, for the day, the month and the school year', () => {
  // wednesday night at 7pm, which is already thursday in utc
  const wednesday = Date.UTC(2023, 10, 9, 0, 0) / 1000;
  assert.equal(dstr(wednesday), '2023-11-08');
  // the last day of november, which utc reads as december
  const lastOfNovember = Date.UTC(2022, 11, 1, 0, 0) / 1000;
  assert.equal(monthOf(lastOfNovember), 10);
  assert.equal(seasonality([{ startAt: lastOfNovember, numAttendees: 16 }])[10].tournaments, 1);
  // new year's eve stays in its year, and july 31st stays in the school year just ended
  assert.equal(yearOf(Date.UTC(2024, 0, 1, 2, 0) / 1000), 2023);
  assert.equal(academicStartYear(Date.UTC(2024, 7, 1, 2, 0) / 1000), 2023);
  assert.equal(academicStartYear(Date.UTC(2024, 7, 1, 12, 0) / 1000), 2024);
});

test('seasonality pools attendance by month and keeps empty months', () => {
  const ts = (y, m, d, attendees) => ({ startAt: Date.UTC(y, m, d) / 1000, numAttendees: attendees });
  const season = seasonality([ts(2023, 0, 15, 10), ts(2024, 0, 20, 20), ts(2024, 8, 5, 40), ts(2023, 8, 12, 44)]);
  assert.equal(season.length, 12);
  assert.deepEqual(season[0], { month: 0, name: 'January', short: 'Jan', tournaments: 2, totalAttendees: 30, avgAttendees: 15 });
  assert.deepEqual(season[8], { month: 8, name: 'September', short: 'Sep', tournaments: 2, totalAttendees: 84, avgAttendees: 42 });
  // a month that never ran comes back empty, not missing: that is the school-year pattern
  assert.equal(season[6].tournaments, 0);
  assert.equal(season[6].avgAttendees, null);
  assert.deepEqual(seasonality([]).map((r) => r.avgAttendees), Array(12).fill(null));
});

test('cumulative players only goes up and ends at the distinct count', () => {
  const flow = attendanceFlow([row(1, 100, [1, 2]), row(2, 200, [1, 3]), row(3, 300, [4])], (r) => r.startAt);
  const cum = cumulativePlayers(flow.perEvent);
  assert.deepEqual(cum.map((p) => [p.newPlayers, p.total]), [[2, 2], [1, 3], [1, 4]]);
  assert.ok(cum.every((p, i) => i === 0 || p.total >= cum[i - 1].total));
});

test('the attendance chart is taller, and its layers sit in a clip that shows everything until Play', async () => {
  const { svg } = line([{ startAt: 20000000, attendees: 10, name: 'One', date: '1970-08-20' }, { startAt: 20000100, attendees: 30, name: 'Two', date: '1970-08-20' }]);
  assert.match(svg, /viewBox="0 0 900 360"/);
  assert.match(svg, /<clipPath id="reveal-calendar-wide"><rect x="0" y="0" width="900" height="360"\/><\/clipPath><g clip-path="url\(#reveal-calendar-wide\)"><g class="s-raw">/);
  assert.ok(svg.indexOf('class="s-year"') < svg.lastIndexOf('</g></g>'));
  const html = await royalePage('index.html');
  assert.match(html, /id="att-play"/);
  assert.match(html, /<clipPath id="reveal-academic-wide"><rect x="0" y="0" width="900"/);
  assert.match(html, /<clipPath id="reveal-academic-narrow"><rect x="0" y="0" width="380"/);
});

test('chart lines carry hover targets and their axis scale for the tooltip', () => {
  const svg = line([
    { startAt: 20000000, attendees: 10, name: 'One', date: '1970-08-20' },
    { startAt: 20000100, attendees: 30, name: 'Two', date: '1970-08-20' },
    { startAt: 20000200, attendees: 20, name: 'Three', date: '1970-08-20' },
  ]).svg;
  // every drawn line gets an invisible fat twin the mouse can actually hit,
  // labelled with its series so the tooltip can name it
  for (const series of ['attendance', 'average', 'straight-line trend (whole)', 'straight-line trend (1970)']) assert.ok(svg.includes(series), series);
  assert.match(svg, /class="hit"/);
  assert.match(svg, /data-x0="20000000"/);
  assert.match(svg, /data-ymax="30"/);
  // the hover tooltip lives in the shared page script and reads the scale back
  assert.match(CLIENT_JS_UI, /linetip/);
  assert.match(CLIENT_JS_UI, /svg \.hit/);
  // and it snaps: it only shows when the mouse is on the line, marks the
  // nearest point of the line, and reads out that point's values
  assert.match(CLIENT_JS_UI, /closestOnLine/);
  assert.match(CLIENT_JS_UI, /snapdot/);
  assert.match(CLIENT_JS_UI, /snap\.dist > SNAP_PX/);
  // backslashes in the emitted script's regexes must survive the template
  // literal it is written in, or the point parsing silently breaks
  assert.ok(CLIENT_JS_UI.includes('/\\s+/'));
  assert.ok(CLIENT_JS_UI.includes('-?\\d+\\.?\\d*'));
  // and the emitted page scripts still parse as javascript (a stray literal
  // newline in a string would kill every handler on the page at once)
  assert.doesNotThrow(() => new Function(CLIENT_JS_UI));
  assert.doesNotThrow(() => new Function(CLIENT_JS_SORT));
});

test('growth line reads out the running total', () => {
  const svg = growthLine([
    { startAt: 100, total: 2, newPlayers: 2, date: '1970-01-01', name: 'One' },
    { startAt: 200, total: 5, newPlayers: 3, date: '1970-01-01', name: 'Two' },
  ]);
  assert.match(svg, /distinct players ever \(5\)/);
  assert.match(svg, /data-y="5"/);
});

test('matchup matrix counts both sides of every reported game', () => {
  const games = [
    { wChar: 'Fox', lChar: 'Falco' }, { wChar: 'Fox', lChar: 'Falco' }, { wChar: 'Falco', lChar: 'Fox' },
    { wChar: 'Fox', lChar: 'Fox' }, { wChar: 'Marth', lChar: 'Fox' }, { wChar: 'Marth' },
  ];
  const m = matchupMatrix(games, 2);
  assert.deepEqual(m.chars, ['Fox', 'Falco']);
  assert.deepEqual(m.cells.Fox.Falco, { games: 3, wins: 2, winrate: 2 / 3 });
  assert.deepEqual(m.cells.Falco.Fox, { games: 3, wins: 1, winrate: 1 / 3 });
  // the mirror game counts both sides, so it lands at 50% by construction
  assert.deepEqual(m.cells.Fox.Fox, { games: 2, wins: 1, winrate: 0.5 });
  assert.equal(m.cells.Marth, undefined);
});

test('only games with both characters reported enter the matrix', () => {
  const games = [
    { wChar: 'Fox', lChar: 'Falco' }, { wChar: 'Falco', lChar: 'Fox' }, { wChar: 'Fox', lChar: 'Falco' },
    { wChar: 'Fox' }, { lChar: 'Falco' }, { wChar: 'Fox', lChar: '' }, {},
    { wChar: 'Marth', lChar: 'Fox' }, { wChar: 'Solo' },
  ];
  const m = matchupMatrix(games, { minGames: 1 });
  // the one-sided and empty games above count for nothing, not even toward a
  // character's game total, so Solo never even becomes a row or column
  assert.deepEqual(m.cells.Fox.Falco, { games: 3, wins: 2, winrate: 2 / 3 });
  assert.deepEqual(m.chars, ['Fox', 'Falco', 'Marth']);
  // every pair that met is in, however few games: Marth met Fox once
  assert.deepEqual(m.cells.Marth.Fox, { games: 1, wins: 1, winrate: 1 });
  assert.deepEqual(m.cells.Fox.Marth, { games: 1, wins: 0, winrate: 0 });
});

test('click popups can list plain names, not just tournament links', () => {
  const script = clientModal({
    'h:0': { title: 'Players with 1 event (2)', items: ['Ann · 1 event', 'Bo · 1 event'] },
    'p1:1': { title: 'Ann · 1 1st place', links: [{ n: 'Tourney', d: '2024-01-01', u: 'https://www.start.gg/tournament/x' }] },
  });
  // the names ride along in the popup data, and the popup renders items as
  // plain rows while links stay links (an entry has one or the other)
  assert.match(script, /Players with 1 event \(2\)/);
  assert.match(script, /Ann · 1 event/);
  assert.match(script, /info\.items/);
  assert.match(script, /info\.links/);
});

test('the matrix leaves Random Character out: it is a random pick, not a character', () => {
  const games = [
    { wChar: 'Random Character', lChar: 'Fox' }, { wChar: 'Fox', lChar: 'Random Character' },
    { wChar: 'Random Character', lChar: 'Random Character' }, { wChar: 'Fox', lChar: 'Falco' },
  ];
  const m = matchupMatrix(games, 15);
  assert.ok(!m.chars.includes('Random Character'));
  assert.equal(m.cells['Random Character'], undefined);
  assert.equal(m.cells.Fox['Random Character'], undefined);
  assert.deepEqual(m.cells.Fox.Falco, { games: 1, wins: 1, winrate: 1 });
});

test('the matrix can take every character at or above a game count instead of a top N', () => {
  const games = [
    ...Array.from({ length: 3 }, () => ({ wChar: 'Fox', lChar: 'Falco' })),
    { wChar: 'Marth', lChar: 'Fox' },
  ];
  // Fox 4 reported games, Falco 3, Marth 1: a top-2 slice and a 3+ cutoff agree here
  assert.deepEqual(matchupMatrix(games, 2).chars, ['Fox', 'Falco']);
  assert.deepEqual(matchupMatrix(games, { minGames: 3 }).chars, ['Fox', 'Falco']);
  assert.deepEqual(matchupMatrix(games, { minGames: 4 }).chars, ['Fox']);
});

test('matrix cells highlight their row and column on click', () => {
  // one delegated listener covers the matrix generated later in the browser too
  assert.match(CLIENT_JS_UI, /addEventListener\('click'/);
  assert.match(CLIENT_JS_UI, /closest\('\.matrix td'\)/);
  assert.match(CLIENT_JS_UI, /hl-line/);
  assert.match(CLIENT_JS_UI, /hl-cell/);
  // clicking the picked-out cell again clears the highlight
  assert.match(CLIENT_JS_UI, /wasCell/);
});

test('the full roster is the 86 Ultimate selections, start.gg spellings, no Random', () => {
  assert.equal(ULTIMATE_ROSTER.length, 86);
  assert.equal(new Set(ULTIMATE_ROSTER).size, 86);
  assert.ok(!ULTIMATE_ROSTER.includes('Random Character'));
  // the two nobody in the data has reported, plus the spellings start.gg uses
  for (const name of ['Toon Link', 'Min Min', 'Rosalina', 'Simon Belmont', 'Mr. Game & Watch', 'Pyra & Mythra']) assert.ok(ULTIMATE_ROSTER.includes(name), name);
});

test('new player analysis computes rivalries, top-8 rates and character samples', () => {
  const games = [
    { setId: 1, startAt: 100, wChar: 'Fox', lChar: 'Mario', wPlayers: [{ id: 1, tag: 'Ann' }], lPlayers: [{ id: 2, tag: 'Bo' }] },
    { setId: 1, startAt: 100, wChar: 'Fox', lChar: 'Mario', wPlayers: [{ id: 1, tag: 'Ann' }], lPlayers: [{ id: 2, tag: 'Bo' }] },
    { setId: 2, startAt: 200, wChar: 'Mario', lChar: 'Fox', wPlayers: [{ id: 2, tag: 'Bo' }], lPlayers: [{ id: 1, tag: 'Ann' }] },
  ];
  assert.deepEqual(charUsers(games), { Fox: 1, Mario: 1 });
  assert.deepEqual(headToHead(games).map((p) => [p.a.tag, p.b.tag, p.aSets, p.bSets, p.aGames, p.bGames]), [['Ann', 'Bo', 1, 1, 2, 1]]);
  const standings = [
    { eventId: 1, startAt: 100, standings: [{ placement: 1, name: 'Ann', players: [{ id: 1, tag: 'Ann' }] }, { placement: 2, name: 'Bo', players: [{ id: 2, tag: 'Bo' }] }] },
    { eventId: 2, startAt: 200, standings: [{ placement: 1, name: 'Bo', players: [{ id: 2, tag: 'Bo' }] }] },
  ];
  const rates = top8Rates(standings, [row(1, 100, [1, 2]), row(2, 200, [1, 2, 3])]);
  assert.deepEqual(rates.map((p) => [p.tag, p.entered, p.top8, p.wins]), [['P2', 2, 2, 1], ['P1', 2, 1, 1], ['P3', 1, 0, 0]]);
  const interval = wilson(3, 3);
  assert.ok(interval.low < 1 && interval.high === 1);
});

test('all-set rivalries count every singles set once, games from scores, and leave DQs and doubles out', () => {
  const ann = { id: 1, tag: 'Ann' }, bo = { id: 2, tag: 'Bo' };
  const sets = [
    { id: 'a', startAt: 100, wPlayers: [ann], lPlayers: [bo], wScore: 2, lScore: 0 },
    { id: 'b', startAt: 200, wPlayers: [bo], lPlayers: [ann], wScore: 3, lScore: 2 },
    // a set with no score reported still counts as a set, with no games
    { id: 'c', startAt: 250, wPlayers: [ann], lPlayers: [bo], wScore: null, lScore: null },
    { id: 'd', startAt: 300, wPlayers: [ann], lPlayers: [bo], wScore: 0, lScore: -1, dq: true },
    { id: 'e', startAt: 400, wPlayers: [{ id: 1 }, { id: 3 }], lPlayers: [bo], wScore: 2, lScore: 1 },
    // the newest tag either one played under is the one shown
    { id: 'f', startAt: 500, wPlayers: [{ id: 2, tag: 'Bo2' }], lPlayers: [{ id: 3, tag: 'Cy' }], wScore: 2, lScore: 1 },
    { id: 'g', startAt: 50, wPlayers: [{ id: 3, tag: 'OldCy' }], lPlayers: [{ id: 2, tag: 'OldBo' }], wScore: 2, lScore: 1 },
  ];
  const pairs = headToHeadSets(sets);
  assert.deepEqual(pairs.map((p) => [p.a.tag, p.b.tag, p.sets, p.aSets, p.bSets, p.aGames, p.bGames, p.scoredSets, p.first, p.last]), [
    ['Ann', 'Bo', 3, 2, 1, 4, 3, 2, 100, 250],
    // level on sets and games, so it goes by tag
    ['Bo2', 'Cy', 2, 1, 1, 3, 3, 2, 50, 500],
  ]);
});

test('set results read the winner, loser and each side\'s games from a start.gg set', async () => {
  const { setResults } = await import('../series/shared/scrape.mjs');
  const slot = (entrant, score) => ({ entrant: { id: entrant, participants: [{ player: { id: entrant * 10, gamerTag: 'P' + entrant } }] }, standing: { stats: { score: { value: score } } } });
  const sets = setResults([
    { id: 1, winnerId: 2, slots: [slot(1, 1), slot(2, 3)] },
    { id: 2, winnerId: 1, slots: [slot(1, null), slot(2, null)] },
    { id: 3, winnerId: 1, slots: [slot(1, 0), slot(2, -1)] },
    // a set start.gg sends without a winner can't count
    { id: 4, winnerId: null, slots: [slot(1, 2), slot(2, 0)] },
  ]);
  assert.deepEqual(sets.map((s) => [s.id, s.wPlayers[0].tag, s.lPlayers[0].tag, s.wScore, s.lScore, s.dq]), [
    ['1', 'P2', 'P1', 3, 1, false],
    ['2', 'P1', 'P2', null, null, false],
    ['3', 'P1', 'P2', 0, -1, true],
  ]);
});

test('retention, churn and favourites follow nights in date order', () => {
  const rows = [row(1, 100, [1, 2]), row(2, 200, [1, 3]), row(3, 300, [3])];
  const retention = periodRetention(rows, (r) => r.startAt, (at) => Math.floor(at / 100));
  assert.deepEqual(retention.map((r) => [r.period, r.active, r.new, r.retained, r.back, r.lapsed]), [[1, 2, 2, 0, 0, 0], [2, 2, 1, 1, 0, 1], [3, 1, 0, 1, 0, 1]]);

  const standings = [
    { eventId: 1, tournamentId: 1, startAt: 100, standings: [{ placement: 1, name: 'Ann', players: [{ id: 1, tag: 'Ann' }] }] },
    { eventId: 2, tournamentId: 2, startAt: 200, standings: [{ placement: 1, name: 'Bo', players: [{ id: 2, tag: 'Bo' }] }, { placement: 2, name: 'Ann', players: [{ id: 1, tag: 'Ann' }] }] },
    { eventId: 3, tournamentId: 3, startAt: 300, standings: [{ placement: 1, name: 'Ann', players: [{ id: 1, tag: 'Ann' }] }] },
  ];
  const results = favourites(standings, rows);
  assert.deepEqual(results.map((r) => r.outcome), ['open', 'upset', 'favourite']);
  assert.deepEqual(winSpread(results, () => 2026).map((r) => [r.nights, r.champions, r.firstWins, r.favourite, r.upset]), [[3, 2, 2, 1, 1]]);
});

test('series switcher links every other viewer plus the hub, generically', () => {
  const reg = {
    a: { name: 'Aye', short: 'A', url: 'https://a.example', outDir: 'a' },
    b: { name: 'Bee', outDir: 'b' },
  };
  const html = seriesSwitcher('a', reg, { title: 'Hub', short: 'Hub', url: '', outDir: 'web' });
  assert.ok(html.includes('<span class="pill u">A</span>'), 'current series is a pill, not a link');
  assert.ok(!html.includes('https://a.example'), 'current series is not linked');
  assert.ok(html.includes('../b/index.html'), 'a series with no url falls back to a relative link');
  assert.ok(html.includes('../web/index.html'), 'an undeployed hub falls back to a relative link');
  assert.ok(seriesSwitcher('b', reg, { short: 'Hub', url: 'https://hub.example' }).includes('https://hub.example'), 'a deployed hub links straight at it');
  assert.ok(seriesSwitcher('__hub__', reg, { short: 'Hub', url: 'https://hub.example' }).includes('<span class="pill s">Hub</span>'), 'the hub marks itself current');
  const off = seriesSwitcher('a', reg, { short: 'Hub', url: 'https://hub.example', outDir: 'web', linked: false });
  assert.ok(!off.includes('Hub'), 'a hub with its link off is absent');
  assert.ok(!off.includes('https://hub.example') && !off.includes('../web/'), 'a hidden hub has nothing to click');
  assert.ok(off.includes('../b/index.html'), 'the other series keep their link');
});

test('charts carry a viewBox so small screens scale them instead of scrolling', () => {
  assert.match(hbars([{ label: 'Ann', value: 3 }]), /viewBox="0 0 640/);
  const svg = line([
    { startAt: 20000000, attendees: 10, name: 'One', date: '1970-08-20' },
    { startAt: 20000100, attendees: 30, name: 'Two', date: '1970-08-20' },
  ]).svg;
  assert.match(svg, /viewBox="0 0 900 360/);
  assert.match(growthLine([{ startAt: 100, total: 2, newPlayers: 2 }]), /viewBox="0 0 900 240/);
});

test('page extras: mobile rules, table search and footer', () => {
  assert.match(CSS_EXTRA, /\.scroll svg/);
  assert.match(CSS_EXTRA, /max-width:640px/);
  assert.match(CSS_EXTRA, /\.tablefilter/);
  // charts shrink into their card instead of scrolling sideways
  assert.match(CSS_EXTRA, /\.scroll svg\{width:100%;max-width:100%;height:auto/);
  assert.match(CSS_EXTRA, /overflow-x:clip/);
  assert.match(CSS_EXTRA, /\.card,\.viewswitch,\.character-picker\{min-width:0\}/);
  assert.match(CLIENT_JS_UI, /input\.tablefilter/);
  assert.match(filterInput('q', 'tbl', 'Search players…'), /data-table="tbl"/);
  const table = scrollTable('<th class="tx">Player</th><th class="lo">Old detail</th><th class="wr">Result</th>', '<tr><td>Ann</td><td>x</td><td>2 - 1</td></tr>');
  assert.match(table, /class="tx-1 lo-2 wr-3"/);
});

test('web hub unifies players across series by id', () => {
  const data = [
    { slug: 'a', entered: [{ id: '1', tag: 'Ann', events: 5, names: ['Ann'] }], winners: [{ id: '1', tag: 'Ann!', wins: 2, top8: 3, names: ['Ann!'] }] },
    { slug: 'b', entered: [{ id: '1', tag: 'Ann', events: 3, names: ['Ann'] }, { id: 'name:X', tag: 'X', events: 9, names: ['X'] }], winners: [] },
  ];
  const all = unifyPlayers(data);
  assert.equal(all.length, 1);
  assert.equal(all[0].totalEvents, 8);
  assert.equal(all[0].totalWins, 2);
  assert.equal(all[0].tag, 'Ann!');
  assert.deepEqual(all[0].per, { a: { events: 5, wins: 2, top8: 3 }, b: { events: 3, wins: 0, top8: 0 } });
});

test('cross-series merges only players entered in every series, by player id', () => {
  const series = [
    { slug: 'a', entered: [{ id: '1', tag: 'Ann', events: 10 }, { id: '2', tag: 'Bo', events: 3 }, { id: 'name:X', tag: 'X', events: 9 }], winners: [{ id: '1', tag: 'Ann', wins: 2, top8: 5 }] },
    { slug: 'b', entered: [{ id: '1', tag: 'Ann!', events: 4 }, { id: '3', tag: 'Cy', events: 7 }], winners: [{ id: '1', tag: 'Ann', wins: 1, top8: 3 }] },
  ];
  const both = crossSeries(series);
  assert.equal(both.length, 1);
  assert.equal(both[0].id, '1');
  assert.equal(both[0].totalEvents, 14);
  assert.equal(both[0].totalWins, 3);
  assert.equal(both[0].totalTop8, 8);
  assert.deepEqual(both[0].per, { a: { events: 10, wins: 2, top8: 5 }, b: { events: 4, wins: 1, top8: 3 } });
});

const ROYALE_VIEWS = ['index.html', 'on-weeks.html', 'off-weeks.html', 'offline.html', 'offline-on-weeks.html', 'offline-off-weeks.html', 'online.html', 'royale.html', 'royale-on-weeks.html', 'royale-off-weeks.html', 'melee.html', 'one-offs.html', 'nasb.html'];

async function royalePage(view) {
  const { readFileSync } = await import('node:fs');
  return readFileSync(`ub-smash-royale/${view}`, 'utf8');
}
// one card's words, with its script left out, so two views can be compared
async function royaleCard(view, id) {
  const html = await royalePage(view);
  const start = html.indexOf(`id="${id}"`);
  if (start < 0) return null;
  const rest = html.slice(start + 1);
  const next = rest.search(/<div class="card"|<div class="sectionhead"|<\/body>/);
  return rest.slice(0, next).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}
async function royaleRows(view) {
  const html = await royalePage(view);
  const start = html.indexOf('id="all-tbl"');
  return html.slice(start, html.indexOf('</table>', start)).split('<tr>').slice(2);
}
const rowOf = (rows, name) => rows.find((each) => each.includes(`>${name}</a>`));

test('each royale view has its options pressed, and a press changes that one and keeps the other', async () => {
  const options = async (view) => {
    const box = (await royalePage(view)).match(/<div class="viewswitch"[\s\S]*?<div class="viewtiles">/)[0];
    return {
      on: [...box.matchAll(/<span class="on"[^>]*>([^<]+)/g)].map((m) => m[1]),
      to: Object.fromEntries([...box.matchAll(/<a href="([^"]+)">([^<]+)/g)].map((m) => [m[2], m[1]])),
    };
  };
  const first = await options('index.html');
  assert.deepEqual(first.on, ['All of UB Smash', 'On and off weeks', 'Online and offline']);
  assert.deepEqual(first.to, { 'Smash Royale Series': 'royale.html', Melee: 'melee.html', 'Misc. Events': 'one-offs.html', NASB: 'nasb.html', 'On weeks only': 'on-weeks.html', 'Off weeks only': 'off-weeks.html', 'Offline only': 'offline.html', 'Online only': 'online.html' });
  const onWeeks = await options('on-weeks.html');
  assert.deepEqual(onWeeks.on, ['All of UB Smash', 'On weeks only', 'Online and offline']);
  assert.deepEqual(onWeeks.to, { 'Smash Royale Series': 'royale-on-weeks.html', Melee: 'melee.html', 'Misc. Events': 'one-offs.html', NASB: 'nasb.html', 'On and off weeks': 'index.html', 'Off weeks only': 'off-weeks.html', 'Offline only': 'offline-on-weeks.html', 'Online only': 'online.html' });
  // pressing one row keeps the others
  const offline = await options('offline-on-weeks.html');
  assert.deepEqual(offline.on, ['All of UB Smash', 'On weeks only', 'Offline only']);
  assert.equal(offline.to['On and off weeks'], 'offline.html');
  assert.equal(offline.to['Online only'], 'online.html');
  // online is one closed archive, so no nights row: on and off weeks together, nothing to split
  const online = await options('online.html');
  assert.deepEqual(online.on, ['All of UB Smash', 'Online only']);
  assert.equal(online.to['On weeks only'], undefined);
  assert.equal(online.to['Online and offline'], 'index.html');
  // the royale nights were all in person, so no where row there
  const royale = await options('royale.html');
  assert.deepEqual(royale.on, ['Smash Royale Series', 'On and off weeks']);
  assert.equal(royale.to['Online only'], undefined);
  // melee has no on and off weeks, so no row for them, and leaving it lands on and off weeks
  const melee = await options('melee.html');
  assert.deepEqual(melee.on, ['Melee']);
  assert.equal(melee.to['All of UB Smash'], 'index.html');
  assert.equal(melee.to['On weeks only'], undefined);
  for (const view of ROYALE_VIEWS) assert.match(await royalePage(view), /<h1>University at Buffalo Competitive Smash Brothers History and Data Analysis on Start\.gg<\/h1>/, view);
});

test('the events switcher tints its picked pill by game, and a press lands at the top', async () => {
  const picked = async (view) => {
    const box = (await royalePage(view)).match(/<div class="viewswitch"[\s\S]*?<div class="viewtiles">/)[0];
    return [...box.matchAll(/<span class="on"( style="([^"]+)")?[^>]*>([^<]+)/g)].map((m) => [m[3], m[2] ?? '']);
  };
  // ult darker blue, royale brighter blue, melee purple, one-offs yellow
  assert.deepEqual(await picked('index.html'), [['All of UB Smash', 'background:#1e40af;border-color:#1e40af'], ['On and off weeks', ''], ['Online and offline', '']]);
  assert.deepEqual((await picked('royale.html'))[0], ['Smash Royale Series', 'background:#0284c7;border-color:#0284c7']);
  assert.deepEqual((await picked('melee.html'))[0], ['Melee', 'background:#7c3aed;border-color:#7c3aed']);
  assert.deepEqual((await picked('one-offs.html'))[0], ['Misc. Events', 'background:#b45309;border-color:#b45309']);
  assert.deepEqual((await picked('nasb.html'))[0], ['NASB', 'background:#c2410c;border-color:#c2410c']);
  // no view carries the page's spot over: the links go bare, so every switch lands at the top
  for (const view of ROYALE_VIEWS) assert.doesNotMatch(await royalePage(view), /location\.hash/, view);
});

test('picking on weeks or every night changes every card about the nights, winners and characters included', async () => {
  const differ = async (a, b, ids) => {
    for (const id of ids) assert.notEqual(await royaleCard(a, id), await royaleCard(b, id), `${id} is the same on ${a} and ${b}`);
  };
  const cards = ['location', 'runs', 'att', 'season', 'winners', 'form', 'upsets', 'rivals', 'attended', 'returns', 'churn', 'characters', 'redemption', 'all'];
  await differ('index.html', 'on-weeks.html', cards);
  await differ('offline.html', 'offline-on-weeks.html', ['att', 'winners', 'form', 'upsets', 'rivals', 'attended', 'characters', 'all']);
  // online, offline and both are three different pictures
  for (const [a, b] of [['index.html', 'offline.html'], ['index.html', 'online.html'], ['offline.html', 'online.html']]) await differ(a, b, ['location', 'att', 'season', 'winners', 'form', 'upsets', 'rivals', 'attended', 'returns', 'characters', 'all']);
  await differ('index.html', 'royale.html', ['location', 'att', 'crowds', 'winners', 'form', 'upsets', 'rivals', 'attended', 'characters', 'all']);
  await differ('on-weeks.html', 'royale-on-weeks.html', ['location', 'att', 'crowds', 'winners', 'form', 'upsets', 'rivals', 'attended', 'characters', 'all']);
});

test('the all of UB Smash views count nights from both sides of the rename as one list, with no tag between them', async () => {
  const { readFileSync } = await import('node:fs');
  const nights = JSON.parse(readFileSync('research_notes/ub-smash-royale/pre-rebrand/nights.json', 'utf8'));
  const named = (name) => nights.find((night) => night.name === name);
  assert.equal(named('UB Smash Club #23 (On Week) 2023').week, 'on');
  assert.equal(named('UB Smash Club #22 - Anything Goes').week, 'off');
  assert.equal(named('UB Smash Ultimate Doubles Spring 2020 #1').week, 'off');
  assert.equal(named('UB Smash Ultimate Singles Spring 2020 #1').week, 'on');
  assert.ok(nights.every((night) => ['on', 'off'].includes(night.week) && night.why && night.date < '2023-09-06'));
  for (const view of ROYALE_VIEWS) assert.doesNotMatch(await royalePage(view), /before rebrand/i, view);

  const every = await royaleRows('index.html');
  const onWeeks = await royaleRows('on-weeks.html');
  const royale = await royaleRows('royale.html');
  for (const list of [every, onWeeks]) {
    assert.ok(rowOf(list, 'UB Smash Ultimate Singles Spring 2020 #1'));
    assert.ok(rowOf(list, 'Smash Royale #1 - UB Smash Club'));
  }
  // off weeks from both sides in the one, neither in the other, with each one's winner and its format
  for (const name of ['UB Smash Club #22 - Anything Goes', 'UB Smash Club Off Week #1 - Fall 2023']) {
    assert.match(rowOf(every, name), /off week/);
    assert.equal(rowOf(onWeeks, name), undefined);
  }
  assert.match(rowOf(every, 'UB Smash Club #20 (Offline)'), /Ultimate Squad Strike/);
  assert.ok(!onWeeks.some((each) => each.includes('off week')));
  // melee-only nights have their own page, so no ultimate list has them or a melee column
  assert.equal(rowOf(every, 'UB Playing Melee #0'), undefined);
  assert.equal(rowOf(onWeeks, 'UB Playing Melee #0'), undefined);
  for (const view of ['index.html', 'on-weeks.html', 'offline.html', 'royale.html']) assert.doesNotMatch(await royalePage(view), /Melee entrants|Melee<\/span> winner/, view);
  // the views since the rename don't reach back
  assert.equal(rowOf(royale, 'UB Smash Ultimate Singles Spring 2020 #1'), undefined);
  assert.equal(rowOf(royale, 'UB Playing Melee #0'), undefined);
  assert.ok(rowOf(royale, 'Battle for the Buffalo - UB Smash Club'));
});

test('online only has every online night, casual ones and the 2020 UB Smash Offline nights included', async () => {
  const offline = await royaleRows('offline.html');
  const online = await royaleRows('online.html');
  const every = await royaleRows('index.html');
  // the two casual online nights are on the online view and not in all of UB Smash, which leaves them to Misc
  assert.equal(online.length + offline.length, every.length + 2);
  for (const name of ['UB Esports Welcome Week', 'Lambda Theta Phi Smash Tournament!']) {
    assert.match(rowOf(online, name), />one-off</);
    assert.doesNotMatch(rowOf(online, name), />on week<|>off week</);
    assert.equal(rowOf(every, name), undefined);
  }
  // start.gg's flag decides, whatever the name says: their pages call these online tournaments
  assert.equal(rowOf(offline, 'UB Smash Offline #1'), undefined);
  assert.ok(rowOf(online, 'UB Smash Offline #1'));
  assert.ok(rowOf(offline, 'Smash Royale #1 - UB Smash Club'));
  assert.equal(rowOf(offline, 'UB Playing Melee #0'), undefined);
  assert.equal(rowOf(offline, 'UB Smash Ultimate Singles ONLINE #1'), undefined);
  assert.equal(rowOf(online, 'UB Playing Melee #0'), undefined);
  assert.ok(rowOf(online, 'UB Smash Ultimate Singles ONLINE #1'));
  assert.ok(rowOf(online, 'UB Smash Winter 2021 ONLINE #5 (DOUBLES EDITION)'));
  assert.equal(rowOf(online, 'Smash Royale #1 - UB Smash Club'), undefined);
  // marked where it's mixed in with the rest
  assert.match(rowOf(every, 'UB Smash Ultimate Singles ONLINE #1'), />online</);
  assert.match(rowOf(every, 'UB Smash Offline #1'), />online</);
});

test('melee gets its own view, numbered royales and melee-only nights together', async () => {
  const rows = await royaleRows('melee.html');
  for (const name of ['UB Playing Melee #0', 'Midweek Melee at UB #2', 'Melee @ UB Smash Club #1 - The Return', 'SMASH ROYALE #48']) assert.ok(rowOf(rows, name), name);
  assert.equal(rowOf(rows, 'Smash Royale #1 - UB Smash Club'), undefined);
  assert.match(await royaleCard('melee.html', 'winners'), /Most Melee wins/);
  assert.equal(await royaleCard('melee.html', 'cross'), null);
  assert.equal(await royaleCard('melee.html', 'redemption'), null);
  assert.doesNotMatch(await royalePage('melee.html'), /Generate the full Smash Ultimate/);
});

test('the casual one-offs stay separate from every other view, but for online nights on the online view', async () => {
  const { readFileSync } = await import('node:fs');
  const oneOffs = JSON.parse(readFileSync('research_notes/ub-smash-royale/one-offs/nights.json', 'utf8'));
  const rows = await royaleRows('one-offs.html');
  assert.ok(oneOffs.length >= 8);
  // other groups ran these, so they're neither an on week nor an off week, in the saved records or on the page
  assert.ok(oneOffs.every((night) => night.week === 'oneoff'));
  const done = JSON.parse(readFileSync('research_notes/ub-smash-royale/one-offs/done.json', 'utf8'));
  assert.ok(Object.values(done).every((week) => week === 'oneoff' || week === 'nothing to save'));
  for (const { name } of oneOffs) {
    assert.ok(rowOf(rows, name), name);
    assert.doesNotMatch(rowOf(rows, name), />on week<|>off week</, name);
    for (const view of ROYALE_VIEWS.filter((each) => each !== 'one-offs.html' && each !== 'online.html')) assert.equal(rowOf(await royaleRows(view), name), undefined, `${name} on ${view}`);
  }
  assert.equal(await royaleCard('one-offs.html', 'cross'), null);
  const pre = JSON.parse(readFileSync('research_notes/ub-smash-royale/pre-rebrand/nights.json', 'utf8'));
  const ids = new Set(oneOffs.map((night) => night.id));
  assert.ok(!pre.some((night) => ids.has(night.id)));
});

test('the slim misc page keeps its explainer and bracket lists without attendance charts', async () => {
  const html = await royalePage('one-offs.html');
  for (const id of ['about', 'recent', 'all']) assert.match(html, new RegExp(`id="${id}"`), id);
  // no winner ranking for a handful of casual nights, and NASB is on its own page
  for (const id of ['att', 'crowds', 'misc-brackets', 'winners']) assert.doesNotMatch(html, new RegExp(`id="${id}"`), id);
  assert.doesNotMatch(html, /Nickelodeon/);
  for (const id of ['season', 'form', 'upsets', 'rivals', 'attended', 'returns', 'churn', 'characters', 'matchups', 'location', 'runs']) {
    assert.doesNotMatch(html, new RegExp(`id="${id}"`), id);
  }
  const nav = html.match(/<nav class="side">([\s\S]*?)<\/nav>/)[1];
  // the map is the only thing under Attendance here, and its data is gitignored, so a checkout without it has no map
  const mapped = existsSync('research_notes/player-locations.json') ? ['Attendance'] : [];
  assert.deepEqual([...nav.matchAll(/<span class="navhead">([^<]+)/g)].map((m) => m[1]), ['Tournaments', ...mapped, 'About']);
});

test('the NASB page keeps its own numbers, explainer and bracket list, without the other sections', async () => {
  const html = await royalePage('nasb.html');
  // its banner counts NASB, not the casual tournaments the page's folder holds
  const tiles = bannerTiles(html);
  assert.deepEqual(Object.keys(tiles), ['Brackets played', 'Unique players', 'Entries', 'Most wins', 'Biggest bracket', 'Dates']);
  assert.notDeepEqual(tiles, bannerTiles(await royalePage('one-offs.html')));
  assert.match(tiles['Unique players'], /^~\d/);
  for (const id of ['about', 'misc-brackets', 'nasb-stats']) assert.match(html, new RegExp(`id="${id}"`), id);
  for (const id of ['winners', 'doubles', 'recent', 'all', 'att', 'crowds', 'season', 'form', 'upsets', 'rivals', 'attended', 'returns', 'churn', 'characters', 'matchups', 'location', 'runs', 'charhistory', 'redemption', 'sides', 'cross', 'melee']) {
    assert.doesNotMatch(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /Nickelodeon All-Star Brawl/);
  assert.match(html, /<body data-view="nasb">/);
  assert.match(html, /<span class="on" style="background:#c2410c;border-color:#c2410c" aria-current="page">NASB<\/span>/);
  assert.doesNotMatch(html, /On weeks|off weeks/i);
  const nav = html.match(/<nav class="side">([\s\S]*?)<\/nav>/)[1];
  const mapped = existsSync('research_notes/player-locations.json') ? ['Attendance'] : [];
  assert.deepEqual([...nav.matchAll(/<span class="navhead">([^<]+)/g)].map((m) => m[1]), ['NASB brackets', ...mapped, 'About']);
});

test('unique lifetime players read as a best guess everywhere they show', async () => {
  const { readFileSync } = await import('node:fs');
  for (const file of ['monday-night-smashball/index.html', 'monday-night-smashball/melee.html', ...ROYALE_VIEWS.map((view) => `ub-smash-royale/${view}`)]) {
    const html = readFileSync(file, 'utf8');
    // the explanation lives on the popup, and the page itself only shows the ~
    assert.match(html, /The player count is a best guess/, file);
    assert.doesNotMatch(html.replace(/<script[\s\S]*?<\/script>/g, ''), /best guess/, file);
    const [, value] = Object.entries(bannerTiles(html)).find(([label]) => /unique/i.test(label));
    assert.match(value, /^~[\d,]+$/, file);
  }
  const index = await royalePage('index.html');
  // the home page's number counts all of UB Smash, and this card counts less, so it says what it counts
  assert.match(index, /Growth and return rates \(~[\d,]+ players at on-week and off-week events\)/);
  assert.match(await royalePage('on-weeks.html'), /Growth and return rates \(~[\d,]+ unique lifetime players\)/);
  assert.match(index, /data-stat="uniqueEntrants">~[\d,]+</);
  assert.match(readFileSync('web/app.js', 'utf8'), /tile\('Unique lifetime players', `~\$\{/);
  assert.match(readFileSync('web/app.js', 'utf8'), /The player count is a best guess/);
  assert.doesNotMatch(readFileSync('web/index.html', 'utf8'), /best guess/);
  // the both-series card only says who's on it
  assert.match(index, /matched by start\.gg account\.<\/small>/);
  assert.doesNotMatch(index, /Wins and top 8s are Ultimate Singles|have won an event in either one|cross-series\.json<\/code>/);
  assert.match(readFileSync('ub-smash-royale/README.md', 'utf8'), /Unique lifetime players: ~[\d,]+, a best guess/);
  assert.match(readFileSync('monday-night-smashball/README.md', 'utf8'), /Unique lifetime players: ~[\d,]+, a best guess/);
});

// what the top of a page says, by label. the home page's banner leaves out what the numbers card above it says
function bannerTiles(html) {
  const tilesIn = (box) => Object.fromEntries([...box.matchAll(/<span>([^<]+)<\/span><b>([^<]*)<\/b>/g)].map((m) => [m[1], m[2]]));
  const numbers = tilesIn(html.match(/<div class="viewtiles numbertiles">([\s\S]*?)<\/div>/)?.[1] ?? '');
  const banner = tilesIn(html.match(/<div class="viewtiles">([\s\S]*?)<\/div>\s*<p class="viewnote"/)[1]);
  return { ...(numbers['Events held'] ? { Events: numbers['Events held'], Sets: numbers['Sets played'], 'Unique lifetime players': numbers['Unique lifetime players'] } : {}), ...banner };
}

test('a banner counts its own view, so on weeks plus off weeks add up to both', async () => {
  const number = (text) => Number(String(text).replace(/[^\d]/g, ''));
  const wins = (text) => Number(String(text).match(/\((\d+)\)/)[1]);
  for (const [both, on, off] of [['index.html', 'on-weeks.html', 'off-weeks.html'], ['offline.html', 'offline-on-weeks.html', 'offline-off-weeks.html'], ['royale.html', 'royale-on-weeks.html', 'royale-off-weeks.html']]) {
    const [all, ons, offs] = await Promise.all([both, on, off].map(async (view) => bannerTiles(await royalePage(view))));
    // the home page counts all of UB Smash, so it's those two and then Melee-only events and Misc. Events
    const home = both === 'index.html';
    if (home) assert.ok(number(all.Sets) > number(ons.Sets) + number(offs.Sets), `${both} sets`);
    else assert.equal(number(all.Sets), number(ons.Sets) + number(offs.Sets), `${both} sets`);
    assert.ok(number(all.Events) >= Math.max(number(ons.Events), number(offs.Events)) && (home || number(all.Events) <= number(ons.Events) + number(offs.Events)), `${both} events`);
    const [p, pn, pf] = [all, ons, offs].map((t) => number(t['Unique lifetime players']));
    assert.ok(p > Math.max(pn, pf) && (home || p <= pn + pf), `${both} players`);
    assert.ok(wins(all['Most wins']) >= Math.max(wins(ons['Most wins']), wins(offs['Most wins'])), `${both} wins`);
    assert.equal(number(all['Largest Attendance']), Math.max(number(ons['Largest Attendance']), number(offs['Largest Attendance'])), `${both} largest`);
    // the bug this guards: Sets and Most wins stood still when off weeks came in
    for (const label of ['Events', 'Unique lifetime players', 'Sets', 'Most wins']) assert.notEqual(all[label], ons[label], `${both} ${label}`);
  }
});

test('all of UB Smash has a by-the-numbers card, and brackets pass events since each game is its own', async () => {
  const html = await royalePage('index.html');
  const start = html.indexOf('id="numbers"');
  const card = html.slice(start, html.indexOf('id="viewswitch"', start));
  const tiles = Object.fromEntries([...card.matchAll(/<span>([^<]+)<\/span><b>([^<]*)<\/b>/g)].map((m) => [m[1], Number(m[2].replace(/[^\d]/g, ''))]));
  assert.ok(tiles['Brackets run'] > tiles['Events held'], 'brackets pass events');
  // the banner under it doesn't say the same numbers again
  const banner = html.match(/<div class="viewtiles">([\s\S]*?)<\/div>\s*<p class="viewnote"/)[1];
  for (const label of ['Events', 'Unique lifetime players', 'Sets']) assert.doesNotMatch(banner, new RegExp(`<span>${label}</span>`), label);
  // an event is the unit, so there's no separate count of tournaments
  assert.equal(tiles['Tournaments on start.gg'], undefined);
  // every number on it opens what it counts
  assert.equal((card.match(/<button type="button" class="viewtile clickable" data-k="/g) ?? []).length, 7);
  assert.doesNotMatch(card, /<div class="viewtile">/);
  // why they don't match each other, or the cards below, in the note under them
  assert.match(card, /Two tournaments on the same date count as one event/);
  assert.match(card, /which is why there are more brackets than events/);
  assert.match(card, /Click a number to see what's in it\./);
  assert.doesNotMatch(card, /further down only count/);
  assert.match(card, /Unique lifetime players<\/span><b>~/);
  for (const view of ROYALE_VIEWS.filter((each) => each !== 'index.html')) assert.equal(await royaleCard(view, 'numbers'), null, view);
  // the running count on the series chart goes by the same rule
  const tally = Object.fromEntries([...html.slice(html.indexOf('id="runs-tally"'), html.indexOf('</dl>', html.indexOf('id="runs-tally"'))).matchAll(/<dt>([^<]+)<\/dt><dd data-stat="[^"]+">([^<]*)</g)].map((m) => [m[1], Number(m[2].replace(/[^\d]/g, ''))]));
  assert.ok(tally.Brackets > tally.Events, 'brackets pass events on the timeline');
  // the same count as the chart's totals, which finish on all of it, nights off the chart too
  assert.deepEqual([tally.Events, tally.Brackets, tally['Recorded sets'], tally['Games played'], tally['Unique lifetime players']],
    [tiles['Events held'], tiles['Brackets run'], tiles['Sets played'], tiles['Games played'], tiles['Unique lifetime players']]);
  assert.doesNotMatch(card, /<td>/);
  // the chart's own notes are gone: the options and marks say it
  assert.doesNotMatch(html, /Press Play to watch it|started the count over|Melee is only on this chart/);
  function number(text) { return Number(String(text).replace(/[^\d]/g, '')); }
});

test('every view\'s running totals finish on the numbers at the top of it', async () => {
  const number = (text) => Number(String(text).replace(/[^\d]/g, ''));
  let checked = 0;
  for (const view of ROYALE_VIEWS) {
    const html = await royalePage(view);
    const tally = Object.fromEntries([...html.slice(html.indexOf('id="runs-tally"'), html.indexOf('</dl>', html.indexOf('id="runs-tally"'))).matchAll(/<dt>([^<]+)<\/dt><dd data-stat="[^"]+">([^<]*)</g)].map((m) => [m[1], number(m[2])]));
    if (!Object.keys(tally).length) continue;
    checked++;
    const banner = bannerTiles(html);
    assert.equal(tally.Events, number(banner.Events), `${view} events`);
    assert.equal(tally['Unique lifetime players'], number(banner['Unique lifetime players']), `${view} players`);
    assert.equal(tally['Recorded sets'], number(banner.Sets), `${view} sets`);
  }
  assert.ok(checked >= 8, 'most views have running totals');
});

test('a page counts events and never a separate number of tournaments', async () => {
  const { readFileSync } = await import('node:fs');
  for (const file of ['monday-night-smashball/index.html', 'monday-night-smashball/melee.html', ...ROYALE_VIEWS.filter((view) => view !== 'nasb.html').map((view) => `ub-smash-royale/${view}`)]) {
    const shown = readFileSync(file, 'utf8').replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.deepEqual([...shown.matchAll(/\b[\d,]+ (?:source )?tournaments?\b/g)].map((m) => m[0]), [], file);
    const events = Number(bannerTiles(readFileSync(file, 'utf8')).Events.replace(/[^\d]/g, ''));
    assert.ok(shown.includes(`: ${events} event`), `${file} tab title`);
  }
});

test('the hub says what each series\' home page says', async () => {
  const { readFileSync } = await import('node:fs');
  const number = (text) => Number(String(text).replace(/[^\d]/g, ''));
  const bundle = JSON.parse(readFileSync('web/data/buffalo.json', 'utf8'));
  for (const [slug, file] of [['ub-smash-royale', 'ub-smash-royale/index.html'], ['monday-night-smashball', 'monday-night-smashball/index.html']]) {
    const series = bundle.series.find((each) => each.slug === slug);
    const banner = bannerTiles(readFileSync(file, 'utf8'));
    assert.equal(series.nights, number(banner.Events), `${slug} events`);
    assert.equal(series.distinctPlayers, number(banner['Unique lifetime players']), `${slug} players`);
  }
});

test('the both-series card names the two the same way on each series\' page', async () => {
  const { readFileSync } = await import('node:fs');
  const line = 'Everyone who\'s played both University at Buffalo Smash and Monday Night SmashBall (Buffalo\'s current local tournament not affiliated with UB), matched by start.gg account.';
  for (const file of ['ub-smash-royale/index.html', 'ub-smash-royale/royale.html', 'monday-night-smashball/index.html']) assert.ok(readFileSync(file, 'utf8').includes(line), file);
});

test('the one character card is always open, carries each character view, and says coverage once', async () => {
  const html = await royalePage('index.html');
  const card = await royaleCard('index.html', 'characters');
  assert.match(card, /Most games played[\s\S]*Matchup matrix[\s\S]*Characters over time/);
  assert.equal((card.match(/Character reporting is VERY THIN/g) ?? []).length, 1);
  assert.doesNotMatch(card, /<details>|Show the character stats|Show the matchups|Show characters over time|matrix-toggle/);
  assert.equal(await royaleCard('index.html', 'matchups'), null);
  assert.equal(await royaleCard('index.html', 'charhistory'), null);
  assert.doesNotMatch(card, /The whole dataset|row character stays pinned|Random Character is not in here|matchups\.json/);
  assert.match(html, /On weeks are the more legit tournaments, the regular competitive 1v1 ranked events/);
  assert.match(html, /Off weeks are the fun events in between, with stuff like/);
});

test('the upsets card keeps notable upsets and first wins, without the favourites summary or spread table', async () => {
  for (const view of ['index.html', 'royale.html', 'melee.html']) {
    const card = await royaleCard(view, 'upsets');
    assert.match(card, /Upsets and new champions/, view);
    assert.match(card, /Notable upsets/, view);
    assert.match(card, /First tournament wins/, view);
    assert.doesNotMatch(card, /Favourites, upsets|The favourite won|favourite is whoever|Tournament-win spread|Top share|First-time champs/, view);
  }
});

test('the series pages have no built-on line at the bottom', async () => {
  for (const view of ROYALE_VIEWS) assert.doesNotMatch(await royalePage(view), /Built \d{4}-\d{2}-\d{2}|raw numbers in <code>|class="pagefoot"/, view);
  const { readFileSync } = await import('node:fs');
  for (const file of ['monday-night-smashball/index.html', 'monday-night-smashball/melee.html']) assert.doesNotMatch(readFileSync(file, 'utf8'), /Built \d{4}-\d{2}-\d{2}|raw numbers in <code>/, file);
});

test('the location card goes straight to its tables', async () => {
  for (const view of ['index.html', 'melee.html']) {
    const location = await royaleCard(view, 'location');
    assert.doesNotMatch(location, /Where the club played|The usual home moved|has been the usual home/, view);
    assert.match(location, /Events per venue/, view);
  }
});

test('phone styles keep iOS from zooming and every tile and tap in reach', () => {
  const phone = CSS_EXTRA.slice(CSS_EXTRA.indexOf('@media (max-width:640px)'));
  // iOS zooms the page when a box under 16px is tapped
  assert.match(phone, /\.playspeed select\{font-size:16px\}/);
  assert.match(phone, /\.tablefilter,\.picker\{font-size:16px\}/);
  assert.match(phone, /\.viewtiles>:last-child:nth-child\(3n\+1\)\{grid-column:1\/-1\}/);
  assert.match(CSS_EXTRA, /@media \(pointer:coarse\)\{svg:has\(\.dot\)\{cursor:pointer\}\}/);
  assert.match(clientModal({}), /\(pointer:coarse\)/);
});

test('the redemption card says what redemption means', async () => {
  assert.match(await royaleCard('index.html', 'redemption'), /Redemption is another name for an amateur bracket/);
});

test('only a page with on and off weeks labels a night\'s week', async () => {
  const { readFileSync } = await import('node:fs');
  for (const file of ['ub-smash-royale/one-offs.html', 'ub-smash-royale/melee.html', 'monday-night-smashball/index.html', 'monday-night-smashball/melee.html']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /<span class="pill (onw|s)">(on|off) week</, file);
  }
  const royale = await royalePage('royale.html');
  assert.match(royale, /<span class="pill onw">on week</);
  assert.match(royale, /<span class="pill s">off week</);
});

test('each game\'s page shows only its own doubles', async () => {
  const { readFileSync } = await import('node:fs');
  const doublesOf = (html) => { const at = html.indexOf('id="doubles"'); return at < 0 ? '' : html.slice(at, html.indexOf('<div class="card"', at + 1)); };
  const mnsb = doublesOf(readFileSync('monday-night-smashball/index.html', 'utf8')), mnsbMelee = doublesOf(readFileSync('monday-night-smashball/melee.html', 'utf8'));
  assert.match(mnsb, /<h3>Ultimate doubles<\/h3>/);
  assert.doesNotMatch(mnsb, /<h3>Melee doubles<\/h3>|Melee Doubles/);
  assert.match(mnsbMelee, /<h3>Melee doubles<\/h3>/);
  assert.doesNotMatch(mnsbMelee, /<h3>Ultimate doubles<\/h3>|YO DUBS/);
});

test('the runs table lists every ult run before every melee run, each in chronology', async () => {
  const html = await royalePage('index.html');
  const table = html.slice(html.indexOf('id="runs"'), html.indexOf('Average attendance by series'));
  const series = [...table.matchAll(/<td><span class="swatch (?:round|square)"[^>]*><\/span> ([^<]+)<\/td>/g)].map((m) => m[1]);
  assert.ok(series.length >= 2);
  const firstMelee = series.findIndex((name) => /melee/i.test(name));
  assert.ok(firstMelee > 0, 'a melee run is in the table');
  assert.ok(series.slice(firstMelee).every((name) => /melee/i.test(name)), 'everything after the first melee run is melee');
  assert.ok(series.slice(0, firstMelee).every((name) => !/melee/i.test(name)), 'everything before it is ult');
  // each block still runs oldest first
  const firsts = [...table.matchAll(/<td>(\d{4}-\d{2}-\d{2})<\/td>/g)].map((m) => m[1]);
  const ultFirsts = firsts.slice(0, firstMelee), meleeFirsts = firsts.slice(firstMelee);
  assert.deepEqual(ultFirsts, [...ultFirsts].sort());
  assert.deepEqual(meleeFirsts, [...meleeFirsts].sort());
});

test('chart dots preview their data on hover without a click', () => {
  assert.match(CLIENT_JS_UI, /svg \.dot/);
  assert.match(CLIENT_JS_UI, /mouseenter/);
  assert.match(CLIENT_JS_UI, /WININFO/);
  assert.match(CLIENT_JS_UI, /lineTip\.style\.display = 'block'/);
});

test('melee crowds count only the melee bracket, never the whole night', async () => {
  const { readFileSync } = await import('node:fs');
  const lists = [
    ...JSON.parse(readFileSync('research_notes/ub-smash-royale/attendance-melee.json', 'utf8')),
    ...JSON.parse(readFileSync('research_notes/ub-smash-royale/melee/attendance-melee.json', 'utf8')),
  ];
  const ids = new Map();
  for (const r of lists) {
    if (!ids.has(r.tournamentId)) ids.set(r.tournamentId, new Set());
    for (const e of r.entrants) for (const p of e.players ?? []) ids.get(r.tournamentId).add(p.id != null ? String(p.id) : 'name:' + (e.name ?? p.tag));
  }
  const nights = new Map();
  for (const f of ['research_notes/ub-smash-royale/melee/tournaments-events.json', 'research_notes/ub-smash-royale/tournaments-events.json']) {
    for (const t of JSON.parse(readFileSync(f, 'utf8'))) nights.set(t.slug, t.id);
  }
  let checked = 0;
  for (const row of await royaleRows('melee.html')) {
    const cells = [...row.matchAll(/<td>(.*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
    const id = nights.get(row.match(/start\.gg\/([^"]+)/)[1]);
    if (id == null || !ids.has(id)) continue;
    // a shared night lists its melee entrants, not everyone start.gg counted
    assert.equal(Number(cells[2]), ids.get(id).size, cells[1]);
    checked++;
  }
  assert.ok(checked > 5);
});

test('the about card states the source without repeating biggest-event or winner summaries', async () => {
  for (const view of ['index.html', 'melee.html', 'one-offs.html']) {
    const card = await royaleCard(view, 'about');
    assert.ok(card, `about on ${view}`);
    assert.match(card, /comes from start\.gg/i);
  }
  assert.doesNotMatch(await royaleCard('index.html', 'about'), /Biggest event|Most tournament wins:/);
});

test('the page groups its cards under sections in the menu and on the page, in the same order', async () => {
  const html = await royalePage('index.html');
  const nav = html.match(/<nav class="side">([\s\S]*?)<\/nav>/)[1];
  assert.deepEqual([...nav.matchAll(/<span class="navhead">([^<]+)/g)].map((m) => m[1]), ['By the numbers', 'History', 'Attendance', 'Winners', 'Characters', 'Competition', 'Community', 'Full List', 'About']);
  // no two links read the same
  const labels = [...nav.matchAll(/<a href="#\w+">([^<]+)/g)].map((m) => m[1]);
  assert.equal(new Set(labels).size, labels.length);
  assert.deepEqual([...html.matchAll(/<div class="sectionhead">([^<]+)/g)].map((m) => m[1]), ['History', 'Attendance', 'Winners', 'Characters', 'Competition', 'Community', 'Full List', 'About']);
  // the whole-history card sits above the view options, outside the sections, with its menu link intact
  assert.ok(html.indexOf('id="numbers"') !== -1 && html.indexOf('id="numbers"') < html.indexOf('id="viewswitch"'), 'numbers above the controls');
  assert.match(nav, /Viewing<\/small>All of UB Smash · On and off weeks/);
  const inNav = [...nav.matchAll(/<a href="#(\w+)">/g)].map((m) => m[1]);
  const onPage = [...html.matchAll(/<div class="card" id="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(inNav, onPage);
  assert.match(nav, /navhead">History<\/span>\s*<a href="#runs">[^<]+<\/a>\s*<span class="navhead">Attendance<\/span>[\s\S]*navhead">Characters<\/span>\s*<a href="#characters">Characters<\/a>\s*<span class="navhead">Competition/);
  assert.doesNotMatch(nav, /#matchups|#charhistory/);
  // who came back reads right after how many came, in Attendance and not Community
  const attendance = nav.slice(nav.indexOf('>Attendance<'), nav.indexOf('>Winners<'));
  assert.match(attendance, /href="#crowds">[^<]+<\/a>\s*<a href="#returns">[^<]+<\/a>\s*<a href="#churn">/);
  assert.doesNotMatch(nav.slice(nav.indexOf('>Community<')), /#returns|#churn/);
  assert.equal(new Set(inNav).size, inNav.length);
});

test('dropped columns stay off every page, and each table\'s rows still line up with its headers', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const pages = ['ub-smash-royale', 'monday-night-smashball'].flatMap((dir) => readdirSync(dir).filter((file) => file.endsWith('.html')).map((file) => `${dir}/${file}`));
  assert.ok(pages.length > 10);
  // one table, cut at a marker: its header cells and the cell count of every row
  const shape = (html, from) => {
    const start = html.indexOf(from);
    if (start < 0) return null;
    const table = html.slice(start, html.indexOf('</table>', start));
    return { heads: [...table.matchAll(/<th\b[^>]*>([^<]*)/g)].map((m) => m[1]), rows: [...table.matchAll(/<tr[^>]*><td[\s\S]*?<\/tr>/g)].map((m) => m[0].match(/<td\b/g).length) };
  };
  const tables = [
    ['id="form-tbl"', ['#', 'Player', 'Events', 'Top 8s', 'Top-8 rate']],
    ['<h3>First tournament wins</h3>', ['Date', 'Champion']],
    ['id="attended-tbl"', ['#', 'Player', 'Events', 'Aliases']],
    ['<div class="card" id="redemption"', ['#', 'Player', 'Redemption wins', 'Top 8s']],
  ];
  const found = new Set();
  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    for (const [from, heads] of tables) {
      const table = shape(html, from);
      if (!table) continue;
      found.add(from);
      assert.deepEqual(table.heads, heads, `${page} ${from}`);
      for (const cells of table.rows) assert.equal(cells, heads.length, `${page} ${from}`);
    }
    // the cross-series table's event columns follow the series, so only its wins are pinned
    const cross = shape(html, 'id="cross-tbl"');
    if (cross) {
      found.add('cross');
      assert.deepEqual(cross.heads.filter((head) => /wins/i.test(head)), ['Total wins'], page);
      for (const cells of cross.rows) assert.equal(cells, cross.heads.length, page);
    }
  }
  // each of these has to turn up somewhere, or this checks nothing
  assert.equal(found.size, tables.length + 1);
});

test('KingCoreyFTW keeps his name on every page, with AnneHathawayFan among his aliases and his other accounts folded in', async () => {
  const { readFileSync } = await import('node:fs');
  for (const page of ['ub-smash-royale/index.html', 'monday-night-smashball/index.html']) {
    const html = readFileSync(page, 'utf8');
    const table = html.slice(html.indexOf('id="attended-tbl"'), html.indexOf('</table>', html.indexOf('id="attended-tbl"')));
    assert.match(table, /<td>KingCoreyFTW \/ Corey \/ AnneHathawayFan<\/td>/, page);
    // no separate row for the same person, and the name he had for one night doesn't rename him
    assert.doesNotMatch(table, />(GetPlucked|AnneHathawayFan100)</, page);
    assert.doesNotMatch(html, /AnneHathawayFan100<\/a>/, page);
  }
  const hub = JSON.parse(readFileSync('web/data/buffalo.json', 'utf8'));
  const corey = hub.players.filter((p) => ['989934', '2982999', '3703656'].includes(String(p.id)));
  assert.deepEqual(corey.map((p) => [String(p.id), p.tag]), [['989934', 'KingCoreyFTW']]);
});

test('the series that was renamed for not reading like a game says so wherever it names the series', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  for (const file of readdirSync('ub-smash-royale').filter((each) => each.endsWith('.html'))) {
    const box = readFileSync(`ub-smash-royale/${file}`, 'utf8').match(/<div class="viewswitch"[\s\S]*?<div class="viewtiles">/)?.[0] ?? '';
    assert.doesNotMatch(box, /Smash Royale(?! Series)/, file);
    assert.match(box, /Smash Royale Series/, file);
  }
});

test('rivalries sit at the top of Competition, above Consistency, ranked by total sets between the pair', async () => {
  const { readFileSync } = await import('node:fs');
  for (const page of ['ub-smash-royale/index.html', 'monday-night-smashball/index.html']) {
    const html = readFileSync(page, 'utf8');
    const nav = html.match(/<nav class="side">([\s\S]*?)<\/nav>/)[1];
    // under the Competition head, rivalries come before consistency and upsets
    const comp = nav.slice(nav.indexOf('>Competition<'));
    assert.ok(comp.indexOf('#rivals') !== -1 && comp.indexOf('#rivals') < comp.indexOf('#form') && comp.indexOf('#form') < comp.indexOf('#upsets'), `${page} nav`);
    // winners keeps no rivalries link anymore
    assert.doesNotMatch(nav.slice(nav.indexOf('>Winners<'), nav.indexOf('>Characters<')), /#rivals/, `${page} winners`);
    // same order on the page
    const head = html.indexOf('>Competition</div>');
    assert.ok(head !== -1 && head < html.indexOf('id="rivals"') && html.indexOf('id="rivals"') < html.indexOf('id="form"'), `${page} order`);
    // the sets column runs highest first
    const table = html.slice(html.indexOf('id="rivals-tbl"'), html.indexOf('</table>', html.indexOf('id="rivals-tbl"')));
    const sets = [...table.matchAll(/<td>(?:<button[^>]*>)?(\d+)(?:<\/button>)?<\/td>\s*<td data-v="/g)].map((m) => Number(m[1]));
    assert.ok(sets.length >= 2, `${page} has ranked rows`);
    assert.deepEqual(sets, [...sets].sort((a, b) => b - a), `${page} sets rank highest first`);
  }
});

test('MNSB splits Ultimate and Melee into their own views behind one toggle', async () => {
  const { readFileSync } = await import('node:fs');
  const page = (file) => readFileSync(`monday-night-smashball/${file}`, 'utf8');
  const options = (file) => {
    const box = page(file).match(/<div class="viewswitch"[\s\S]*?<div class="viewtiles">/)[0];
    return {
      on: [...box.matchAll(/<span class="on"[^>]*>([^<]+)/g)].map((m) => m[1]),
      to: Object.fromEntries([...box.matchAll(/<a href="([^"]+)">([^<]+)/g)].map((m) => [m[2], m[1]])),
    };
  };
  // one row, pressing it swaps the game and keeps nothing else
  const index = await options('index.html');
  assert.deepEqual(index.on, ['Ultimate']);
  assert.equal(index.to['Melee'], 'melee.html');
  const melee = await options('melee.html');
  assert.deepEqual(melee.on, ['Melee']);
  assert.equal(melee.to['Ultimate'], 'index.html');
  // the melee page counts melee brackets only, with no both-series or ultimate side cards
  assert.match(page('melee.html'), /Most Melee wins/);
  assert.equal(page('melee.html').indexOf('id="cross"'), -1);
  assert.equal(page('melee.html').indexOf('id="sides"'), -1);
  assert.equal(page('melee.html').indexOf('id="melee"'), -1);
  assert.ok(page('index.html').includes('id="melee"'));
  // about sits last on both
  for (const file of ['index.html', 'melee.html']) {
    const nav = page(file).match(/<nav class="side">([\s\S]*?)<\/nav>/)[1];
    const heads = [...nav.matchAll(/<span class="navhead">([^<]+)/g)].map((m) => m[1]);
    assert.equal(heads.at(-1), 'About', file);
  }
});

test('entering more than one event, or two tournaments the same evening, counts a person once', async () => {
  const { attendanceNights, nightsAttended } = await import('../series/shared/compute.mjs');
  const entrants = (...ids) => ids.map((id) => ({ name: id, players: [{ id, tag: id }] }));
  const DAY = 86400;
  const tournaments = [{ id: 1, name: 'Club', startAt: 100 * DAY, numAttendees: 5 }, { id: 2, name: 'Melee next door', startAt: 100 * DAY + 60, numAttendees: 3 }, { id: 3, name: 'Next week', startAt: 107 * DAY, numAttendees: 2 }];
  const dayOf = (at) => Math.floor(at / DAY);
  const rows = [{ tournamentId: 1, eventId: 11, entrants: entrants('a', 'b', 'c') }, { tournamentId: 2, eventId: 12, entrants: entrants('a', 'd') }, { tournamentId: 3, eventId: 13, entrants: entrants('a') }];
  const start = new Map(tournaments.map((t) => [t.id, t.startAt]));
  const nights = nightsAttended(rows, [], (id) => dayOf(start.get(id)));
  assert.equal(nights.length, 2);
  const crowds = attendanceNights(tournaments, rows, dayOf);
  // 5 and 3 with one person at both, and the biggest stands for the night
  assert.deepEqual(crowds.map((t) => [t.id, t.numAttendees, t.name]), [[1, 7, 'Club + Melee next door'], [3, 2, 'Next week']]);
  // one tournament alone keeps start.gg's number, with people it has no list for
  assert.equal(attendanceNights([tournaments[2]], [], dayOf)[0], tournaments[2]);
  // melee and ultimate in one tournament were already one night
  assert.equal(nightsAttended([rows[0]], [{ tournamentId: 1, entrants: entrants('a') }]).length, 1);

  // and on the real pages: nobody has more nights than there are dates, and the shared dates add up
  const html = await royalePage('index.html');
  // melee has its own page now, so the ultimate pages have no shared dates left
  assert.doesNotMatch(await royaleCard('index.html', 'att'), /events from/);
  // this view has no shared dates, so it reads as it always did
  assert.doesNotMatch(await royaleCard('royale.html', 'att'), /events from/);
  assert.equal(rowOf(await royaleRows('index.html'), 'UB Playing Melee #5'), undefined);
  assert.ok(html.length > 0);
});

test('the menu scrolls instead of wrapping out of sight, and a phone gets a bar that stays on screen', async () => {
  const html = await royalePage('index.html');
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  // a tall wrapped column runs off the side, where nothing can scroll to it
  assert.match(css, /nav\.side\{flex-direction:column;flex-wrap:nowrap;[^}]*max-height:[^}]*overflow:hidden auto/);
  assert.match(css, /nav\.side,body\.nav-hidden nav\.side\{display:flex;flex-wrap:nowrap;[^}]*overflow-x:auto;position:sticky;top:0/);
  assert.match(html, /<a class="navtop" href="#viewswitch">Options<\/a>/);
  // the phone's link back to the options stays off the computer's menu, which has its own
  assert.match(css, /@media\(min-width:641px\)\{[^@]*nav\.side a\.navtop\{display:none\}/);
  // a phone gets its own chart with dots big enough to tap
  const chart = html.slice(html.indexOf('id="runs-chart"'), html.indexOf('</div></div>', html.indexOf('id="runs-chart"')));
  assert.match(chart, /class="chart-wide"[\s\S]*r="3\.5"[\s\S]*class="chart-narrow"[\s\S]*r="5"/);
});

test('a phone drops low-value columns so tables fit without scrolling sideways', async () => {
  const html = await royalePage('index.html');
  // runner-up finishes stay on desktop only; wins and top 8s stay on the phone
  assert.match(html, /<th class="lo">2nd<\/th>/);
  assert.match(html, /<th class="lo">7th<\/th>/);
  // monthly totals stay on desktop only; the average is the point on a phone
  assert.match(html, /<th class="lo">Total att\.<\/th>/);
});

test('character heads resolve per game with a plain-text fallback', async () => {
  const { charHead } = await import('../series/shared/page.mjs');
  assert.match(charHead('Ultimate', 'Fox'), /^<img class="chead" src="images\/chars\/[^"]+" alt="" loading="lazy">$/);
  assert.notEqual(charHead('Ultimate', 'Fox'), charHead('Melee', 'Fox'));
  assert.match(charHead('Ultimate', 'Random Character'), /<img class="chead"/);
  assert.equal(charHead('Ultimate', 'Nobody Here'), '');
});

test('a long bar list folds after its top 25, on one scale, with everyone still in the table', async () => {
  const html = await royalePage('index.html');
  const start = html.indexOf('id="attp-all"');
  const chart = html.slice(start, html.indexOf('id="attp-regular"'));
  const [shown, folded] = chart.split('<details class="morebars">');
  assert.equal((shown.match(/class="bar"/g) ?? []).length, 25);
  assert.match(folded, /<summary>Show all [\d,]+<\/summary>/);
  const widths = [...chart.matchAll(/\* (\d\.\d+)\)/g)].map((m) => Number(m[1]));
  assert.equal(widths[0], 1);
  assert.ok(widths[25] <= widths[24]);
  const rows = html.slice(html.indexOf('id="attended-tbl"'));
  assert.ok((rows.slice(0, rows.indexOf('</table>')).match(/<tr data-events/g) ?? []).length > 500);
});

test('bar rows keep a finger-sized click area past the visible fill', async () => {
  const { barList } = await import('../series/shared/charts.mjs');
  const html = barList([{ label: '1 event', value: 1 }, { label: '100 events', value: 100 }], { keyFn: (it) => 'h:' + it.label });
  // one width calc per row, shared by the fill and its hit overlay
  assert.match(html, /--w:calc\(\(100% - 4\.5em\) \* 0\.0100\)/);
  assert.match(html, /--w:calc\(\(100% - 4\.5em\) \* 1\.0000\)/);
  // the hit overlay carries the click data, never narrower than the 44px minimum
  const hits = [...html.matchAll(/<span class="bar-h clickable"([^>]*)><\/span>/g)];
  assert.equal(hits.length, 2);
  for (const [, attrs] of hits) assert.match(attrs, /data-x="[^"]+" data-y="[^"]+" data-k="h:/);
  assert.match(html, /--hit:44px/);
  assert.match(html, /<span class="bar-f" style="background:/);
});

test('the series card lists each run of numbers and plays them in date order', async () => {
  const html = await royalePage('index.html');
  const start = html.indexOf('id="runs"');
  const card = html.slice(start, html.indexOf('<div class="card"', start));
  for (const name of ['UB Smash Offline', 'UB Smash Club', 'Smash Royale Series', 'UB Playing Melee', 'Midweek Melee at UB']) assert.ok(card.includes(`${name}</td>`), name);
  const steps = JSON.parse(card.match(/const steps=(\[.*?\]\]),snapshots=/)[1]);
  const dates = steps.map((step) => step[2]);
  assert.deepEqual(dates, [...dates].sort());
  // a new series is flagged once, on its first night, even where two series overlap
  const resets = steps.filter((step) => step[4]);
  assert.equal(new Set(resets.map((step) => step[0] + step[2])).size, resets.length);
  assert.ok(resets.length >= 5);
  assert.ok(!steps[0][4]);
  assert.ok(resets.some((step) => step[0] === 'Smash Royale Series' && step[1] === 1));
  assert.ok(!steps.some((step) => step[0] === 'Smash Royale Series' && step[1] > 1 && step[4]));
  assert.equal(Number(card.match(/id="runs-slider" min="0" max="(\d+)"/)[1]), steps.length - 1);
});

test('over time compares the first real year with the newest and says what held', async () => {
  const { overTime, changedAndStayed, numberedRuns } = await import('../series/shared/history.mjs');
  const when = (year, month = 10) => Date.UTC(year, month - 1, 15, 23) / 1000;
  const night = (id, year, numAttendees, extra = {}) => ({ id, name: `Night #${id}`, startAt: when(year), numAttendees, venueAddress: 'Student Union, Buffalo', ...extra });
  const tournaments = [night(1, 2020, 10), night(2, 2020, 20), night(3, 2020, 30), night(4, 2023, 40, { venueAddress: '45 Lee Rd, Amherst' }), night(5, 2023, 50, { venueAddress: '45 Lee Rd, Amherst' }), night(6, 2023, 60, { venueAddress: '45 Lee Rd, Amherst' })];
  const list = (id, ...players) => ({ tournamentId: id, entrants: players.map((p) => ({ name: p, players: [{ id: p, tag: p }] })) });
  const rows = [list(1, 'a', 'b'), list(2, 'a', 'c'), list(3, 'a'), list(4, 'a', 'd'), list(5, 'd'), list(6, 'e')];
  const startAtOf = (r) => tournaments.find((t) => t.id === r.tournamentId).startAt;
  const win = (id, tag) => ({ startAt: tournaments.find((t) => t.id === id).startAt, standings: [{ placement: 1, name: tag, players: [{ id: tag, tag }] }] });
  const games = (name, count) => Array.from({ length: count }, () => ({ wChar: name, lChar: 'Mario' }));
  const charRows = [{ startAt: when(2020), games: games('Fox', 60) }, { startAt: when(2023), games: games('Sora', 60) }];
  const periodOf = (ts) => new Date(ts * 1000).getUTCFullYear();
  const over = overTime({ tournaments, rows, standings: [win(1, 'a'), win(2, 'a'), win(4, 'a'), win(5, 'a'), win(6, 'd')], charRows, periodOf, startAtOf });
  assert.deepEqual(over.years.map((y) => [y.period, y.nights, y.avgAttendance, y.players, y.newPlayers, y.topChamp.tag, y.home]), [
    [2020, 3, 20, 3, 3, 'a', 'Student Union'], [2023, 3, 50, 3, 2, 'a', '45 Lee Rd'],
  ]);
  assert.deepEqual(over.stillHere.map((c) => c.id), ['a']);
  assert.deepEqual(over.alwaysTop, ['Mario']);
  assert.equal(over.longest[0].id, 'a');
  const { changed, stayed } = changedAndStayed(over, String);
  assert.ok(changed.includes('Average attendance went from 20.0 in 2020 to 50.0 in 2023.'));
  assert.ok(changed.includes('The usual home moved from Student Union to 45 Lee Rd.'));
  assert.ok(changed.some((line) => /Played more now: Sora/.test(line)));
  assert.ok(stayed.includes('a won the most tournaments in 2 of 2 years.'));
  assert.ok(stayed.some((line) => /^1 player from 2020 still played in 2023, including a\.$/.test(line)));
  // one year has nothing to compare
  assert.deepEqual(changedAndStayed(overTime({ tournaments: tournaments.slice(0, 3), rows: [], periodOf, startAtOf }), String), { changed: [], stayed: [] });
  // a year still going isn't what the newest full one gets compared to, and a place can have a better name
  const running = overTime({ tournaments: [...tournaments, night(7, 2026, 1), night(8, 2026, 1), night(9, 2026, 1)], rows, periodOf, startAtOf, nowPeriod: 2026, homeNames: { '45 Lee Rd': 'The Commons' } });
  assert.equal(running.last.period, 2023);
  assert.equal(running.last.home, 'The Commons');
  assert.equal(running.years.at(-1).period, 2026);

  const runs = numberedRuns([
    { id: 1, name: 'Club #5', startAt: when(2020), numAttendees: 10 }, { id: 2, name: 'Club Finale', startAt: when(2021), numAttendees: 20 },
    { id: 3, name: 'Royale #1', startAt: when(2022), numAttendees: 30 }, { id: 4, name: 'Unrelated', startAt: when(2022), numAttendees: 40 },
    { id: 5, name: 'Week 2 of Things', startAt: when(2023), numAttendees: 5 },
  ], [{ name: 'Club', season: 'A', re: /club/i }, { name: 'Royale', season: 'B', re: /royale/i }, { name: 'Empty', season: 'C', re: /nothing/i }, { name: 'Things', season: 'D', re: /things/i, from: '2023-01-01' }]);
  assert.deepEqual(runs.map((run) => [run.name, run.nights.map((each) => each.number), run.count, run.avgAttendance]), [['Club', [5, 6], 2, 15], ['Royale', [1], 1, 30], ['Things', [2], 1, 5]]);
  // two nights sharing a name but for the number make a series of their own, and one alone doesn't
  const fresh = numberedRuns([
    { id: 1, name: 'New Weekly #1', startAt: when(2027), numAttendees: 10 }, { id: 2, name: 'New Weekly #2', startAt: when(2027), numAttendees: 20 }, { id: 3, name: 'Lonely #9', startAt: when(2027), numAttendees: 5 },
  ], []);
  assert.deepEqual(fresh.map((run) => [run.name, run.season, run.nights.map((each) => each.number)]), [['New Weekly', '2027', [1, 2]]]);
  // a game's name or a pot bonus in a title isn't the night's number. SF6 once read as #6, which dropped the MNSB chart for a night
  const { VIEWER } = await import('../series/configs.mjs');
  const titles = [
    'Monday Night Smashball @ Heart of The Game 66', 'Monday Night Smashball @ Heart of The Game ft. Ult, SF6', 'Monday Night Smashball @Heart of The Game 68 ft. Ult,Melee,SF6',
    'Monday Night SmashBall @HOTG #85 ft. Ult&SF6', 'SmashBall 146 Holiday Party $250 pot bonus!!!!', 'Monday Night SmashBall $100 pot bonus', 'Monday Night Smash Ball ft. SF6 148',
  ];
  const [smashball] = numberedRuns(titles.map((name, i) => ({ id: i, name, startAt: when(2024) + i, numAttendees: 10 })), VIEWER['monday-night-smashball'].numberedSeries);
  assert.deepEqual(smashball.nights.map((each) => each.number), [66, 67, 68, 85, 146, 147, 148]);
});

test('the built rivalries cards show only the ten most-played pairs with summed records', async () => {
  const { readFileSync } = await import('node:fs');
  const pages = ['monday-night-smashball/index.html', 'ub-smash-royale/index.html', 'ub-smash-royale/on-weeks.html', 'ub-smash-royale/royale.html', 'ub-smash-royale/royale-on-weeks.html'];
  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    const card = html.slice(html.indexOf('id="rivals"'), html.indexOf('</div>', html.indexOf('id="rivals-tbl"')));
    assert.match(card, /Top 10 most played Head-to-Heads/, page);
    assert.doesNotMatch(card, /rivals-switch|Search a player|show all|Character-reported only|Most played:/, page);
    assert.match(card, /Sets won<\/th><th>Games won<\/th>/, page);
    assert.equal((card.match(/<tr><td>\d+<\/td>/g) ?? []).length, 10, page);
  }
});

test('built pages expose global-history coverage and rank lower pregame chances first', async () => {
  const { readFileSync } = await import('node:fs');
  // the slim one-offs page and the NASB page keep no upsets card: 8 casual nights carry no favourites table
  for (const page of ['monday-night-smashball/index.html', 'monday-night-smashball/melee.html', ...ROYALE_VIEWS.filter((view) => view !== 'one-offs.html' && view !== 'nasb.html').map((view) => `ub-smash-royale/${view}`)]) {
    const html = readFileSync(page, 'utf8');
    assert.doesNotMatch(html, /haven't been back|lapsed-tbl/, page);
    assert.doesNotMatch(html, /Biggest upsets|Elo estimate|Bot estimate| Elo\)/, page);
    const table = html.slice(html.indexOf('<h3>Notable upsets</h3>'));
    // CI builds without the gitignored history, and the card says so instead of ranking anything
    if (!HAS_UPSET_HISTORY) {
      assert.match(table, /<h3>Notable upsets<\/h3><p>No global-history snapshot is saved for this view yet\.<\/p>/, page);
      continue;
    }
    // too little saved history to rank anything
    if (page.endsWith('melee.html') && table.includes('No upsets to show here yet')) {
      assert.match(table, /<h3>Notable upsets<\/h3><p>No upsets to show here yet\.<\/p>/, page);
      continue;
    }
    assert.doesNotMatch(table, /The biggest upsets out of|first main-bracket win|Redemption brackets do not count/, page);
    assert.doesNotMatch(table.slice(0, table.indexOf('<h3>First tournament wins')), /API-accessible|cached|snapshots|usual pregame model/, page);
    // winners and opponents only: no records, head-to-heads or pregame chances on the rows
    assert.match(table, /<th class="tx">Winner<\/th><th class="tx">Opponent<\/th>/, page);
    assert.doesNotMatch(table, /prior record|Prior H2H|Pregame prediction|>Loser</, page);
    const body = table.slice(0, table.indexOf('</table>'));
    const shown = (body.match(/<tr[ >]/g) ?? []).length - 1;
    assert.ok(shown >= 1 && shown <= 10, page);
  }
});

test('notable upsets stop at ten on every page, with no arrow to open more', { skip: !HAS_UPSET_HISTORY && 'needs the gitignored history snapshot' }, async () => {
  const { readFileSync } = await import('node:fs');
  const rowsIn = (file) => {
    const html = readFileSync(file, 'utf8');
    const list = html.slice(html.indexOf('<h3>Notable upsets</h3>'), html.indexOf('<h3>First tournament wins</h3>'));
    assert.doesNotMatch(list, /showmore|upset-more|Show \d+ more/, file);
    return (list.match(/<tr[ >]/g) ?? []).length - 1;
  };
  for (const file of ['monday-night-smashball/index.html', 'monday-night-smashball/melee.html', 'ub-smash-royale/index.html', 'ub-smash-royale/royale.html', 'ub-smash-royale/off-weeks.html', 'ub-smash-royale/online.html', 'ub-smash-royale/melee.html']) {
    const rows = rowsIn(file);
    assert.ok(rows >= 1 && rows <= 10, file);
  }
});

test('the hub has the UB Smash tab icon', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync('web/index.html', 'utf8'), /<link rel="icon" type="image\/svg\+xml" href="lib\/favicon\.svg">/);
  assert.equal(readFileSync('web/lib/favicon.svg', 'utf8'), readFileSync('ub-smash-royale/favicon.svg', 'utf8'));
});

test('every UB view has its own blue tab icon while MNSB keeps the shared picture', async () => {
  const { readFileSync } = await import('node:fs');
  const icon = readFileSync('ub-smash-royale/favicon.svg', 'utf8');
  for (const view of ROYALE_VIEWS) {
    const html = await royalePage(view);
    const encoded = html.match(/rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml;base64,([^"]+)"/);
    assert.ok(encoded, view);
    assert.equal(Buffer.from(encoded[1], 'base64').toString(), icon, view);
  }
  const mnsb = readFileSync('monday-night-smashball/index.html', 'utf8');
  const shared = mnsb.match(/rel="icon" type="image\/png" href="data:image\/png;base64,([^"]+)"/);
  assert.ok(shared);
  assert.deepEqual(Buffer.from(shared[1], 'base64'), readFileSync('series/shared/favicon.png'));
});

test('the hub keeps a second series win when that series has no entrant list for the player', () => {
  const players = unifyPlayers([
    { slug: 'a', entered: [{ id: '1', tag: 'Ann', events: 2 }], winners: [{ id: '1', tag: 'Ann', wins: 1, top8: 1 }] },
    { slug: 'b', entered: [], winners: [{ id: '1', tag: 'Ann', wins: 3, top8: 4 }] },
  ]);
  assert.equal(players.length, 1);
  assert.equal(players[0].totalEvents, 2);
  assert.equal(players[0].totalWins, 4);
  assert.equal(players[0].per.b.wins, 3);
});

test('numbered-series marks distinguish Ultimate circles from Melee squares and keep their colors', async () => {
  const { numberChart, runColor } = await import('../series/shared/history.mjs');
  const run = (name, id, startAt) => ({ name, nights: [{ id, startAt, number: 1, attendees: 5 }] });
  const { svg } = numberChart([run('Ultimate', 1, 10), run('Melee', 2, 20)]);
  assert.match(svg, /<circle[^>]+data-k="n:1"/);
  assert.match(svg, /<rect[^>]+data-k="n:2"/);
  assert.notEqual(runColor(0, 'Ultimate'), runColor(0, 'Melee'));
  assert.match(CLIENT_JS_UI, /querySelectorAll\('svg \.dot'\)/);
  assert.match(clientModal({}), /closest\?\.\('\.clickable, \.dot'\)/);
  for (const [view, theme] of Object.entries({ 'index.html': 'all', 'royale.html': 'royale', 'melee.html': 'melee', 'one-offs.html': 'oneoffs', 'nasb.html': 'nasb' })) {
    const html = await royalePage(view);
    assert.match(html, new RegExp(`<body data-view="${theme}">`));
    assert.ok(html.includes(`body[data-view="${theme}"].dark`));
  }
});

test('UB venue labels name the building, and a zip with nothing better says N/A', async () => {
  const location = await royaleCard('index.html', 'location');
  for (const label of ['Clemens Hall', 'Norton Hall', 'Student Union', 'Online']) assert.ok(location.includes(label), label);
  assert.doesNotMatch(location, /UB campus|N\/A/);
  assert.doesNotMatch(await royaleCard('melee.html', 'location'), /Mary Talbert Way</);
  // every venue cell opens the tournaments played there
  const index = await royalePage('index.html');
  assert.match(index, /data-k="v:/);
  assert.match(index, /data-k="vy:/);
  assert.doesNotMatch(location, /45 Lee Rd|170 Founders Prom|150 Mary Talbert Way|Mary Talbert Way #150/);
  const { VIEWER } = await import('../series/configs.mjs');
  const { overTime } = await import('../series/shared/history.mjs');
  const homeOf = (address) => overTime({ tournaments: [{ name: 'Club', startAt: 1, venueAddress: address }], rows: [], periodOf: () => 2020, homeNames: VIEWER['ub-smash-royale'].homeNames }).years[0].home;
  for (const address of ['150 Mary Talbert Way', 'Mary Talbert Way #150']) assert.equal(homeOf(address), 'Student Union');
  assert.equal(homeOf('Buffalo, NY 14260, USA'), 'N/A');
});

test('only an off-week night\'s real singles bracket joins the off-weeks layer', async () => {
  const { OFFWEEK_SINGLES_RE } = await import('../series/shared/scrape.mjs');
  for (const name of ['Ultimate Singles', 'Off Week Singles', 'Smash Ultimate']) assert.ok(OFFWEEK_SINGLES_RE.test(name), name);
  // the brackets those nights ran for fun, plus redemption and doubles, stay out
  for (const name of ['Redemption Bracket', 'Ultimate Randoms', 'Items 1v1', 'Squad Strike', 'SQUAD STRIKE', "Juan's Stupid Rules", 'Home Stage Advantage', 'Anything Goes', 'Heroes vs Villains', 'Ultimate Doubles', 'DOUBLES', 'Randittos']) {
    assert.ok(!OFFWEEK_SINGLES_RE.test(name), name);
  }
});
