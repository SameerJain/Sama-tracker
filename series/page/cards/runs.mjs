// each numbered series the students have run, with the numbers going back to the start every time a new one begins
import path from 'node:path';
import { count } from '../../../src/format.js';
import { readJSON, readRows } from '../../shared/files.mjs';
import { dstr } from '../../stats/dates.mjs';
import { listedPlayers } from '../../stats/entrants.mjs';
import { barList, wideAndNarrow } from '../charts.mjs';
import { isMeleeRun, numberChart, runColor } from '../history.mjs';
import { nightLink } from '../links.mjs';
import { card, dateHtml, esc, scrollTable } from '../page.mjs';
import { ALL_OF_IT } from '../../stats/totals.mjs';
import { profileLink } from '../people.mjs';
import { runsPlayer } from '../playback.mjs';
import { cumulativeSnapshots } from '../../stats/timeline.mjs';

const numbersOf = ({ lowest, highest }) => (lowest === highest ? `#${lowest}` : `#${lowest} to #${highest}`);

// the three who owned most of a run's nights on start.gg
function organizersOf(run, organizers, profiles) {
  const nights = Object.groupBy(run.nights.map((night) => organizers[night.id]).filter(Boolean), (tag) => tag);
  return Object.entries(nights).sort(([, a], [, b]) => b.length - a.length).slice(0, 3)
    .map(([tag]) => profileLink(profiles[tag], tag)).join(', ');
}

function runsTable({ runs, dir, opensNew }) {
  const organizers = readJSON(path.join(dir, 'organizers.json'), {});
  const profiles = readJSON(path.join(dir, 'organizer-profiles.json'), {});
  const rows = runs.map((run, i) => {
    const { name, season, nights, avgAttendance, peak, from } = run;
    const popup = { title: `${name}, ${season} · ${count(nights.length, 'event')}`, links: nights.map(nightLink) };
    const swatch = `<span class="swatch ${isMeleeRun(name) ? 'square' : 'round'}" style="background:${runColor(i, name)}"></span>`;
    return `<tr><td>${swatch} ${esc(name)}</td><td>${esc(season)}</td><td>${opensNew(`run:${i}`, nights.length, popup)}</td>`
      + `<td>${numbersOf(run)}</td><td>${Math.round(avgAttendance)}</td><td>${peak}</td><td>${dateHtml(from)}</td>`
      + `<td>${organizersOf(run, organizers, profiles)}</td></tr>`;
  });
  return scrollTable('<th class="tx">Series</th><th class="wr">Season</th><th class="lo">Events</th><th>Numbers</th><th>Avg att.</th>'
    + '<th class="lo">Peak</th><th class="lo">First event</th><th class="lo">Run on start.gg by</th>', rows.join('\n'));
}

// what the page had added up to by each night on the chart. the last step has all of the page's count, so the totals finish
// on the numbers at the top, even with a night off the chart after it. melee's own nights on a narrower view's chart reach
// its winners and none of its counts
function runningTotals({ counted, mainStandings, standings, meleeSeriesNights, dir, people }, nights) {
  const boardOnly = meleeSeriesNights.length ? readRows(path.join(dir, 'melee/standings.json')) : [];
  for (const { player } of listedPlayers(boardOnly)) player.id = people.foldId(player.id);
  return cumulativeSnapshots({
    ...counted, moments: [...nights.slice(0, -1).map((night) => night.startAt), ALL_OF_IT],
    standings: [...mainStandings, ...standings.filter((row) => row.game === 'Melee')], boardOnly,
  });
}

export function runsCard(page) {
  const { view, runs, addPopup } = page;
  if (runs.length < (view?.totals ? 1 : 2)) return null;
  const { svg, nights } = numberChart(runs);
  // bigger dots on the phone one, since they get tapped
  const narrow = numberChart(runs, { width: 380, height: 300, dot: 5 });
  for (const night of nights) addPopup(`n:${night.id}`, {
    title: `${night.series} #${night.number}`, links: [{ ...nightLink(night), d: dstr(night.startAt) }],
  });
  // a new series is the first night of a run. series can overlap, so a lower number than the night before isn't one
  const steps = nights.map((night, i) => [
    night.series, night.number, dstr(night.startAt), night.attendees, i > 0 && night.id === runs[night.s].nights[0].id, night.color,
  ]);
  const averages = runs.map(({ name, season, avgAttendance }, i) => (
    { label: `${name}, ${season}`, value: Math.round(avgAttendance), color: runColor(i, name) }));
  const title = runs.length > 1 ? `${runs.length} numbered runs as students came and went` : numbersOf(runs[0]);
  const chart = `<div class="scroll">${barList(averages, { labelW: 260 })}</div>`;
  return {
    id: 'runs', label: 'The series',
    html: card('runs', `The series: ${title}`,
      `${runsPlayer(steps, runningTotals(page, nights))}<div class="scroll" id="runs-chart">${wideAndNarrow(svg, narrow.svg)}</div>`
      + runsTable(page)
      + (runs.length > 1 ? `<h3>Average attendance by series</h3>${chart}` : ''), '#f58518'),
  };
}
