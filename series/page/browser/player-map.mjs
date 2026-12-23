// the player map: Leaflet, its tiles and the pins. all of it comes from outside the page, so nothing loads until someone
// scrolls near the map
export function wireMap(document, window, { pins, areas, home, outside, maxZoom }) {
  const card = document.querySelector('.player-map');
  const box = card.querySelector('.pmap');
  const placesOf = (list) => list.map((pin) => [pin.lat, pin.lng]);
  const pinSize = (count) => Math.round(Math.min(58, 24 + Math.sqrt(count) * 2.6));

  // pins that would sit on top of each other become one with their total. pins come biggest first, so a merged one
  // takes the color of its biggest
  function groupPins(map) {
    const groups = [];
    for (const pin of pins) {
      const at = map.latLngToLayerPoint([pin.lat, pin.lng]);
      const near = groups.find((group) => group.at.distanceTo(at) < (pinSize(group.count) + pinSize(pin.count)) * 0.62);
      if (near) {
        near.pins.push(pin);
        near.count += pin.count;
      } else groups.push({ at, pins: [pin], count: pin.count });
    }
    return groups;
  }

  function pinElement({ pins: [biggest], count }) {
    const dot = document.createElement('span');
    dot.className = 'pmap-dot';
    dot.style.setProperty('--area', areas[biggest.area].color);
    dot.style.setProperty('--area-dark', areas[biggest.area].dark);
    const number = document.createElement('b');
    number.textContent = String(count);
    dot.append(number);
    return dot;
  }

  function tooltipOf(group) {
    const names = group.pins.map((pin) => pin.name);
    const places = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
    const text = document.createElement('span');
    text.textContent = `${places}: ${group.count} ${group.count === 1 ? 'player' : 'players'}`;
    return text;
  }

  function addMarker(L, map, layer, group) {
    const size = pinSize(group.count);
    // the tip of the pin sits on the place: a square turned on its corner reaches 0.707 of its side below its middle
    const icon = L.divIcon({
      className: 'pmap-pin',
      html: pinElement(group),
      iconSize: [size, size],
      iconAnchor: [size / 2, size * 1.207],
      tooltipAnchor: [0, -size * 1.2],
    });
    const tooltip = tooltipOf(group);
    const marker = L.marker(placesOf(group.pins)[0], { icon, alt: tooltip.textContent, keyboard: true });
    marker.bindTooltip(tooltip, { direction: 'top' }).addTo(layer);
    // pressing a merged pin zooms in to split it
    marker.on('click', () => {
      if (group.pins.length === 1) marker.openTooltip();
      else map.flyToBounds(L.latLngBounds(placesOf(group.pins)), { padding: [70, 70], maxZoom });
    });
  }

  function start() {
    const { L } = window;
    box.style.display = 'block';
    box.textContent = '';
    // one finger scrolls the page on a phone, and the mouse wheel scrolls it until someone clicks into the map, so the
    // map can't trap anyone on the way past. the buttons and pinching always zoom
    const map = L.map(box, { scrollWheelZoom: false, dragging: !L.Browser.mobile, minZoom: 2, maxZoom }).setView(home.at, home.zoom);
    box.addEventListener('click', () => map.scrollWheelZoom.enable());
    box.addEventListener('mouseleave', () => map.scrollWheelZoom.disable());
    map.attributionControl.setPrefix(false);
    // openstreetmap wants a referrer, and needs no key. player-map.css calms it down and flips it for dark mode
    L.tileLayer(outside.tiles, {
      maxZoom,
      referrerPolicy: 'strict-origin-when-cross-origin',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);
    const draw = () => {
      layer.clearLayers();
      for (const group of groupPins(map)) addMarker(L, map, layer, group);
    };
    map.on('zoomend', draw);
    draw();
    card.querySelector('[data-zoom="home"]').addEventListener('click', () => map.flyTo(home.at, home.zoom));
    card.querySelector('[data-zoom="all"]').addEventListener('click', () => {
      map.flyToBounds(L.latLngBounds(placesOf(pins)), { padding: [30, 30], maxZoom });
    });
  }

  function load() {
    // a page opened by double-click (file:) sends no Referer, and OpenStreetMap blocks its tiles without one; the live
    // site and a local http server send one
    if (window.location.protocol === 'file:') {
      box.textContent = 'This page was opened as a local file, so the map tiles cannot load. Every place is in the list below.';
      return;
    }
    const css = document.createElement('link');
    Object.assign(css, { rel: 'stylesheet', href: outside.css, integrity: outside.cssHash, crossOrigin: '' });
    const js = document.createElement('script');
    const onerror = () => {
      box.textContent = 'The map could not load. Every place is in the list below.';
    };
    Object.assign(js, { src: outside.js, integrity: outside.jsHash, crossOrigin: '', onload: start, onerror });
    document.head.append(css, js);
  }

  if (!('IntersectionObserver' in window)) return load();
  const watcher = new window.IntersectionObserver(
    (seen) => {
      if (!seen.some((entry) => entry.isIntersecting)) return;
      watcher.disconnect();
      load();
    },
    { rootMargin: '400px' },
  );
  watcher.observe(box);
}
