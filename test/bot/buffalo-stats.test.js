import assert from 'node:assert/strict';
import test from 'node:test';
import '../helpers/bot.js';
import { archive, buffaloTotals, matchBuffaloPlayers, buffaloPlayerLine, buffaloContext, playerStats, closestBuffaloPlayers } from '../../src/buffalo/stats.js';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { tempFolder } from '../helpers/temp-folder.js';
import { randomFact } from '../../src/buffalo/boards.js';

test('the committed buffalo file covers the series', () => {
  const totals = buffaloTotals();
  assert.ok(totals.tournaments > 100, `expected 100+ tournaments, got ${totals.tournaments}`);
  assert.ok(totals.players > 100, `expected 100+ players, got ${totals.players}`);
});

test('the archive reads the one combined file first, and the per-bracket files without a usable one', (t) => {
  const record = (marker) => ({ tournament: { id: 1 }, marker });
  // only the markers. if this ever got the real archive instead, node's diff of it would take tens of gigabytes
  const markersIn = (folder) => archive(folder).map(({ marker }) => marker).sort();
  const folderOf = (files) => pathToFileURL(`${tempFolder(t, files)}${path.sep}`);
  const combined = folderOf({ 'archive.json': [record('combined')], 'events/10.json': record('single') });
  assert.deepEqual(markersIn(combined), ['combined'], 'the combined file wins over the per-bracket ones beside it');
  const singles = folderOf({ 'events/10.json': record('a'), 'events/11.json': record('b') });
  assert.deepEqual(markersIn(singles), ['a', 'b'], 'no combined file means the per-bracket files');
  const broken = folderOf({ 'archive.json': '{bad', 'events/10.json': record('single') });
  assert.deepEqual(markersIn(broken), ['single'], 'a broken combined file falls back instead of stopping the bot');
  const notList = folderOf({ 'archive.json': { nope: true }, 'events/10.json': record('single') });
  assert.deepEqual(markersIn(notList), ['single'], 'a combined file that is not a list of brackets falls back too');
});

test('a tag in the question matches its buffalo line', () => {
  const found = matchBuffaloPlayers('how often did KingCoreyFTW attend');
  assert.ok(found.some((player) => player.tag === 'KingCoreyFTW'), 'matches KingCoreyFTW');
  const line = buffaloPlayerLine(found[0]);
  assert.match(line, /KingCoreyFTW/);
  assert.match(line, /recorded tournaments/);
});

test('short tags never match and nothing matches nothing', () => {
  assert.deepEqual(matchBuffaloPlayers('hi'), []);
  assert.deepEqual(matchBuffaloPlayers('zzz no such tag qqq'), []);
  assert.deepEqual(matchBuffaloPlayers('Mario vs Snake in Ultimate: how do I beat Snake?'), [], 'characters are not local player records');
});

test('a precise query labels partial coverage and applies game, date and opponent filters', () => {
  assert.equal(buffaloContext({ player: 'zzz not a player qqq' }).found, false);
  const context = buffaloContext({ player: 'KingCoreyFTW', gameId: 1386, since: 1, until: 9999999999, tournament: 'Smash', opponent: 'MysticArts' });
  assert.ok(context.players.length >= 1);
  assert.ok(context.players.every((p) => p.sets.every((s) => s.game.id === 1386)));
  assert.ok(context.players.every((p) => p.sets.every((s) => [...s.wPlayers, ...s.lPlayers].some((who) => who.tag === 'MysticArts'))));
  assert.match(context.note, /counts are minimums/);
  const recent = buffaloContext().recent;
  assert.ok(recent.length > 0);
  assert.ok(recent.every((r, i) => !i || r.date <= recent[i - 1].date), 'recent is date-ordered, not filename-ordered');
  assert.ok(recent.every((r) => Number.isInteger(r.entrants) && r.day), 'each recent bracket says how many entered and when, in Buffalo time');
  assert.equal(buffaloContext({ gameId: -1 }).totals.events, 0);
});

test('a partial, spaced or misspelled tag finds the most active saved player it likely means', () => {
  for (const typed of ['kingcorey', 'King Corey', 'KingCoryFTW']) {
    const [first] = closestBuffaloPlayers(typed);
    assert.equal(first.tag, 'KingCoreyFTW', typed);
    assert.ok(first.nights > 100 && first.games.includes('Ultimate'), 'the regular, with the games they played');
  }
  assert.equal(closestBuffaloPlayers('samitron')[0].tag, 'Samatron', 'a typo beats a short tag inside what was typed');
  assert.ok(closestBuffaloPlayers('Samatron (Melee)').some((p) => p.tag === 'Samatron'), 'a tag inside what was typed still counts');
  assert.deepEqual(closestBuffaloPlayers('jo'), [], 'too short to guess');
  const missing = buffaloContext({ player: 'KingCoryFTW' });
  assert.equal(missing.found, false);
  assert.equal(missing.candidates[0].tag, 'KingCoreyFTW');
  assert.match(missing.note, /Pick the likely person/);
});

test('DQs, missing scores, doubles and repeated tournament appearances stay distinct', () => {
  const a = { id: 1, tag: 'A' }, b = { id: 2, tag: 'B' }, partner = { id: 3, tag: 'Partner' };
  const tournament = { id: 1, startAt: 100 };
  const entrants = [{ players: [a, partner] }, { players: [b] }];
  const set = { id: 's', wPlayers: [a, partner], lPlayers: [b], wScore: 2, lScore: 1 };
  const records = [
    { tournament, event: { id: 1 }, entrants, standings: [{ placement: 1, players: [a, partner] }], sets: [set, { ...set, id: 'dq', dq: true }] },
    { tournament, event: { id: 2 }, entrants, standings: [{ placement: 2, players: [a] }], sets: [{ ...set, id: 'unknown', wPlayers: [b], lPlayers: [a], wScore: null, lScore: null }] },
    { tournament: { id: 2 }, event: { id: 3 }, entrants: [], standings: [], sets: [] },
  ];
  const stats = playerStats(a, records);
  assert.equal(stats.nights, 1, 'two brackets at one tournament count once');
  assert.equal(stats.titles, 1);
  assert.equal(stats.best, 1);
  assert.equal(stats.setWins, 1);
  assert.equal(stats.setLosses, 1);
  assert.equal(stats.gameWins, 2, 'a set without scores adds no games');
  assert.equal(stats.gameLosses, 1);
  assert.equal(playerStats(partner, records).setWins, 1, 'each doubles partner gets their result');
  assert.equal(playerStats({ id: 99 }, records).best, null);
});

test('every random fact can be picked, for ultimate and for melee', () => {
  // the draws are the game, then the fact, then the pick inside it
  for (const gameDraw of [0, 0.99]) {
    for (let fact = 0; fact < 8; fact++) {
      const draws = [gameDraw, (fact + 0.5) / 8, 0, 0];
      const text = randomFact(() => draws.shift() ?? 0);
      assert.equal(typeof text, 'string');
      assert.ok(text.length > 10, text);
    }
  }
});
