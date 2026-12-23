import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadSeriesPlayers } from '../../series/stats/player-data.mjs';
import { putFiles, tempFolder } from '../helpers/temp-folder.js';

const at = (date) => Date.parse(date) / 1000;
const person = (id, tag) => ({ id, tag });
const entrant = (id, tag) => ({ name: tag, players: [person(id, tag)] });
const tournament = (id, startAt) => ({ id, name: `Club #${id}`, slug: `tournament/club-${id}`, startAt, numAttendees: 12 });
const result = (t, eventId, eventName, players, game = 'Ultimate') => ({
  tournamentId: t.id, startAt: t.startAt, eventId, eventName, game,
  standings: players.map((p, i) => ({ placement: i + 1, name: p.tag, players: [p] })),
});
const chars = (t, eventId, eventName, winner, loser, game = 'Ultimate') => ({
  tournamentId: t.id, startAt: t.startAt, eventId, eventName, game,
  games: [{ setId: `set-${eventId}`, wChar: 'Fox', lChar: 'Mario', wPlayers: [winner], lPlayers: [loser] }],
  sets: [{ id: `set-${eventId}`, wScore: 2, lScore: 1, wPlayers: [winner], lPlayers: [loser] }],
});

function fixture(t) {
  const dir = tempFolder(t);
  return { dir, write: (file, rows) => putFiles(dir, { [file]: rows }) };
}

test('combines root and pre-rebrand guests before counting nights and wins', (t) => {
  const { dir, write } = fixture(t);
  const oldNight = tournament(1, at('2023-09-06T23:00:00Z'));
  // after midnight UTC, but the same evening in New York
  const renamedNight = tournament(2, at('2023-09-07T01:00:00Z'));
  const offNight = tournament(3, at('2023-09-13T23:00:00Z'));
  const old = person(900, 'Old Guest');
  const current = person(100, 'Current');
  const offGuest = person('901', 'Off Guest');
  const rival = person(200, 'Rival');
  const folded = new Map([['900', '100'], ['901', '100']]);
  const oldResult = result(oldNight, 11, 'Ultimate: Singles', [old, rival]);
  oldResult.standings[0].name = 'Sponsor | Old Guest';
  const newResult = result(renamedNight, 22, 'Ultimate Singles', [current, rival]);
  const offResult = result(offNight, 33, 'Off Week Singles', [offGuest, rival]);
  const oldChars = chars(oldNight, 11, 'Ultimate: Singles', old, rival);
  const newChars = chars(renamedNight, 22, 'Ultimate Singles', current, rival);
  const offChars = chars(offNight, 33, 'Off Week Singles', offGuest, rival);
  write('pre-rebrand/tournaments-events.json', [oldNight]);
  write('pre-rebrand/standings.json', [oldResult]);
  write('pre-rebrand/attendance-ultimate.json', [
    { tournamentId: 1, eventId: 11, entrants: [entrant(900, 'Old Attendance'), entrant(200, 'Rival')] },
  ]);
  write('pre-rebrand/chars-by-event.jsonl', [oldChars]);
  write('tournaments-events.json', [renamedNight]);
  write('offweek-tournaments.json', [offNight]);
  write('standings.json', [newResult]);
  write('offweek-standings.json', [offResult]);
  write('attendance-ultimate.json', [{ tournamentId: 2, eventId: 22, entrants: [entrant(100, 'Current'), entrant(200, 'Rival')] }]);
  write('attendance-offweek.json', [
    { tournamentId: 3, eventIds: [33], entrants: [entrant(901, 'Off Attendance'), entrant(200, 'Rival')] },
  ]);
  write('attendance-melee.json', [
    { tournamentId: 2, eventId: 24, entrants: [entrant(900, 'Melee Guest'), entrant(300, 'Melee Friend')] },
    { tournamentId: 999, eventId: 999, entrants: [entrant(400, 'Unlisted')] },
  ]);
  write('chars-by-event.jsonl', [newChars]);
  write('offweek-chars-by-event.jsonl', [offChars]);

  const loaded = loadSeriesPlayers(dir, { folded });
  assert.deepEqual(loaded.tournaments.map((row) => row.id), [1, 2, 3]);
  assert.deepEqual(loaded.tournaments[0], oldNight);
  assert.equal(loaded.entrantRows.length, 2);
  assert.deepEqual(loaded.attendance, [
    { id: '100', tag: 'Old Attendance', eventsEntered: 2 },
    { id: '200', tag: 'Rival', eventsEntered: 2 },
    { id: '300', tag: 'Melee Friend', eventsEntered: 1 },
  ]);
  const winner = loaded.winners.find((p) => p.id === '100');
  assert.deepEqual({ ...winner, aliases: [...winner.aliases].sort() }, {
    id: '100', tag: 'Old Guest',
    aliases: ['Current', 'Melee Guest', 'Off Attendance', 'Off Guest', 'Old Attendance', 'Old Guest', 'Sponsor | Old Guest'].sort(),
    wins: 3, top8: 3,
  });
  assert.deepEqual(loaded.standings.map((row) => String(row.standings[0].players[0].id)), ['100', '100', '100']);
  assert.deepEqual([...folded], [['900', '100'], ['901', '100']]);
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'pre-rebrand/standings.json'), 'utf8'))[0].standings[0].players[0].id, 900);
});

test('filters redemption and non-Ultimate results', (t) => {
  const { dir, write } = fixture(t);
  const main = tournament(1, at('2024-01-02T23:00:00Z'));
  const off = tournament(2, at('2024-01-09T23:00:00Z'));
  const players = [person(1, 'Winner'), person(2, 'Runner-up')];
  write('tournaments-events.json', [main]);
  write('offweek-tournaments.json', [off]);
  const legacy = result(main, 10, 'Smash Ultimate', players);
  delete legacy.game;
  write('standings.json', [
    legacy,
    result(main, 11, 'Ultimate Singles Redemption', [person(11, 'Redemption')]),
    result(main, 12, 'Ultimate Singles', [person(12, 'Melee')], 'Melee'),
    result(main, 13, 'Ultimate Singles', [person(13, 'Other Game')], 'Nickelodeon All-Star Brawl'),
    result(main, 14, 'Ultimate Doubles', [person(14, 'Side Bracket')]),
    result(tournament(999, main.startAt), 15, 'Ultimate Singles', [person(15, 'Outside')]),
  ]);
  const doubles = result(off, 20, 'Ultimate Doubles', [person(3, 'Team A')]);
  doubles.standings[0] = { placement: 1, name: 'Team', players: [person(3, 'Partner A'), person(4, 'Partner B')] };
  write('offweek-standings.json', [
    doubles,
    result(off, 21, 'Redemption', [person(21, 'Redemption')]),
    result(off, 22, 'Ultimate Singles', [person(22, 'Melee')], 'Melee'),
  ]);
  const loaded = loadSeriesPlayers(dir);
  assert.deepEqual(loaded.standings.map((row) => row.eventId), [10]);
  assert.deepEqual(loaded.winners.map((row) => [row.id, row.wins]), [['1', 1], ['2', 0]]);
});

test('deduplicates saved tournaments and events across eras with root records taking precedence', (t) => {
  const { dir, write } = fixture(t);
  const first = tournament(1, at('2022-01-05T23:00:00Z'));
  const second = tournament(2, at('2022-01-12T23:00:00Z'));
  const players = [person(1, 'Winner'), person(2, 'Runner-up')];
  write('tournaments-events.json', [second, first]);
  write('tournaments.json', [tournament(999, first.startAt)]);
  write('pre-rebrand/tournaments-events.json', [{ ...first, id: '1', name: 'Old stale name' }]);
  write('offweek-tournaments.json', [{ ...first, id: '1', name: 'Duplicate' }]);
  write('standings.json', [result(second, 20, 'Ultimate Singles', players), result(first, 10, 'Ultimate Singles', players)]);
  write('pre-rebrand/standings.json', [result(first, '10', 'Ultimate Singles', [person(3, 'Stale Winner')])]);
  write('chars-by-event.jsonl', [chars(second, 20, 'Ultimate Singles', ...players), chars(first, 10, 'Ultimate Singles', ...players)]);
  write('pre-rebrand/chars-by-event.jsonl', [chars(first, '10', 'Ultimate Singles', ...players)]);
  write('attendance-ultimate.json', [{ tournamentId: '1', entrants: [entrant(1, 'Winner')] }]);
  write('pre-rebrand/attendance-ultimate.json', [{ tournamentId: 1, entrants: [entrant(1, 'Earlier Attendance Alias')] }]);
  const loaded = loadSeriesPlayers(dir);
  assert.deepEqual(loaded.tournaments.map((row) => [row.id, row.name]), [[1, 'Club #1'], [2, 'Club #2']]);
  assert.deepEqual(loaded.standings.map((row) => row.eventId), [10, 20]);
  assert.equal(loaded.winners[0].wins, 2);
  assert.deepEqual(loaded.attendance, [{ id: '1', tag: 'Winner', eventsEntered: 1 }]);
});

test('ignores separate pages and attendance outside included tournament IDs', (t) => {
  const { dir, write } = fixture(t);
  const main = tournament(1, at('2024-01-02T23:00:00Z'));
  write('tournaments.json', [main]);
  write('attendance-ultimate.json', [{ tournamentId: 1, entrants: [entrant(1, 'Club Player')] }]);
  write('attendance-offweek.json', [{ tournamentId: 999, entrants: [entrant(9, 'Unlisted Ultimate')] }]);
  write('attendance-melee.json', [{ tournamentId: 999, entrants: [entrant(8, 'Unlisted Melee')] }]);
  for (const folder of ['one-offs', 'melee', 'melee-only']) {
    const other = tournament(2, main.startAt);
    write(`${folder}/tournaments-events.json`, [other]);
    write(`${folder}/standings.json`, [result(other, 20, 'Ultimate Singles', [person(2, 'Separate')])]);
    write(`${folder}/attendance-ultimate.json`, [{ tournamentId: 2, entrants: [entrant(2, 'Separate')] }]);
    write(`${folder}/chars-by-event.jsonl`, [chars(other, 20, 'Ultimate Singles', person(2, 'Separate'), person(1, 'Club Player'))]);
  }
  const loaded = loadSeriesPlayers(dir);
  assert.deepEqual(loaded.tournaments.map((row) => row.id), [1]);
  assert.deepEqual(loaded.attendance, [{ id: '1', tag: 'Club Player', eventsEntered: 1 }]);
  assert.deepEqual(loaded.standings, []);
  assert.deepEqual(loaded.winners, []);
});

test('loads root-only MNSB research without generated data or name-based merging', (t) => {
  const { dir, write } = fixture(t);
  const night = tournament(1, at('2025-06-02T23:00:00Z'));
  const players = [person(10, 'Same Tag'), person(20, 'Same Tag')];
  write('tournaments.json', [night]);
  write('standings.json', [result(night, 10, 'Ultimate Singles', players)]);
  write('attendance-ultimate.json', [{ tournamentId: 1, eventId: 10, entrants: players.map((p) => entrant(p.id, p.tag)) }]);
  write('chars-by-event.jsonl', [chars(night, 10, 'Ultimate Singles', ...players)]);
  const files = readdirSync(dir).sort();
  const loaded = loadSeriesPlayers(dir);
  assert.deepEqual(loaded.attendance, [
    { id: '10', tag: 'Same Tag', eventsEntered: 1 },
    { id: '20', tag: 'Same Tag', eventsEntered: 1 },
  ]);
  assert.deepEqual(loaded.winners.map((p) => [p.id, p.wins]), [['10', 1], ['20', 0]]);
  assert.deepEqual(readdirSync(dir).sort(), files);
});

test('includes pre-rebrand off weeks', (t) => {
  const { dir, write } = fixture(t);
  const main = tournament(1, at('2021-10-06T23:00:00Z'));
  const off = tournament(2, at('2021-10-13T23:00:00Z'));
  const players = [person(900, 'Historical Guest'), person(200, 'Rival'), person(300, 'Third'), person(400, 'Fourth')];
  write('pre-rebrand/tournaments.json', [main]);
  write('pre-rebrand/offweek-tournaments.json', [off]);
  write('pre-rebrand/standings.json', [result(main, 10, 'Ultimate Singles', players)]);
  write('pre-rebrand/offweek-standings.json', [result(off, 20, 'Off Week Singles', players)]);
  write('pre-rebrand/attendance-ultimate.json', [{ tournamentId: 1, entrants: [entrant(900, 'Historical Guest')] }]);
  write('pre-rebrand/attendance-offweek.json', [{ tournamentId: 2, entrants: [entrant(900, 'Historical Guest')] }]);
  write('pre-rebrand/attendance-melee.json', [{ tournamentId: 2, entrants: [entrant(500, 'Historical Melee')] }]);
  const loaded = loadSeriesPlayers(dir, { folded: new Map([['900', '100']]) });
  assert.deepEqual(loaded.tournaments.map((row) => row.id), [1, 2]);
  assert.deepEqual(loaded.attendance, [
    { id: '100', tag: 'Historical Guest', eventsEntered: 2 },
    { id: '500', tag: 'Historical Melee', eventsEntered: 1 },
  ]);
  assert.deepEqual(loaded.winners.map((p) => [p.id, p.wins, p.top8]), [['100', 2, 2], ['200', 0, 2], ['300', 0, 2], ['400', 0, 2]]);
});

test('returns the complete empty shape when optional research files are absent', (t) => {
  const { dir } = fixture(t);
  assert.deepEqual(loadSeriesPlayers(dir), { tournaments: [], entrantRows: [], standings: [], attendance: [], winners: [] });
});

test('doubles attendance and canonical aliases survive without individual wins', (t) => {
  const { dir, write } = fixture(t);
  const night = tournament(1, at('2026-01-07T23:00:00Z'));
  const singles = result(night, 10, 'Ultimate Singles', [person(1, 'Current'), person(2, 'Rival')]);
  const dubs = result(night, 11, 'Ultimate Dubs', [person(900, 'Team Alias')]);
  const mislabeled = result(night, 12, 'Ultimate Singles', [person(900, 'Singles Alias'), person(3, 'Partner')]);
  mislabeled.standings[1].players.push(person(4, 'Other Partner'));
  const teamChars = chars(night, 12, 'Ultimate Singles', person(900, 'Guest'), person(2, 'Rival'));
  teamChars.sets[0].lPlayers.push(person(3, 'Partner'));
  write('tournaments.json', [night]);
  write('standings.json', [singles, mislabeled]);
  write('offweek-standings.json', [dubs]);
  write('chars-by-event.jsonl', [chars(night, 10, 'Ultimate Singles', person(1, 'Current'), person(2, 'Rival')), teamChars]);
  write('attendance-offweek.json', [{ tournamentId: 1, entrants: [
    { name: 'Team', players: [person(900, 'Doubles Guest'), person(3, 'Partner')] }, entrant(1, 'Current'), entrant(2, 'Rival'),
  ] }]);
  const data = loadSeriesPlayers(dir, { folded: new Map([['900', '1']]) });
  assert.deepEqual(data.standings.map((r) => r.eventId), [10]);
  assert.deepEqual(data.winners.map((p) => [p.id, p.wins, p.top8]), [['1', 1, 1], ['2', 0, 1]]);
  assert.ok(data.winners[0].aliases.includes('Team Alias'));
  assert.ok(data.winners[0].aliases.includes('Singles Alias'));
  assert.equal(data.attendance.find((p) => p.id === '3').eventsEntered, 1);
});

test('doubles evidence in event entrants or set sides excludes otherwise singles-labeled results', (t) => {
  const { dir, write } = fixture(t);
  const night = tournament(1, at('2026-01-07T23:00:00Z'));
  const players = [person(1, 'Winner'), person(2, 'Runner-up')];
  write('tournaments.json', [night]);
  write('standings.json', [result(night, 10, 'Ultimate Singles', players), result(night, 20, 'Ultimate Singles', players)]);
  write('attendance-ultimate.json', [{ tournamentId: 1, eventId: 10, entrants: [{ name: 'Team', players }] }]);
  const team = chars(night, 20, 'Ultimate Singles', ...players);
  team.sets[0].wPlayers.push(person(3, 'Partner'));
  write('chars-by-event.jsonl', [chars(night, 10, 'Ultimate Singles', ...players), team]);
  const data = loadSeriesPlayers(dir);
  assert.deepEqual(data.standings, []);
  assert.deepEqual(data.winners, []);
  assert.equal(data.attendance.length, 2);
});

