// the player map: pins with a number on them, a row of stats and a plain list. places and counts only, never who.
// the map itself comes from outside the page, so it only loads once someone scrolls near it, and the list still works
// if it never does
import { tiedNames, topOf, topWithTies } from '../../src/format.js';
import { wireMap } from './browser/player-map.mjs';
import { aboutCount, esc, scrollTable, tile } from './page.mjs';
import { call, inlineScript } from './scripts.mjs';
import { styles } from './styles.mjs';

export const OUTSIDE = {
  css: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  cssHash: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=',
  js: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  jsHash: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=',
  tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
};
// close enough to see the suburbs, and no closer: a pin is a whole town, so the street map would only suggest otherwise
const MAX_ZOOM = 11;
const HOME = { name: 'Buffalo area', at: [42.93, -78.72], zoom: 9 };
// each pin's color says which part of the world it's in, in the order the chart palette gives them
const AREAS = {
  wny: { label: 'Western NY', color: '#2a78d6', dark: '#3987e5' },
  ny: { label: 'Rest of New York', color: '#eb6834', dark: '#d95926' },
  us: { label: 'Other US states', color: '#1baf7a', dark: '#199e70' },
  ca: { label: 'Canada', color: '#eda100', dark: '#c98500' },
  world: { label: 'Other countries', color: '#e87ba4', dark: '#d55181' },
};

const rowOf = ({ name, count }) => `${esc(name)} · ${aboutCount(count)}`;

// what each number above the map says, and the list it opens
function mapStats({ pins, onMap, states, countries, stateList, fewStates, countryList }) {
  const cities = pins.filter((pin) => pin.level === 'city');
  const biggest = topOf(cities, (pin) => pin.count);
  const smallStates = fewStates
    ? [`<small>${fewStates} more ${fewStates === 1 ? 'has' : 'have'} 1 or 2 players.</small>`]
    : [];
  return [
    { key: 'map:on', label: 'On the map', value: aboutCount(onMap), items: pins.map(rowOf) },
    { key: 'map:states', label: 'US states', value: states, items: [...stateList.map(rowOf), ...smallStates] },
    { key: 'map:countries', label: 'Countries', value: countries, items: countryList.map(rowOf) },
    {
      key: 'map:biggest',
      label: 'Biggest city',
      value: biggest.length ? tiedNames(biggest.map((pin) => pin.name.split(',')[0])) : 'None yet',
      title: ['Biggest city', biggest.map((pin) => pin.name).join(', ')].filter(Boolean).join(' · '),
      items: topWithTies(cities, 10, (pin) => pin.count).map(rowOf),
    },
  ];
}

const zoomButton = (where, label) => `<button type="button" data-zoom="${where}">${label}</button>`;

function legend(pins) {
  const used = new Set(pins.map((pin) => pin.area));
  return Object.entries(AREAS)
    .filter(([key]) => used.has(key))
    .map(([, { label, color, dark }]) => `<span><i style="--area:${color};--area-dark:${dark}"></i>${esc(label)}</span>`)
    .join('');
}

// the card, and the popups its stats open
export function playerMap(places) {
  if (!places.pins.length) return { html: '<p>Nobody at these events has a location listed.</p>', info: {} };
  const pins = places.pins.map(({ name, lat, lng, count, area, level }) => ({ name, lat, lng, count, area, level }));
  const stats = mapStats(places);
  const rows = pins.map((pin) => `<tr><td>${esc(pin.name)}</td><td>${aboutCount(pin.count)}</td></tr>`).join('\n');
  const list = scrollTable('<th class="tx">Place</th><th>Players</th>', rows);
  const data = { pins, areas: AREAS, home: HOME, outside: OUTSIDE, maxZoom: MAX_ZOOM };
  return {
    info: Object.fromEntries(stats.map(({ key, label, value, title, items }) => [key, { title: title ?? `${label} · ${value}`, items }])),
    html: `<div class="player-map"><style>${styles('player-map')}</style>
<p><small>Based on the entered location on every start.gg profile that has one.</small></p>
<div class="viewtiles">${stats.map(({ label, value, key }) => tile(label, value, key)).join('')}</div>
<div class="pmap-zoom">${zoomButton('home', HOME.name)}${zoomButton('all', 'Everywhere')}</div>
<div class="pmap-legend">${legend(pins)}</div>
<div class="pmap" role="group" aria-label="Map of how many players are in each place">Loading the map…</div>
<details><summary>Every place on the map (${pins.length})</summary>${list}</details>
${inlineScript(call(wireMap, data))}</div>`,
  };
}
