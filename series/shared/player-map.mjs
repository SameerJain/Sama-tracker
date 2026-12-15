// the player map: pins with a number on them, a row of stats and a plain list. the map itself comes from outside the page,
// Leaflet and map tiles, so it only loads once someone scrolls near it, and the list still works if it never does
import { tiedNames, topOf, topWithTies } from '../../src/format.js';
import { aboutCount, esc, scrollTable, TRUSTED } from './page.mjs';

export const OUTSIDE = {
  css: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', cssHash: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=',
  js: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', jsHash: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=',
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

const CSS = `
.player-map .pmap{height:460px;border:1px solid var(--line,#ddd);border-radius:2px;background:var(--head,#f2f2f2);position:relative;z-index:0;isolation:isolate;display:flex;align-items:center;justify-content:center;text-align:center}
.player-map .leaflet-container{font:inherit}
.player-map .leaflet-bar,.player-map .leaflet-bar a,.player-map .leaflet-popup-content-wrapper{border-radius:2px!important}
.player-map .leaflet-container:focus,.player-map .pmap-pin:focus,.player-map path.leaflet-interactive:focus{outline:none}
.player-map .pmap-pin:focus-visible .pmap-dot{outline:2px solid var(--accent,#2563eb);outline-offset:2px}
.player-map .leaflet-tile-pane{filter:saturate(.55) contrast(.92) brightness(1.02)}
body.dark .player-map .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) saturate(.5) brightness(.9) contrast(.9)}
.player-map .pmap-zoom{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
.player-map .pmap-zoom button{font:inherit;font-size:13px;padding:4px 10px;border:1px solid var(--line,#ddd);border-radius:2px;background:var(--card,#fff);color:var(--fg,#222);cursor:pointer}
.player-map .pmap-legend{display:flex;flex-wrap:wrap;gap:4px 14px;margin:8px 0;font-size:13px}
.player-map .pmap-legend i{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:5px;vertical-align:-1px;background:var(--area)}
.player-map .pmap-pin{background:none;border:0}
.player-map .pmap-dot{display:block;box-sizing:border-box;width:100%;height:100%;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--area);border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)}
body.dark .player-map .pmap-dot,body.dark .player-map .pmap-legend i{background:var(--area-dark)}
.player-map .pmap-dot b{display:flex;width:100%;height:100%;align-items:center;justify-content:center;transform:rotate(45deg);color:#111;font-size:12px;line-height:1}
.player-map details{margin-top:10px}
.player-map summary{cursor:pointer}
@media(max-width:640px){.player-map .pmap{height:360px}}
`;

// this function is embedded in the page, so it can't use anything from the module around it
export function wireMap(root, { pins, areas, home, outside, maxZoom }) {
  const box = root.querySelector('.pmap');
  function failed() { box.textContent = 'The map could not load. Every place is in the list below.'; }
  const playerWord = (count) => `${count} ${count === 1 ? 'player' : 'players'}`;
  function start() {
    const L = window.L;
    box.style.display = 'block';
    box.textContent = '';
    // one finger scrolls the page on a phone, and the mouse wheel scrolls it until someone clicks into the map, so the
    // map can't trap anyone on the way past. the buttons and pinching always zoom
    const map = L.map(box, { scrollWheelZoom: false, dragging: !L.Browser.mobile, minZoom: 2, maxZoom }).setView(home.at, home.zoom);
    box.addEventListener('click', () => map.scrollWheelZoom.enable());
    box.addEventListener('mouseleave', () => map.scrollWheelZoom.disable());
    map.attributionControl.setPrefix(false);
    // openstreetmap wants a referrer, and needs no key. the CSS above calms it down and flips it for dark mode
    L.tileLayer(outside.tiles, {
      maxZoom, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    const size = (count) => Math.round(Math.min(58, 24 + Math.sqrt(count) * 2.6));
    const drawn = L.layerGroup().addTo(map);
    // pins that would sit on top of each other show as one with their total, and pressing it zooms in to split them.
    // pins come biggest first, so a merged one takes the color of its biggest
    function draw() {
      drawn.clearLayers();
      const groups = [];
      for (const pin of pins) {
        const at = map.latLngToLayerPoint([pin.lat, pin.lng]);
        const near = groups.find((group) => group.at.distanceTo(at) < (size(group.count) + size(pin.count)) * 0.62);
        if (near) { near.pins.push(pin); near.count += pin.count; } else groups.push({ at, pins: [pin], count: pin.count });
      }
      for (const group of groups) {
        const s = size(group.count);
        const dot = document.createElement('span');
        dot.className = 'pmap-dot';
        const area = areas[group.pins[0].area];
        dot.style.setProperty('--area', area.color);
        dot.style.setProperty('--area-dark', area.dark);
        const number = document.createElement('b');
        number.textContent = String(group.count);
        dot.append(number);
        const names = group.pins.map((pin) => pin.name);
        const text = document.createElement('span');
        text.textContent = `${names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')}: ${playerWord(group.count)}`;
        const marker = L.marker([group.pins[0].lat, group.pins[0].lng], {
          // the tip of the pin sits on the place: a square turned on its corner reaches 0.707 of its side below its middle
          icon: L.divIcon({ className: 'pmap-pin', html: dot, iconSize: [s, s], iconAnchor: [s / 2, s * 1.207], tooltipAnchor: [0, -s * 1.2] }),
          alt: text.textContent, keyboard: true,
        }).bindTooltip(text, { direction: 'top' }).addTo(drawn);
        marker.on('click', () => {
          if (group.pins.length === 1) marker.openTooltip();
          else map.flyToBounds(L.latLngBounds(group.pins.map((pin) => [pin.lat, pin.lng])), { padding: [70, 70], maxZoom });
        });
      }
    }
    map.on('zoomend', draw);
    draw();
    for (const button of root.querySelectorAll('[data-zoom]')) {
      button.addEventListener('click', () => {
        if (button.dataset.zoom === 'home') map.flyTo(home.at, home.zoom);
        else map.flyToBounds(L.latLngBounds(pins.map((pin) => [pin.lat, pin.lng])), { padding: [30, 30], maxZoom });
      });
    }
  }
  function load() {
    // a page opened by double-click (file:) sends no Referer, and OpenStreetMap blocks its tiles without one; the live site and a local http server send one
    if (window.location?.protocol === 'file:') { box.textContent = 'This page was opened as a local file, so the map tiles cannot load. Every place is in the list below.'; return; }
    const css = document.createElement('link');
    Object.assign(css, { rel: 'stylesheet', href: outside.css, integrity: outside.cssHash, crossOrigin: '' });
    const js = document.createElement('script');
    Object.assign(js, { src: outside.js, integrity: outside.jsHash, crossOrigin: '', onload: start, onerror: failed });
    document.head.append(css, js);
  }
  if (!('IntersectionObserver' in window)) return load();
  const watch = new IntersectionObserver((seen) => {
    if (!seen.some((each) => each.isIntersecting)) return;
    watch.disconnect();
    load();
  }, { rootMargin: '400px' });
  watch.observe(box);
}

const tile = (label, value, key) => `<button type="button" class="viewtile clickable" data-k="${esc(key)}"><span>${esc(label)}</span><b>${esc(value)}</b></button>`;
const rowOf = ({ name, count }) => `${esc(name)} · ${aboutCount(count)}`;

// the card and what its stats open. places and counts only: nothing about who reaches the page
export function playerMap(places) {
  const { pins, onMap, states, countries, stateList, fewStates, countryList } = places;
  if (!pins.length) return { html: '<p>Nobody at these events has a location listed.</p>', info: {} };
  const shown = pins.map(({ name, lat, lng, count, area, level }) => ({ name, lat, lng, count, area, level }));
  const cityPins = pins.filter((pin) => pin.level === 'city');
  const biggest = topOf(cityPins, (pin) => pin.count);
  const stats = [
    ['On the map', aboutCount(onMap), 'map:on'], ['US states', String(states), 'map:states'], ['Countries', String(countries), 'map:countries'],
    ['Biggest city', biggest.length ? tiedNames(biggest.map((pin) => pin.name.split(',')[0])) : 'None yet', 'map:biggest'],
  ];
  const info = {
    'map:on': { title: `On the map · ${aboutCount(onMap)}`, items: pins.map(rowOf) },
    'map:states': { title: `US states · ${states}`, items: [...stateList.map(rowOf), ...(fewStates ? [`<small>${fewStates} more ${fewStates === 1 ? 'has' : 'have'} 1 or 2 players.</small>`] : [])] },
    'map:countries': { title: `Countries · ${countries}`, items: countryList.map(rowOf) },
    'map:biggest': { title: biggest.length ? `Biggest city · ${biggest.map((pin) => pin.name).join(', ')}` : 'Biggest city', items: topWithTies(cityPins, 10, (pin) => pin.count).map(rowOf) },
  };
  const used = new Set(shown.map((pin) => pin.area));
  const legend = Object.entries(AREAS).filter(([key]) => used.has(key)).map(([, area]) => `<span><i style="--area:${area.color};--area-dark:${area.dark}"></i>${esc(area.label)}</span>`).join('');
  // Zl and Zp are the two unicode line breaks, which would end a line of script
  const json = (value) => JSON.stringify(value).replace(/[<>&]|\p{Zl}|\p{Zp}/gu, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const rows = shown.map((pin) => `<tr><td>${esc(pin.name)}</td><td>${aboutCount(pin.count)}</td></tr>`).join('\n');
  const data = { pins: shown, areas: AREAS, home: HOME, outside: OUTSIDE, maxZoom: MAX_ZOOM };
  return {
    info,
    html: `<div class="player-map"><style>${CSS}</style>
<p><small>Based on the entered location on every start.gg profile that has one.</small></p>
<div class="viewtiles">${stats.map(([label, value, key]) => tile(label, value, key)).join('')}</div>
<div class="pmap-zoom"><button type="button" data-zoom="home">${esc(HOME.name)}</button><button type="button" data-zoom="all">Everywhere</button></div>
<div class="pmap-legend">${legend}</div>
<div class="pmap" role="group" aria-label="Map of how many players are in each place">Loading the map…</div>
<details><summary>Every place on the map (${shown.length})</summary>${scrollTable('<th class="tx">Place</th><th>Players</th>', rows)}</details>
<script>${TRUSTED}(${wireMap.toString()})(document.currentScript.parentElement, ${json(data)});</script></div>`,
  };
}
