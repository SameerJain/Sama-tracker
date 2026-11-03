// the bundle math with no dom, for app.js and the tests
import { topOf } from './lib/format.js';

// tournament ids both entered, newest first (tmap gives each id its date)
export function sharedEvents(a, b, tmap) {
  const inB = new Set(b.map(String));
  return [...new Map(a.filter((t) => inB.has(String(t))).map((t) => [String(t), t])).values()]
    .sort((x, y) => String(tmap[y]?.d ?? '').localeCompare(String(tmap[x]?.d ?? '')));
}

// ultimate finals where the two met. event rows are { t, w, r } (ids, null
// when unreported), bundled oldest first
export function finalsBetween(aId, bId, events) {
  return events.filter((e) => (e.w === aId && e.r === bId) || (e.w === bId && e.r === aId));
}

// latest tournament wins for one player, newest first, capped
export function recentWins(id, events, n = 5) {
  return events.filter((e) => e.w === id).slice(-n).reverse();
}

// everyone tied for the most wins, none when nobody has won
export const mostWins = (players) => topOf(players.filter((p) => p.totalWins > 0), (p) => p.totalWins);

// the tournaments behind a largest attendance, on any date level with it. rows are each series' largest and the dates
// it happened on
export function largestDates(series) {
  const sizeOf = (s) => s.largest?.numAttendees ?? s.largest?.attendees ?? 0;
  const best = Math.max(0, ...series.map(sizeOf));
  return { best, dates: new Set(series.filter((s) => best > 0 && sizeOf(s) === best).flatMap((s) => s.largestDates ?? [])) };
}

// tag search over unified players, exact then starts-with then contains
export function searchPlayers(players, q, limit = 8) {
  const needle = String(q ?? '').trim().toLowerCase();
  if (!needle) return [];
  const starts = [], contains = [];
  for (const p of players) {
    const tag = p.tag.toLowerCase();
    if (tag === needle) return [p];
    if (tag.startsWith(needle)) starts.push(p);
    else if (tag.includes(needle)) contains.push(p);
  }
  return [...starts, ...contains].slice(0, limit);
}

// every ultimate singles set the two played, from a's side. the bundle keys each pair by both ids, lower
// first, and games only come from sets with a score. null when they never played
export function setRecord(aId, bId, h2h) {
  const flip = String(bId) < String(aId);
  const row = h2h?.[flip ? `${bId}|${aId}` : `${aId}|${bId}`];
  if (!row) return null;
  const [loSets, hiSets, loGames, hiGames, scored, last] = row;
  return flip
    ? { sets: loSets + hiSets, aSets: hiSets, bSets: loSets, aGames: hiGames, bGames: loGames, scored, last }
    : { sets: loSets + hiSets, aSets: loSets, bSets: hiSets, aGames: loGames, bGames: hiGames, scored, last };
}
