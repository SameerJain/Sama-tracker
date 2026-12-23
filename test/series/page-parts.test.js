// the small pieces every card is made of
import assert from 'node:assert/strict';
import test from 'node:test';
import { scrollTable, seriesSwitcher } from '../../series/page/page.mjs';

test('a header\'s class carries to its whole column, and the rest stay plain', () => {
  const headers = '<th class="tx">Player</th><th class="lo">Wins</th><th class="wr">Note</th><th>Date</th>';
  assert.match(scrollTable(headers, '', { id: 'x', class: 'old' }), /<table id="x" class="tx-1 lo-2 wr-3 old"><tr>/);
  assert.match(scrollTable('<th>A</th>', '<tr></tr>', { full: true }), /<table data-full="1"><tr><th>A<\/th><\/tr><tr><\/tr><\/table>/);
});

test('the switcher links every other series, by its folder when it has no address yet', () => {
  const registry = { a: { name: 'Aye', short: 'A', url: 'https://a.example', outDir: 'a' }, b: { name: 'Bee', outDir: 'sites/b' } };
  assert.match(
    seriesSwitcher('a', registry),
    /<span class="pill u">A<\/span> · <a class="series-link" href="\.\.\/b\/index\.html">Bee<\/a>/,
  );
  assert.match(seriesSwitcher('b', registry), /<a class="series-link" href="https:\/\/a\.example">A<\/a>/);
});
