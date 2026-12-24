// the code that runs in a reader's browser, called directly on a fake page
import assert from 'node:assert/strict';
import test from 'node:test';
import { chartTips } from '../../series/page/browser/chart-tips.mjs';
import { openLinksInNewTabs } from '../../series/page/browser/links.mjs';
import { highlightMatrix, winrateShade, wireMatchups } from '../../series/page/browser/matchups.mjs';
import { followMenu } from '../../series/page/browser/menu.mjs';
import { wireControls } from '../../series/page/browser/page-controls.mjs';
import { wirePopup } from '../../series/page/browser/popup.mjs';
import { sortTables } from '../../series/page/browser/sort.mjs';
import { wireTables } from '../../series/page/browser/tables.mjs';
import { blockedStorage } from '../helpers/fake-dom.js';
import { fakePage } from '../helpers/fake-page.js';

const row = (...cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;
const table = (headers, rows, attributes = '') =>
  `<table${attributes}><tr>${headers.map((header) => `<th>${header}</th>`).join('')}</tr>${rows.join('')}</table>`;
const column = (element, i) => element.rows.slice(1).map((each) => each.cells[i].textContent);

test('only links off our own sites open a new tab, the ones a popup brings included', () => {
  const ours = ['royale.html', '../index.html', '#runs', '', 'https://ub-smash.vercel.app', 'https://samatracker.vercel.app/?a=1'];
  const theirs = ['https://www.start.gg/user/1', 'HTTP://example.com/page', ' https://slippi.gg/user/abc-123'];
  const { document, window } = fakePage();
  document.body.innerHTML = [...ours, ...theirs].map((href) => `<a href="${href}">x</a>`).join('');
  openLinksInNewTabs(document, window);
  const opensNew = (link) => link.getAttribute('target') === '_blank' && link.getAttribute('rel') === 'noopener noreferrer';
  assert.deepEqual(document.querySelectorAll('a[href]').filter(opensNew).map((link) => link.getAttribute('href')), theirs);
});

test('a link added later opens a new tab too', () => {
  const { document, window, observers } = fakePage();
  openLinksInNewTabs(document, window);
  const popup = document.createElement('div');
  popup.innerHTML = '<p><a href="https://start.gg/inside">x</a></p>';
  const loose = document.createElement('a');
  loose.setAttribute('href', 'https://start.gg/alone');
  observers[0].callback([{ addedNodes: [popup, { nodeType: 3 }] }, { addedNodes: [loose] }]);
  assert.equal(popup.querySelector('a').getAttribute('target'), '_blank');
  assert.equal(loose.getAttribute('target'), '_blank');
});

test('a header sorts its column by what the cells mean, and pressing it again turns it around', () => {
  const { document, window } = fakePage(table(['Player', 'Wins', 'Record'], [
    row('Zulu', '1,010', '57% 4/7'), row('Alpha', '9', '13–13'), row('Mike', '', '9–1'),
  ]));
  sortTables(document, window);
  const players = document.querySelector('table');
  const press = (i) => players.rows[0].cells[i].click();
  press(1);
  assert.deepEqual(column(players, 1), ['', '9', '1,010']);
  press(1);
  assert.deepEqual(column(players, 1), ['1,010', '9', '']);
  press(0);
  assert.deepEqual(column(players, 0), ['Alpha', 'Mike', 'Zulu']);
  // data-v is the value behind a cell whose text wouldn't sort
  for (const [i, value] of [8, 0, -3].entries()) players.rows[i + 1].cells[2].setAttribute('data-v', value);
  press(2);
  assert.deepEqual(players.rows.slice(1).map((each) => each.cells[2].dataset.v), ['-3', '0', '8']);
});

test('a table whose rows change under a sorted header sorts them again, and an unsorted one is left alone', () => {
  const { document, window } = fakePage('<table><thead><tr><th>Wins</th></tr></thead><tbody></tbody></table>');
  sortTables(document, window);
  const [board, body] = [document.querySelector('table'), document.querySelector('tbody')];
  body.innerHTML = row(3) + row(20);
  board.sortAgain();
  assert.deepEqual(column(board, 0), ['3', '20']);
  board.rows[0].cells[0].click();
  board.rows[0].cells[0].click();
  body.innerHTML = row(5) + row(100);
  board.sortAgain();
  assert.deepEqual(column(board, 0), ['100', '5']);
  assert.ok(body.children.every((each) => each.parentNode === body));
});

test('a long table starts at 15 rows, and its search box reaches the hidden ones', () => {
  const names = Array.from({ length: 31 }, (_, i) => `Player ${i + 1}`);
  const { document, window } = fakePage(`<input class="tablefilter" data-table="long"><div class="scroll">${
    table(['Player'], names.map((name) => row(name)), ' id="long"')}</div><div class="scroll">${
    table(['Player'], names.map((name) => row(name)), ' data-full="1"')}</div>`);
  sortTables(document, window);
  wireTables(document, window);
  const [long, full] = document.querySelectorAll('table');
  const shown = (each) => each.rows.slice(1).filter((line) => line.style.display !== 'none').length;
  const button = document.querySelector('.rowsbtn');
  assert.deepEqual([shown(long), shown(full), button.textContent], [15, 31, 'show all 31 rows']);
  button.click();
  assert.deepEqual([shown(long), button.textContent], [31, 'show less']);
  button.click();

  const search = document.querySelector('.tablefilter');
  const type = (text) => {
    search.value = text;
    search.dispatch('input');
  };
  type(' PLAYER 30 ');
  assert.equal(shown(long), 1);
  type('');
  assert.equal(shown(long), 15);
  // the 15 shown are the first 15 of the order it's in
  long.rows[0].cells[0].click();
  assert.equal(long.rows[2].cells[0].textContent, 'Player 10');
  assert.notEqual(long.rows[2].style.display, 'none');
});

test('the one-time player switch hides their rows and swaps the chart', () => {
  const { document, window } = fakePage(
    '<div id="attended"></div><input id="fewtoggle"><div id="attp-all"></div><div id="attp-regular"></div>',
  );
  wireTables(document, window);
  const [card, box, all, regular] = ['attended', 'fewtoggle', 'attp-all', 'attp-regular'].map(document.getElementById);
  const flip = (on) => {
    box.checked = on;
    box.dispatch('change');
    return [card.classList.contains('hide-few'), all.style.display, regular.style.display];
  };
  assert.deepEqual(flip(true), [true, 'none', '']);
  assert.deepEqual(flip(false), [false, '', 'none']);
});

test('pressing a matchup marks its row and column, and pressing it again clears them', () => {
  const { document } = fakePage(`<div class="matrix">${table(['vs', 'Fox'], [row('a', 'b'), row('c', 'd')])}</div><p>elsewhere</p>`);
  highlightMatrix(document);
  const cells = document.querySelectorAll('td');
  const marked = (name) => cells.filter((cell) => cell.classList.contains(name)).map((cell) => cell.textContent);
  cells[1].click();
  assert.deepEqual([marked('hl-cell'), marked('hl-line')], [['b'], ['a', 'b', 'd']]);
  document.querySelector('p').click();
  assert.deepEqual(marked('hl-cell'), ['b']);
  cells[1].click();
  assert.deepEqual([marked('hl-cell'), marked('hl-line')], [[], []]);
});

test('the matchup picker lists one character\'s opponents, most games first', () => {
  const { document, window } = fakePage('<select id="mu-pick"></select><div id="mu-list"></div>');
  const [picker, list] = [document.getElementById('mu-pick'), document.getElementById('mu-list')];
  picker.value = 'Fox';
  sortTables(document, window);
  wireMatchups(document, window, { Fox: { Marth: [4, 1], 'R.O.B. <x> & co': [10, 7], Falco: [4, 2] }, Kirby: {} }, winrateShade);
  assert.deepEqual(column(list.querySelector('table'), 0), ['R.O.B. &lt;x> &amp; co', 'Falco', 'Marth']);
  assert.deepEqual(list.querySelector('table').rows[1].cells.map((cell) => cell.textContent).slice(1), ['10', '7–3', '70%']);
  // won minus lost sorts the record
  list.querySelector('table').rows[0].cells[2].click();
  assert.deepEqual(column(list.querySelector('table'), 2), ['1–3', '2–2', '7–3']);
  picker.value = 'Kirby';
  picker.dispatch('change');
  assert.match(list.innerHTML, /No reported games against another character/);
});

test('a matchup is shaded by how lopsided it is, and a handful of games hardly at all', () => {
  const strength = (...args) => Number(winrateShade(...args).match(/,([\d.]+)\)$/)[1]);
  assert.ok(strength(0.9, 50) > strength(0.6, 50) && strength(0.6, 50) > strength(0.5, 50));
  assert.ok(strength(1, 2) < strength(1, 3));
  assert.notEqual(winrateShade(0.4, 50).split(',')[0], winrateShade(0.6, 50).split(',')[0]);
});

test('the menu marks the card being read and keeps its link in view', () => {
  const { document, window, observers } = fakePage('<nav class="side"><a href="#one">One</a><a href="#two">Two</a></nav>'
    + '<div class="card" id="one"></div><div class="card" id="two"></div><div class="card" id="unlisted"></div>');
  const nav = document.querySelector('nav.side');
  const [one, two] = nav.querySelectorAll('a');
  Object.assign(nav, { scrollHeight: 900, clientHeight: 300, scrollWidth: 900, clientWidth: 200, scrollTop: 0, scrollLeft: 0 });
  Object.assign(two, { offsetTop: 400, offsetHeight: 20, offsetLeft: 500, offsetWidth: 60 });
  followMenu(document, window);
  const [watcher] = observers;
  assert.equal(watcher.watching.length, 3);
  const [, second, unlisted] = watcher.watching;
  watcher.callback([{ target: watcher.watching[0], isIntersecting: false }, { target: second, isIntersecting: true }]);
  assert.deepEqual([one, two].map((link) => link.classList.contains('active')), [false, true]);
  assert.deepEqual([nav.scrollTop, nav.scrollLeft], [260, 430]);
  watcher.callback([{ target: unlisted, isIntersecting: true }]);
  assert.equal(two.classList.contains('active'), false);
  // an old browser goes without
  delete window.IntersectionObserver;
  followMenu(document, window);
});

const CONTROLS = '<button id="darkbtn">Dark</button><button id="navtoggle">Menu</button>';

test('dark mode and the hidden menu are remembered for the next visit, and work without storage', () => {
  const { document, window } = fakePage(CONTROLS);
  wireControls(document, window);
  const dark = document.getElementById('darkbtn');
  dark.click();
  assert.deepEqual([document.body.className, dark.textContent, window.localStorage.getItem('dark')], ['dark', 'Light', '1']);
  document.getElementById('navtoggle').click();

  const later = fakePage(CONTROLS);
  later.window.localStorage = window.localStorage;
  wireControls(later.document, later.window);
  assert.equal(later.document.body.className, 'dark nav-hidden');
  later.document.getElementById('darkbtn').click();
  assert.deepEqual([later.document.body.className, window.localStorage.getItem('dark')], ['nav-hidden', '0']);

  const blocked = fakePage(CONTROLS);
  blocked.window.localStorage = blockedStorage();
  wireControls(blocked.document, blocked.window);
  blocked.document.getElementById('darkbtn').click();
  assert.equal(blocked.document.body.className, 'dark');
});

test('a chart layer\'s box shows and hides it, and what only shows for a while goes by the clock', () => {
  const now = Math.floor(Date.now() / 1000);
  const { document, window } = fakePage(`${CONTROLS}<div class="toggles"><input data-t="s-avg"></div>`
    + '<div class="attchart"><g class="s-avg"></g></div><p class="s-avg"></p>'
    + `<div id="over" data-until="${now - 5}"></div><div id="ahead" data-until="${now + 500}"></div>`
    + `<div id="early" hidden data-from="${now + 50}" data-until="${now + 500}"></div>`
    + `<div id="inseason" hidden data-from="${now - 50}" data-until="${now + 500}"></div>`);
  wireControls(document, window);
  const box = document.querySelector('.toggles input');
  box.dispatch('change');
  assert.deepEqual(document.querySelectorAll('.s-avg').map((layer) => layer.style.display), ['none', undefined]);
  box.checked = true;
  box.dispatch('change');
  assert.equal(document.querySelector('.s-avg').style.display, '');
  assert.equal(document.getElementById('over'), null);
  assert.equal(document.getElementById('early'), null);
  assert.ok(document.getElementById('ahead'));
  assert.equal(document.getElementById('inseason').hidden, false);
});

const POPUP = '<div id="winmodal" style="display:none"><h3 id="winmodal-title"></h3><button id="winmodal-x"></button>'
  + '<div id="winmodal-list"></div></div>';
const LINKS = [
  { n: 'Night 1', d: '2026-01-01', u: 'https://www.start.gg/tournament/one', g: 'Weekly', c: '#111' },
  {
    n: 'Night 2', d: '2026-01-08', u: 'https://www.start.gg/tournament/two', g: 'Weekly', c: '#111',
    also: [{ n: 'Side', u: 'https://www.start.gg/tournament/side' }],
  },
];
function popupPage(html, popups) {
  const page = fakePage(`${html}${POPUP}`);
  wirePopup(page.document, page.window, popups, LINKS);
  const [popup, title, list] = ['winmodal', 'winmodal-title', 'winmodal-list'].map(page.document.getElementById);
  return { ...page, popup, title, list, isOpen: () => popup.style.display === 'block' };
}

test('a number opens the list behind it, with each group under one header', () => {
  const { document, title, list, isOpen } = popupPage(
    '<button class="clickable" data-k="wins"><b>2</b></button><button class="clickable" data-k="total"></button><i class="clickable"></i>',
    {
      wins: {
        title: 'Ann · 2 wins', links: [0, 1], sets: [[0, 77, 'beat Bo 2–1'], [1, null, 'beat Cy']],
      },
      total: { title: 'Everything', from: ['wins', 'gone'], items: ['<b>Sum</b>'], html: '<p>note</p>' },
    },
  );
  const [wins, total, nothing] = document.querySelectorAll('.clickable');
  wins.querySelector('b').click();
  assert.ok(isOpen());
  assert.equal(title.textContent, 'Ann · 2 wins');
  assert.equal(document.focused.id, 'winmodal-x');
  assert.deepEqual(list.querySelectorAll('a').map((link) => link.getAttribute('href')), [
    LINKS[0].u, LINKS[1].u, LINKS[1].also[0].u,
    // start.gg only opens a set under its event's path
    `${LINKS[0].u}/set/77`, LINKS[1].u,
  ]);
  assert.equal(list.innerHTML.split('Weekly').length, 2);
  // a total shows the lists it's made of, so it can't drift from them
  total.click();
  assert.equal(title.textContent, 'Everything');
  assert.equal(list.querySelectorAll('a').length, 3);
  assert.match(list.innerHTML, /<b>Sum<\/b>.*<p>note<\/p>/);
  title.textContent = '';
  nothing.click();
  assert.equal(title.textContent, '');
});

test('a popup closes by its button, the space around it or Escape, and gives the focus back', () => {
  const { document, popup, isOpen } = popupPage('<button class="clickable" data-k="k"><a href="x">link</a></button>', {
    k: { title: 't' },
  });
  const button = document.querySelector('.clickable');
  const closers = [
    () => document.getElementById('winmodal-x').click(), () => popup.click(), () => document.dispatch('keydown', { key: 'Escape' }),
  ];
  for (const closeIt of closers) {
    button.click();
    assert.ok(isOpen() && document.classList.contains('popup-open'));
    closeIt();
    assert.ok(!isOpen() && !document.classList.contains('popup-open'));
    assert.equal(document.focused, button);
  }
  button.click();
  document.getElementById('winmodal-title').click();
  document.dispatch('keydown', { key: 'a' });
  assert.ok(isOpen());
  // a link inside something that opens a popup is still a link
  popup.click();
  button.querySelector('a').click();
  assert.ok(!isOpen());
});

test('a dot with no list says its own values, as text', () => {
  const { document, title, list } = popupPage('<svg><circle class="dot" data-x="2026-01-01" data-y="12" data-name="<img src=x>"></circle>'
    + '<circle class="dot" data-x="A label" data-y="3"/></svg>', {});
  const [named, bar] = document.querySelectorAll('.dot');
  named.click();
  assert.equal(title.textContent, '<img src=x>');
  assert.deepEqual(list.children.map((line) => line.textContent), ['X: 2026-01-01 · Y: 12', '<img src=x>']);
  bar.click();
  assert.equal(title.textContent, 'A label');
  assert.equal(list.children.length, 1);
});

test('on a touch screen a tap takes the nearest dot it could have meant', () => {
  const { document, window, title, isOpen } = popupPage(`<svg><rect/>${['far', 'near', 'hidden']
    .map((name) => `<circle class="dot" data-x="${name}" data-y="1"/>`).join('')}</svg><p>text</p>`, {});
  const [far, near, hidden] = document.querySelectorAll('.dot');
  const at = (left, width = 6) => ({ left, top: 100, width, height: 6 });
  [far.rect, near.rect, hidden.rect] = [at(120), at(104), at(100, 0)];
  const tap = (clientX) => document.querySelector('rect').dispatch('click', { clientX, clientY: 103 });
  tap(100);
  assert.ok(!isOpen(), 'a mouse can hit a dot by itself');
  window.matchMedia = () => ({ matches: true });
  tap(400);
  document.querySelector('p').click();
  assert.ok(!isOpen());
  tap(100);
  assert.equal(title.textContent, 'near');
});

// a 100 by 100 chart shown at twice its size, from 2026-01-01 to 2026-04-11 and up to 50
const START = Date.UTC(2026, 0, 1, 12) / 1000;
const chart = (shape) => `<svg viewBox="0 0 100 100" data-x0="${START}" data-x1="${START + 100 * 86400}" data-ymax="50"`
  + ` data-padl="0" data-padr="0" data-padt="0" data-padb="0">${shape}</svg>`;
function tipsPage(shape, popups = {}) {
  const page = fakePage(chart(shape));
  const scaled = (by) => ({ x, y }) => ({ x: x * by, y: y * by });
  Object.assign(page.document.querySelector('svg'), {
    createSVGPoint: () => ({ matrixTransform(matrix) { return matrix(this); } }),
    getScreenCTM: () => Object.assign(scaled(2), { inverse: () => scaled(0.5) }),
  });
  chartTips(page.document, page.window, popups);
  const tip = page.document.body.children.at(-1);
  Object.assign(tip, { offsetWidth: 80, offsetHeight: 30 });
  const mark = page.document.querySelector('.hit') ?? page.document.querySelector('.dot');
  const move = (clientX, clientY, type = 'mousemove') => {
    mark.dispatch(type, { clientX, clientY });
    return tip.style.display === 'block' ? tip.textContent : null;
  };
  return { ...page, tip, mark, move };
}

test('a line says its date and value under the mouse, whichever shape draws it', () => {
  const shapes = {
    line: '<line class="hit" data-series="trend" x1="0" y1="100" x2="100" y2="0"/>',
    polyline: '<polyline class="hit" data-series="trend" points="0,100 50,50 100,0"/>',
    path: '<path class="hit" data-series="trend" d="M 0,50 H 50 V 50 H 100 V 0"/>',
  };
  for (const [name, shape] of Object.entries(shapes)) {
    const { move, document } = tipsPage(shape);
    assert.equal(move(100, 100), 'trend\nX: 2026-02-20\nY: 25', name);
    // the marker sits on the line, not under the mouse
    move(104, 100);
    assert.equal(document.querySelectorAll('.snapdot').length, 1, name);
    assert.ok(Number(document.querySelector('.snapdot').getAttribute('cy')) <= 50, name);
  }
});

test('the tip goes away off the line, and stays inside the window by its edges', () => {
  const { move, window, tip, document } = tipsPage('<line class="hit" data-series="trend" x1="0" y1="50" x2="100" y2="50"/>');
  assert.equal(move(100, 160), null);
  assert.ok(move(100, 100));
  assert.deepEqual([tip.style.left, tip.style.top], ['116px', '116px']);
  assert.equal(move(100, 160), null);
  assert.equal(document.querySelector('.snapdot').style.display, 'none');
  Object.assign(window, { innerWidth: 150, innerHeight: 130 });
  move(100, 100);
  assert.deepEqual([tip.style.left, tip.style.top], ['4px', '54px']);
  assert.equal(document.querySelector('.snapdot').style.display, '');
  assert.equal(move(100, 100, 'mouseleave'), null);
});

test('a dot says what a click on it would open', () => {
  const listed = tipsPage('<circle class="dot" data-k="n:1" data-x="2026-01-01" data-y="#4"/>', { 'n:1': { title: 'Weekly 4' } });
  assert.equal(listed.move(10, 10, 'mouseenter'), 'Weekly 4\nX: 2026-01-01 · Y: #4');
  assert.equal(listed.move(10, 10, 'mouseleave'), null);
  const plain = tipsPage('<circle class="dot" data-x="2026-01-01" data-y="4" data-name="Night"/>');
  assert.equal(plain.move(10, 10), 'X: 2026-01-01 · Y: 4\nNight');
});
