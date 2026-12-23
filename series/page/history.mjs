// the long view of a series: each year's events, home and character shares, and each numbered run of nights
import { byPeriod, byStart, dstr } from '../stats/dates.mjs';
import { newYears, px } from './svg.mjs';

// a year's character shares only mean something with enough games reported. two picks a game
const MIN_YEAR_PICKS = 100;

const tally = (names) => {
  const counts = {};
  for (const name of names) counts[name] = (counts[name] ?? 0) + 1;
  return counts;
};
const mostFirst = (counts) => Object.entries(counts).sort((a, b) => b[1] - a[1]);

const picksIn = (rows) => rows.flatMap((row) => row.games.flatMap((game) => [game.wChar, game.lChar]));

// where a night was, by the street its address starts with or the name someone gave that place
export function homeOf(night, homeNames = {}) {
  if (night.isOnline) return 'Online';
  const place = night.venueAddress?.split(',')[0].trim() || night.venueName || 'Unknown';
  return homeNames[place] ?? place;
}

// each year's events, average attendance and usual home for the venue card, and the character shares of each year with
// enough games reported for the characters over time card. charRows are the character games
export function overTime({ tournaments, charRows = [], periodOf, homeNames }) {
  const nightsBy = new Map(byPeriod(tournaments, (night) => periodOf(night.startAt)));
  const rowsBy = new Map(byPeriod(charRows, (row) => periodOf(row.startAt)));
  const years = [...new Set([...nightsBy.keys(), ...rowsBy.keys()])].sort((a, b) => a - b).map((period) => {
    const nights = nightsBy.get(period) ?? [];
    const picks = picksIn(rowsBy.get(period) ?? []);
    const attendees = nights.reduce((sum, night) => sum + (night.numAttendees ?? 0), 0);
    const [home = null] = mostFirst(tally(nights.map((night) => homeOf(night, homeNames))))[0] ?? [];
    return {
      period, home, nights: nights.length, avgAttendance: attendees / (nights.length || 1), picks: picks.length, chars: tally(picks),
    };
  });
  const counted = years.filter((year) => year.picks >= MIN_YEAR_PICKS);
  const characters = mostFirst(tally(picksIn(charRows))).map(([name, picks]) => ({
    name, picks, shares: Object.fromEntries(counted.map((year) => [year.period, (year.chars[name] ?? 0) / year.picks])),
  }));
  return { years, counted: counted.map((year) => year.period), characters };
}

// the characters to start the shares chart on: 3 that rose and then fell, with a peak strictly in the middle, and 3 that
// held steady the whole way. needs at least 3 years, since 2 can't peak in the middle
export function movers(characters, years) {
  if (years.length < 3) return [];
  const rows = characters.map((character) => ({ name: character.name, shares: years.map((year) => character.shares[year]) }))
    .filter(({ name, shares }) => name !== 'Random Character' && shares.every((share) => share > 0));
  const average = (shares) => shares.reduce((sum, share) => sum + share, 0) / shares.length;
  const climb = ({ shares }) => Math.max(...shares.slice(1, -1)) - (shares[0] + shares.at(-1)) / 2;
  const range = ({ shares }) => Math.max(...shares) - Math.min(...shares);

  const upThenDown = rows.filter((row) => climb(row) > 0).sort((a, b) => climb(b) - climb(a)).slice(0, 3);
  const steady = rows.filter((row) => !upThenDown.includes(row) && average(row.shares) >= 0.01)
    .sort((a, b) => range(a) - range(b) || average(b.shares) - average(a.shares))
    .slice(0, 3);
  return [...upThenDown, ...steady].map((row) => row.name);
}

// the numbers are what TOs typed, so a repeated #3 stays a repeated #3. a night with no number of its own, like a finale,
// is one past the night before
function numbered(nights, numberRe) {
  let last = 0;
  return nights.map(({ id, name, slug, startAt, numAttendees }) => {
    const found = (numberRe && name.match(numberRe)) ?? name.match(/#\s*(\d+)/) ?? name.match(/\bweek (\d+)/i);
    last = found ? Number(found[1]) : last + 1;
    return { id, name, slug, startAt, attendees: numAttendees ?? 0, number: last };
  });
}

// each numbered series the club has run, from defs of { name, season, re, from, to } in order, first match taking a
// night. a new series nobody has a def for shows up on its own once two nights share a name but for the number
export function numberedRuns(tournaments, defs) {
  const day = (night) => dstr(night.startAt);
  const claims = (def, night) => def.re.test(night.name)
    && (!def.from || day(night) >= def.from) && (!def.to || day(night) < def.to);
  const runs = defs.map((def) => ({ ...def, nights: [] }));
  const unclaimed = [];
  for (const night of [...tournaments].sort(byStart)) {
    const run = runs.find((each) => claims(each, night));
    if (run) run.nights.push(night);
    else if (/#\s*\d+/.test(night.name)) unclaimed.push(night);
  }
  const nameOf = (night) => night.name.replace(/\s*#\s*\d+/, '').replace(/\s+-\s*$/, '').trim();
  for (const [name, nights] of Map.groupBy(unclaimed, nameOf)) {
    const [first, last] = [nights[0], nights.at(-1)].map((night) => day(night).slice(0, 4));
    if (nights.length > 1) runs.push({ name, season: first === last ? first : `${first} to ${last}`, nights });
  }
  return runs.filter((run) => run.nights.length).map(({ name, season, numberRe, nights: found }) => {
    const nights = numbered(found, numberRe);
    const numbers = nights.map((night) => night.number);
    const attendees = nights.map((night) => night.attendees);
    return {
      name, season, nights, count: nights.length,
      lowest: Math.min(...numbers), highest: Math.max(...numbers),
      from: nights[0].startAt,
      avgAttendance: attendees.reduce((sum, count) => sum + count, 0) / nights.length,
      peak: Math.max(...attendees),
    };
  }).sort((a, b) => a.from - b.from);
}

const RUN_COLORS = ['#2563eb', '#0284c7', '#1d4ed8', '#0891b2', '#3b82f6', '#0e7490', '#1e40af', '#0369a1', '#60a5fa', '#155e75'];
const MELEE_COLORS = ['#9333ea', '#a855f7', '#7c3aed', '#c084fc'];
const SMASHBALL_COLORS = ['#15803d'];
export const isMeleeRun = (name) => /melee/i.test(name);
export function runColor(i, name) {
  const colors = isMeleeRun(name) ? MELEE_COLORS : /smashball/i.test(name) ? SMASHBALL_COLORS : RUN_COLORS;
  return colors[i % colors.length];
}

function numberGrid({ width, height, margin, x, y, from, to, highest }) {
  const step = highest > 30 ? 10 : highest > 12 ? 5 : 2;
  const levels = Array.from({ length: Math.floor(highest / step) + 1 }, (_, i) => i * step).map((number) =>
    `<line x1="${margin.left}" x2="${width - margin.right}" y1="${y(number)}" y2="${y(number)}" stroke="#e6e6e6"/>`
    + `<text x="${margin.left - 6}" y="${y(number) + 4}" font-size="11" text-anchor="end" fill="#666">${number || ''}</text>`);
  const years = newYears(from, to).map(({ year, startAt }) =>
    `<line x1="${x(startAt)}" x2="${x(startAt)}" y1="${margin.top}" y2="${height - margin.bottom}" stroke="#eee"/>`
    + `<text x="${x(startAt)}" y="${height - 10}" font-size="11" text-anchor="middle" fill="#666">${year}</text>`);
  return `<rect width="${width}" height="${height}" fill="var(--card,#fff)"/>${levels.join('')}${years.join('')}`;
}

// every numbered night by date and the number on it, so each series climbs and the next one drops back down. every
// mark carries its place in date order, which the play button goes by. dot is half as wide as a mark
export function numberChart(runs, { width = 900, height = 320, dot = 3.5 } = {}) {
  const nights = runs
    .flatMap((run, s) => run.nights.map((night) => ({ ...night, s, series: run.name, color: runColor(s, run.name) })))
    .sort(byStart)
    .map((night, i) => ({ ...night, i }));
  const margin = { left: 40, right: 14, top: 14, bottom: 28 };
  const [from, to] = [nights[0].startAt, nights.at(-1).startAt];
  const highest = Math.max(...nights.map((night) => night.number));
  const x = (at) => margin.left + ((at - from) / (to - from || 1)) * (width - margin.left - margin.right);
  const y = (number) => height - margin.bottom - (number / highest) * (height - margin.top - margin.bottom);

  // the climb of each series, one segment a night so it can draw in as the play button goes
  const before = new Map();
  const climbs = nights.map((night) => {
    const prior = before.get(night.s);
    before.set(night.s, night);
    return prior ? `<line class="nline" data-i="${night.i}" x1="${px(x(prior.startAt))}" y1="${px(y(prior.number))}"`
      + ` x2="${px(x(night.startAt))}" y2="${px(y(night.number))}" stroke="${night.color}" stroke-width="2"/>` : '';
  });
  const marks = nights.map((night) => {
    const [cx, cy] = [x(night.startAt), y(night.number)];
    const shape = isMeleeRun(night.series)
      ? `rect x="${px(cx - dot)}" y="${px(cy - dot)}" width="${dot * 2}" height="${dot * 2}"`
      : `circle cx="${px(cx)}" cy="${px(cy)}" r="${dot}"`;
    return `<${shape} class="dot nmark" data-i="${night.i}" data-k="n:${night.id}" data-x="${dstr(night.startAt)}"`
      + ` data-y="#${night.number}" fill="${night.color}"/>`;
  });
  const svg = `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" `
    + 'aria-label="The number on each event by date, dropping back down with each new series">'
    + `${numberGrid({ width, height, margin, x, y, from, to, highest })}${climbs.join('')}${marks.join('')}</svg>`;
  return { svg, nights };
}
