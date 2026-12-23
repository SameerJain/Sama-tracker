// attendance over time: every night, a rolling average, one straight trend over all of it and one for each year
import { byPeriod } from '../stats/dates.mjs';
import { esc, trunc } from './page.mjs';
import { ACADEMIC, CALENDAR, quarterStarts } from './periods.mjs';
import { FONT, HIT, dot, plotArea, px } from './svg.mjs';

// a soft band and a short tick for each school year, so august to july reads as one block without a line cutting the
// whole chart
function schoolYears(plot, [from, to], { top, floor }) {
  const [first, last] = [ACADEMIC.of(from), ACADEMIC.of(to)];
  let marks = '';
  for (let year = first; year <= last; year++) {
    const start = plot.x(Math.max(from, ACADEMIC.span(year)[0]));
    const end = plot.x(Math.min(to, ACADEMIC.span(year + 1)[0]));
    if ((year - first) % 2 === 0) {
      marks += `<rect x="${px(start)}" y="${top}" width="${px(end - start)}" height="${floor - top}" fill="rgba(76,120,168,0.07)"/>`;
    }
    marks += `<line x1="${px(start)}" y1="${px(floor - 12)}" x2="${px(start)}" y2="${floor}" stroke="#888" stroke-width="2"/>`;
  }
  return `<g class="acad">${marks}</g>`;
}

// years labelled, july dashed and the other quarters dotted
const quarterLine = (plot) => (quarter) => {
  if (quarter.month === 0) return plot.newYear(quarter);
  return quarter.month === 6 ? plot.upright(quarter.startAt, '#ccc', '3,3') : plot.upright(quarter.startAt, '#e3e3e3', '1,3');
};

function everyNight(plot, nights, { width, compact }) {
  const points = nights.map((night) => plot.point(night.startAt, night.attendees)).join(' ');
  const dots = nights.map(({ startAt, attendees, name, date }) => dot(plot.x(startAt), plot.y(attendees), {
    color: '#4c78a8', x: date, y: attendees, name, title: `${attendees} attendees — ${name} (${date})`,
  }));
  const biggest = nights.reduce((best, night) => (night.attendees > best.attendees ? night : best));
  const [x, y] = [plot.x(biggest.startAt), plot.y(biggest.attendees)];
  const nearEdge = x > width - 320;
  const place = compact
    ? 'x="4" y="50" fill="#e45756"'
    : `x="${nearEdge ? x - 8 : x + 8}" y="${Math.max(12, y - 8)}" fill="#e45756" text-anchor="${nearEdge ? 'end' : 'start'}"`;
  const label = `max ${biggest.attendees} · ${trunc(biggest.name, compact ? 30 : 40)} (${biggest.date})`;
  return `<g class="s-raw"><polyline fill="none" stroke="#4c78a8" stroke-width="1.6" points="${points}"/>`
    + `<polyline class="hit" data-series="attendance" fill="none" ${HIT} points="${points}"/>`
    + `${dots.join('')}<circle cx="${x}" cy="${y}" r="4" fill="#e45756"/><text ${place}>${esc(label)}</text></g>`;
}

function rollingAverage(plot, nights, size) {
  const points = nights.map((night, i) => {
    const recent = nights.slice(Math.max(0, i - size + 1), i + 1);
    return plot.point(night.startAt, recent.reduce((sum, each) => sum + each.attendees, 0) / recent.length);
  }).join(' ');
  return `<polyline class="s-avg" fill="none" stroke="#f28e2b" stroke-width="2" stroke-dasharray="6,3" points="${points}"/>`
    + `<polyline class="hit s-avg" data-series="${size}-tournament average" fill="none" ${HIT} points="${points}"/>`;
}

// the least-squares line through some nights, as the attendance it gives for a time. nights all on one day have no slope
function trendOf(nights) {
  const from = nights[0].startAt;
  const sum = (of) => nights.reduce((total, night) => total + of(night.startAt - from, night.attendees), 0);
  const [sumX, sumY] = [sum((x) => x), sum((x, y) => y)];
  const spread = nights.length * sum((x) => x * x) - sumX * sumX;
  if (!spread) return null;
  const slope = (nights.length * sum((x, y) => x * y) - sumX * sumY) / spread;
  const start = (sumY - slope * sumX) / nights.length;
  return (startAt) => start + slope * (startAt - from);
}

function wholeTrend(heightAt, plot, [from, to]) {
  const ends = `x1="${plot.x(from)}" y1="${heightAt(from)}" x2="${plot.x(to)}" y2="${heightAt(to)}"`;
  return `<line class="s-whole" ${ends} stroke="#9467bd" stroke-width="2"/>`
    + `<line class="hit s-whole" data-series="straight-line trend (whole)" ${ends} ${HIT}/>`;
}

// drawn across the year, with a triangle at each end
function yearTrend(heightAt, plot, [from, to], label) {
  const ends = [from, to].map((time) => [plot.x(time), heightAt(time)]);
  const [[x1, y1], [x2, y2]] = ends.map((end) => end.map(px));
  const line = `x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"`;
  const triangles = ends.map(([x, y]) =>
    `<polygon points="${px(x)},${px(y - 6)} ${px(x - 5)},${px(y + 4)} ${px(x + 5)},${px(y + 4)}" fill="#2ca02a"/>`);
  return `<line ${line} stroke="#2ca02a" stroke-width="2"/>`
    + `<line class="hit" data-series="straight-line trend (${label})" ${line} ${HIT}/>${triangles.join('')}`;
}

function trends(plot, nights, period, range, max) {
  const [from, to] = range;
  const heightOf = (trend) => (time) => plot.y(Math.max(0, Math.min(max, trend(time))));
  const whole = trendOf(nights);
  const years = byPeriod(nights, (night) => period.of(night.startAt)).map(([year, inYear]) => {
    const trend = trendOf(inYear);
    const span = [Math.max(from, period.span(year)[0]), Math.min(to, period.span(year)[1])];
    return trend && span[0] < span[1] ? yearTrend(heightOf(trend), plot, span, period.label(year)) : '';
  });
  return `${whole ? wholeTrend(heightOf(whole), plot, range) : ''}<g class="s-year">${years.join('')}</g>`;
}

function legend(size, { width, left, compact }) {
  const text = (x, y, color, label) => `<text x="${x}" y="${y}" fill="${color}">${label}</text>`;
  const half = Math.round(width / 2);
  return compact
    ? text(4, 14, '#4c78a8', '— attendance') + text(half, 14, '#f28e2b', `- - ${size}-tournament avg`)
      + text(4, 32, '#9467bd', '— trend, whole run') + text(half, 32, '#2ca02a', '▲ trend each year ▲')
    : text(left, 14, '#4c78a8', '— attendance') + text(left + 105, 14, '#f28e2b', `- - ${size}-tournament average`)
      + text(left, 32, '#9467bd', '— straight-line trend (whole)')
      + text(left + 200, 32, '#2ca02a', '▲ straight-line trend (each year) ▲');
}

// nights are { startAt, attendees, name, date } in date order. the layers carry s-raw, s-avg, s-whole and s-year classes
// for the page's toggles. compact is the phone version, with a bigger font and the legend stacked so nothing runs off
export function attendanceChart(nights, { period = CALENDAR, compact = false } = {}) {
  const [width, height] = compact ? [380, 380] : [900, 360];
  const margins = { left: compact ? 34 : 44, right: 10, top: compact ? 62 : 56, bottom: 26 };
  const range = [nights[0].startAt, nights.at(-1).startAt];
  const max = Math.max(...nights.map((night) => night.attendees));
  const plot = plotArea({ width, height, ...margins }, range, max);
  const averaged = nights.length > 100 ? 10 : 5;
  // the layers share one clip so Play can reveal them left to right. at full width it shows everything
  const clip = `reveal-${period.name}-${compact ? 'narrow' : 'wide'}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ${FONT} font-size="${compact ? 12 : 11}"`
    + ` ${plot.scale} viewBox="0 0 ${width} ${height}">${plot.levels(Math.round, String)}`
    + (period === ACADEMIC ? schoolYears(plot, range, { top: margins.top, floor: height - margins.bottom }) : '')
    + quarterStarts(...range).map(quarterLine(plot)).join('')
    + `<clipPath id="${clip}"><rect x="0" y="0" width="${width}" height="${height}"/></clipPath><g clip-path="url(#${clip})">`
    + everyNight(plot, nights, { width, compact }) + rollingAverage(plot, nights, averaged)
    + `${trends(plot, nights, period, range, max)}</g>${legend(averaged, { width, left: margins.left, compact })}</svg>`;
}
