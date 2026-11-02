import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { miscBrackets, miscCard, nasbCard, nasbStats } from '../series/shared/misc.mjs';

const bracket = (id, extra = {}) => ({
  id,
  name: 'NASB Side Bracket',
  slug: `tournament/club/event/nasb-${id}`,
  numEntrants: 8,
  videogame: { id: 39281, displayName: 'Nickelodeon All-Star Brawl' },
  ...extra,
});
const night = (events, extra = {}) => ({
  id: 100,
  name: 'UB Club',
  slug: 'tournament/club',
  startAt: 1633558500,
  numAttendees: 99,
  events,
  ...extra,
});

test('extracts all 13 saved NASB brackets without inventing results or attendance', async () => {
  const tournaments = JSON.parse(await readFile(new URL('../research_notes/ub-smash-royale/pre-rebrand/tournaments-events.json', import.meta.url), 'utf8'));
  const rows = miscBrackets(tournaments);
  assert.equal(rows.length, 13);
  assert.deepEqual(rows[0], {
    eventId: 630438,
    eventName: 'Nickelodeon All-stars Brawl Side Bracket!',
    eventSlug: 'tournament/ub-smash-club-4-offline/event/nickelodeon-all-stars-brawl-side-bracket',
    game: 'Nickelodeon All-Star Brawl',
    tournamentId: 322502,
    tournamentName: 'UB Smash Club #4 (Offline)',
    tournamentSlug: 'tournament/ub-smash-club-4-offline',
    startAt: 1633558500,
    entrants: 8,
    status: 'Results not collected',
  });
  assert.ok(rows.some((row) => row.entrants < 2));
  for (const row of rows) {
    assert.equal(row.game, 'Nickelodeon All-Star Brawl');
    assert.equal(Object.hasOwn(row, 'winner'), false);
    assert.equal(Object.hasOwn(row, 'numAttendees'), false);
    assert.equal(row.status, row.entrants < 2 ? 'Fewer than 2 entrants listed' : 'Results not collected');
  }
  const html = miscCard(rows);
  assert.match(html, /13 listed brackets/);
  assert.match(html, /0 with verified results/);
  assert.doesNotMatch(html, /<svg\b|<img\b|<canvas\b|attendance\.svg|data-chart/);
});

test('dedupes numeric and string event IDs, sorts by event date, and leaves inputs alone', () => {
  const tournaments = [
    night([bracket(2)], { startAt: 300 }),
    night([bracket(1, { startAt: 100 })], { startAt: 400 }),
    night([bracket('2')], { startAt: 300 }),
    night([bracket(3)], { startAt: 200 }),
  ];
  const before = structuredClone(tournaments);
  assert.deepEqual(miscBrackets(tournaments).map((row) => [row.eventId, row.startAt]), [[1, 100], [3, 200], [2, 300]]);
  assert.deepEqual(tournaments, before);
});

test('recognizes the game by ID or missing-ID name but excludes other games and the sequel', () => {
  const rows = miscBrackets([night([
    bracket(1, { name: 'Side bracket', videogame: { id: '39281' } }),
    bracket(2, { videogame: { displayName: 'Nickelodeon All-Star Brawl' } }),
    bracket(3, { name: 'Nickelodeon All-stars Brawl Side Bracket!', videogame: null }),
    bracket(4, { name: 'Nickelodeon All-Star Brawl', videogame: { id: 1386, displayName: 'Ultimate' } }),
    bracket(5, { videogame: { id: 1, displayName: 'Melee' } }),
    bracket(6, { name: 'Nickelodeon All-Star Brawl 2 Side Bracket', videogame: { displayName: 'Nickelodeon All-Star Brawl 2' } }),
    bracket(7, { name: 'Ultimate Singles', videogame: null }),
    bracket(null),
  ])]);
  assert.deepEqual(rows.map((row) => row.eventId), [1, 2, 3]);
  assert.ok(rows.every((row) => row.game === 'Nickelodeon All-Star Brawl'));
});

test('keeps zero entrants, unknown counts and unknown dates distinct without borrowing tournament attendance', () => {
  const rows = miscBrackets([night([
    bracket(1, { numEntrants: 0 }),
    bracket(2, { numEntrants: 1 }),
    bracket(3, { numEntrants: null }),
    bracket(4, { numEntrants: undefined }),
  ], { startAt: null })]);
  assert.deepEqual(rows.map((row) => row.entrants), [0, 1, null, null]);
  assert.deepEqual(rows.map((row) => row.status), [
    'Fewer than 2 entrants listed', 'Fewer than 2 entrants listed', 'Results not collected', 'Results not collected',
  ]);
  const html = miscCard(rows);
  assert.match(html, /Date not listed/);
  assert.match(html, /Not listed/);
  assert.doesNotMatch(html, />99<|1970-01-01/);
});

test('adds a winner only from supplied standings for the same event', () => {
  const tournaments = [night([
    bracket(1), bracket(2), bracket(3, { standings: [{ placement: 1, name: 'Embedded guess' }], state: 3 }),
  ])];
  const results = [
    { eventId: 999, standings: [{ placement: 1, name: 'Other event' }] },
    { eventId: '1', standings: [{ placement: 2, name: 'Runner-up' }, { placement: 1, name: 'Winner <A>' }] },
    { eventId: 2, standings: [{ placement: 2, name: 'Not a winner' }] },
  ];
  const before = structuredClone(results);
  const rows = miscBrackets(tournaments, results);
  assert.equal(rows[0].winner, 'Winner <A>');
  assert.equal(rows[0].status, 'Verified result');
  assert.equal(Object.hasOwn(rows[1], 'winner'), false);
  assert.equal(Object.hasOwn(rows[2], 'winner'), false);
  assert.deepEqual(results, before);
  const html = miscCard(rows);
  assert.match(html, /3 listed brackets/);
  assert.match(html, /1 with verified results/);
  assert.match(html, /Verified result: Winner &lt;A&gt;/);
  assert.doesNotMatch(html, /Runner-up|Other event|Embedded guess|Not a winner/);
});

test('does not treat projected, unnamed or ambiguous first places as verified results', () => {
  const rows = miscBrackets([night([bracket(1), bracket(2), bracket(3)])], [
    { eventId: 1, projected: true, standings: [{ placement: 1, name: 'Projected winner' }] },
    { eventId: 2, standings: [{ placement: 1, name: '' }] },
    { eventId: 3, standings: [{ placement: 1, name: 'A' }, { placement: 1, name: 'B' }] },
  ]);
  assert.ok(rows.every((row) => !Object.hasOwn(row, 'winner')));
  assert.match(miscCard(rows), /0 with verified results/);
});

test('renders escaped event and tournament links with games and the NASB-only inclusion note', () => {
  const rows = miscBrackets([night([bracket(1, {
    name: 'NASB <Side> & "Friends"',
    slug: 'tournament/club/event/nasb?x=1&y=2',
  })], { name: 'UB <Club>', slug: 'tournament/club?x="test"' })]);
  const html = miscCard(rows);
  assert.match(html, /href="https:\/\/www\.start\.gg\/tournament\/club\/event\/nasb\?x=1&amp;y=2">NASB &lt;Side&gt; &amp; &quot;Friends&quot;<\/a>/);
  assert.match(html, /href="https:\/\/www\.start\.gg\/tournament\/club\?x=&quot;test&quot;">UB &lt;Club&gt;<\/a>/);
  assert.match(html, /<th[^>]*>Game<\/th>/);
  assert.match(html, /<td[^>]*>Nickelodeon All-Star Brawl<\/td>/);
  assert.match(html, /Entrants listed/);
  // a phone drops the entrant count and keeps the result, so the row fits without scrolling sideways
  assert.match(html, /<th class="lo">Entrants listed<\/th>/);
  assert.match(html, /only on the NASB page/);
  assert.match(html, /never in Ultimate or Melee totals/);
  assert.match(html, /not attendance or proof that a bracket was played/);
});

test('renders missing slugs as text rather than broken or guessed links', () => {
  const html = miscCard(miscBrackets([night([bracket(1, { slug: null })], { slug: null })]));
  assert.match(html, /NASB Side Bracket/);
  assert.match(html, /UB Club/);
  assert.doesNotMatch(html, /href=/);
});

test('NASB numbers count only played brackets, with winners from saved standings', () => {
  const results = [
    { eventId: 1, standings: [{ placement: 1, name: 'LB | Derk', players: [{ id: 10, tag: 'Derk' }] }, { placement: 2, name: 'Drip', players: [{ id: 20, tag: 'Drip' }] }] },
    { eventId: 2, standings: [{ placement: 1, name: 'Derk', players: [{ id: 11, tag: 'Derk' }] }, { placement: 3, name: 'Drip', players: [{ id: 20, tag: 'Drip' }] }] },
    { eventId: 4, standings: [{ placement: 1, name: 'Only entrant', players: [{ id: 30, tag: 'Only entrant' }] }] },
  ];
  const rows = miscBrackets([night([bracket(1, { numEntrants: 8 }), bracket(2, { numEntrants: 12 }), bracket(3, { numEntrants: 4 }), bracket(4, { numEntrants: 1 }), bracket(5, { numEntrants: 0 })])], results);
  const stats = nasbStats(rows, results, (id) => (id === 11 ? 10 : id));
  assert.equal(stats.played.length, 3);
  assert.equal(stats.listedOnly, 2);
  assert.equal(stats.entries, 24);
  assert.equal(stats.biggest.entrants, 12);
  assert.equal(stats.leader.tag, 'Derk');
  assert.equal(stats.leader.wins, 2);
  // the same person on two ids counts once, and a bracket that never ran names nobody
  assert.deepEqual(stats.board.map((p) => p.tag), ['Derk', 'Drip']);
  const html = nasbCard(stats);
  assert.match(html, /3 brackets played, with 24 entries/);
  assert.match(html, /2 more were listed with fewer than 2 entrants/);
  assert.match(html, /<td>Derk<\/td><td>2<\/td><td>2<\/td><td>2<\/td>/);
});

test('empty inputs render an explicit empty bracket list without charts', () => {
  assert.deepEqual(miscBrackets([]), []);
  assert.deepEqual(miscBrackets([night(undefined)]), []);
  const html = miscCard([]);
  assert.match(html, /0 listed brackets/);
  assert.match(html, /No saved NASB brackets listed/);
  assert.doesNotMatch(html, /<svg\b|<img\b|<canvas\b/);
});
