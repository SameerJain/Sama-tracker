// the long view of a series: each year's events, home and character shares, and each numbered run of nights
import { dstr } from './compute.mjs';

// a year's character shares only mean something with enough games reported. two picks a game
const MIN_YEAR_PICKS = 100;

// who ran these nights on start.gg, most events first. an owner is whoever made the tournament there, so a co-TO
// without one doesn't show up
export function tosSentence(nightIds, organizers, nameOf = (tag) => tag) {
  const events = {};
  for (const id of new Set(nightIds.map(String))) if (organizers[id]) events[organizers[id]] = (events[organizers[id]] ?? 0) + 1;
  const names = Object.keys(events).sort((a, b) => events[b] - events[a] || a.localeCompare(b)).map(nameOf);
  if (!names.length) return null;
  if (names.length === 1) return `The TO who ran these events on start.gg is ${names[0]}.`;
  return `The TOs who ran these events on start.gg are ${names.slice(0, -1).join(', ')} and ${names.at(-1)}.`;
}

const common = (list) => {
  const seen = {};
  for (const each of list) seen[each] = (seen[each] ?? 0) + 1;
  return Object.entries(seen).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

// each year's events, average attendance and usual home for the venue card, and the character shares of each year
// with enough games reported for the characters over time card. charRows are the character games
export function overTime({ tournaments, charRows = [], periodOf, homeNames = {} }) {
  const periods = new Map();
  const at = (k) => {
    if (!periods.has(k)) periods.set(k, { nights: 0, attendees: 0, homes: [], chars: {}, picks: 0 });
    return periods.get(k);
  };
  for (const t of tournaments) {
    const p = at(periodOf(t.startAt));
    p.nights++;
    p.attendees += t.numAttendees ?? 0;
    const place = (t.venueAddress ?? '').split(',')[0].trim() || t.venueName || 'Unknown';
    p.homes.push(t.isOnline ? 'Online' : homeNames[place] ?? place);
  }

  const allChars = {};
  for (const r of charRows) {
    const p = at(periodOf(r.startAt));
    for (const g of r.games ?? []) for (const name of [g.wChar, g.lChar]) {
      p.chars[name] = (p.chars[name] ?? 0) + 1;
      p.picks++;
      allChars[name] = (allChars[name] ?? 0) + 1;
    }
  }

  const years = [...periods.keys()].sort((a, b) => a - b).map((k) => {
    const p = periods.get(k);
    return { period: k, nights: p.nights, avgAttendance: p.nights ? p.attendees / p.nights : 0, home: common(p.homes), picks: p.picks, chars: p.chars };
  });

  const counted = years.filter((y) => y.picks >= MIN_YEAR_PICKS);
  const share = (y, name) => (y.chars[name] ?? 0) / y.picks;
  const characters = Object.entries(allChars).sort((a, b) => b[1] - a[1]).map(([name, picks]) => ({
    name, picks, shares: Object.fromEntries(counted.map((y) => [y.period, share(y, name)])),
  }));
  return { years, counted: counted.map((y) => y.period), characters };
}

// the interesting shapes in year-by-year character shares, for a small chart instead of the whole table:
// up then down (a peak strictly in the middle) and steady (flat the whole way). counted years only, most
// played first. needs at least 3 years, since 2 can't peak in the middle
export function movers(characters, counted, { upDown = 3, steady = 3 } = {}) {
  if (counted.length < 3) return { upDown: [], steady: [] };
  const rows = characters.filter((c) => c.name !== 'Random Character' && counted.every((k) => (c.shares[k] ?? 0) > 0));
  const sharesOf = (c) => counted.map((k) => c.shares[k]);
  const peaked = rows.map((c) => {
    const s = sharesOf(c);
    const peak = Math.max(...s.slice(1, -1));
    return { c, s, score: peak - (s[0] + s.at(-1)) / 2 };
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, upDown);
  const picked = new Set(peaked.map((r) => r.c.name));
  const flat = rows.filter((c) => !picked.has(c.name)).map((c) => {
    const s = sharesOf(c);
    return { c, s, range: Math.max(...s) - Math.min(...s), avg: s.reduce((a, b) => a + b, 0) / s.length };
  }).filter((r) => r.avg >= 0.01).sort((a, b) => a.range - b.range || b.avg - a.avg).slice(0, steady);
  return { upDown: peaked.map((r) => r.c), steady: flat.map((r) => r.c) };
}

// each numbered series the club has run, from defs of { name, season, re, from, to } in order, first match taking a
// night. a night with no number of its own, like a finale, is one past the night before. the numbers are what TOs
// typed, so a repeated #3 stays a repeated #3. a new series nobody has a def for shows up on its own once two nights
// share a name but for the number
export function numberedRuns(tournaments, defs) {
  const day = (t) => dstr(t.startAt);
  const runs = defs.map((def) => ({ ...def, nights: [] }));
  const unclaimed = new Map();
  for (const t of [...tournaments].sort((a, b) => a.startAt - b.startAt)) {
    const run = runs.find((each) => each.re.test(t.name) && (!each.from || day(t) >= each.from) && (!each.to || day(t) < each.to));
    if (run) run.nights.push(t);
    else if (/#\s*\d+/.test(t.name)) {
      const name = t.name.replace(/\s*#\s*\d+/, '').replace(/\s+-\s*$/, '').trim();
      if (!unclaimed.has(name)) unclaimed.set(name, []);
      unclaimed.get(name).push(t);
    }
  }
  for (const [name, nights] of unclaimed) {
    if (nights.length < 2) continue;
    const years = [...new Set(nights.map((t) => day(t).slice(0, 4)))];
    runs.push({ name, season: years.length > 1 ? `${years[0]} to ${years.at(-1)}` : years[0], nights });
  }
  return runs.filter((run) => run.nights.length).map((run) => {
    let last = 0;
    const nights = run.nights.map((t) => {
      const found = (run.numberRe && t.name.match(run.numberRe)) ?? t.name.match(/#\s*(\d+)/) ?? t.name.match(/\bweek (\d+)/i);
      const number = found ? Number(found[1]) : last + 1;
      last = number;
      return { id: t.id, name: t.name, slug: t.slug, startAt: t.startAt, attendees: t.numAttendees ?? 0, number };
    });
    const total = nights.reduce((sum, night) => sum + night.attendees, 0);
    return {
      name: run.name, season: run.season, nights, count: nights.length,
      lowest: Math.min(...nights.map((night) => night.number)), highest: Math.max(...nights.map((night) => night.number)),
      from: nights[0].startAt, to: nights.at(-1).startAt, avgAttendance: total / nights.length, peak: Math.max(...nights.map((night) => night.attendees)),
    };
  }).sort((a, b) => a.from - b.from);
}

const RUN_COLORS = ['#2563eb', '#0284c7', '#1d4ed8', '#0891b2', '#3b82f6', '#0e7490', '#1e40af', '#0369a1', '#60a5fa', '#155e75'];
const MELEE_COLORS = ['#9333ea', '#a855f7', '#7c3aed', '#c084fc'];
const SMASHBALL_COLORS = ['#15803d'];
export const runColor = (i, name = '') => {
  const pool = /melee/i.test(name) ? MELEE_COLORS : /smashball/i.test(name) ? SMASHBALL_COLORS : RUN_COLORS;
  return pool[i % pool.length];
};

// every numbered night by date and the number on it, so each series climbs and the next one drops back down. every
// mark carries its place in date order, which the play button goes by
export function numberChart(runs, { width = 900, height = 320, dot = 3.5 } = {}) {
  const nights = runs.flatMap((run, s) => run.nights.map((night) => ({ ...night, s, series: run.name }))).sort((a, b) => a.startAt - b.startAt);
  if (!nights.length) return { svg: '', nights };
  nights.forEach((night, i) => { night.i = i; });
  const m = { l: 40, r: 14, t: 14, b: 28 };
  const minX = nights[0].startAt, maxX = nights.at(-1).startAt;
  const maxY = Math.max(...nights.map((night) => night.number));
  const x = (at) => m.l + ((at - minX) / (maxX - minX || 1)) * (width - m.l - m.r);
  const y = (number) => height - m.b - (number / (maxY || 1)) * (height - m.t - m.b);
  let marks = `<rect width="${width}" height="${height}" fill="var(--card,#fff)"/>`;
  const step = maxY > 30 ? 10 : maxY > 12 ? 5 : 2;
  for (let n = 0; n <= maxY; n += step) {
    marks += `<line x1="${m.l}" x2="${width - m.r}" y1="${y(n)}" y2="${y(n)}" stroke="#e6e6e6"/><text x="${m.l - 6}" y="${y(n) + 4}" font-size="11" text-anchor="end" fill="#666">${n || ''}</text>`;
  }
  for (let year = new Date(minX * 1000).getUTCFullYear(); year <= new Date(maxX * 1000).getUTCFullYear(); year++) {
    const at = Date.UTC(year, 0, 1) / 1000;
    if (at < minX) continue;
    marks += `<line x1="${x(at)}" x2="${x(at)}" y1="${m.t}" y2="${height - m.b}" stroke="#eee"/><text x="${x(at)}" y="${height - 10}" font-size="11" text-anchor="middle" fill="#666">${year}</text>`;
  }
  // the climb of each series, one segment a night so it can draw in as the play button goes
  const before = new Map();
  for (const night of nights) {
    const prior = before.get(night.s);
    if (prior) marks += `<line class="nline" data-i="${night.i}" x1="${x(prior.startAt).toFixed(1)}" y1="${y(prior.number).toFixed(1)}" x2="${x(night.startAt).toFixed(1)}" y2="${y(night.number).toFixed(1)}" stroke="${runColor(night.s, night.series)}" stroke-width="2"/>`;
    before.set(night.s, night);
  }
  for (const night of nights) {
    const date = dstr(night.startAt);
    const position = /melee/i.test(night.series)
      ? `rect x="${(x(night.startAt) - dot).toFixed(1)}" y="${(y(night.number) - dot).toFixed(1)}" width="${dot * 2}" height="${dot * 2}"`
      : `circle cx="${x(night.startAt).toFixed(1)}" cy="${y(night.number).toFixed(1)}" r="${dot}"`;
    marks += `<${position} class="dot nmark" data-i="${night.i}" data-k="n:${night.id}" data-x="${date}" data-y="#${night.number}" fill="${runColor(night.s, night.series)}"/>`;
  }
  return { svg: `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="The number on each event by date, dropping back down with each new series">${marks}</svg>`, nights };
}
