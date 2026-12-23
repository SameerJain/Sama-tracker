// the series' next event: its name, when and where, and a way to sign up
import { esc } from './page.mjs';

function placeOf({ isOnline, venueName, venueAddress, city, addrState }, homeNames) {
  if (isOnline) return 'Online';
  const address = venueAddress?.trim() || [city, addrState].filter(Boolean).join(', ');
  const known = homeNames[address.split(',')[0].trim()];
  const venue = venueName?.trim() || (known === 'N/A' ? '' : known);
  const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  return [venue && `<b>${esc(venue)}</b>`, address && `<a href="${esc(map)}">${esc(address)}</a>`].filter(Boolean).join('<br>');
}

// no link means no card, and one that's started comes off when the page opens, since a page can sit for two days between
// builds
export function nextEventCard(next, { now = Date.now() / 1000, tz = 'America/New_York', homeNames = {} } = {}) {
  if (!next?.slug || !(next.startAt > now)) return '';
  const inWords = (options) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...options }).format(next.startAt * 1000);
  const facts = {
    Date: inWords({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
    Time: inWords({ hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }),
    Location: placeOf(next, homeNames),
  };
  const rows = Object.entries(facts).filter(([, value]) => value).map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`);
  return `<div class="card nextevent" data-until="${Number(next.startAt)}"><h2>Next event</h2>`
    + `<p class="nextevent-name">${esc(next.name)}</p>`
    + `<dl class="nextevent-facts">${rows.join('')}</dl>`
    + `<a class="nextevent-go" href="https://www.start.gg/${esc(next.slug)}">Register on start.gg</a></div>`;
}
