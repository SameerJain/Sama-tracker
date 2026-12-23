// the charts as they're drawn, read back through a fake page
import assert from 'node:assert/strict';
import test from 'node:test';
import { attendanceChart } from '../../series/page/attendance-chart.mjs';
import { barList, foldedBars, growthLine, hbars } from '../../series/page/charts.mjs';
import { numberChart, runColor } from '../../series/page/history.mjs';
import { ACADEMIC } from '../../series/page/periods.mjs';
import { fakePage } from '../helpers/fake-page.js';

const DAY = 86400;
const nights = [10, 30, 20].map((attendees, i) => ({
  startAt: 1_700_000_000 + i * 200 * DAY, attendees, name: `Night ${i}`, date: `day ${i}`,
}));
const drawn = (html) => fakePage(html).document;
const sizeOf = (svg) => svg.getAttribute('viewBox').split(' ').slice(2).map(Number);

test('a wide and a phone attendance chart both show every night until Play, and every line can be hovered', () => {
  for (const options of [{}, { period: ACADEMIC, compact: true }]) {
    const document = drawn(attendanceChart(nights, options));
    const [width, height] = sizeOf(document.querySelector('svg'));
    const clip = document.querySelector('clippath rect');
    assert.deepEqual([clip.getAttribute('width'), clip.getAttribute('height')], [String(width), String(height)]);
    assert.deepEqual(document.querySelectorAll('.dot').map((dot) => dot.dataset.y), ['10', '30', '20']);
    const lines = document.querySelectorAll('.hit').map((line) => line.dataset.series);
    for (const line of ['attendance', '5-tournament average', 'straight-line trend (whole)']) assert.ok(lines.includes(line), line);
    // the page turns a spot on a line back into a date and a count with these
    assert.deepEqual(
      [document.querySelector('svg').dataset.x0, document.querySelector('svg').dataset.ymax],
      [String(nights[0].startAt), '30'],
    );
  }
});

test('the growth line ends on everyone who ever came', () => {
  const svg = growthLine([
    { startAt: 100, total: 2, newPlayers: 2, date: 'a', name: 'One' },
    { startAt: 200, total: 5, newPlayers: 3, date: 'b', name: 'Two' },
  ]);
  assert.match(svg, /distinct players ever \(5\)/);
  assert.equal(drawn(svg).querySelectorAll('.dot').at(-1).dataset.y, '5');
});

test('bars are drawn to one scale, open their own list and stay wide enough for a finger', () => {
  const document = drawn(barList([{ label: '1 event', value: 1, key: 'h:1' }, { label: '100 events', value: 100, key: 'h:100' }]));
  const bars = document.querySelectorAll('.bar-h');
  assert.deepEqual(
    bars.map((bar) => [bar.dataset.x, bar.dataset.y, bar.dataset.k]),
    [['1 event', '1', 'h:1'], ['100 events', '100', 'h:100']],
  );
  const html = barList([{ label: 'a', value: 1 }, { label: 'b', value: 100 }]);
  assert.deepEqual([...html.matchAll(/\* (\d\.\d+)\)/g)].map((share) => share[1]), ['0.0100', '1.0000']);
  assert.match(html, /--hit:44px/);
  assert.equal(barList([]), '');
  assert.deepEqual(sizeOf(drawn(hbars([{ label: 'Ann', value: 3 }])).querySelector('svg')), [640, 41]);
});

test('a long bar list folds after its top 25, on one scale', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ label: `P${i}`, value: 40 - i }));
  const [shown, folded] = foldedBars(items).split('<details class="morebars">');
  assert.deepEqual([shown, folded].map((part) => part.match(/class="bar"/g).length), [25, 15]);
  assert.match(folded, /Show all 40/);
  // the first bar under the fold isn't full width
  assert.match(folded, /\* 0\.3750\)/);
  assert.doesNotMatch(foldedBars(items.slice(0, 30)), /details/);
});

test('numbered nights are circles for Ultimate and squares for Melee, each in its own color', () => {
  const run = (name, id, startAt) => ({ name, nights: [{ id, startAt, number: 1 }] });
  const { svg } = numberChart([run('Club', 1, 10), run('Melee', 2, 20)]);
  assert.match(svg, /<circle[^>]+data-k="n:1"/);
  assert.match(svg, /<rect[^>]+data-k="n:2"/);
  assert.equal(new Set([runColor(0, 'Club'), runColor(0, 'Melee'), runColor(0, 'SmashBall')]).size, 3);
});
