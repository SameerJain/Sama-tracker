import assert from 'node:assert/strict';
import test from 'node:test';
import { attendanceRanking } from '../../series/stats/attendance.mjs';
import { cumulativeSnapshots } from '../../series/stats/timeline.mjs';

const dayOf = (ts) => Math.floor(ts / 86400);
const startAtOf = (row) => row.at;
const entrant = (id, tag = 'Player ' + id) => ({ players: [{ id, tag }] });
const standing = (eventId, startAt, id, game = 'Ultimate', extra = {}) => ({
  eventId, startAt, game, eventName: game + ' Singles',
  standings: [{ placement: 1, ...entrant(id) }], ...extra,
});
const collect = (extra) => cumulativeSnapshots({ dayOf, startAtOf, ...extra });

test('counts one night per date and every saved bracket, whatever the game or format', () => {
  const tournaments = [
    { id: 1, startAt: 100, name: 'Club #1' },
    { id: 2, startAt: 200, name: 'Unnumbered doubles' },
    { id: 3, startAt: 90000, name: 'Melee #1' },
    { id: 4, startAt: 180000, name: 'Club #2' },
    { id: '2', startAt: 200, name: 'Duplicate source' },
    { id: 5, startAt: 300000, name: 'Future event' },
  ];
  const standings = [
    standing(1, 100, 1),
    standing(2, 100, 2, 'Melee'),
    standing(3, 90000, 3, 'Ultimate', { eventName: 'Ultimate Redemption' }),
  ];
  const result = collect({ moments: [100, 180000], tournaments, standings });
  assert.deepEqual(result.map((s) => [s.brackets, s.nights]), [[2, 1], [3, 3]]);
});

test('rows for the winners board alone reach the board and no count', () => {
  const [result] = collect({
    moments: [200], tournaments: [{ id: 1, startAt: 100 }], standings: [standing(1, 100, 1)],
    boardOnly: [standing(2, 100, 2, 'Melee')],
  });
  assert.equal(result.brackets, 1);
  assert.deepEqual(result.winners.map((w) => w.game).sort(), ['Melee', 'Ultimate']);
});

test('counts doubles brackets from their own rows, once per bracket', () => {
  const result = collect({
    moments: [100],
    brackets: [{ eventId: 9, startAt: 100 }, { eventId: 9, startAt: 100 }, { eventId: 10, startAt: null }],
  });
  assert.equal(result[0].brackets, 1);
});

test('dedupes canonical people per date across brackets, aliases and doubles', () => {
  const rows = [
    { at: 100, entrants: [entrant(1, 'Old alias'), entrant(2)] },
    { at: 200, entrants: [entrant('1', 'New alias'), { players: [{ id: 1, tag: 'New alias' }, { id: 3, tag: 'Partner' }] }] },
    { at: 90000, entrants: [entrant(1), entrant(4)] },
    { at: 90000, entrants: [entrant('4'), entrant('1')] },
  ];
  assert.deepEqual(collect({ moments: [100, 200, 90000], rows }).map((s) => s.uniqueEntrants), [2, 3, 4]);
});

test('unique players match the attendance ranking exactly, including nameless entries', () => {
  const rows = [
    { at: 100, entrants: [entrant(1), entrant(2)] },
    { at: 200, entrants: [entrant(1), { players: [{ tag: 'Ghost' }] }, { name: 'Crew', players: [{ tag: 'Ghost' }] }] },
  ];
  const [later] = collect({ moments: [200], rows }).slice(-1);
  assert.equal(later.uniqueEntrants, new Set(attendanceRanking(rows).map((p) => p.id)).size);
  assert.equal(later.uniqueEntrants, 4);
});

test('keeps every singles winner, excludes doubles and separates games for the same person', () => {
  const standings = [
    standing(1, 100, 1),
    standing(2, 100, 2),
    standing(3, 100, 3),
    standing(4, 100, 4),
    standing(5, 200, 1, 'Melee'),
    standing('5', 200, 1, 'Melee'),
    standing(6, 200, 1, 'Ultimate', {
      eventName: 'Doubles',
      standings: [
        {
          placement: 1,
          players: [{ id: 1, tag: 'Player 1' }, { id: 5, tag: 'Partner' }, { id: '5', tag: 'Partner alias' }],
        },
      ],
    }),
    standing(7, 200, 8, 'Ultimate', { eventName: 'Ultimate REDEMPTION Singles' }),
    standing(8, 200, 8, 'Melee', { eventName: 'Melee redemption' }),
    standing(9, 300, 9),
    standing(10, 200, 10, 'Ultimate', { eventName: 'Ultimate Dubs' }),
    standing(11, 200, 11, 'Ultimate', {
      standings: [{ placement: 1, ...entrant(11) }, { placement: 2, players: [{ id: 12 }, { id: 13 }] }],
    }),
  ];
  const [early, later] = collect({ moments: [100, 200], standings });
  assert.equal(early.winners.length, 4);
  assert.equal(later.winners.length, 5);
  assert.deepEqual(
    later.winners.find((p) => p.id === '1' && p.game === 'Ultimate'),
    { id: '1', tag: 'Player 1', game: 'Ultimate', wins: 1 },
  );
  assert.deepEqual(later.winners.find((p) => p.game === 'Melee'), { id: '1', tag: 'Player 1', game: 'Melee', wins: 1 });
  assert.ok(later.winners.every((p) => !['5', '8', '9', '10', '11', '12', '13'].includes(p.id)));
  assert.equal(early.winners[0].wins, 1, 'later snapshots must not mutate earlier winners');
});

// a night saved with character data, with this many sets that got played
const played = (eventId, startAt, sets, extra = {}) => ({
  eventId, startAt, sets: Array(sets).fill({ wPlayers: [{}], lPlayers: [{}] }), ...extra,
});

test('adds an event\'s sets and games once, without its DQs or doubles', () => {
  const pairs = { wPlayers: [{}, {}], lPlayers: [{}, {}] };
  const charRows = [
    played(1, 100, 10, { gamesPlayed: 24 }), played('1', 100, 10, { gamesPlayed: 24 }),
    // character picks are some of the games played, so they never stand in for the count
    played(2, 200, 5, { games: [{}, {}, {}] }),
    played(3, 300, 8, { gamesPlayed: 16 }), { ...played(4, 300, 0), sets: [{ dq: true, wPlayers: [{}], lPlayers: [{}] }, pairs] },
    played(5, 100, 20, { eventName: 'Ultimate Dubs', gamesPlayed: 50 }),
  ];
  assert.deepEqual(collect({ moments: [100, 200, 300], charRows }).map((step) => [step.sets, step.games]), [[10, 24], [15, 24], [23, 40]]);
});

test('the counts come back in the order of the moments asked for, and nothing saved gets changed', () => {
  const input = {
    moments: [0, 100, 90000, 180000],
    tournaments: [100, 90000, 180000].map((startAt, id) => ({ id, startAt })),
    rows: [100, 90000, 180000].map((at, id) => ({ at, entrants: [entrant(id), entrant(1)] })),
    standings: [standing(1, 100, 1), standing(2, 90000, 2), standing(3, 180000, 1)],
    charRows: [100, 90000, 180000].map((startAt, eventId) => played(eventId, startAt, 4, { gamesPlayed: 8 })),
  };
  const before = structuredClone(input);
  const steps = collect(input);
  assert.deepEqual(
    steps.map((step) => [step.nights, step.brackets, step.sets, step.games]),
    [[0, 0, 0, 0], [1, 1, 4, 8], [2, 2, 8, 16], [3, 3, 12, 24]],
  );
  assert.deepEqual(collect({ ...input, moments: [180000, 0, 90000, 100, 100] }), [steps[3], steps[0], steps[2], steps[1], steps[1]]);
  assert.deepEqual(input, before);
});

test('an unfinished bracket and an event with no date count for nothing', () => {
  const [step] = collect({
    moments: [100], tournaments: [{ id: 1, startAt: null }], rows: [{ at: undefined, entrants: [entrant(1)] }],
    standings: [standing(1, 100, 1, 'Ultimate', { standings: [] })],
  });
  assert.deepEqual(step, { brackets: 0, nights: 0, uniqueEntrants: 0, sets: 0, games: 0, winners: [] });
});
