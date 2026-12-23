// what the svg charts share: where a value lands, the grid behind it and the dots someone can press
import { esc } from './page.mjs';
import { quarterStarts } from './periods.mjs';

export const px = (value) => value.toFixed(1);

export const FONT = 'font-family="Arial,Helvetica,sans-serif"';
// left open, for a chart with more to say on it
export const svgTag = (width, height, fontSize) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"`
  + ` ${FONT} font-size="${fontSize}"`;

// a wide invisible stroke over a thin line, so it's easy to hover and click
export const HIT = 'stroke="rgba(0,0,0,0)" stroke-width="12" style="pointer-events:stroke;cursor:crosshair"';

// the page reads x, y and name back out of a dot someone hovers or presses
export const dot = (cx, cy, { r = 3, color, x, y, name, title }) =>
  `<circle class="dot" cx="${px(cx)}" cy="${px(cy)}" r="${r}" fill="${color}"`
  + ` data-x="${esc(x)}" data-y="${esc(y)}" data-name="${esc(name)}" style="cursor:pointer"><title>${esc(title)}</title></circle>`;

// the drawing area inside a chart's margins, for values from one end to the other and up to max
export function plotArea({ width, height, left, right, top, bottom }, [from, to], max) {
  const floor = height - bottom;
  const x = (value) => left + ((value - from) / Math.max(1, to - from)) * (width - left - right);
  const y = (value) => top + (1 - value / max) * (floor - top);
  const upright = (value, color, dashes) =>
    `<line x1="${x(value)}" y1="${top}" x2="${x(value)}" y2="${floor}" stroke="${color}" stroke-dasharray="${dashes}"/>`;
  return {
    x,
    y,
    upright,
    point: (across, up) => `${px(x(across))},${px(y(up))}`,
    // rides on the svg so the page can turn a hover position back into a date and a value for its line tooltip
    scale: `data-x0="${from}" data-x1="${to}" data-ymax="${max}"`
      + ` data-padl="${left}" data-padr="${right}" data-padt="${top}" data-padb="${bottom}"`,
    // five lines across, from 0 up to max
    levels: (round, label) => [0, 1, 2, 3, 4].map((step) => round((max * step) / 4)).map((value) =>
      `<line x1="${left}" y1="${y(value)}" x2="${width - right}" y2="${y(value)}" stroke="#ddd"/>`
      + `<text x="4" y="${y(value) + 4}" fill="#666">${label(value)}</text>`).join(''),
    newYear: ({ year, startAt }) => upright(startAt, '#bbb', '3,3')
      + `<text x="${x(startAt) + 3}" y="${height - 10}" fill="#666">${year}</text>`,
  };
}

export const newYears = (from, to) => quarterStarts(from, to).filter(({ month }) => month === 0);
