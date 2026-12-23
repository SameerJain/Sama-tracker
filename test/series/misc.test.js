import assert from 'node:assert/strict';
import test from 'node:test';
import { topTiles } from '../../series/page/cards/numbers.mjs';
import { miscCard, nasbCard } from '../../series/page/cards/nasb.mjs';
import { miscBrackets, nasbStats } from '../../series/stats/nasb.mjs';

const bracket = (id, extra = {}) => ({
  id, name: 'NASB Side Bracket', slug: `tournament/club/event/nasb-${id}`, numEntrants: 8,
  videogame: { id: 39281, displayName: 'Nickelodeon All-Star Brawl' }, ...extra,
});
const night = (events, extra = {}) => ({
  id: 100, name: 'UB Club', slug: 'tournament/club', startAt: 1633558500, numAttendees: 99, events, ...extra,
});
const placed = (placement, id, name) => ({ placement, name, players: [{ id, tag: name }] });

test('a bracket saved twice counts once, the first copy, and they come oldest first', () => {
  const rows = miscBrackets([
    night([bracket(2)], { startAt: 300 }), night([bracket(1, { startAt: 100 })], { startAt: 400 }),
    night([bracket('2', { name: 'Later copy' })], { startAt: 300 }), night([bracket(3)], { startAt: 200 }), night(undefined),
  ]);
  assert.deepEqual(rows.map((row) => [row.eventId, row.startAt]), [[1, 100], [3, 200], [2, 300]]);
  assert.equal(rows[2].eventName, 'NASB Side Bracket');
});

test('goes by the game\'s id, then its name when that was never saved, and leaves the sequel out', () => {
  const rows = miscBrackets([night([
    bracket(1, { name: 'Side bracket', videogame: { id: '39281' } }),
    bracket(2, { videogame: { displayName: 'Nickelodeon All-Star Brawl' } }),
    bracket(3, { name: 'Nickelodeon All-stars Brawl Side Bracket!', videogame: null }),
    bracket(4, { name: 'Nickelodeon All-Star Brawl', videogame: { id: 1386, displayName: 'Ultimate' } }),
    bracket(5, { videogame: { displayName: 'Nickelodeon All-Star Brawl 2' } }),
    bracket(6, { name: 'Ultimate Singles', videogame: null }),
  ])]);
  assert.deepEqual(rows.map((row) => row.eventId), [1, 2, 3]);
});

test('a bracket says how many signed up, or that nobody knows, and never the tournament\'s attendance', () => {
  const rows = miscBrackets([night([bracket(1, { numEntrants: 1 }), bracket(2, { numEntrants: null })])]);
  assert.deepEqual(rows.map((row) => [row.entrants, row.status]), [
    [1, 'Fewer than 2 entrants listed'], [null, 'Results not collected'],
  ]);
  const html = miscCard(rows);
  assert.match(html, /<td>Not listed<\/td>/);
  assert.doesNotMatch(html, />99</);
});

test('names a winner only when that bracket\'s saved results have one person in first', () => {
  const rows = miscBrackets([night([1, 2, 3, 4].map((id) => bracket(id)))], [
    { eventId: '1', standings: [placed(2, 5, 'Runner-up'), placed(1, 6, 'Winner <A>')] },
    // start.gg ties everyone in a bracket nobody finished, and keeps no name for an entrant that's gone
    { eventId: 2, standings: [placed(1, 7, 'A'), placed(1, 8, 'B')] },
    { eventId: 3, standings: [{ placement: 1, players: [] }] },
    { eventId: 999, standings: [placed(1, 9, 'Other event')] },
  ]);
  assert.deepEqual(rows.map((row) => [row.winner, row.status]), [
    ['Winner <A>', 'Verified result'], ...Array(3).fill([undefined, 'Results not collected']),
  ]);
  const html = miscCard(rows);
  assert.match(html, /4 brackets listed/);
  assert.match(html, /1 with results saved/);
  assert.match(html, /Winner: Winner &lt;A&gt;/);
});

test('hostile event and tournament names stay text, in a link to start.gg', () => {
  const html = miscCard(miscBrackets([night([bracket(1, {
    name: 'NASB <Side> & "Friends"', slug: 'tournament/club/event/nasb?x=1&y=2',
  })], { name: 'UB <Club>', slug: 'tournament/club?x="test"' })]));
  assert.match(
    html,
    /href="https:\/\/www\.start\.gg\/tournament\/club\/event\/nasb\?x=1&amp;y=2">NASB &lt;Side&gt; &amp; &quot;Friends&quot;<\/a>/,
  );
  assert.match(html, /href="https:\/\/www\.start\.gg\/tournament\/club\?x=&quot;test&quot;">UB &lt;Club&gt;<\/a>/);
});

test('the NASB numbers count only brackets that ran, and one person on two ids once', () => {
  const results = [
    { eventId: 1, standings: [placed(1, 10, 'Derk'), placed(2, 20, 'Drip'), { placement: 5, name: 'Gone', players: [] }] },
    { eventId: 2, standings: [placed(1, 11, 'Derk'), placed(3, 20, 'Drip')] },
    { eventId: 4, standings: [placed(1, 30, 'Only entrant')] },
  ];
  const sizes = [8, 12, 4, 1, 0];
  const rows = miscBrackets([night(sizes.map((numEntrants, i) => bracket(i + 1, { numEntrants })))], results);
  const stats = nasbStats(rows, results, (id) => (id === 11 ? 10 : id));
  assert.deepEqual([stats.played.length, stats.listedOnly, stats.entries], [3, 2, 24]);
  assert.deepEqual(stats.biggest.map((row) => row.entrants), [12]);
  assert.deepEqual(stats.leaders.map((person) => [person.tag, person.wins]), [['Derk', 2]]);
  assert.deepEqual(stats.board.map((person) => person.tag), ['Derk', 'Drip', 'Gone']);
  const html = nasbCard(stats);
  assert.match(html, /3 brackets played, with 24 entries/);
  assert.match(html, /2 more were listed with fewer than 2 entrants/);
  assert.match(html, /<td>Derk<\/td><td>2<\/td><td>2<\/td><td>2<\/td>/);
});

test('a draw at the top of the NASB numbers names everyone, brackets and people alike', () => {
  const rows = miscBrackets([night([bracket(1), bracket(2), bracket(3, { numEntrants: 4 })])]);
  const standings = [[placed(1, 1, 'A'), placed(2, 2, 'B')], [placed(1, 2, 'B'), placed(2, 1, 'A')], [placed(2, 3, 'C')]];
  const stats = nasbStats(rows, standings.map((each, i) => ({ eventId: i + 1, standings: each })), (id) => id);
  assert.deepEqual(stats.leaders.map((person) => person.tag), ['A', 'B']);
  assert.deepEqual(stats.biggest.map((row) => row.entrants), [8, 8]);
  assert.deepEqual(nasbStats(rows, [], (id) => id).leaders, []);
  const popups = {};
  assert.match(topTiles({ nasb: stats, addPopup: (key, popup) => { popups[key] = popup; } }), /Most wins/);
  assert.equal(popups['nasb:wins'].title, '2 players tied · 1 NASB win each');
  assert.deepEqual(popups['nasb:wins'].links.map((link) => [link.n, link.g]), [
    ['NASB Side Bracket', 'A'], ['NASB Side Bracket', 'B'],
  ]);
});
