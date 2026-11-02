import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadSeriesPlayers } from '../series/shared/player-data.mjs';
import { headToHead, headToHeadSets } from '../series/shared/compute.mjs';
import { hubBundle } from '../web/build.mjs';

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
  const dir = mkdtempSync(path.join(os.tmpdir(), 'series-player-data-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (file, rows) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), file.endsWith('.jsonl')
      ? rows.map((row) => JSON.stringify(row)).join('\n') + '\n'
      : JSON.stringify(rows));
  };
  return { dir, write };
}

test('combines root and pre-rebrand guests before counting nights, wins and head-to-heads', (t) => {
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
  write('pre-rebrand/attendance-ultimate.json', [{ tournamentId: 1, eventId: 11, entrants: [entrant(900, 'Old Attendance'), entrant(200, 'Rival')] }]);
  write('pre-rebrand/chars-by-event.jsonl', [oldChars]);
  write('tournaments-events.json', [renamedNight]);
  write('offweek-tournaments.json', [offNight]);
  write('standings.json', [newResult]);
  write('offweek-standings.json', [offResult]);
  write('attendance-ultimate.json', [{ tournamentId: 2, eventId: 22, entrants: [entrant(100, 'Current'), entrant(200, 'Rival')] }]);
  write('attendance-offweek.json', [{ tournamentId: 3, eventIds: [33], entrants: [entrant(901, 'Off Attendance'), entrant(200, 'Rival')] }]);
  write('attendance-melee.json', [
    { tournamentId: 2, eventId: 24, entrants: [entrant(900, 'Melee Guest'), entrant(300, 'Melee Friend')] },
    { tournamentId: 999, eventId: 999, entrants: [entrant(400, 'Unlisted')] },
  ]);
  write('chars-by-event.jsonl', [newChars]);
  write('offweek-chars-by-event.jsonl', [offChars]);

  const loaded = loadSeriesPlayers(dir, { folded });
  assert.deepEqual(Object.keys(loaded).sort(), ['attendance', 'charRows', 'crowds', 'entrantRows', 'eventSlugs', 'retention', 'standings', 'tournamentRows', 'tournaments', 'winners']);
  assert.deepEqual(loaded.tournaments.map((row) => row.id), [1, 2, 3]);
  assert.deepEqual(loaded.tournaments[0], {
    ...oldNight, date: '2023-09-06', url: 'https://www.start.gg/tournament/club-1', attendees: 12,
    winner: { tag: 'Old Guest' },
  });
  assert.equal(loaded.tournaments[1].date, '2023-09-06');
  assert.equal(loaded.entrantRows.length, 2);
  assert.deepEqual(loaded.attendance, [
    { id: '100', tag: 'Old Attendance', eventsEntered: 2 },
    { id: '200', tag: 'Rival', eventsEntered: 2 },
    { id: '300', tag: 'Melee Friend', eventsEntered: 1 },
  ]);
  assert.deepEqual(loaded.retention, { distinctPlayers: 3 });
  const winner = loaded.winners.find((p) => p.id === '100');
  assert.deepEqual({ ...winner, aliases: [...winner.aliases].sort() }, {
    id: '100', tag: 'Old Guest',
    aliases: ['Current', 'Melee Guest', 'Off Attendance', 'Off Guest', 'Old Attendance', 'Old Guest', 'Sponsor | Old Guest'].sort(),
    wins: 3, top8: 3, seconds: 0, thirds: 0, fourths: 0, fifths: 0, sevenths: 0,
    first: '2023-09-06', last: '2023-09-13', mostUsedCharacter: { name: 'Fox', games: 3 },
  });
  assert.equal(loaded.winners.find((p) => p.id === '200').seconds, 3);
  assert.deepEqual(loaded.standings.map((row) => String(row.standings[0].players[0].id)), ['100', '100', '100']);
  assert.deepEqual(loaded.charRows.map((row) => row.eventId), [11, 22, 33]);
  const dated = (key) => loaded.charRows.flatMap((row) => row[key].map((s) => ({ ...s, startAt: row.startAt })));
  const full = headToHeadSets(dated('sets'));
  assert.equal(full.length, 1);
  assert.deepEqual([full[0].a.id, full[0].b.id, full[0].aSets, full[0].aGames, full[0].bGames], ['100', '200', 3, 6, 3]);
  const sample = headToHead(dated('games'));
  assert.deepEqual([sample.length, sample[0].sets, sample[0].aGames], [1, 3, 3]);
  assert.deepEqual([...folded], [['900', '100'], ['901', '100']]);
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'pre-rebrand/standings.json'), 'utf8'))[0].standings[0].players[0].id, 900);
});

test('filters redemption, non-Ultimate results and nonstandard character brackets', (t) => {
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
  write('chars-by-event.jsonl', [
    chars(main, 10, 'Smash Ultimate', ...players),
    chars(main, 11, 'Ultimate Singles Redemption', ...players),
    chars(main, 12, 'Ultimate Singles', ...players, 'Melee'),
    chars(main, 14, 'Ultimate Doubles', ...players),
    chars(main, 16, 'Ultimate Singles', ...players, null),
    chars(tournament(999, main.startAt), 17, 'Ultimate Singles', ...players),
  ]);
  write('offweek-chars-by-event.jsonl', [
    chars(off, 30, 'Off Week Singles', ...players),
    chars(off, 31, 'Redemption Ultimate Singles', ...players),
    chars(off, 32, 'Melee Singles', ...players, 'Melee'),
    chars(off, 33, 'Ultimate Doubles', ...players),
    chars(off, 34, 'Ultimate Singles Anything Goes', ...players),
    chars(off, 35, 'Gentleman Ultimate Singles', ...players),
  ]);
  const loaded = loadSeriesPlayers(dir);
  assert.deepEqual(loaded.standings.map((row) => row.eventId), [10]);
  assert.deepEqual(loaded.charRows.map((row) => row.eventId), [10, 30]);
  assert.deepEqual(loaded.winners.map((row) => [row.id, row.wins]), [['1', 1], ['2', 0]]);
  assert.equal(loaded.tournaments[1].winner, null);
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
  assert.deepEqual(loaded.charRows.map((row) => row.eventId), [10, 20]);
  assert.equal(loaded.winners[0].wins, 2);
  assert.equal(loaded.winners[0].mostUsedCharacter.games, 2);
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
  assert.deepEqual(loaded.retention, { distinctPlayers: 1 });
  assert.deepEqual(loaded.standings, []);
  assert.deepEqual(loaded.charRows, []);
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
  assert.deepEqual(loaded.winners.map((p) => [p.id, p.wins, p.seconds]), [['10', 1, 0], ['20', 0, 1]]);
  assert.equal(loaded.retention.distinctPlayers, 2);
  assert.equal(loaded.charRows.length, 1);
  assert.deepEqual(readdirSync(dir).sort(), files);
});

test('includes pre-rebrand off weeks and sets without character reports', (t) => {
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
  const unreported = chars(off, 20, 'Off Week Singles', players[0], players[1]);
  delete unreported.games;
  write('pre-rebrand/offweek-chars-by-event.jsonl', [unreported]);
  const loaded = loadSeriesPlayers(dir, { folded: new Map([['900', '100']]) });
  assert.deepEqual(loaded.tournaments.map((row) => row.id), [1, 2]);
  assert.deepEqual(loaded.attendance, [
    { id: '100', tag: 'Historical Guest', eventsEntered: 2 },
    { id: '500', tag: 'Historical Melee', eventsEntered: 1 },
  ]);
  assert.deepEqual(loaded.winners.map((p) => [p.id, p.wins, p.seconds, p.thirds, p.fourths]), [
    ['100', 2, 0, 0, 0], ['200', 0, 2, 0, 0], ['300', 0, 0, 2, 0], ['400', 0, 0, 0, 2],
  ]);
  assert.equal(loaded.winners[0].mostUsedCharacter, null);
  assert.deepEqual(loaded.charRows[0].games, []);
  assert.equal(loaded.charRows[0].sets[0].wPlayers[0].id, '100');
  assert.equal(headToHeadSets(loaded.charRows[0].sets)[0].aGames, 2);
});

test('returns the complete empty shape when optional research files are absent', (t) => {
  const { dir } = fixture(t);
  assert.deepEqual(loadSeriesPlayers(dir), {
    tournaments: [], crowds: [], entrantRows: [], tournamentRows: [], standings: [], charRows: [], winners: [], attendance: [], eventSlugs: {}, retention: { distinctPlayers: 0 },
  });
});

test('off-week sets get their event path from the standings, since those tournaments keep no events list', (t) => {
  const { dir, write } = fixture(t);
  const main = { ...tournament(1, at('2026-01-07T23:00:00Z')), events: [{ id: 10, name: 'Ultimate Singles', slug: 'tournament/club-1/event/singles' }] };
  const off = tournament(2, at('2026-01-14T23:00:00Z'));
  write('tournaments-events.json', [main]);
  write('offweek-tournaments.json', [off]);
  write('offweek-standings.json', [{ ...result(off, 20, 'Ultimate Singles', [person(1, 'A'), person(2, 'B')]), eventSlug: 'tournament/club-2/event/singles' }]);
  const { eventSlugs } = loadSeriesPlayers(dir);
  assert.deepEqual(eventSlugs, { 10: ['tournament/club-1/event/singles', 1], 20: ['tournament/club-2/event/singles', 2] });
});

test('the hub\'s head-to-head sources link each set under its event', (t) => {
  const { dir, write } = fixture(t);
  const night = tournament(1, at('2026-01-07T23:00:00Z'));
  const a = person(1, 'A'), b = person(2, 'B');
  write('tournaments.json', [night]);
  write('standings.json', [{ ...result(night, 10, 'Ultimate Singles', [a, b]), eventSlug: 'tournament/club-1/event/singles' }]);
  write('attendance-ultimate.json', [{ tournamentId: 1, eventId: 10, entrants: [entrant(1, 'A'), entrant(2, 'B')] }]);
  write('chars-by-event.jsonl', [chars(night, 10, 'Ultimate Singles', a, b)]);
  const bundle = hubBundle([{ slug: 'club', reg: { name: 'Club' }, data: loadSeriesPlayers(dir) }]);
  assert.deepEqual(bundle.h2hSources['1|2'], [['set-10', 10]]);
  assert.deepEqual(bundle.eventSlugs[10], ['tournament/club-1/event/singles', 1]);
});

test('the hub\'s both-series rows carry the id their source lists open by', (t) => {
  const load = (slug) => {
    const { dir, write } = fixture(t);
    const night = tournament(slug === 'one' ? 1 : 2, at('2026-01-07T23:00:00Z'));
    write('tournaments.json', [night]);
    write('attendance-ultimate.json', [{ tournamentId: night.id, eventId: 10, entrants: [entrant(1, 'A')] }]);
    return { slug, reg: { name: slug }, data: loadSeriesPlayers(dir) };
  };
  assert.deepEqual(hubBundle([load('one'), load('two')]).bothSeries, [{ id: '1', tag: 'A', totalEvents: 2, totalWins: 0 }]);
});

test('hub membership keeps the original tournament while attendance merges the New York evening', (t) => {
  const { dir, write } = fixture(t);
  const first = tournament(1, at('2026-01-07T23:00:00Z'));
  const second = tournament(2, at('2026-01-08T01:00:00Z'));
  write('tournaments.json', [first, second]);
  write('attendance-ultimate.json', [
    { tournamentId: 1, eventId: 10, entrants: [entrant(1, 'A only'), entrant(900, 'Old shared')] },
    { tournamentId: 2, eventId: 20, entrants: [entrant(2, 'B only'), entrant(100, 'Shared')] },
  ]);
  write('attendance-melee.json', [{ tournamentId: 2, eventId: 21, entrants: [entrant(3, 'B melee only')] }]);
  const folded = new Map([['900', '100']]);
  const data = loadSeriesPlayers(dir, { folded });
  assert.equal(data.entrantRows.length, 1);
  assert.ok(data.attendance.every((p) => p.eventsEntered === 1));
  assert.deepEqual(data.tournamentRows.map((r) => [r.tournamentId, r.entrants.length]), [[1, 2], [2, 2], [2, 1]]);
  assert.equal(data.tournamentRows[0].entrants[1].players[0].id, '100');
  const bundle = hubBundle([{ slug: 'club', reg: { name: 'Club' }, data }], { folded });
  const p = (id) => bundle.players.find((p) => p.id === id);
  assert.deepEqual(p('1').tids, ['1']);
  assert.deepEqual(p('2').tids, ['2']);
  assert.deepEqual(p('3').tids, ['2']);
  assert.deepEqual(p('100').tids, ['1', '2']);
  assert.equal(p('100').totalEvents, 1);
  assert.deepEqual(new Set(p('100').aliases), new Set(['Old shared', 'Shared']));
});

test('doubles attendance and canonical aliases survive without individual wins or character stats', (t) => {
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
  assert.deepEqual(data.charRows.map((r) => r.eventId), [10]);
  assert.deepEqual(data.winners.map((p) => [p.id, p.wins, p.top8]), [['1', 1, 1], ['2', 0, 1]]);
  assert.ok(data.winners[0].aliases.includes('Team Alias'));
  assert.ok(data.winners[0].aliases.includes('Singles Alias'));
  assert.equal(data.attendance.find((p) => p.id === '3').eventsEntered, 1);
  assert.equal(data.winners[0].mostUsedCharacter.games, 1);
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
  assert.deepEqual(data.charRows, []);
  assert.equal(data.attendance.length, 2);
});

test('fifth and seventh finishes reach the hub as top 8s without becoming wins', (t) => {
  const { dir, write } = fixture(t);
  const night = tournament(1, at('2026-01-07T23:00:00Z'));
  const row = result(night, 10, 'Ultimate Singles', [person(1, 'Winner'), person(2, 'Fifth'), person(3, 'Seventh')]);
  row.standings[1].placement = 5;
  row.standings[2].placement = 7;
  write('tournaments.json', [night]);
  write('standings.json', [row]);
  write('attendance-ultimate.json', [{ tournamentId: 1, eventId: 10, entrants: row.standings }]);
  const data = loadSeriesPlayers(dir);
  const bundle = hubBundle([{ slug: 'club', reg: { name: 'Club' }, data }]);
  assert.deepEqual(bundle.players.map((p) => [p.id, p.totalWins, p.totalTop8, p.fifths, p.sevenths]), [
    ['1', 1, 1, 0, 0], ['2', 0, 1, 1, 0], ['3', 0, 1, 0, 1],
  ]);
  assert.deepEqual(bundle.series[0].topWinners.map((p) => p.top8), [1, 1, 1]);
});
