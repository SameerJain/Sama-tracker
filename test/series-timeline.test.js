import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { attendancePlayer, cumulativeSnapshots, timelinePlayer } from '../series/shared/timeline.mjs';

const dayOf = (ts) => Math.floor(ts / 86400);
const startAtOf = (row) => row.at;
const entrant = (id, tag = 'Player ' + id) => ({ players: [{ id, tag }] });
const standing = (eventId, startAt, id, game = 'Ultimate', extra = {}) => ({
  eventId, startAt, game, eventName: game + ' Singles',
  standings: [{ placement: 1, ...entrant(id) }], ...extra,
});
const snapshot = (extra = {}) => ({ brackets: 0, nights: 0, uniqueEntrants: 0, sets: 0, games: 0, winners: [], ...extra });
const collect = (extra) => cumulativeSnapshots({ dayOf, startAtOf, ...extra });

test('counts one night per date and every saved bracket, whatever the game or format', () => {
  const tournaments = [
    { id: 1, startAt: 100, name: 'Club #1' },
    { id: 2, startAt: 200, name: 'Unnumbered doubles' },
    { id: 3, startAt: 90000, name: 'Melee #1' },
    { id: 4, startAt: 180000, name: 'Club #2' },
    { id: '2', startAt: 200, name: 'Duplicate source' },
    { id: 5, startAt: 300000, name: 'Future event' },
  ];
  const standings = [
    standing(1, 100, 1),
    standing(2, 100, 2, 'Melee'),
    standing(3, 90000, 3, 'Ultimate', { eventName: 'Ultimate Redemption' }),
  ];
  const result = collect({ moments: [100, 180000], tournaments, standings });
  assert.deepEqual(result.map((s) => [s.brackets, s.nights]), [[2, 1], [3, 3]]);
});

test('rows for the winners board alone reach the board and no count', () => {
  const [result] = collect({ moments: [200], tournaments: [{ id: 1, startAt: 100 }], standings: [standing(1, 100, 1)], boardOnly: [standing(2, 100, 2, 'Melee')] });
  assert.equal(result.brackets, 1);
  assert.deepEqual(result.winners.map((w) => w.game).sort(), ['Melee', 'Ultimate']);
});

test('counts doubles brackets from their own rows, once per bracket', () => {
  const result = collect({ moments: [100], brackets: [{ eventId: 9, startAt: 100 }, { eventId: 9, startAt: 100 }, { eventId: 10, startAt: null }] });
  assert.equal(result[0].brackets, 1);
});

test('dedupes canonical people per date across brackets, aliases and doubles', () => {
  const rows = [
    { at: 100, entrants: [entrant(1, 'Old alias'), entrant(2)] },
    { at: 200, entrants: [entrant('1', 'New alias'), { players: [{ id: 1, tag: 'New alias' }, { id: 3, tag: 'Partner' }] }] },
    { at: 90000, entrants: [entrant(1), entrant(4)] },
    { at: 90000, entrants: [entrant('4'), entrant('1')] },
  ];
  assert.deepEqual(collect({ moments: [100, 200, 90000], rows }).map((s) => s.uniqueEntrants), [2, 3, 4]);
});

test('unique players match the attendance ranking exactly, including nameless entries', async () => {
  const { attendanceRanking } = await import('../series/shared/compute.mjs');
  const rows = [
    { at: 100, entrants: [entrant(1), entrant(2)] },
    { at: 200, entrants: [entrant(1), { players: [{ tag: 'Ghost' }] }, { name: 'Crew', players: [{ tag: 'Ghost' }] }] },
  ];
  const [later] = collect({ moments: [200], rows }).slice(-1);
  assert.equal(later.uniqueEntrants, new Set(attendanceRanking(rows).map((p) => p.id)).size);
  assert.equal(later.uniqueEntrants, 4);
});

test('keeps every singles winner, excludes doubles and separates games for the same person', () => {
  const standings = [
    standing(1, 100, 1), standing(2, 100, 2), standing(3, 100, 3), standing(4, 100, 4),
    standing(5, 200, 1, 'Melee'), standing('5', 200, 1, 'Melee'),
    standing(6, 200, 1, 'Ultimate', { eventName: 'Doubles', standings: [{ placement: 1, players: [{ id: 1, tag: 'Player 1' }, { id: 5, tag: 'Partner' }, { id: '5', tag: 'Partner alias' }] }] }),
    standing(7, 200, 8, 'Ultimate', { eventName: 'Ultimate REDEMPTION Singles' }),
    standing(8, 200, 8, 'Melee', { eventName: 'Melee redemption' }),
    standing(9, 300, 9),
    standing(10, 200, 10, 'Ultimate', { eventName: 'Ultimate Dubs' }),
    standing(11, 200, 11, 'Ultimate', { standings: [{ placement: 1, ...entrant(11) }, { placement: 2, players: [{ id: 12 }, { id: 13 }] }] }),
  ];
  const [early, later] = collect({ moments: [100, 200], standings });
  assert.equal(early.winners.length, 4);
  assert.equal(later.winners.length, 5);
  assert.deepEqual(later.winners.find((p) => p.id === '1' && p.game === 'Ultimate'), { id: '1', tag: 'Player 1', game: 'Ultimate', wins: 1 });
  assert.deepEqual(later.winners.find((p) => p.game === 'Melee'), { id: '1', tag: 'Player 1', game: 'Melee', wins: 1 });
  assert.ok(later.winners.every((p) => !['5', '8', '9', '10', '11', '12', '13'].includes(p.id)));
  assert.equal(early.winners[0].wins, 1, 'later snapshots must not mutate earlier winners');
});

test('adds recorded sets and scored games once per event without guessing from character picks', () => {
  const charRows = [
    { eventId: 1, startAt: 100, totalSets: 10, gamesPlayed: 24, games: [{}, {}] },
    { eventId: '1', startAt: 100, totalSets: 10, gamesPlayed: 24, games: [{}, {}] },
    { eventId: 2, startAt: 200, totalSets: 5, gamesPlayed: 0, games: [{}, {}, {}] },
    { eventId: 3, startAt: 200, games: [{}, {}, {}] },
    { eventId: 4, startAt: 300, totalSets: 8, gamesPlayed: 16 },
    { eventId: 5, startAt: 100, eventName: 'Ultimate Dubs', totalSets: 20, gamesPlayed: 50 },
    { eventId: 6, startAt: 100, totalSets: 20, gamesPlayed: 50, sets: [{ wPlayers: [{ id: 1 }, { id: 2 }] }] },
  ];
  assert.deepEqual(collect({ moments: [100, 200, 300], charRows }).map((s) => [s.sets, s.games]), [[10, 24], [15, 24], [23, 40]]);
});

test('snapshots are cumulative, retain provided moment order, and leave inputs unchanged', () => {
  const input = {
    moments: [0, 100, 90000, 180000],
    tournaments: [100, 90000, 180000].map((startAt, id) => ({ id, startAt })),
    rows: [100, 90000, 180000].map((at, id) => ({ at, entrants: [entrant(id), entrant(1)] })),
    standings: [standing(1, 100, 1), standing(2, 90000, 2), standing(3, 180000, 1)],
    charRows: [100, 90000, 180000].map((startAt, eventId) => ({ startAt, eventId, totalSets: 4, gamesPlayed: 8 })),
  };
  const before = structuredClone(input), result = collect(input);
  for (let i = 1; i < result.length; i++) {
    for (const key of ['brackets', 'nights', 'uniqueEntrants', 'sets', 'games']) assert.ok(result[i][key] >= result[i - 1][key], key);
    for (const winner of result[i - 1].winners) assert.ok(result[i].winners.find((w) => w.id === winner.id && w.game === winner.game).wins >= winner.wins);
  }
  assert.deepEqual(collect({ ...input, moments: [180000, 0, 90000, 100, 100] }), [result[3], result[0], result[2], result[1], result[1]]);
  assert.deepEqual(input, before);
});

test('handles empty and missing data without invented winners, dates, attendance or score totals', () => {
  assert.deepEqual(collect({ moments: [] }), []);
  assert.deepEqual(collect({ moments: [100],
    tournaments: [{ id: 1, startAt: null }],
    rows: [{ at: undefined, entrants: [entrant(1)] }, { at: 100, numEntrants: 100, entrants: [{ players: [{}] }] }],
    standings: [standing(1, 100, 1, 'Ultimate', { standings: [] }), standing(2, 100, 2, undefined, { game: null })],
    charRows: [{ eventId: 1, startAt: null, totalSets: 100 }, { eventId: 2, startAt: 100, totalSets: -1, gamesPlayed: NaN }],
  }), [snapshot()]);
});

// execute the actual inline player with a small DOM, so slider and timer behavior are checked too
function mount(html, { loading = false } = {}) {
  class Element {
    constructor() { this.children = []; this.dataset = {}; this.style = {}; this.listeners = {}; this.value = ''; this.hidden = false; this.textContent = ''; }
    appendChild(child) { this.children.push(child); }
    replaceChildren(...children) { this.children = children.flatMap((child) => child.fragment ? child.children : [child]); }
    addEventListener(event, fn) { this.listeners[event] = fn; }
    querySelectorAll() { return this.children; }
    closest() { return { querySelector: () => this.sortedBy ?? null }; }
    get rows() { return this.children; }
    get cells() { return this.children; }
    append(...children) { this.children = children; }
  }
  const ids = Object.fromEntries(['runs-chart', 'runs-slider', 'runs-play', 'runs-speed', 'runs-now', 'runs-tally', 'runs-winners-ultimate', 'runs-winners-melee', 'runs-empty-ultimate', 'runs-empty-melee'].map((id) => [id, new Element()]));
  ids['runs-chart'].children = [0, 1, 2].map((i) => Object.assign(new Element(), { dataset: { i: String(i) } }));
  ids['runs-tally'].children = ['brackets', 'nights', 'uniqueEntrants', 'sets', 'games'].map((stat) => Object.assign(new Element(), { dataset: { stat } }));
  ids['runs-speed'].value = '1';
  let interval = null, ready = null, delay = null;
  const context = {
    document: {
      readyState: loading ? 'loading' : 'complete',
      getElementById: (id) => ids[id],
      createElement: () => new Element(),
      createDocumentFragment: () => Object.assign(new Element(), { fragment: true }),
      addEventListener: (event, fn) => { if (event === 'DOMContentLoaded') ready = fn; },
    },
    window: new Element(),
    setInterval: (fn, ms) => { interval = fn; delay = ms; return 1; },
    clearInterval: () => { interval = null; },
  };
  runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  return { ids, tick: () => interval?.(), running: () => interval !== null, ready: () => ready?.(), delay: () => delay };
}

const playerFixture = () => ({
  nights: [{}, {}, {}],
  steps: [['Club', 1, '2026-01-01', 10, false, '#2563eb'], ['Club', 2, '2026-01-02', 20, false, '#2563eb'], ['Melee', 1, '2026-01-03', 5, true, '#933ea9']],
  snapshots: [snapshot(), snapshot({ brackets: 2, nights: 2, uniqueEntrants: 20, sets: 12, games: 30, winners: [{ id: '1', tag: 'Winner', game: 'Ultimate', wins: 1 }] }),
    snapshot({ brackets: 3, nights: 3, uniqueEntrants: 22, sets: 15, games: 38, winners: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id: String(id), tag: 'Winner ' + id, game: id === 5 ? 'Melee' : 'Ultimate', wins: 8 - id })) })],
});

test('renders the required labels and the top five winners per game, with no search', () => {
  const html = timelinePlayer(playerFixture());
  for (const label of ['Brackets', 'Events', 'Unique lifetime players', 'Recorded sets', 'Games played', 'Top winners', 'Ultimate', 'Melee']) assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /Total entries|playerNights/);
  assert.doesNotMatch(html, /runs-search|Find a winner/);
  const ult = html.slice(html.indexOf('runs-winners-ultimate'), html.indexOf('runs-empty-ultimate'));
  assert.equal((ult.match(/<tr><td>Winner /g) ?? []).length, 5);
  assert.doesNotMatch(ult, /Winner 7/);
  const melee = html.slice(html.indexOf('runs-winners-melee'));
  assert.equal((melee.match(/<tr><td>Winner /g) ?? []).length, 1);
  assert.match(melee, /Winner 5<\/td><td>3/);
  assert.doesNotMatch(html, /titles|innerHTML/i);
});

test('the speed picker sets how fast Play runs, even while it is playing', () => {
  const html = timelinePlayer(playerFixture());
  for (const speed of ['0.25x', '0.5x', '1x', '2x']) assert.ok(html.includes(`>${speed}</option>`), speed);
  assert.doesNotMatch(html, />4x</);
  assert.match(html, /<option value="1" selected>1x/);
  const { ids, delay, running } = mount(html);
  ids['runs-play'].listeners.click();
  assert.equal(delay(), 140);
  ids['runs-speed'].value = '0.25';
  ids['runs-speed'].listeners.change();
  assert.equal(delay(), 560);
  assert.equal(running(), true);
  // changing it while stopped doesn't start anything
  ids['runs-play'].listeners.click();
  ids['runs-speed'].value = '2';
  ids['runs-speed'].listeners.change();
  assert.equal(running(), false);
});

test('attendance shows the whole chart until Play, then reveals it by date and ends back on the whole chart', () => {
  const html = attendancePlayer({ chartId: 'attchart', steps: [[100, '1970-01-01', 10, 'One', 10], [200, '1970-01-02', 30, 'Two', 35], [300, '1970-01-03', 20, 'Three', 40]] });
  // the numbers start on the whole chart's, and only move once someone plays or drags
  for (const shown of ['>3<', '>60<', '>20<', '>30<', '>~40<']) assert.ok(html.includes(shown), shown);
  assert.match(html, /id="att-slider" min="0" max="2" value="2"/);
  assert.match(html, /id="att-speed"/);
  const element = () => ({ listeners: {}, textContent: '', value: '', addEventListener(event, fn) { this.listeners[event] = fn; } });
  const stats = ['events', 'total', 'average', 'biggest', 'players'].map((stat) => ({ dataset: { stat }, textContent: '' }));
  const ids = { 'att-slider': element(), 'att-play': element(), 'att-speed': element(), 'att-now': element(), 'att-tally': { querySelectorAll: () => stats } };
  ids['att-slider'].value = '2';
  ids['att-speed'].value = '1';
  const rect = { width: null, setAttribute(key, value) { this[key] = value; } };
  const svg = { dataset: { x0: '100', x1: '300', padl: '50', padr: '50' }, viewBox: { baseVal: { width: 900 } }, querySelector: () => rect };
  let tick = null, delay = null;
  runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    document: { readyState: 'complete', getElementById: (id) => ids[id], querySelectorAll: () => [svg] },
    window: element(), Number, String, Math,
    setInterval: (fn, ms) => { tick = fn; delay = ms; return 1; }, clearInterval: () => { tick = null; },
  });
  assert.equal(rect.width, null, 'nothing is clipped before Play');
  assert.equal(ids['att-now'].textContent, '');
  ids['att-play'].listeners.click();
  assert.equal(rect.width, String(55), 'starts on the first event');
  assert.equal(delay, 100);
  assert.match(ids['att-now'].textContent, /1970-01-01 · One · 10 attendees/);
  assert.deepEqual(stats.map((node) => node.textContent), ['1', '10', '10', '10', '~10']);
  tick();
  assert.equal(rect.width, String(455));
  tick();
  assert.equal(rect.width, String(900), 'ends on the whole chart');
  assert.deepEqual(stats.map((node) => node.textContent), ['3', '60', '20', '30', '~40']);
  assert.equal(tick, null);
  assert.equal(ids['att-play'].textContent, 'Play');
  ids['att-slider'].value = '1';
  ids['att-slider'].listeners.input();
  assert.equal(rect.width, String(455));
  assert.deepEqual(stats.map((node) => node.textContent), ['2', '40', '20', '30', '~35']);
});

test('slider updates marks, all cumulative stats and both top-five boards', () => {
  const { ids } = mount(timelinePlayer(playerFixture()));
  const slider = ids['runs-slider'], ult = ids['runs-winners-ultimate'], melee = ids['runs-winners-melee'];
  assert.equal(ult.children.length, 5);
  assert.equal(melee.children.length, 1);
  slider.value = '1'; slider.listeners.input();
  assert.deepEqual(ids['runs-chart'].children.map((m) => m.style.display), ['', '', 'none']);
  assert.deepEqual(ids['runs-tally'].children.map((n) => n.textContent), ['2', '2', '~20', '12', '30']);
  assert.equal(ult.children.length, 1);
  assert.equal(melee.children.length, 0);
  assert.equal(ids['runs-empty-melee'].hidden, false);
  slider.value = '2'; slider.listeners.input();
  assert.equal(ult.children.length, 5);
  assert.equal(ult.children[0].children[0].textContent, 'Winner 1');
  assert.equal(melee.children.length, 1);
  assert.equal(melee.children[0].children[0].textContent, 'Winner 5');
  slider.value = '0'; slider.listeners.input();
  assert.equal(ult.children.length, 0);
  assert.equal(melee.children.length, 0);
  assert.equal(ids['runs-empty-ultimate'].hidden, false);
  assert.equal(ids['runs-empty-melee'].hidden, false);
});

test('a sorted winners column stays sorted as the slider moves', () => {
  const { ids } = mount(timelinePlayer(playerFixture()));
  const slider = ids['runs-slider'], ult = ids['runs-winners-ultimate'];
  ult.sortedBy = { cellIndex: 0, dataset: { dir: '-1' } };
  slider.value = '2'; slider.listeners.input();
  assert.deepEqual(ult.children.map((row) => row.children[0].textContent), ['Winner 6', 'Winner 4', 'Winner 3', 'Winner 2', 'Winner 1']);
  ult.sortedBy = { cellIndex: 1, dataset: { dir: '1' } };
  slider.value = '1'; slider.listeners.input();
  assert.equal(ult.children.length, 1);
});

test('play restarts from the end, pauses, stops on the final step and stops when scrubbing', () => {
  const { ids, tick, running } = mount(timelinePlayer(playerFixture()));
  const play = ids['runs-play'], slider = ids['runs-slider'];
  play.listeners.click();
  assert.equal(slider.value, '0'); assert.equal(play.textContent, 'Pause');
  tick(); assert.equal(slider.value, '1');
  play.listeners.click(); assert.equal(running(), false); assert.equal(play.textContent, 'Play');
  play.listeners.click(); tick();
  assert.equal(slider.value, '2'); assert.equal(running(), false); assert.equal(play.textContent, 'Play');
  play.listeners.click(); assert.equal(running(), true);
  slider.value = '1'; slider.listeners.input(); assert.equal(running(), false);
});

test('initializes after the chart exists when its markup follows the player, and handles no nights', () => {
  const mounted = mount(timelinePlayer(playerFixture()), { loading: true });
  assert.equal(mounted.ids['runs-winners-ultimate'].children.length, 0);
  assert.equal(mounted.ids['runs-winners-melee'].children.length, 0);
  mounted.ready();
  assert.equal(mounted.ids['runs-winners-ultimate'].children.length, 5);
  assert.equal(mounted.ids['runs-winners-melee'].children.length, 1);
  const html = timelinePlayer({ nights: [], steps: [], snapshots: [] });
  assert.match(html, /id="runs-play" disabled/);
  const { ids, running } = mount(html);
  assert.equal(ids['runs-now'].textContent, 'No events recorded.');
  ids['runs-play'].listeners.click(); assert.equal(running(), false);
});

test('escapes names in HTML and script data, and uses text nodes for live content', () => {
  const hostile = '</script><img src=x onerror="alert(1)"> & \'quoted\'';
  const fixture = playerFixture();
  fixture.steps[2][0] = hostile;
  fixture.snapshots[2].winners[0].tag = hostile;
  const html = timelinePlayer(fixture);
  assert.doesNotMatch(html, /<img|<\/script><img/);
  assert.match(html, /&lt;\/script&gt;&lt;img/);
  assert.equal((html.match(/<\/script>/g) ?? []).length, 1);
  const { ids } = mount(html);
  assert.equal(ids['runs-winners-ultimate'].children[0].children[0].textContent, hostile);
  assert.ok(ids['runs-now'].children[1].textContent.includes(hostile));
});
