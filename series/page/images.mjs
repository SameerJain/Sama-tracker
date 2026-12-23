// the svg charts in a site's images/ folder, and the character icons its pages show
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeAtomic } from '../shared/files.mjs';
import { attendanceChart } from './attendance-chart.mjs';
import {
  attendedBars, eventBars, gamesBars, histogramBars, newcomerBars, redemptionBars, seasonBars, winnerBars, winrateBars,
} from './bars.mjs';
import { growthLine, hbars } from './charts.mjs';
import { ACADEMIC } from './periods.mjs';

const ICONS = fileURLToPath(new URL('char-icons/', import.meta.url));

// fetched once into char-icons and copied per page; missing files only
export function copyIcons(out) {
  const folder = path.join(out, 'images/chars');
  mkdirSync(folder, { recursive: true });
  for (const file of readdirSync(ICONS)) {
    if (!existsSync(path.join(folder, file))) copyFileSync(path.join(ICONS, file), path.join(folder, file));
  }
}

export function writeImages(page) {
  const { cfg, out, nights, winners, redemptionWinners, flow, growth, calendarYears, years } = page;
  const winrates = winrateBars(page).map((bar) => ({ ...bar, label: `${bar.label} (${bar.games})`, shown: `${bar.value}%` }));
  const images = {
    attendance: attendanceChart(nights),
    seasonality: hbars(seasonBars(page), { labelW: 50 }),
    winners: hbars(winnerBars(winners), { labelW: 190 }),
    'attendance-players': hbars(attendedBars(page), { labelW: 190 }),
    'attendance-histogram': hbars(histogramBars(page), { labelW: 90 }),
    'cumulative-players': growthLine(growth),
    'newcomers-per-year': hbars(newcomerBars(flow.perYear), { labelW: 80 }),
    'editions-per-year': hbars(eventBars(calendarYears), { labelW: 80 }),
    ...(cfg.academic && {
      'attendance-academic': attendanceChart(nights, { period: ACADEMIC }),
      'editions-academic': hbars(eventBars(years), { labelW: 80 }),
    }),
    'characters-games': hbars(gamesBars(page), { labelW: 150 }),
    ...(winrates.length && { 'characters-winrate': hbars(winrates, { labelW: 150 }) }),
    ...(cfg.extras.includes('redemption') && { redemption: hbars(redemptionBars(redemptionWinners), { labelW: 190 }) }),
  };
  for (const [name, svg] of Object.entries(images)) writeAtomic(path.join(out, 'images', `${name}.svg`), svg);
}
