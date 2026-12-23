// the Play button, slider and speed box over a chart, with the numbers that build up beside it as it goes. the chart and
// the numbers start on the last step, so the page reads the same with no script
import { playAttendance, playback, playRuns, tallyNumber } from './browser/playback.mjs';
import { esc } from './page.mjs';
import { call, inlineScript } from './scripts.mjs';

const SPEEDS = [0.25, 0.5, 1, 2];
const speedPicker = (id) => {
  const options = SPEEDS.map((speed) => `<option value="${speed}"${speed === 1 ? ' selected' : ''}>${speed}x</option>`).join('');
  return `<label class="playspeed">Speed <select id="${id}-speed" aria-label="Playback speed">${options}</select></label>`;
};

// each class is a space and the attribute, or nothing
function controls(id, steps, { button = '', slider = '', now = '' } = {}) {
  const last = Math.max(0, steps.length - 1);
  const off = steps.length > 1 ? '' : ' disabled';
  return '<div class="playbar" style="max-width:100%;min-width:0">'
    + `<button type="button"${button} id="${id}-play"${off}>Play</button>`
    + `<input type="range"${slider} id="${id}-slider" min="0" max="${last}" value="${last}" aria-label="Move through the events"${off}>`
    + `${speedPicker(id)}<span${now} id="${id}-now" aria-live="polite"></span></div>`;
}

const tally = (id, labels, numbers) => {
  const cells = Object.entries(labels)
    .map(([key, label]) => `<div><dt>${label}</dt><dd data-stat="${key}">${tallyNumber(key, numbers[key])}</dd></div>`);
  return `<dl id="${id}-tally" class="tally">${cells.join('')}</dl>`;
};

// top 5 for one game. the whole winners table with its search has its own card
function winnersBoard(game, winners) {
  const id = game.toLowerCase();
  const rows = winners.filter((winner) => winner.game === game).slice(0, 5)
    .map(({ tag, wins }) => `<tr><td>${esc(tag)}</td><td>${wins}</td></tr>`)
    .join('');
  return `<div><h4>${game}</h4><div class="scroll">`
    + '<table style="width:100%;table-layout:fixed;overflow-wrap:anywhere;white-space:normal">'
    + '<thead><tr><th scope="col">Player</th><th scope="col" class="wr">Tournament wins</th></tr></thead>'
    + `<tbody id="runs-winners-${id}" class="runs-winners">${rows}</tbody></table></div>`
    + `<p id="runs-empty-${id}"${rows ? ' hidden' : ''}><small>No ${game} wins recorded yet.</small></p></div>`;
}

const RUN_TOTALS = {
  brackets: 'Brackets', nights: 'Events', uniqueEntrants: 'Unique lifetime players', sets: 'Recorded sets', games: 'Games played',
};
// steps are [series, number, date, attendees, starts a new series, color], one for each night on the chart, and snapshots
// what cumulativeSnapshots says by then
export function runsPlayer(steps, snapshots) {
  const { winners, ...totals } = snapshots.at(-1);
  return `${controls('runs', steps)}<h3>Running totals, all games</h3>${tally('runs', RUN_TOTALS, totals)}`
    + '<h3>Top winners so far</h3>'
    + '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:0 24px">'
    + `${winnersBoard('Ultimate', winners)}${winnersBoard('Melee', winners)}</div>`
    + inlineScript(call(playRuns, playback, tallyNumber, steps, snapshots));
}

const ATTENDANCE_TOTALS = {
  events: 'Events', total: 'Total attendance', average: 'Average', biggest: 'Biggest crowd', players: 'Unique players',
};
// steps are [startAt, date, attendees, name, different people so far], in date order
export function attendancePlayer(steps) {
  let total = 0;
  let biggest = 0;
  const numbers = steps.map(([, , people, , players], i) => {
    total += people;
    biggest = Math.max(biggest, people);
    return { events: i + 1, total, average: Math.round(total / (i + 1)), biggest, players };
  });
  const classes = { button: ' class="playbtn"', slider: ' class="playrange"', now: ' class="playnow"' };
  return controls('att', steps, classes) + tally('att', ATTENDANCE_TOTALS, numbers.at(-1))
    + inlineScript(call(playAttendance, playback, tallyNumber, steps, numbers));
}
