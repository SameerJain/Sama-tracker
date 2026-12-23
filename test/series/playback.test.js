// Play on the two charts that have it: the html it's built with, and the browser code on a fake page
import assert from 'node:assert/strict';
import test from 'node:test';
import { playAttendance, playback, playRuns, tallyNumber } from '../../series/page/browser/playback.mjs';
import { sortTables } from '../../series/page/browser/sort.mjs';
import { attendancePlayer, runsPlayer } from '../../series/page/playback.mjs';
import { fakePage } from '../helpers/fake-page.js';

const winner = (n, game = 'Ultimate') => ({ id: String(n), tag: `Winner ${n}`, game, wins: 8 - n });
const STEPS = [
  ['Club', 1, '2026-01-01', 10, false, '#2563eb'],
  ['Club', 2, '2026-01-02', null, false, '#2563eb'],
  ['Melee', 1, '2026-01-03', 5, true, '#933ea9'],
];
const SNAPSHOTS = [
  { brackets: 1, nights: 1, uniqueEntrants: 0, sets: 0, games: 0, winners: [] },
  { brackets: 2, nights: 2, uniqueEntrants: 1200, sets: 12, games: 30, winners: [winner(1)] },
  {
    brackets: 3, nights: 3, uniqueEntrants: 1300, sets: 15, games: 38,
    winners: [1, 2, 3, 4, 5, 6].map((n) => winner(n)).concat(winner(7, 'Melee')),
  },
];

const controlsOf = (document, id) => {
  const [play, slider, speed, now] = ['play', 'slider', 'speed', 'now'].map((part) => document.getElementById(`${id}-${part}`));
  speed.value = '1';
  return {
    play, slider, speed, now,
    moveTo: (step) => {
      slider.value = String(step);
      slider.dispatch('input');
    },
    tally: () => document.querySelectorAll(`#${id}-tally [data-stat]`).map((cell) => cell.textContent),
  };
};

function runsPage(steps = STEPS, snapshots = SNAPSHOTS) {
  const marks = steps.map((step, i) => `<circle data-i="${i}"/>`).join('');
  const page = fakePage(`${runsPlayer(steps, snapshots)}<div id="runs-chart">${marks}</div>`);
  sortTables(page.document, page.window);
  playRuns(page.document, page.window, playback, tallyNumber, steps, snapshots);
  page.document.dispatch('DOMContentLoaded');
  const board = (game) => page.document.getElementById(`runs-winners-${game}`).rows.map((row) => row.cells[0].textContent);
  return { ...page, page, ...controlsOf(page.document, 'runs'), board };
}

test('the page starts on the newest numbers with no script, the top five winners of each game included', () => {
  const html = runsPlayer(STEPS, SNAPSHOTS);
  for (const label of ['Brackets', 'Events', 'Unique lifetime players', 'Recorded sets', 'Games played'])
    assert.ok(html.includes(`<dt>${label}</dt>`), label);
  assert.match(html, /~1,300/);
  const { document } = fakePage(html);
  const tags = (game) => document.getElementById(`runs-winners-${game}`).rows.map((row) => row.cells[0].textContent);
  assert.deepEqual(tags('ultimate'), ['Winner 1', 'Winner 2', 'Winner 3', 'Winner 4', 'Winner 5']);
  assert.deepEqual(tags('melee'), ['Winner 7']);
  assert.ok(document.getElementById('runs-empty-melee').hidden);
  // one event has nothing to play through
  assert.match(runsPlayer(STEPS.slice(0, 1), SNAPSHOTS.slice(0, 1)), /id="runs-play" disabled/);
});

test('the slider moves the marks, the totals and both winners tables', () => {
  const { document, moveTo, tally, board, now } = runsPage();
  assert.match(now.textContent, /Melee #1 · 2026-01-03 · 5 attendees · New series, starting at #1/);
  moveTo(1);
  assert.deepEqual(document.querySelectorAll('#runs-chart circle').map((mark) => mark.style.display), ['', '', 'none']);
  assert.deepEqual(tally(), ['2', '2', '~1,200', '12', '30']);
  assert.match(now.textContent, /Club #2 · 2026-01-02$/);
  assert.deepEqual([board('ultimate'), board('melee')], [['Winner 1'], []]);
  assert.equal(document.getElementById('runs-empty-melee').hidden, false);
  moveTo(2);
  assert.deepEqual([board('ultimate').length, board('melee')], [5, ['Winner 7']]);
});

test('a sorted winners column stays sorted as the slider moves', () => {
  const { document, moveTo, board } = runsPage();
  const header = document.querySelector('#runs-winners-ultimate').closest('table').rows[0].cells[0];
  header.click();
  header.click();
  moveTo(1);
  moveTo(2);
  assert.deepEqual(board('ultimate'), ['Winner 5', 'Winner 4', 'Winner 3', 'Winner 2', 'Winner 1']);
});

test('Play starts over from the end, pauses, stops on the last step and stops when someone drags the slider', () => {
  const { page, window, play, slider, moveTo } = runsPage();
  play.click();
  assert.deepEqual([slider.value, play.textContent], ['0', 'Pause']);
  page.timer.tick();
  assert.equal(slider.value, '1');
  play.click();
  assert.deepEqual([page.timer, play.textContent], [null, 'Play']);
  play.click();
  page.timer.tick();
  assert.deepEqual([slider.value, page.timer, play.textContent], ['2', null, 'Play']);
  play.click();
  moveTo(1);
  assert.equal(page.timer, null);
  // nothing keeps running once the page is left
  play.click();
  window.dispatch('pagehide');
  assert.equal(page.timer, null);
});

test('the speed box sets how fast Play runs, even while it is playing', () => {
  const { page, play, speed } = runsPage();
  const pick = (value) => {
    speed.value = value;
    speed.dispatch('change');
  };
  play.click();
  assert.equal(page.timer.ms, 140);
  pick('0.25');
  assert.equal(page.timer.ms, 560);
  // changing it while stopped doesn't start anything
  play.click();
  pick('2');
  assert.equal(page.timer, null);
});

test('attendance shows the whole chart until Play, then reveals it by date and ends back on the whole chart', () => {
  const steps = [[100, '1970-01-01', 10, 'One', 10], [200, '1970-01-02', 30, 'Two', 35], [300, '1970-01-03', 20, 'Three', 1040]];
  const chart = '<div class="attchart"><svg viewBox="0 0 900 360" data-x0="100" data-x1="300" data-padl="50" data-padr="50">'
    + '<clipPath><rect width="900"/></clipPath></svg></div>';
  const page = fakePage(chart + attendancePlayer(steps));
  const { document, window } = page;
  // events, total attendance, average, biggest crowd and unique players by each step, as the builder works them out
  const numbers = [[1, 10, 10, 10, 10], [2, 40, 20, 30, 35], [3, 60, 20, 30, 1040]]
    .map(([events, total, average, biggest, players]) => ({ events, total, average, biggest, players }));
  playAttendance(document, window, playback, tallyNumber, steps, numbers);
  document.dispatch('DOMContentLoaded');
  const { play, now, moveTo, tally } = controlsOf(document, 'att');
  const width = () => document.querySelector('rect').getAttribute('width');
  assert.deepEqual([width(), now.textContent, tally()], ['900', '', ['3', '60', '20', '30', '~1,040']]);
  play.click();
  assert.deepEqual([width(), page.timer.ms, tally()], ['55', 100, ['1', '10', '10', '10', '~10']]);
  assert.equal(now.textContent, '1970-01-01 · One · 10 attendees');
  page.timer.tick();
  assert.equal(width(), '455');
  page.timer.tick();
  assert.deepEqual([width(), page.timer, tally()], ['900', null, ['3', '60', '20', '30', '~1,040']]);
  moveTo(1);
  assert.deepEqual([width(), tally()], ['455', ['2', '40', '20', '30', '~35']]);
});

test('a hostile name can\'t get out of the html, its script or the text it\'s shown as', () => {
  const hostile = '</script><img src=x onerror="alert(1)"> & \'quoted\'';
  const steps = [STEPS[0], [hostile, 1, '2026-01-03', 5, true, '#933ea9']];
  const snapshots = [SNAPSHOTS[0], { ...SNAPSHOTS[2], winners: [{ ...winner(1), tag: hostile }] }];
  const html = runsPlayer(steps, snapshots);
  assert.doesNotMatch(html, /<img/);
  assert.equal(html.match(/<\/script>/g).length, 1);
  const { now, board } = runsPage(steps, snapshots);
  assert.deepEqual(board('ultimate'), [hostile]);
  assert.ok(now.textContent.includes(hostile));
});
