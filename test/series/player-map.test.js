// the player map: the card with its stats and list, and the Leaflet code on a fake page
import assert from 'node:assert/strict';
import test from 'node:test';
import { wireMap } from '../../series/page/browser/player-map.mjs';
import { OUTSIDE, playerMap } from '../../series/page/player-map.mjs';
import { placeTotals } from '../../series/stats/locations.mjs';
import { fakePage } from '../helpers/fake-page.js';

const at = (city, state, country = 'United States') => ({ city, state, country });
const many = (n, place) => Array.from({ length: n }, () => place);
const NEIGHBORS = placeTotals([...many(3, at('Buffalo', 'NY')), ...many(3, at('Rochester', 'NY')), { country: 'France' }]);

test('the card has places and counts, and its stats open lists of the same', () => {
  const { html, info } = playerMap(NEIGHBORS);
  const { document } = fakePage(html);
  // the owner took the cities and the no location counts off on 2026-11-03
  assert.deepEqual(
    document.querySelectorAll('.viewtile').map((tile) => tile.dataset.k),
    ['map:on', 'map:states', 'map:countries', 'map:biggest'],
  );
  assert.deepEqual(info['map:countries'].items, ['United States · ~6', 'France · ~1']);
  assert.deepEqual(info['map:states'].items, ['New York · ~6']);
  // each part of the world on it has its color, and nothing else does
  assert.deepEqual(
    document.querySelectorAll('.pmap-legend span').map((area) => area.textContent),
    ['Western NY', 'Rest of New York', 'Other countries'],
  );
  assert.equal(document.querySelector('.player-map table').rows.length, 1 + NEIGHBORS.pins.length);
  assert.doesNotMatch(html, /start\.gg\/|user\//);
  assert.match(playerMap(placeTotals([])).html, /Nobody at these events has a location/);
});

test('the biggest city names everyone level with it, and a state\'s leftovers aren\'t a city', () => {
  const biggest = (people) => fakePage(playerMap(placeTotals(people)).html).document.querySelector('[data-k="map:biggest"] b').textContent;
  assert.equal(biggest([...many(3, at('Buffalo', 'NY')), ...many(3, at('Rochester', 'NY'))]), 'Buffalo, Rochester');
  assert.equal(biggest([...many(9, { state: 'OH', country: 'United States' }), ...many(4, at('Buffalo', 'NY'))]), 'Buffalo');
  assert.equal(biggest([{ country: 'France' }]), 'None yet');
  // too few to show, said without naming the state
  const { info } = playerMap(placeTotals([...many(3, at('Buffalo', 'NY')), at('Dayton', 'OH')]));
  assert.equal(info['map:states'].items.at(-1), '<small>1 more has 1 or 2 players.</small>');
});

const DATA = {
  pins: [
    { name: 'Buffalo, NY', lat: 10, lng: 10, count: 40, area: 'wny' }, { name: 'Amherst, NY', lat: 11, lng: 10, count: 3, area: 'wny' },
    { name: 'Tonawanda, NY', lat: 10, lng: 11, count: 3, area: 'wny' }, { name: 'Lockport, NY', lat: 11, lng: 11, count: 3, area: 'wny' },
    { name: 'France', lat: 900, lng: 900, count: 1, area: 'world' },
  ],
  areas: { wny: { color: 'blue', dark: 'navy' }, world: { color: 'pink', dark: 'red' } },
  home: { at: [42, -78], zoom: 9 }, outside: OUTSIDE, maxZoom: 11,
};
const CARD = '<div class="player-map"><button data-zoom="home"></button><button data-zoom="all"></button>'
  + '<div class="pmap">Loading the map…</div></div>';

// Leaflet with every place on a flat plane, keeping what it was asked to do
function fakeLeaflet() {
  const asked = [];
  const wheel = { on: false, enable() { this.on = true; }, disable() { this.on = false; } };
  const point = ([x, y]) => ({ x, y, distanceTo: (other) => Math.hypot(x - other.x, y - other.y) });
  const map = {
    listeners: {}, scrollWheelZoom: wheel, attributionControl: { setPrefix() {} }, latLngToLayerPoint: point,
    setView: () => map, on(type, listener) { this.listeners[type] = listener; },
    flyTo: (...args) => asked.push(['flyTo', ...args]), flyToBounds: (bounds) => asked.push(['flyToBounds', bounds]),
  };
  const layer = { markers: [], addTo: () => layer, clearLayers: () => { layer.markers = []; } };
  const L = {
    Browser: { mobile: false }, map: () => map, latLngBounds: (places) => places, divIcon: (icon) => icon,
    tileLayer: (url, options) => ({ addTo: () => asked.push(['tiles', url, options.referrerPolicy]) }), layerGroup: () => layer,
    marker: (place, options) => {
      const marker = {
        place,
        options,
        bindTooltip: () => marker,
        addTo: () => layer.markers.push(marker),
        openTooltip: () => asked.push(['tooltip', options.alt]),
        on: (type, listener) => {
          marker.press = listener;
        },
      };
      return marker;
    },
  };
  return { L, map, layer, asked };
}

function mapPage() {
  const page = fakePage(CARD);
  const leaflet = fakeLeaflet();
  wireMap(page.document, page.window, DATA);
  page.window.L = leaflet.L;
  const [box, script] = [page.document.querySelector('.pmap'), () => page.document.head.querySelector('script')];
  return { ...page, ...leaflet, box, script, watcher: page.observers[0] };
}

test('nothing outside the page loads until someone gets near the map, and each file is pinned by its hash', () => {
  const { document, watcher, script, box } = mapPage();
  watcher.callback([{ isIntersecting: false }]);
  assert.equal(document.head.children.length, 0);
  watcher.callback([{ isIntersecting: true }]);
  assert.equal(watcher.watching.length, 0);
  const [css, js] = document.head.children;
  assert.deepEqual([css.href, css.integrity, js.src, js.integrity], [OUTSIDE.css, OUTSIDE.cssHash, OUTSIDE.js, OUTSIDE.jsHash]);
  script().onerror();
  assert.match(box.textContent, /could not load/);
});

test('pins on top of each other become one, which zooms in to split them', () => {
  const { watcher, script, layer, map, asked } = mapPage();
  watcher.callback([{ isIntersecting: true }]);
  script().onload();
  // openstreetmap turns away a request with no referrer
  assert.deepEqual(asked.shift(), ['tiles', OUTSIDE.tiles, 'strict-origin-when-cross-origin']);
  const [near, far] = layer.markers;
  assert.deepEqual(
    [near.options.alt, far.options.alt],
    ['Buffalo, NY, Amherst, NY, Tonawanda, NY and 1 more: 49 players', 'France: 1 player'],
  );
  assert.equal(near.options.icon.html.style['--area'], 'blue');
  near.press();
  far.press();
  assert.deepEqual(asked, [['flyToBounds', DATA.pins.slice(0, 4).map((pin) => [pin.lat, pin.lng])], ['tooltip', 'France: 1 player']]);
  // zooming spreads the places out, so they're grouped again
  map.latLngToLayerPoint = ([x, y]) => ({
    x: x * 100,
    y: y * 100,
    distanceTo: (other) => Math.hypot(x * 100 - other.x, y * 100 - other.y),
  });
  map.listeners.zoomend();
  assert.equal(layer.markers.length, DATA.pins.length);
});

test('the buttons fly home or out to everyone, and the wheel only zooms once someone clicks in', () => {
  const { document, watcher, script, box, map, asked } = mapPage();
  watcher.callback([{ isIntersecting: true }]);
  script().onload();
  asked.length = 0;
  for (const button of document.querySelectorAll('button')) button.click();
  assert.deepEqual(asked, [['flyTo', [42, -78], 9], ['flyToBounds', DATA.pins.map((pin) => [pin.lat, pin.lng])]]);
  box.click();
  assert.ok(map.scrollWheelZoom.on);
  box.dispatch('mouseleave');
  assert.ok(!map.scrollWheelZoom.on);
});

test('a page opened as a file says why there is no map, and an old browser loads it straight away', () => {
  const { document, window } = fakePage(CARD);
  delete window.IntersectionObserver;
  wireMap(document, window, DATA);
  assert.equal(document.head.children.length, 2);
  window.location.protocol = 'file:';
  wireMap(document, window, DATA);
  assert.match(document.querySelector('.pmap').textContent, /opened as a local file/);
});
