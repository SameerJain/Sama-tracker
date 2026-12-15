// the code that runs in a reader's browser, driven through a fake document. it's embedded in the pages with toString, so
// running it here is the same code
import assert from 'node:assert/strict';
import test from 'node:test';
import { openLinksInNewTabs } from '../series/shared/browser-links.mjs';
import { characterPicker, wirePicker } from '../series/shared/character-picker.mjs';
import { playerMap, wireMap } from '../series/shared/player-map.mjs';
import { fakeDocument, FakeElement } from './helpers/fake-dom.js';

const globals = (t, values) => {
  const before = Object.fromEntries(Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  t.after(() => { for (const [key, descriptor] of Object.entries(before)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
};

test('links off our sites open a new tab and tell the other site nothing, and ours stay in the tab', (t) => {
  const observers = [];
  globals(t, { MutationObserver: class { constructor(callback) { this.callback = callback; observers.push(this); } observe(root, options) { this.root = root; this.options = options; } } });
  const doc = fakeDocument();
  doc.body.innerHTML = '<a id="out" href="https://www.start.gg/user/1" rel="me">x</a><a id="ours" href="https://ub-smash.vercel.app">y</a><a id="rel" href="rivals.html">z</a><a id="hash" href="#top">h</a><span>no link</span>';
  const observer = openLinksInNewTabs(doc);
  const link = (id) => doc.body.children.find((each) => each.id === id);
  assert.equal(link('out').getAttribute('target'), '_blank');
  assert.equal(link('out').getAttribute('rel'), 'me noopener noreferrer');
  for (const id of ['ours', 'rel', 'hash']) assert.equal(link(id).getAttribute('target'), null, id);
  assert.deepEqual(observer.options, { childList: true, subtree: true });
  // running twice keeps the one watcher
  assert.equal(openLinksInNewTabs(doc), observer);
  assert.equal(observers.length, 1);

  // a popup and a link inside it arrive together, and text nodes are nobody's business. each gets scanned once
  const popup = doc.createElement('div');
  popup.innerHTML = '<a href="https://slippi.gg/x">s</a>';
  const inner = popup.children[0];
  const loose = doc.createElement('a');
  loose.setAttribute('href', 'https://example.com');
  doc.body.append(popup, loose);
  let scans = 0;
  const setAttribute = inner.setAttribute.bind(inner);
  inner.setAttribute = (...args) => { if (args[0] === 'target') scans++; setAttribute(...args); };
  observer.callback([{ addedNodes: [popup, inner, { nodeType: 3 }] }, { addedNodes: [loose] }]);
  assert.equal(scans, 1);
  assert.equal(inner.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(loose.getAttribute('target'), '_blank');
});

const pickerRoot = () => {
  const doc = fakeDocument();
  const html = characterPicker({
    roster: ['Ori', 'Absa', 'Kragg'], periods: [2023, 2024], labels: ['2023', '2024'], selected: ['Ori', 'Absa'],
    characters: [{ name: 'Ori', shares: { 2023: 0.4, 2024: 0.6 } }, { name: 'Absa', picks: 2, shares: { 2023: 0.1 } }],
  });
  const root = doc.createElement('div');
  root.innerHTML = html;
  doc.body.append(root);
  return { doc, root, box: (name) => root.querySelectorAll('input[type="checkbox"]').find((each) => each.value === name) };
};

test('the character picker follows what\'s checked, up to its limit, and says so', () => {
  const { root, box } = pickerRoot();
  wirePicker(root, ['Ori', 'Absa'], 2);
  const status = root.querySelector('[data-role="status"]');
  assert.match(status.textContent, /2 of 2 picked\. Uncheck one to pick another\./);
  assert.equal(box('Ori').checked, true);
  assert.equal(box('Kragg').disabled, true);
  const lines = root.querySelectorAll('.character-series');
  const line = (name) => lines.find((each) => each.dataset.character === name);
  assert.equal(line('Kragg').getAttribute('display'), 'none');
  assert.equal(line('Ori').getAttribute('aria-hidden'), 'false');

  // taking one off frees the others up
  box('Ori').checked = false;
  box('Ori').dispatch('change');
  assert.match(status.textContent, /^1 of 2 picked\.$/);
  assert.equal(box('Kragg').disabled, false);
  box('Kragg').checked = true;
  box('Kragg').dispatch('change');
  assert.equal(line('Kragg').getAttribute('display'), 'inline');
  // past the limit a stray press takes nothing on
  box('Ori').checked = true;
  box('Ori').dispatch('change');
  assert.equal(box('Ori').checked, false);
});

test('a legend button removes its character and leaves the focus somewhere sensible', () => {
  const { doc, root } = pickerRoot();
  wirePicker(root, ['Ori', 'Absa'], 5);
  const legend = root.querySelector('[data-role="legend"]');
  assert.equal(legend.children.length, 2);
  assert.equal(legend.children[0].getAttribute('aria-label'), 'Remove Ori from the chart');
  assert.match(legend.children[0].children[0].style.background, /^hsl/);
  legend.children[0].click();
  assert.equal(legend.children.length, 1);
  assert.equal(doc.focused, legend.children[0]);
  // the last one gone leaves a note and hands the focus back up
  legend.children[0].click();
  assert.equal(legend.children.length, 0);
  assert.equal(legend.textContent, 'No characters picked.');
  assert.equal(doc.focused, root.querySelector('summary'));
});

test('the character search narrows the list and says when nothing matches', () => {
  const { root, box } = pickerRoot();
  wirePicker(root, [], 5);
  const search = root.querySelector('[data-role="search"]');
  const none = root.querySelector('[data-role="no-matches"]');
  search.value = '  OR ';
  search.dispatch('input');
  assert.equal(box('Ori').closest('label').hidden, false);
  assert.equal(box('Absa').closest('label').hidden, true);
  assert.equal(none.hidden, true);
  search.value = 'zzz';
  search.dispatch('input');
  assert.equal(none.hidden, false);
});

test('the character chart has a sensible start with nothing picked, nothing reported or nobody at all', () => {
  assert.match(characterPicker({ roster: [], characters: [], periods: [], labels: [] }), /No characters available/);
  // nobody picked, so the most played go up first, by picks or by their shares
  const html = characterPicker({ roster: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], periods: [1], labels: ['1'], characters: [{ name: 'G', picks: 9 }, { name: 'F', shares: { 1: 0.5 } }] });
  const root = new FakeElement('div', fakeDocument());
  root.innerHTML = html;
  const picked = root.querySelectorAll('input[type="checkbox"]').filter((each) => each.checked).map((each) => each.value);
  assert.equal(picked.length, 5);
  assert.ok(picked.includes('G') && picked.includes('F'));
  // a character that's left the roster can't be picked, and no period with data says so
  const empty = characterPicker({ roster: ['A'], periods: [], labels: [], selected: ['Gone'], characters: [] });
  assert.match(empty, /No periods have enough reported picks yet/);
});

const fakeLeaflet = (mobile = false) => {
  const map = { events: {}, zoom: 5, on(name, listener) { this.events[name] = listener; }, setView() { return this; }, scrollWheelZoom: { on: false, enable() { this.on = true; }, disable() { this.on = false; } }, attributionControl: { setPrefix(value) { map.prefix = value; } }, latLngToLayerPoint: ([lat, lng]) => ({ lat, lng, distanceTo: (other) => Math.hypot(lat - other.lat, lng - other.lng) * 100 }), flyTo(at, zoom) { map.flew = { at, zoom }; }, flyToBounds(bounds, options) { map.bounds = { bounds, options }; } };
  const markers = [];
  const L = {
    Browser: { mobile },
    map: (box, options) => { map.box = box; map.options = options; return map; },
    tileLayer: (url, options) => ({ url, options, addTo() { map.tiles = this; return this; } }),
    layerGroup: () => ({ cleared: 0, addTo() { return this; }, clearLayers() { this.cleared++; markers.length = 0; } }),
    divIcon: (options) => options,
    latLngBounds: (points) => points,
    marker: (at, options) => {
      const marker = { at, options, handlers: {}, bindTooltip(text) { this.tip = text; return this; }, addTo() { markers.push(this); return this; }, on(name, listener) { this.handlers[name] = listener; }, openTooltip() { this.opened = true; } };
      return marker;
    },
  };
  return { L, map, markers };
};

const mapRoot = (doc) => {
  const root = doc.createElement('div');
  root.innerHTML = '<div class="pmap">Loading</div><button data-zoom="home">home</button><button data-zoom="all">all</button>';
  doc.body.append(root);
  return root;
};
const pins = [
  { name: 'Buffalo', lat: 42, lng: -78, count: 40, area: 'home' },
  { name: 'Amherst', lat: 42.01, lng: -78.01, count: 5, area: 'home' },
  { name: 'Lockport', lat: 42.02, lng: -78.02, count: 4, area: 'home' },
  { name: 'Tonawanda', lat: 42.03, lng: -78.03, count: 3, area: 'home' },
  { name: 'Toronto', lat: 50, lng: -70, count: 1, area: 'ca' },
];
const options = { pins, home: { at: [42, -78], zoom: 8 }, maxZoom: 11, areas: { home: { color: '#111', dark: '#222' }, ca: { color: '#333', dark: '#444' } }, outside: { css: 'https://x/l.css', cssHash: 'c', js: 'https://x/l.js', jsHash: 'j', tiles: 'https://t/{z}.png' } };

test('the map only loads once someone gets near it, and pins too close together show as one', (t) => {
  const doc = fakeDocument();
  const { L, map, markers } = fakeLeaflet();
  let watcher = null;
  globals(t, { document: doc, window: { L, IntersectionObserver: true }, IntersectionObserver: class { constructor(callback, settings) { this.callback = callback; this.settings = settings; watcher = this; } observe(box) { this.box = box; } disconnect() { this.done = true; } } });
  const root = mapRoot(doc);
  wireMap(root, options);
  assert.equal(watcher.settings.rootMargin, '400px');
  assert.equal(doc.head.children.length, 0);
  // still far away
  watcher.callback([{ isIntersecting: false }]);
  assert.equal(doc.head.children.length, 0);
  watcher.callback([{ isIntersecting: true }]);
  assert.ok(watcher.done);
  const [css, js] = doc.head.children;
  assert.equal(css.integrity, 'c');
  assert.equal(js.integrity, 'j');

  js.onload();
  const box = root.querySelector('.pmap');
  assert.equal(box.style.display, 'block');
  assert.equal(map.options.dragging, true);
  assert.equal(map.prefix, false);
  assert.equal(map.tiles.url, 'https://t/{z}.png');
  // the four near Buffalo merge, with the biggest's color, and Toronto stands alone
  assert.equal(markers.length, 2);
  const [near, far] = markers;
  assert.match(near.tip.textContent, /^Buffalo, Amherst, Lockport and 1 more: 52 players$/);
  assert.equal(far.tip.textContent, 'Toronto: 1 player');
  assert.equal(far.options.alt, 'Toronto: 1 player');
  assert.equal(near.options.icon.html.style['--area'], '#111');
  assert.equal(near.options.icon.html.children[0].textContent, '52');

  // pressing a lone pin opens it, and a merged one zooms in to split it
  far.handlers.click();
  assert.ok(far.opened);
  near.handlers.click();
  assert.equal(map.bounds.bounds.length, 4);

  box.click();
  assert.equal(map.scrollWheelZoom.on, true);
  box.dispatch('mouseleave');
  assert.equal(map.scrollWheelZoom.on, false);
  const [home, all] = root.querySelectorAll('[data-zoom]');
  home.click();
  assert.deepEqual(map.flew, { at: [42, -78], zoom: 8 });
  all.click();
  assert.equal(map.bounds.bounds.length, 5);
  // a zoom redraws
  map.events.zoomend();
  assert.equal(markers.length, 2);
});

test('the map card is places and counts only, and hostile text can\'t get out of its script', () => {
  const place = (name, count, area = 'ny', level = 'city') => ({ name, lat: 42, lng: -78, count, area, level, accounts: ['user/secret'], players: ['Someone'] });
  const { html, info } = playerMap({
    pins: [place('Buffalo, NY', 9), place('Amherst, NY', 9), place('</script><script>alert(1)</script>', 3, 'world', 'country')],
    onMap: 21, states: 2, countries: 1, fewStates: 1,
    stateList: [{ name: 'New York', count: 18 }], countryList: [{ name: 'Canada', count: 3 }],
  });
  // a tie names everyone in it
  const biggestTile = html.match(/Biggest city<\/span><b>([^<]*)/)[1];
  assert.ok(biggestTile.includes('Buffalo') && biggestTile.includes('Amherst'), biggestTile);
  assert.match(info['map:states'].items.at(-1), /1 more has/);
  assert.equal(info['map:on'].items.length, 3);
  assert.match(info['map:biggest'].title, /Buffalo, NY, Amherst, NY/);
  // nothing about who, anywhere on the card
  assert.doesNotMatch(html + JSON.stringify(info), /user\/secret|Someone/);
  const script = html.slice(html.indexOf('<script>'));
  assert.equal(script.match(/<\/script>/g).length, 1);
  assert.doesNotMatch(script.slice(script.indexOf('document.currentScript')), /<script>alert/);

  // more than one state left out reads right, and no cities at all still has a tile
  const few = playerMap({ pins: [place('Canada', 2, 'ca', 'country')], onMap: 2, states: 0, countries: 1, fewStates: 2, stateList: [], countryList: [] });
  assert.match(few.info['map:states'].items.at(-1), /2 more have/);
  assert.match(few.html, /<b>None yet<\/b>/);
  assert.equal(few.info['map:biggest'].title, 'Biggest city');
  assert.equal(playerMap({ pins: [], onMap: 0 }).html, '<p>Nobody at these events has a location listed.</p>');
  assert.equal(playerMap({ pins: [place('x', 1)], onMap: 1, states: 1, countries: 1, fewStates: 0, stateList: [], countryList: [] }).info['map:states'].items.length, 0);
});

test('a few merged pins name them all, a phone scrolls past the map, and a map that won\'t load points at the list', (t) => {
  const doc = fakeDocument();
  const { L, map, markers } = fakeLeaflet(true);
  // an old browser with no observer loads it right away
  globals(t, { document: doc, window: { L } });
  const root = mapRoot(doc);
  wireMap(root, { ...options, pins: pins.slice(0, 2) });
  const [, js] = doc.head.children;
  js.onload();
  assert.equal(map.options.dragging, false);
  assert.equal(markers[0].tip.textContent, 'Buffalo, Amherst: 45 players');
  js.onerror();
  assert.equal(root.querySelector('.pmap').textContent, 'The map could not load. Every place is in the list below.');
});

test('a page opened as a local file does not ask openstreetmap for tiles it would block', (t) => {
  const doc = fakeDocument();
  const { L } = fakeLeaflet();
  // a double-clicked page (file:) sends no Referer, so its tile requests come back as blocked tiles; the list below still has every place
  globals(t, { document: doc, window: { L, location: { protocol: 'file:' } } });
  const root = mapRoot(doc);
  wireMap(root, options);
  assert.equal(doc.head.children.length, 0);
  assert.equal(root.querySelector('.pmap').textContent, 'This page was opened as a local file, so the map tiles cannot load. Every place is in the list below.');
});
