import assert from 'node:assert/strict';
import test from 'node:test';
import { attendanceFlow, attendanceHistogram, attendanceRanking, bestWithoutTitle, charUsers, cumulativePlayers, crossSeries, favourites, headToHead, headToHeadSets, histogramBuckets, loyaltyTier, loyaltyTiers, matchupMatrix, nightsAttended, periodRetention, podiumRates, returnRates, seasonality, titleSpread, ULTIMATE_ROSTER, wilson, winnersFromStandings } from '../series/shared/compute.mjs';
import { growthLine, hbars, line } from '../series/shared/charts.mjs';
import { clientModal, CLIENT_JS_UI, CLIENT_JS_SORT, CSS_EXTRA, filterInput, pageFooter, scrollTable, seriesSwitcher } from '../series/shared/page.mjs';
import { unifyPlayers } from '../web/build.mjs';

const row = (eventId, startAt, ids) => ({
  eventId, tournamentId: eventId, startAt, entrants: ids.map((id) => ({ name: 'P' + id, players: [{ id, tag: 'P' + id }] })),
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
  assert.deepEqual(rates.stages.map((s) => s.stage), [1, 2, 3, 5, 10, 20]);
  assert.deepEqual(rates.stages.map((s) => s.players), [4, 3, 2, 1, 0, 0]);
  assert.equal(rates.stages[0].conversion, null);
  assert.equal(rates.stages[1].conversion, 3 / 4); // second-time rate
  assert.equal(rates.stages[2].conversion, 2 / 3); // third-time rate
  assert.equal(rates.stages[3].conversion, 1 / 2);
  assert.deepEqual(returnRates({}), { distinct: 0, totalEntries: 0, firstTimeRate: 0, stages: returnRates({}).stages });
});

test('loyalty tiers and histogram bucket every player exactly once', () => {
  const entered = [1, 2, 3, 5, 9, 10, 19, 20, 55].map((events) => ({ events }));
  assert.equal(loyaltyTier(1).label, 'One-timer');
  assert.equal(loyaltyTier(2).label, 'Returned');
  assert.equal(loyaltyTier(4).label, 'Recurring');
  assert.equal(loyaltyTier(9).label, 'Regular');
  assert.equal(loyaltyTier(19).label, 'Core');
  assert.equal(loyaltyTier(55).label, 'Loyalist');
  const tiers = loyaltyTiers(entered);
  assert.deepEqual(tiers.map((t) => t.players), [1, 1, 1, 2, 2, 2]);
  assert.equal(tiers.reduce((s, t) => s + t.players, 0), entered.length);
  assert.equal(tiers.reduce((s, t) => s + t.entries, 0), 124);
  assert.equal(tiers[5].pctEntries, (20 + 55) / 124);
  const hist = attendanceHistogram(entered);
  assert.equal(hist.reduce((s, b) => s + b.players, 0), entered.length);
  assert.deepEqual(hist.map((b) => [b.label, b.players]), [['1', 1], ['2', 1], ['3', 1], ['5', 1], ['6–9', 1], ['10–14', 1], ['15–19', 1], ['20–29', 1], ['50–55', 1]]);
  // every histogram bucket sits inside one tier, so its colour is that tier's
  for (const b of hist) assert.equal(b.color, loyaltyTier(b.min).color);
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

test('chart lines carry hover targets and their axis scale for the tooltip', () => {
  const svg = line([
    { startAt: 100, attendees: 10, name: 'One', date: '1970-01-01' },
    { startAt: 200, attendees: 30, name: 'Two', date: '1970-01-01' },
    { startAt: 300, attendees: 20, name: 'Three', date: '1970-01-01' },
  ]).svg;
  // every drawn line gets an invisible fat twin the mouse can actually hit,
  // labelled with its series so the tooltip can name it
  for (const series of ['attendance', 'average', 'straight-line trend (whole)', 'straight-line trend (1970)']) assert.ok(svg.includes(series), series);
  assert.match(svg, /class="hit"/);
  assert.match(svg, /data-x0="100"/);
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

test('best without title ranks winless players by podiums', () => {
  const rows = [
    { tournamentId: 1, startAt: 100, standings: [{ placement: 2, name: 'Bo', players: [{ id: 2, tag: 'Bo' }] }, { placement: 1, name: 'Ann', players: [{ id: 1, tag: 'Ann' }] }] },
    { tournamentId: 2, startAt: 200, standings: [{ placement: 1, name: 'Ann', players: [{ id: 1, tag: 'Ann' }] }, { placement: 3, name: 'Bo', players: [{ id: 2, tag: 'Bo' }] }, { placement: 4, name: 'Cy', players: [{ id: 3, tag: 'Cy' }] }] },
  ];
  const chasing = bestWithoutTitle(winnersFromStandings(rows), 10);
  assert.deepEqual(chasing.map((w) => w.tag), ['Bo', 'Cy']);
  assert.ok(chasing.every((w) => w.wins === 0));
  assert.equal(bestWithoutTitle(winnersFromStandings(rows), 1).length, 1);
});

test('new player analysis computes rivalries, podium rates and character samples', () => {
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
  const rates = podiumRates(standings, [row(1, 100, [1, 2]), row(2, 200, [1, 2, 3])]);
  assert.deepEqual(rates.map((p) => [p.tag, p.entered, p.top4, p.wins]), [['P2', 2, 2, 1], ['P1', 2, 1, 1], ['P3', 1, 0, 0]]);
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
  assert.deepEqual(titleSpread(results, () => 2026).map((r) => [r.nights, r.champions, r.firstTitles, r.favourite, r.upset]), [[3, 2, 2, 1, 1]]);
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
});

test('charts carry a viewBox so small screens scale them instead of scrolling', () => {
  assert.match(hbars([{ label: 'Ann', value: 3 }]), /viewBox="0 0 640/);
  const svg = line([
    { startAt: 100, attendees: 10, name: 'One', date: '1970-01-01' },
    { startAt: 200, attendees: 30, name: 'Two', date: '1970-01-01' },
  ]).svg;
  assert.match(svg, /viewBox="0 0 900 260/);
  assert.match(growthLine([{ startAt: 100, total: 2, newPlayers: 2 }]), /viewBox="0 0 900 240/);
});

test('page extras: mobile rules, table search and footer', () => {
  assert.match(CSS_EXTRA, /\.scroll svg/);
  assert.match(CSS_EXTRA, /max-width:640px/);
  assert.match(CSS_EXTRA, /\.tablefilter/);
  assert.match(CLIENT_JS_UI, /input\.tablefilter/);
  assert.match(filterInput('q', 'tbl', 'Search players…'), /data-table="tbl"/);
  const foot = pageFooter('2026-01-01', '2 tournaments, 2024-01-01 → 2024-01-08');
  assert.ok(foot.includes('Built 2026-01-01') && foot.includes('2024-01-01 → 2024-01-08'));
  const table = scrollTable('<th class="tx">Player</th><th class="lo">Old detail</th><th class="wr">Result</th>', '<tr><td>Ann</td><td>x</td><td>2 - 1</td></tr>');
  assert.match(table, /class="tx-1 lo-2 wr-3"/);
});

test('web hub unifies players across series by id', () => {
  const data = [
    { slug: 'a', entered: [{ id: '1', tag: 'Ann', events: 5, names: ['Ann'] }], winners: [{ id: '1', tag: 'Ann!', wins: 2, podiums: 3, names: ['Ann!'] }] },
    { slug: 'b', entered: [{ id: '1', tag: 'Ann', events: 3, names: ['Ann'] }, { id: 'name:X', tag: 'X', events: 9, names: ['X'] }], winners: [] },
  ];
  const all = unifyPlayers(data);
  assert.equal(all.length, 1);
  assert.equal(all[0].totalEvents, 8);
  assert.equal(all[0].totalWins, 2);
  assert.equal(all[0].tag, 'Ann!');
  assert.deepEqual(all[0].per, { a: { events: 5, wins: 2, podiums: 3 }, b: { events: 3, wins: 0, podiums: 0 } });
});

test('cross-series merges only players entered in every series, by player id', () => {
  const series = [
    { slug: 'a', entered: [{ id: '1', tag: 'Ann', events: 10 }, { id: '2', tag: 'Bo', events: 3 }, { id: 'name:X', tag: 'X', events: 9 }], winners: [{ id: '1', tag: 'Ann', wins: 2, podiums: 5 }] },
    { slug: 'b', entered: [{ id: '1', tag: 'Ann!', events: 4 }, { id: '3', tag: 'Cy', events: 7 }], winners: [{ id: '1', tag: 'Ann', wins: 1, podiums: 3 }] },
  ];
  const both = crossSeries(series);
  assert.equal(both.length, 1);
  assert.equal(both[0].id, '1');
  assert.equal(both[0].totalEvents, 14);
  assert.equal(both[0].totalWins, 3);
  assert.equal(both[0].totalPodiums, 8);
  assert.deepEqual(both[0].per, { a: { events: 10, wins: 2, podiums: 5 }, b: { events: 4, wins: 1, podiums: 3 } });
});

const ROYALE_VIEWS = ['index.html', 'on-weeks.html', 'offline.html', 'offline-on-weeks.html', 'online.html', 'online-on-weeks.html', 'royale.html', 'royale-on-weeks.html', 'melee.html', 'one-offs.html'];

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
  const next = rest.search(/<div class="card"|<div class="sectionhead"|<footer/);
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
  assert.deepEqual(first.to, { 'Smash Royale': 'royale.html', Melee: 'melee.html', 'Casual one-offs': 'one-offs.html', 'On weeks only': 'on-weeks.html', 'Offline only': 'offline.html', 'Online only': 'online.html' });
  const onWeeks = await options('on-weeks.html');
  assert.deepEqual(onWeeks.on, ['All of UB Smash', 'On weeks only', 'Online and offline']);
  assert.deepEqual(onWeeks.to, { 'Smash Royale': 'royale-on-weeks.html', Melee: 'melee.html', 'Casual one-offs': 'one-offs.html', 'On and off weeks': 'index.html', 'Offline only': 'offline-on-weeks.html', 'Online only': 'online-on-weeks.html' });
  // pressing one row keeps the others
  const offline = await options('offline-on-weeks.html');
  assert.deepEqual(offline.on, ['All of UB Smash', 'On weeks only', 'Offline only']);
  assert.equal(offline.to['On and off weeks'], 'offline.html');
  assert.equal(offline.to['Online only'], 'online-on-weeks.html');
  // the royale nights were all in person, so no where row there
  const royale = await options('royale.html');
  assert.deepEqual(royale.on, ['Smash Royale', 'On and off weeks']);
  assert.equal(royale.to['Online only'], undefined);
  // melee has no on and off weeks, so no row for them, and leaving it lands on and off weeks
  const melee = await options('melee.html');
  assert.deepEqual(melee.on, ['Melee']);
  assert.equal(melee.to['All of UB Smash'], 'index.html');
  assert.equal(melee.to['On weeks only'], undefined);
  for (const view of ROYALE_VIEWS) assert.match(await royalePage(view), /<h1>University at Buffalo Competitive Smash Brothers History and Data Analysis<\/h1>/, view);
});

test('picking on weeks or every night changes every card about the nights, winners and characters included', async () => {
  const differ = async (a, b, ids) => {
    for (const id of ids) assert.notEqual(await royaleCard(a, id), await royaleCard(b, id), `${id} is the same on ${a} and ${b}`);
  };
  const cards = ['then', 'runs', 'att', 'season', 'winners', 'form', 'upsets', 'rivals', 'attended', 'loyalty', 'churn', 'characters', 'matchups', 'redemption', 'all'];
  await differ('index.html', 'on-weeks.html', cards);
  await differ('online.html', 'online-on-weeks.html', ['att', 'winners', 'rivals', 'attended', 'all']);
  await differ('offline.html', 'offline-on-weeks.html', ['att', 'winners', 'form', 'upsets', 'rivals', 'attended', 'characters', 'all']);
  // online, offline and both are three different pictures
  for (const [a, b] of [['index.html', 'offline.html'], ['index.html', 'online.html'], ['offline.html', 'online.html']]) await differ(a, b, ['then', 'att', 'season', 'winners', 'form', 'upsets', 'rivals', 'attended', 'loyalty', 'characters', 'matchups', 'all']);
  await differ('index.html', 'royale.html', ['then', 'att', 'crowds', 'winners', 'form', 'upsets', 'rivals', 'attended', 'characters', 'matchups', 'all']);
  await differ('on-weeks.html', 'royale-on-weeks.html', ['then', 'att', 'crowds', 'winners', 'form', 'upsets', 'rivals', 'attended', 'characters', 'matchups', 'all']);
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
  // melee-only nights count in every event, with their winner in the melee column, and aren't on weeks
  assert.match(rowOf(every, 'UB Playing Melee #0'), />Melee</);
  assert.equal(rowOf(onWeeks, 'UB Playing Melee #0'), undefined);
  // the views since the rename don't reach back
  assert.equal(rowOf(royale, 'UB Smash Ultimate Singles Spring 2020 #1'), undefined);
  assert.equal(rowOf(royale, 'UB Playing Melee #0'), undefined);
  assert.ok(rowOf(royale, 'Battle for the Buffalo - UB Smash Club'));
});

test('online only and offline only split the nights with none left over, and the 2020 UB Smash Offline nights are offline', async () => {
  const offline = await royaleRows('offline.html');
  const online = await royaleRows('online.html');
  const every = await royaleRows('index.html');
  assert.equal(online.length + offline.length, every.length);
  assert.ok(rowOf(offline, 'UB Smash Offline #1'));
  assert.ok(rowOf(offline, 'Smash Royale #1 - UB Smash Club'));
  assert.ok(rowOf(offline, 'UB Playing Melee #0'));
  assert.equal(rowOf(offline, 'UB Smash Ultimate Singles ONLINE #1'), undefined);
  assert.equal(rowOf(online, 'UB Playing Melee #0'), undefined);
  assert.ok(rowOf(online, 'UB Smash Ultimate Singles ONLINE #1'));
  assert.ok(rowOf(online, 'UB Smash Winter 2021 ONLINE #5 (DOUBLES EDITION)'));
  assert.equal(rowOf(online, 'UB Smash Offline #1'), undefined);
  assert.equal(rowOf(online, 'Smash Royale #1 - UB Smash Club'), undefined);
  const onlineOn = await royaleRows('online-on-weeks.html');
  assert.equal(rowOf(onlineOn, 'UB Smash Winter 2021 ONLINE #5 (DOUBLES EDITION)'), undefined);
  // marked where it's mixed in with the rest
  assert.match(rowOf(every, 'UB Smash Ultimate Singles ONLINE #1'), />online</);
  assert.doesNotMatch(rowOf(every, 'UB Smash Offline #1'), />online</);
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

test('the casual one-offs stay fully separate from every other view', async () => {
  const { readFileSync } = await import('node:fs');
  const oneOffs = JSON.parse(readFileSync('research_notes/ub-smash-royale/one-offs/nights.json', 'utf8'));
  const rows = await royaleRows('one-offs.html');
  assert.ok(oneOffs.length >= 8);
  for (const { name } of oneOffs) {
    assert.ok(rowOf(rows, name), name);
    for (const view of ROYALE_VIEWS.filter((each) => each !== 'one-offs.html')) assert.equal(rowOf(await royaleRows(view), name), undefined, `${name} on ${view}`);
  }
  assert.equal(await royaleCard('one-offs.html', 'cross'), null);
  const pre = JSON.parse(readFileSync('research_notes/ub-smash-royale/pre-rebrand/nights.json', 'utf8'));
  const ids = new Set(oneOffs.map((night) => night.id));
  assert.ok(!pre.some((night) => ids.has(night.id)));
});

test('the page groups its cards under sections in the menu and on the page, in the same order', async () => {
  const html = await royalePage('index.html');
  const nav = html.match(/<nav class="side">([\s\S]*?)<\/nav>/)[1];
  assert.deepEqual([...nav.matchAll(/<span class="navhead">([^<]+)/g)].map((m) => m[1]), ['History', 'Attendance', 'Competition', 'Community', 'Characters', 'Records']);
  // no two links read the same
  const labels = [...nav.matchAll(/<a href="#\w+">([^<]+)/g)].map((m) => m[1]);
  assert.equal(new Set(labels).size, labels.length);
  assert.deepEqual([...html.matchAll(/<div class="sectionhead">([^<]+)/g)].map((m) => m[1]), ['History', 'Attendance', 'Competition', 'Community', 'Characters', 'Records']);
  assert.match(nav, /Viewing<\/small>All of UB Smash · On and off weeks/);
  const inNav = [...nav.matchAll(/<a href="#(\w+)">/g)].map((m) => m[1]);
  const onPage = [...html.matchAll(/<div class="card" id="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(inNav, onPage);
  assert.equal(new Set(inNav).size, inNav.length);
});

test('the series card lists each run of numbers and plays them in date order', async () => {
  const html = await royalePage('index.html');
  const start = html.indexOf('id="runs"');
  const card = html.slice(start, html.indexOf('<div class="card"', start));
  for (const name of ['UB Smash Offline', 'UB Smash Club', 'Smash Royale', 'UB Playing Melee', 'Midweek Melee at UB']) assert.ok(card.includes(`${name}</td>`), name);
  const steps = JSON.parse(card.match(/const P=(\[.*?\]\]),box=/)[1]);
  const dates = steps.map((step) => step[2]);
  assert.deepEqual(dates, [...dates].sort());
  // a new series is flagged once, on its first night, even where two series overlap
  const resets = steps.filter((step) => step[4]);
  assert.equal(new Set(resets.map((step) => step[0] + step[2])).size, resets.length);
  assert.ok(resets.length >= 5);
  assert.ok(!steps[0][4]);
  assert.ok(resets.some((step) => step[0] === 'Smash Royale' && step[1] === 1));
  assert.ok(!steps.some((step) => step[0] === 'Smash Royale' && step[1] > 1 && step[4]));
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
  assert.ok(stayed.includes('a won the most titles in 2 of 2 years.'));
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
});

test('the built rivalries views each pair their headline with their own table, all sets first', async () => {
  const { readFileSync } = await import('node:fs');
  // the royale view counting off weeks gets the off-weeks layer. all of UB Smash already counts them, and on-weeks
  // views and MNSB have none
  const pages = {
    'monday-night-smashball/index.html': false, 'ub-smash-royale/index.html': false, 'ub-smash-royale/on-weeks.html': false,
    'ub-smash-royale/royale.html': true, 'ub-smash-royale/royale-on-weeks.html': false,
  };
  for (const [page, layered] of Object.entries(pages)) {
    const html = readFileSync(page, 'utf8');
    const card = html.slice(html.indexOf('id="rivals"'), html.indexOf('</script>', html.indexOf('id="rivals-switch"')));
    // all sets is the one pressed and shown when the page loads, with the off-weeks layer off
    assert.match(card, /<button type="button" class="on" data-view="all" aria-pressed="true">All sets<\/button>/, page);
    assert.equal(/id="rivals-off" aria-pressed="false">Include off weeks</.test(card), layered, page);
    const views = JSON.parse(card.match(/const V=(\{.*?\}),w=document/)[1]);
    assert.deepEqual(Object.keys(views), layered ? ['all', 'sample', 'all-off', 'sample-off'] : ['all', 'sample'], page);
    assert.match(card, /<div id="rivals-view-all">/, page);
    for (const key of Object.keys(views).slice(1)) assert.match(card, new RegExp(`<div id="rivals-view-${key}" style="display:none">`), page);
    // the headline of the view showing at load is the all-sets one
    assert.equal(card.match(/id="rivals-count">(\d+)</)[1], String(views.all.count), page);
    for (const [key, view] of Object.entries(views)) {
      // each view's most played line is its own table's first row, and its count is that table's rows
      const body = card.slice(card.indexOf(`id="${view.table}"`));
      const tableHtml = body.slice(0, body.indexOf('</table>'));
      assert.equal(view.top.match(/<b>([^<]+)<\/b>/)[1], tableHtml.match(/<tr><td>1<\/td><td>([^<]+)<\/td>/)[1], `${page} ${key}`);
      assert.equal((tableHtml.match(/<tr><td>\d+<\/td>/g) ?? []).length, view.count, `${page} ${key}`);
    }
    // off weeks only ever add sets
    if (layered) assert.ok(views['all-off'].count >= views.all.count && /off-week singles brackets/.test(views['all-off'].note), page);
  }
  // the search box follows whichever table the view points it at
  assert.match(CLIENT_JS_UI, /box\.addEventListener\('input', \(\) => \{\s*const t = document\.getElementById\(box\.dataset\.table\)/);
});

test('built pages rank biggest upsets biggest first and leave out the lapsed regulars list', async () => {
  const { readFileSync } = await import('node:fs');
  for (const page of ['monday-night-smashball/index.html', ...ROYALE_VIEWS.map((view) => `ub-smash-royale/${view}`)]) {
    const html = readFileSync(page, 'utf8');
    assert.doesNotMatch(html, /haven't been back|lapsed-tbl/, page);
    const table = html.slice(html.indexOf('<h3>Biggest upsets</h3>'));
    const rows = [...table.slice(0, table.indexOf('</table>')).matchAll(/<tr><td>(\d+)<\/td><td>[^<]*<\/td><td>.*?<\/td><td>.*?<\/td><td>(\d+)<\/td>/g)];
    assert.ok(rows.length > 0 && rows.length <= 10, page);
    assert.deepEqual(rows.map((r) => Number(r[1])), rows.map((_, i) => i + 1), page);
    const behind = rows.map((r) => Number(r[2]));
    assert.deepEqual(behind, [...behind].sort((a, b) => b - a), page);
  }
});

test('only an off-week night\'s real singles bracket joins the off-weeks layer', async () => {
  const { OFFWEEK_SINGLES_RE } = await import('../series/shared/scrape.mjs');
  for (const name of ['Ultimate Singles', 'Off Week Singles', 'Smash Ultimate']) assert.ok(OFFWEEK_SINGLES_RE.test(name), name);
  // the brackets those nights ran for fun, plus redemption and doubles, stay out
  for (const name of ['Redemption Bracket', 'Ultimate Randoms', 'Items 1v1', 'Squad Strike', 'SQUAD STRIKE', "Juan's Stupid Rules", 'Home Stage Advantage', 'Anything Goes', 'Heroes vs Villains', 'Ultimate Doubles', 'DOUBLES', 'Randittos']) {
    assert.ok(!OFFWEEK_SINGLES_RE.test(name), name);
  }
});
