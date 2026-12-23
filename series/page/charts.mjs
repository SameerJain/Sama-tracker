// the bar charts, and the smaller line charts. attendance over time has its own file
import { dstr } from '../stats/dates.mjs';
import { esc } from './page.mjs';
import { HIT, dot, newYears, plotArea, px, svgTag } from './svg.mjs';

const BAR_COLOR = '#4c78a8';

// horizontal bars for the images/ files. items are { label, value, color, shown }, with shown the text for a value that
// isn't just its number
export function hbars(items, { labelW = 170 } = {}) {
  const [width, barHeight, gap] = [640, 20, 7];
  const height = items.length * (barHeight + gap) + 14;
  const max = Math.max(...items.map((item) => item.value));
  const bars = items.map(({ label, value, color = BAR_COLOR, shown = value }, i) => {
    const y = 8 + i * (barHeight + gap);
    const length = Math.max(2, (value / max) * (width - labelW - 70));
    return `<g class="hbar" data-v="${value}"><text x="0" y="${y + barHeight - 5}">${esc(label)}</text>`
      + `<rect x="${labelW}" y="${y}" width="${length}" height="${barHeight}" rx="2" fill="${color}"`
      + ` data-x="${esc(label)}" data-y="${esc(shown)}" class="clickable" style="cursor:pointer">`
      + `<title>${esc(label)} — ${esc(shown)}</title></rect>`
      + `<text x="${labelW + length + 6}" y="${y + barHeight - 5}" fill="#222">${esc(shown)}</text></g>`;
  });
  return `${svgTag(width, height, 12)}>${bars.join('')}</svg>`;
}

// the bars a page shows: html rows, so a phone cuts a long label short instead of shrinking the whole chart. an item's
// key is the popup it opens, and its icon goes after the label. valueW is the room in em left for the value.
// the look and the touch target are separate spans: .bar-f is the fill, and .bar-h an invisible overlay over it that
// never gets smaller than a finger, so a 1-person sliver can still be pressed. --w is the width both go by
export function barList(items, { labelW = 170, valueW = 4.5, max = Math.max(...items.map((item) => item.value)) || 1 } = {}) {
  if (!items.length) return '';
  const rows = items.map(({ label, value, color = BAR_COLOR, shown = value, key, icon = '' }) => {
    const share = Math.max(0, value / max).toFixed(4);
    const data = `data-x="${esc(label)}" data-y="${esc(shown)}"${key ? ` data-k="${esc(key)}"` : ''}`;
    return `<div class="bar"><span class="bar-l" title="${esc(label)}">${esc(label)}${icon}</span>`
      + `<span class="bar-t" style="--w:calc((100% - ${valueW}em) * ${share})">`
      + `<span class="bar-f" style="background:${color}"></span>`
      + `<span class="bar-h clickable" ${data} title="${esc(label)} — ${esc(shown)}"></span>`
      + `<span class="bar-v">${esc(shown)}</span></span></div>`;
  });
  return `<div class="bars" style="--lw:${labelW}px;--hit:44px">${rows.join('')}</div>`;
}

// a long bar list shows its top and folds the rest away, on one scale, so a card with 1,300 players isn't 30 phone screens
// of bars. the table under it still has everyone
export function foldedBars(items, options) {
  if (items.length <= 30) return barList(items, options);
  const scale = { ...options, max: Math.max(...items.map((item) => item.value)) || 1 };
  return `${barList(items.slice(0, 25), scale)}<details class="morebars"><summary>Show all ${items.length}</summary>`
    + `${barList(items.slice(25), scale)}</details>`;
}

// a line chart and its phone version. the css shows the one that fits
export const wideAndNarrow = (wide, narrow) => `<div class="chart-wide">${wide}</div><div class="chart-narrow">${narrow}</div>`;

// several share-over-time lines in one small chart, one for each character. a line's points are its shares in label order
export function multiline(lines, labels, { width, height }) {
  const max = Math.max(0.01, ...lines.flatMap((line) => line.points));
  const plot = plotArea({ width, height, left: 44, right: 36, top: 14, bottom: 26 }, [0, labels.length - 1], max);
  const percent = (share) => `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;
  const names = labels.map((label, i) =>
    `<text x="${plot.x(i)}" y="${height - 8}" fill="#666" text-anchor="middle">${esc(label)}</text>`);
  const drawn = lines.map(({ label, color, points, visible }) => {
    const dots = points.map((share, i) => dot(plot.x(i), plot.y(share), {
      r: 3.5, color, x: labels[i], y: percent(share), name: label, title: `${label}, ${labels[i]}: ${percent(share)} of picks`,
    }));
    return `<g class="character-series" data-character="${esc(label)}"${visible ? '' : ' display="none" aria-hidden="true"'}>`
      + `<polyline fill="none" stroke="${color}" stroke-width="2" points="${points.map((share, i) => plot.point(i, share)).join(' ')}"/>`
      + `${dots.join('')}</g>`;
  });
  return `${svgTag(width, height, 11)}>${plot.levels((share) => share, percent)}${names.join('')}${drawn.join('')}</svg>`;
}

// distinct players ever, as a step line since it only goes up at each event. compact is the phone version
export function growthLine(points, { width = 900, compact = false } = {}) {
  const height = 240;
  const last = points.at(-1);
  const [from, to] = [points[0].startAt, last.startAt];
  const plot = plotArea({ width, height, left: compact ? 34 : 44, right: 10, top: 30, bottom: 26 }, [from, to], last.total);
  const steps = points.slice(1).map((point) => ` H ${px(plot.x(point.startAt))} V ${px(plot.y(point.total))}`);
  const path = `M ${plot.point(from, points[0].total)}${steps.join('')}`;
  const dots = points.map(({ startAt, total, newPlayers, date, name }) => dot(plot.x(startAt), plot.y(total), {
    color: '#9467bd', x: date, y: total, name, title: `${total} distinct players ever (+${newPlayers} new) — ${name} (${date})`,
  }));
  return `${svgTag(width, height, compact ? 12 : 11)} ${plot.scale}>${plot.levels(Math.round, String)}`
    + newYears(from, to).map(plot.newYear).join('')
    + `<path d="${path}" fill="none" stroke="#9467bd" stroke-width="2"/>`
    + `<path class="hit" data-series="distinct players ever" d="${path}" fill="none" ${HIT}/>${dots.join('')}`
    + `<text x="${plot.x(from)}" y="14" fill="#9467bd">— distinct players ever (${last.total})</text></svg>`;
}

// the small attendance chart on top of a year's popup, one dot a night and no scale
export function miniAttendance(nights) {
  const [width, height, pad] = [440, 110, 8];
  const max = Math.max(1, ...nights.map((night) => night.numAttendees));
  const plot = plotArea({ width, height, left: pad, right: pad, top: pad, bottom: pad + 14 }, [0, nights.length - 1], max);
  const points = nights.map((night, i) => plot.point(i, night.numAttendees)).join(' ');
  const dots = nights.map(({ name, startAt, numAttendees }, i) =>
    `<circle cx="${px(plot.x(i))}" cy="${px(plot.y(numAttendees))}" r="2.5" fill="#4c78a8">`
    + `<title>${esc(name)} (${dstr(startAt)}): ${numAttendees}</title></circle>`);
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" `
    + 'style="max-width:100%;height:auto;display:block;margin:4px 0 8px" role="img">'
    + `<polyline fill="none" stroke="#4c78a8" stroke-width="2" points="${points}"/>`
    + `${dots.join('')}<text x="${pad}" y="${height - 2}" font-size="10" fill="#666">`
    + `${dstr(nights[0].startAt)} → ${dstr(nights.at(-1).startAt)}</text></svg>`;
}
