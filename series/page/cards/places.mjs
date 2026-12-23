// where the club played, and where its players are from
import { count } from '../../../src/format.js';
import { seriesPlaces } from '../../stats/locations.mjs';
import { homeOf } from '../history.mjs';
import { nightLink } from '../links.mjs';
import { card, scrollTable } from '../page.mjs';
import { playerMap } from '../player-map.mjs';

// every venue opens the tournaments played there, and a year's usual home opens that year's there
export function venuesCard({ cfg, crowds, over, period, yearWord, opens, opensNew, addPopup }) {
  const byVenue = Map.groupBy(crowds, (t) => homeOf(t, cfg.homeNames));
  const venues = [...byVenue].sort(([, a], [, b]) => b.length - a.length).map(([venue, nights]) => {
    addPopup(`v:${venue}`, { title: `${venue} · ${count(nights.length, 'event')}`, links: nights.map(nightLink) });
    return `<tr><td>${opens(`v:${venue}`, venue)}</td><td>${opens(`v:${venue}`, nights.length)}</td></tr>`;
  });
  const now = period.of(Date.now() / 1000);
  const years = over.years.map(({ period: year, home, nights, avgAttendance }) => {
    const there = byVenue.get(home).filter((t) => period.of(t.startAt) === year);
    const title = `${home} · ${period.label(year)} · ${count(there.length, 'event')}`;
    return `<tr><td>${period.label(year)}${year === now ? ' <small>so far</small>' : ''}</td>`
      + `<td>${opens(`${cfg.academic ? 'ya' : 'y'}:${year}`, nights)}</td>`
      + `<td>${opensNew(`vy:${year}:${home}`, home, { title, links: there.map(nightLink) })}</td>`
      + `<td>${Math.round(avgAttendance)}</td></tr>`;
  });
  // one home every year makes a year-by-year table one repeated row, so it stays off and the venue list speaks
  const moved = new Set(over.years.map((year) => year.home)).size > 1;
  const homes = `<h3>Usual home by ${yearWord}</h3>`
    + scrollTable('<th>Year</th><th class="lo">Events</th><th class="tx">Usual home</th><th>Avg att.</th>', years.join('\n'));
  return {
    id: 'location', label: 'Venues',
    html: card('location', '',
      `${moved ? homes : ''}<h3>Events per venue</h3>`
      + '<p><small>Two tournaments on one date count as one event here. Online events are grouped together.</small></p>'
      + scrollTable('<th class="tx">Venue</th><th>Events</th>', venues.join('\n')), '#72b7b2'),
  };
}

// the people a page's options count, each view its own. the map's minimum holds on every one of them
export function mapCard({ dir, root, people, nasb, everyone, addPopup }) {
  const places = seriesPlaces(dir, { root, people, only: (nasb?.board ?? everyone).map(({ id }) => id) });
  if (!places) return null;
  const { html, info } = playerMap(places);
  for (const [key, popup] of Object.entries(info)) addPopup(key, popup);
  return { id: 'map', label: 'Player map', html: card('map', 'Where players are from', html) };
}
