// who plays which characters, and how much of what was played has its characters reported
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import test from 'node:test';
import { charHead, coverageNote } from '../../series/page/page.mjs';
import { characterCoverage, charUsers, matchupMatrix, wilson } from '../../series/stats/characters.mjs';
import { ROSTERS } from '../../series/stats/rosters.mjs';

const person = (id) => ({ id, tag: `P${id}` });
const set = (id, more) => ({ id, wPlayers: [person(1)], lPlayers: [person(2)], wScore: 2, lScore: 1, ...more });
const game = (setId, more) => ({ setId, wChar: 'Fox', lChar: 'Mario', wPlayers: [person(1)], lPlayers: [person(2)], ...more });
const met = (wChar, lChar) => ({ wChar, lChar });

test('the matchup matrix has both sides of every game with two characters reported, and a mirror is always even', () => {
  const { chars, cells } = matchupMatrix([
    met('Fox', 'Falco'), met('Fox', 'Falco'), met('Falco', 'Fox'), met('Fox', 'Fox'), met('Marth', 'Fox'),
    // one side alone says nothing, not even about how much it was played
    met('Marth'), met(undefined, 'Falco'), met('Solo', ''),
    // a random pick isn't a character
    met('Random Character', 'Fox'), met('Fox', 'Random Character'),
  ], { minGames: 1 });
  assert.deepEqual(chars, ['Fox', 'Falco', 'Marth']);
  assert.deepEqual(cells.Fox, {
    Falco: { games: 3, wins: 2, winrate: 2 / 3 }, Fox: { games: 2, wins: 1, winrate: 0.5 }, Marth: { games: 1, wins: 0, winrate: 0 },
  });
  assert.deepEqual(cells.Falco.Fox, { games: 3, wins: 1, winrate: 1 / 3 });
});

test('the matrix takes the most played few, or everyone with enough games', () => {
  const games = [met('Fox', 'Falco'), met('Fox', 'Falco'), met('Fox', 'Falco'), met('Marth', 'Fox')];
  assert.deepEqual(
    [2, { minGames: 3 }, { minGames: 4 }].map((limit) => matchupMatrix(games, limit).chars),
    [['Fox', 'Falco'], ['Fox', 'Falco'], ['Fox']],
  );
});

test('a character\'s players count once each, and a few wins in a row are still a guess', () => {
  assert.deepEqual(charUsers([game(1), game(2), game(3, { wPlayers: [person(3)] })]), { Fox: 2, Mario: 1 });
  const { low, high } = wilson(3, 3);
  assert.ok(low < 0.5 && high === 1);
});

test('coverage goes by scored games and finished sets, and never counts a game twice', () => {
  const coverage = characterCoverage([{
    sets: [
      set(1), set(2), set(3, { wScore: null, lScore: null }), set(4, { dq: true, wScore: 0, lScore: -1 }), set(5),
      set(6, { eventName: 'Ultimate Doubles' }),
    ],
    // set 1 has one game too many, 2 is a game short, 3 has no score to go by and 99 is nobody's
    games: [1, 1, 1, 1, 2, 2, 3, 4, 99].map((id) => game(id)).concat(game(5, { lChar: null })),
  }]);
  assert.deepEqual(coverage, {
    games: 9, reportedGames: 5, sampleGames: 9, sets: 4, fullSets: 1, gamePercent: 5 / 9 * 100, setPercent: 25,
  });
  const note = coverageNote(coverage);
  assert.match(note, /Game coverage: 55\.6%<\/b>\. 5 of 9 scored games/);
  assert.match(note, /Set coverage: 25\.0%<\/b>\. Only 1 of 4 sets have both characters reported for every game/);
  assert.match(note, /VERY THIN/);
});

test('with no scores saved the coverage says so instead of guessing', () => {
  const { games, sets, gamePercent } = characterCoverage([{ sets: [set(1, { wScore: null, lScore: null })], games: [game(1)] }]);
  assert.deepEqual([games, sets, gamePercent], [0, 1, null]);
  // old saved rows only have totals
  assert.equal(characterCoverage([{ totalSets: 2, setsWithChars: 1, games: [game(1)] }]).setPercent, 0);
  assert.match(coverageNote(characterCoverage([])), /Game coverage: unavailable[\s\S]*Set coverage: unavailable/);
});

test('every character on a roster has its game\'s icon, and an unknown one stays plain text', () => {
  for (const [name, roster] of Object.entries(ROSTERS)) {
    assert.equal(new Set(roster).size, roster.length, name);
    for (const character of roster) {
      const [, file] = charHead(name, character).match(/src="images\/chars\/([^"]+)"/) ?? assert.fail(`${name}: ${character}`);
      assert.ok(existsSync(`series/page/char-icons/${file}`), file);
    }
  }
  assert.notEqual(charHead('Ultimate', 'Fox'), charHead('Melee', 'Fox'));
  assert.equal(charHead('Ultimate', 'Nobody Here'), '');
  // every site carries a copy of each
  for (const file of readdirSync('series/page/char-icons')) assert.ok(statSync(`series/page/char-icons/${file}`).size < 40_000, file);
});
