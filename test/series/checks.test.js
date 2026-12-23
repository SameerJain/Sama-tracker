import assert from 'node:assert/strict';
import test from 'node:test';
import { validateSeries } from '../../series/stats/checks.mjs';

const entry = (id, tag, placement) => ({ name: tag, placement, players: id == null ? [] : [{ id, tag }] });
const bracket = (eventId, standings, extra = {}) => ({
  eventId, eventName: 'Ultimate Singles', numEntrants: standings.length, standings, ...extra,
});
const check = (extra) => validateSeries({
  standings: [], attendanceRows: [], tournaments: [], entrantsOf: new Map(), mainEventRe: /ultimate singles/i, ...extra,
});

test('a bracket whose list, winner and count agree has nothing to report', () => {
  const players = [entry(1, 'Ann', 1), entry(2, 'Bo', 2)];
  assert.deepEqual(check({
    standings: [bracket(10, players), bracket(11, [entry(3, 'Cy', 2)], { eventName: 'Squad Strike' })],
    attendanceRows: [{ eventId: 10, entrants: players }],
    tournaments: [{ id: 5, name: 'Club #5', numAttendees: 2 }],
    entrantsOf: new Map([[5, 2]]),
  }), []);
});

test('a bracket with no winner, the wrong winner or a short list is named', () => {
  assert.deepEqual(check({ standings: [bracket(10, [entry(2, 'Bo', 2)])] }), ['event 10 Ultimate Singles: no winner']);
  const standings = [bracket(10, [entry(1, 'Ann', 1), entry(2, 'Bo', 2)])];
  assert.deepEqual(check({ standings, attendanceRows: [{ eventId: 10, entrants: [entry(2, 'Bo')] }] }), [
    'winner Ann not in entrants (event 10 Ultimate Singles)', 'event 10: entrant list 1 vs reported 2',
  ]);
  // no list at all is a night nobody scraped, not a mistake in it
  assert.deepEqual(check({ standings }), []);
});

test('one tag on several ids is worth a look, unless it is too short to say anything', () => {
  const standings = [bracket(10, [entry(1, 'Comet', 1), entry(4, 'AJ', 2)]), bracket(11, [entry(2, 'comet', 1), entry(5, 'AJ', 2)])];
  assert.deepEqual(check({ standings }), ['tag "comet" on 2 ids (1, 2), maybe one person on two accounts']);
  const attendanceRows = [
    { eventId: 20, entrants: [entry(1, 'Comet'), entry(7, 'Dune')] },
    { eventId: 21, entrants: [entry(3, 'Comet'), entry(8, 'Dune')] },
  ];
  // the standings already said it about Comet
  assert.deepEqual(check({ standings, attendanceRows }), [
    'tag "comet" on 2 ids (1, 2), maybe one person on two accounts', 'attendance tag "dune" on 2 ids (7, 8)',
  ]);
});

test('more entrants than attendees at a tournament cannot be right', () => {
  assert.deepEqual(check({ tournaments: [{ id: 5, name: 'Club #5', numAttendees: 3 }], entrantsOf: new Map([[5, 4]]) }), [
    'tournament 5 Club #5: 4 ult entrants > 3 attendees',
  ]);
});
