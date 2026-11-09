import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { RIVALS_ROSTER, ROSTERS } from '../series/shared/compute.mjs';

const page = (file) => readFileSync(`monday-night-smashball/${file}`, 'utf8');
const saved = (file) => JSON.parse(readFileSync(`research_notes/monday-night-smashball/${file}`, 'utf8'));
const cardsOf = (html) => [...html.matchAll(/<div class="card" id="([^"]+)"/g)].map((match) => match[1]);
const sectionsOf = (html) => [...html.matchAll(/class="sectionhead">([^<]+)/g)].map((match) => match[1]);

test('the Rivals page has every section the Street Fighter 6 page has', (t) => {
  if (!existsSync('monday-night-smashball/rivals.html')) return t.skip('not built here');
  const rivals = page('rivals.html');
  const sf6 = page('sf6.html');
  assert.deepEqual(sectionsOf(rivals), sectionsOf(sf6));
  for (const id of cardsOf(sf6)) assert.ok(cardsOf(rivals).includes(id), id);
});

test('the Rivals page counts each of its own brackets once, and Rivals II stays a side bracket', (t) => {
  if (!existsSync('monday-night-smashball/rivals.html')) return t.skip('not built here');
  const rivals = page('rivals.html');
  const own = saved('rivals/standings.json');
  assert.equal(rivals.match(/<body data-view="([^"]+)"/)[1], 'rivals');
  assert.ok(own.length > 0);
  assert.ok(own.every((row) => row.game === 'Rivals of Aether'));
  // a game page reads the series' standings as well as its folder's, so a row left in both would count twice
  const series = saved('standings.json');
  assert.equal(series.filter((row) => row.game === 'Rivals of Aether').length, 0);
  assert.match(rivals, new RegExp(`All ${own.length}<`));
  // a bracket with no real set never makes the page
  assert.ok(own.every((row) => row.standings.some((each) => each.placement === 1)));
  assert.ok(Object.values(saved('rivals/done.json')).includes('no sets played'));

  const home = page('index.html');
  const sides = home.slice(home.indexOf('id="sides"'), home.indexOf('class="sectionhead"', home.indexOf('id="sides"')));
  assert.match(sides, /Rivals of Aether II<\/span> 1 event/);
  assert.match(sides, /Street Fighter 6 and Rivals of Aether have their own pages\./);
  assert.doesNotMatch(sides, /Rivals of Aether<\/span>/);
  assert.equal(series.filter((row) => row.game === 'Rivals of Aether II').length, 1);
});

test('every MNSB page can reach the Rivals page, and it can reach them', (t) => {
  if (!existsSync('monday-night-smashball/rivals.html')) return t.skip('not built here');
  for (const file of ['index.html', 'melee.html', 'sf6.html']) {
    assert.match(page(file), /<a href="rivals\.html">Rivals of Aether</, file);
    assert.match(page('rivals.html'), new RegExp(`<a href="${file.replace('.', '\\.')}">`), file);
  }
  assert.match(page('rivals.html'), /<span class="on"[^>]*aria-current="page">Rivals of Aether</);
  assert.match(page('rivals.html'), /body\[data-view="rivals"\]\.dark\{/);
});

test('new nights keep Rivals out of the side brackets, but not Rivals II', () => {
  const { skipGames, extraGames } = JSON.parse(readFileSync('series/series.json', 'utf8'))['monday-night-smashball'];
  assert.ok(skipGames.includes('Rivals of Aether'));
  assert.ok(!skipGames.includes('Rivals of Aether II'));
  assert.deepEqual(extraGames.find((game) => game.folder === 'rivals'), { id: 24, name: 'Rivals of Aether', folder: 'rivals' });
});

test('the whole Rivals roster has a small icon', () => {
  assert.equal(RIVALS_ROSTER.length, 18);
  assert.equal(ROSTERS['Rivals of Aether'], RIVALS_ROSTER);
  const index = JSON.parse(readFileSync('series/shared/char-icons.json', 'utf8'));
  for (const name of RIVALS_ROSTER) {
    const file = index[`Rivals of Aether|${name}`];
    assert.ok(file, name);
    // every site carries a copy
    assert.ok(statSync(`series/shared/char-icons/${file}`).size < 40_000, file);
  }
});
