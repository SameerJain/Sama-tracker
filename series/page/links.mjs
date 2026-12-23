// the links inside popups, as { n: name html, d: date html, u: address }
import { ordinal } from '../../src/format.js';
import { runColor } from './history.mjs';
import { dateHtml, esc } from './page.mjs';
import { dstr } from '../stats/dates.mjs';

const link = (name, startAt, slug) => ({ n: esc(name), d: dateHtml(startAt), u: `https://www.start.gg/${slug}` });
export const nightLink = (t) => link(t.name, t.startAt, t.slug);
// puts a link under a header in its popup
export const underHeader = (header, color = '#4c78a8') => (each) => ({ ...each, g: esc(header), c: color });

// an event is a date, so two tournaments on one date share a row and neither loses its link
export const eventLinks = (tournaments) => [...Map.groupBy(tournaments, (t) => dstr(t.startAt)).values()].map(([first, ...others]) => ({
  ...nightLink(first), ...(others.length && { also: others.map(nightLink).map(({ n, u }) => ({ n, u })) }),
}));

export function linksFor({ tournaments, counted, mainNights, standings, runs, view }) {
  const nights = new Map([...counted.tournaments, ...tournaments].map((t) => [t.id, t]));
  const nightOf = (row) => nights.get(row.tournamentId);
  // off-week tournaments keep no events list, so theirs come from the standings
  const eventSlugs = new Map([
    ...mainNights.flatMap((t) => (t.events ?? []).map((event) => [event.id, event.slug])),
    ...standings.map((row) => [row.eventId, row.eventSlug]),
  ].filter(([, slug]) => slug));
  // one run has no blocks to tell apart
  const headerOf = new Map(view?.totals ? [] : runs.flatMap((run, i) => run.nights
    .map((night) => [night.id, underHeader(run.name, runColor(i, run.name))])));
  return {
    nightOf,
    // a long list of nights reads as blocks, each under its numbered series in that series' color. a night outside every
    // run lands under no header
    runLink: (t) => (headerOf.get(t.id) ?? ((plain) => plain))(nightLink(t)),
    // a bracket, and the place someone got in it
    resultLink(row, placement) {
      const night = row.tournamentName ?? nightOf(row)?.name ?? row.eventName;
      const slug = row.eventSlug ?? row.slug ?? eventSlugs.get(row.eventId) ?? nightOf(row)?.slug;
      return link([night, row.eventName, placement && ordinal(placement)].filter(Boolean).join(' · '), row.startAt, slug);
    },
    eventSlug: (eventId) => eventSlugs.get(eventId),
    // a set's page only opens under its event's path. start.gg sends a bare /set/id to a 404
    setUrl: (eventId, setId) => (eventSlugs.has(eventId) ? `https://www.start.gg/${eventSlugs.get(eventId)}/set/${setId}` : null),
  };
}
