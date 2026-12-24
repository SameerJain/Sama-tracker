// MNSB's pages for other games, from the folder each game's brackets are saved in
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SF6_ROSTER } from '../../series/stats/rosters.mjs';
import { cardIdsOf, cardOf, MNSB, readPage, readSaved, sectionsOf, textOf } from '../helpers/built-pages.js';

const SLUG = 'monday-night-smashball';
const pageOf = (view) => readPage(`${MNSB}/${view}.html`);
const GAMES = { sf6: 'Street Fighter 6', rivals: 'Rivals of Aether' };

test('each game\'s page counts its own brackets once, and no other page does', () => {
  const series = readSaved(`${SLUG}/standings.json`);
  for (const [view, name] of Object.entries(GAMES)) {
    const own = readSaved(`${SLUG}/${view}/standings.json`);
    assert.ok(own.length > 0 && own.every((row) => row.game === name), view);
    // a bracket start.gg never finished has no placements, so it can't be anyone's win
    assert.ok(own.every((row) => !row.standings.length || row.standings.some((each) => each.placement === 1)), view);
    assert.match(cardOf(pageOf(view), 'all'), new RegExp(`<h2>All ${own.length} events`), view);
    assert.doesNotMatch(cardOf(pageOf(view), 'winners'), /Doubles wins/, view);
    // a game page reads the series' standings as well as its folder's, so a row left in both would count twice
    assert.equal(series.filter((row) => row.game === name).length, 0, view);
  }
  const sides = textOf(cardOf(pageOf('index'), 'sides'));
  assert.match(sides, /Rivals of Aether II 1 event/);
  assert.match(sides, /Street Fighter 6 and Rivals of Aether have their own pages\./);
  assert.doesNotMatch(sides, /Rivals of Aether \d|aren't covered here/);
});

test('a game nobody reports characters for shows its whole roster instead', () => {
  const [, roster] = pageOf('sf6').match(/<div class="rostergrid">([\s\S]*?)<\/div>/);
  for (const character of SF6_ROSTER) assert.ok(roster.includes(`${character}</span>`), character);
  assert.equal(roster.match(/<img class="chead"/g).length, SF6_ROSTER.length);
});

test('every MNSB page reaches every other, and both game pages have the same cards', () => {
  const views = { index: 'Ultimate', melee: 'Melee', ...GAMES };
  for (const [view, name] of Object.entries(views)) {
    const [box] = pageOf(view).match(/<div class="viewswitch"[\s\S]*?<div class="viewtiles">/);
    assert.match(box, new RegExp(`<span class="on"[^>]*aria-current="page">${name}<`), view);
    for (const [other, label] of Object.entries(views)) {
      if (other !== view) assert.ok(box.includes(`<a href="${other}.html">${label}<`), `${view} to ${other}`);
    }
  }
  // Wrapped is only on a page with a big enough year
  const without = (list, name) => list.filter((each) => each !== name);
  assert.deepEqual(without(sectionsOf(pageOf('rivals')), 'Wrapped'), without(sectionsOf(pageOf('sf6')), 'Wrapped'));
  for (const id of without(cardIdsOf(pageOf('sf6')), 'wrapped')) assert.ok(cardIdsOf(pageOf('rivals')).includes(id), id);
});

test('new nights keep Rivals out of the side brackets, but not Rivals II', () => {
  const { skipGames, extraGames } = JSON.parse(readFileSync('series/series.json', 'utf8'))[SLUG];
  assert.ok(skipGames.includes('Rivals of Aether') && !skipGames.includes('Rivals of Aether II'));
  assert.deepEqual(extraGames.find((game) => game.folder === 'rivals'), { id: 24, name: 'Rivals of Aether', folder: 'rivals' });
});
