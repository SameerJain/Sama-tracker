// the long view of a series: what each year looked like, what changed and what held, and each numbered run of nights
import { entrantIds, standingId, standingTag } from './compute.mjs';

// a year's character shares only mean something with enough games reported. two picks a game
const MIN_YEAR_PICKS = 100;

const common = (list) => {
  const seen = {};
  for (const each of list) seen[each] = (seen[each] ?? 0) + 1;
  return Object.entries(seen).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

// rows are the nights attended lists, standings the main brackets and charRows the character games
export function overTime({ tournaments, rows, standings = [], charRows = [], periodOf, startAtOf, homeNames = {}, nowPeriod = null }) {
  const periods = new Map();
  const at = (k) => {
    if (!periods.has(k)) periods.set(k, { nights: 0, attendees: 0, peak: 0, online: 0, days: [], homes: [], months: {}, players: new Set(), champs: {}, chars: {}, picks: 0 });
    return periods.get(k);
  };
  for (const t of tournaments) {
    const p = at(periodOf(t.startAt));
    const attendees = t.numAttendees ?? 0;
    p.nights++;
    p.attendees += attendees;
    p.peak = Math.max(p.peak, attendees);
    const when = new Date(t.startAt * 1000);
    p.days.push(when.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long' }));
    const online = t.isOnline && !/offline/i.test(t.name);
    if (online) p.online++;
    const place = (t.venueAddress ?? '').split(',')[0].trim() || t.venueName || 'Unknown';
    p.homes.push(online ? 'Online' : homeNames[place] ?? place);
    (p.months[when.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long' })] ??= []).push(attendees);
  }

  const careers = new Map();
  for (const r of rows) {
    const startAt = startAtOf(r);
    const p = at(periodOf(startAt));
    for (const [pid, tag] of entrantIds(r)) {
      p.players.add(pid);
      const career = careers.get(pid) ?? { id: pid, tag, first: startAt, last: startAt, nights: 0, periods: new Set() };
      if (tag && tag.length > (career.tag ?? '').length) career.tag = tag;
      career.first = Math.min(career.first, startAt);
      career.last = Math.max(career.last, startAt);
      career.nights++;
      career.periods.add(periodOf(startAt));
      careers.set(pid, career);
    }
  }

  for (const s of standings) {
    const w = s.standings.find((x) => x.placement === 1);
    if (!w) continue;
    const { champs } = at(periodOf(s.startAt));
    const id = standingId(w);
    champs[id] = { tag: standingTag(w), wins: (champs[id]?.wins ?? 0) + 1 };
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

  const ever = new Set();
  const years = [...periods.keys()].sort((a, b) => a - b).map((k) => {
    const p = periods.get(k);
    const fresh = [...p.players].filter((pid) => !ever.has(pid)).length;
    for (const pid of p.players) ever.add(pid);
    const champs = Object.values(p.champs).sort((a, b) => b.wins - a.wins);
    const chars = Object.entries(p.chars).sort((a, b) => b[1] - a[1]);
    const months = Object.entries(p.months).map(([month, list]) => [month, list.reduce((sum, n) => sum + n, 0) / list.length]).sort((a, b) => b[1] - a[1]);
    return {
      period: k, nights: p.nights, avgAttendance: p.nights ? p.attendees / p.nights : 0, peak: p.peak, online: p.online,
      players: p.players.size, newPlayers: fresh, champions: champs.length, topChamp: champs[0] ?? null,
      topChar: chars[0]?.[0] ?? null, picks: p.picks, chars: p.chars, topTen: chars.slice(0, 10).map(([name]) => name),
      day: common(p.days), home: common(p.homes), bestMonth: months[0]?.[0] ?? null,
    };
  });

  const counted = years.filter((y) => y.picks >= MIN_YEAR_PICKS);
  const share = (y, name) => (y.chars[name] ?? 0) / y.picks;
  const characters = Object.entries(allChars).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, picks]) => ({
    name, picks, shares: Object.fromEntries(counted.map((y) => [y.period, share(y, name)])),
  }));
  const half = Math.floor(counted.length / 2);
  const average = (list, name) => list.reduce((sum, y) => sum + share(y, name), 0) / (list.length || 1);
  const moves = half ? Object.entries(allChars).filter(([, picks]) => picks >= 30).map(([name]) => {
    const from = average(counted.slice(0, half), name), to = average(counted.slice(-half), name);
    return { name, from, to, change: to - from };
  }) : [];
  const risers = moves.filter((m) => m.change > 0).sort((a, b) => b.change - a.change).slice(0, 3);
  const fallers = moves.filter((m) => m.change < 0).sort((a, b) => a.change - b.change).slice(0, 3);
  const alwaysTop = counted.length >= 2 ? counted[0].topTen.filter((name) => counted.every((y) => y.topTen.includes(name))) : [];

  const longest = [...careers.values()].map(({ periods: played, ...career }) => ({ ...career, years: played.size }))
    .sort((a, b) => (b.last - b.first) - (a.last - a.first) || b.nights - a.nights).slice(0, 15);
  // a year with a couple of nights in it says little, and one still running would read as a collapse next to a whole
  // one, so the comparison goes by the first and last full ones
  const real = years.filter((y) => y.nights >= 3 && y.period !== nowPeriod);
  const first = real[0] ?? null, last = real.at(-1) ?? null;
  const stillHere = first && last && first !== last
    ? [...careers.values()].filter((c) => c.periods.has(first.period) && c.periods.has(last.period)).sort((a, b) => b.nights - a.nights) : [];
  return { years, real, counted: counted.map((y) => y.period), characters, risers, fallers, alwaysTop, longest, stillHere, first, last };
}

// the card's plain sentences, the first real year against the newest. stayed is what held across all of them
export function changedAndStayed(over, labelOf) {
  const { real, first: a, last: b, risers, fallers, alwaysTop, stillHere } = over;
  const changed = [], stayed = [];
  if (!a || !b || a === b) return { changed, stayed };
  const A = labelOf(a.period), B = labelOf(b.period);
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  changed.push(`Average attendance went from ${a.avgAttendance.toFixed(1)} in ${A} to ${b.avgAttendance.toFixed(1)} in ${B}.`);
  changed.push(`${a.players} different players came in ${A}, and ${b.players} in ${B}.`);
  changed.push(`${A} ran ${a.nights} nights, and ${B} ran ${b.nights}.`);
  if (a.day !== b.day) changed.push(`The usual night moved from ${a.day} to ${b.day}.`);
  else stayed.push(`${a.day} is still the usual night.`);
  if (a.home !== b.home) changed.push(`The usual home moved from ${a.home} to ${b.home}.`);
  else stayed.push(`${a.home} is still the usual home.`);
  if (a.topChar !== b.topChar && a.picks >= MIN_YEAR_PICKS && b.picks >= MIN_YEAR_PICKS) changed.push(`The most played character went from ${a.topChar} to ${b.topChar}.`);
  if (risers.length) changed.push(`Played more now: ${risers.map((m) => `${m.name} (${pct(m.from)} to ${pct(m.to)})`).join(', ')}.`);
  if (fallers.length) changed.push(`Played less now: ${fallers.map((m) => `${m.name} (${pct(m.from)} to ${pct(m.to)})`).join(', ')}.`);

  if (alwaysTop.length) stayed.push(`${alwaysTop.slice(0, 5).join(', ')} stayed in the top 10 characters every year with enough games reported.`);
  const mostOften = (values) => Object.entries(Object.groupBy(values.filter(Boolean), (each) => each)).sort((x, y) => y[1].length - x[1].length)[0];
  const month = mostOften(real.map((y) => y.bestMonth));
  if (month?.[1].length >= 2) stayed.push(`${month[0]} was the best attended month in ${month[1].length} of ${real.length} years.`);
  const champ = mostOften(real.map((y) => y.topChamp?.tag));
  if (champ?.[1].length >= 2) stayed.push(`${champ[0]} won the most titles in ${champ[1].length} of ${real.length} years.`);
  const newShares = real.filter((y) => y.players).slice(1).map((y) => y.newPlayers / y.players);
  if (newShares.length >= 2) stayed.push(`After the first year, new players made up ${pct(Math.min(...newShares))} to ${pct(Math.max(...newShares))} of each year's players.`);
  if (stillHere.length) stayed.push(`${stillHere.length} ${stillHere.length === 1 ? 'player' : 'players'} from ${A} still played in ${B}, including ${stillHere.slice(0, 5).map((c) => c.tag).join(', ')}.`);
  return { changed, stayed };
}

// each numbered series the club has run, from defs of { name, season, re, from, to } in order, first match taking a
// night. a night with no number of its own, like a finale, is one past the night before. the numbers are what TOs
// typed, so a repeated #3 stays a repeated #3. a new series nobody has a def for shows up on its own once two nights
// share a name but for the number
export function numberedRuns(tournaments, defs) {
  const day = (t) => new Date(t.startAt * 1000).toISOString().slice(0, 10);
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
      const found = t.name.match(/#\s*(\d+)/) ?? t.name.match(/\bweek (\d+)/i);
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

const RUN_COLORS = ['#4c78a8', '#f58518', '#54a24b', '#e45756', '#72b7b2', '#b6992d', '#b279a2', '#ff9da6', '#9d755d', '#8c8c8c', '#2ca02a', '#9467bd'];
export const runColor = (i) => RUN_COLORS[i % RUN_COLORS.length];

// every numbered night by date and the number on it, so each series climbs and the next one drops back down. every
// mark carries its place in date order, which the play button goes by
export function numberChart(runs, { width = 900, height = 320 } = {}) {
  const nights = runs.flatMap((run, s) => run.nights.map((night) => ({ ...night, s, series: run.name }))).sort((a, b) => a.startAt - b.startAt);
  if (!nights.length) return { svg: '', nights };
  nights.forEach((night, i) => { night.i = i; });
  const m = { l: 40, r: 14, t: 14, b: 28 };
  const minX = nights[0].startAt, maxX = nights.at(-1).startAt;
  const maxY = Math.max(...nights.map((night) => night.number));
  const x = (at) => m.l + ((at - minX) / (maxX - minX || 1)) * (width - m.l - m.r);
  const y = (number) => height - m.b - (number / (maxY || 1)) * (height - m.t - m.b);
  let marks = `<rect width="${width}" height="${height}" fill="#fff"/>`;
  const step = maxY > 30 ? 10 : maxY > 12 ? 5 : 2;
  for (let n = 0; n <= maxY; n += step) {
    marks += `<line x1="${m.l}" x2="${width - m.r}" y1="${y(n)}" y2="${y(n)}" stroke="#e6e6e6"/><text x="${m.l - 6}" y="${y(n) + 4}" font-size="11" text-anchor="end" fill="#666">${n ? `#${n}` : ''}</text>`;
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
    if (prior) marks += `<line class="nline" data-i="${night.i}" x1="${x(prior.startAt).toFixed(1)}" y1="${y(prior.number).toFixed(1)}" x2="${x(night.startAt).toFixed(1)}" y2="${y(night.number).toFixed(1)}" stroke="${runColor(night.s)}" stroke-width="2"/>`;
    before.set(night.s, night);
  }
  for (const night of nights) {
    const date = new Date(night.startAt * 1000).toISOString().slice(0, 10);
    marks += `<circle class="dot nmark" data-i="${night.i}" data-k="n:${night.id}" data-x="${date}" data-y="#${night.number}" cx="${x(night.startAt).toFixed(1)}" cy="${y(night.number).toFixed(1)}" r="3.5" fill="${runColor(night.s)}"/>`;
  }
  return { svg: `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="The number on each night by date, dropping back down with each new series">${marks}</svg>`, nights };
}
