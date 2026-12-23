// one chart of every character's share by year, with a list to pick which lines it shows
import { wirePicker } from './browser/character-picker.mjs';
import { multiline } from './charts.mjs';
import { esc } from './page.mjs';
import { call, inlineScript } from './scripts.mjs';
import { styles } from './styles.mjs';

// more lines than this on one chart can't be told apart
const MAX_SHOWN = 5;
// steps around the color wheel that never land close to the last few
const colorAt = (i) => `hsl(${Math.round((i * 137.508) % 360)},65%,45%)`;

const legendButton = ({ label, color }) =>
  `<button type="button" aria-label="${esc(`Remove ${label} from the chart`)}">`
  + `<span class="character-swatch" style="background:${color}" aria-hidden="true"></span>${esc(label)}</button>`;

const choice = ({ label, color, visible }) =>
  `<label class="character-choice"><input type="checkbox" value="${esc(label)}" data-color="${color}"${visible ? ' checked' : ''}>`
  + `<span>${esc(label)}</span></label>`;

const chart = (kind, lines, labels, size) =>
  `<div class="character-chart character-${kind}" role="group" aria-label="Character shares over time">`
  + `${multiline(lines, labels, size)}</div>`;

// the picked ones start on the chart, or the most played when none are
function startingLines(names, picked, picksOf) {
  const known = [...new Set(picked)].filter((name) => names.includes(name));
  const from = known.length ? known : [...names].sort((a, b) => picksOf(b) - picksOf(a));
  return from.slice(0, MAX_SHOWN);
}

// characters are the ones with any picks. the roster has the rest of the game's
export function characterPicker({ roster, characters, periods, labels, selected = [] }) {
  const names = [...new Set(roster)];
  if (!names.length) return '<p>No characters available.</p>';
  const byName = new Map(characters.map((character) => [character.name, character]));
  const initial = startingLines(names, selected, (name) => byName.get(name)?.picks ?? 0);
  const lines = names.map((name, i) => ({
    label: name,
    color: colorAt(i),
    points: periods.map((period) => byName.get(name)?.shares[period] ?? 0),
    visible: initial.includes(name),
  }));
  const legend = initial.map((name) => legendButton(lines[names.indexOf(name)])).join('');
  const choices = [...lines].sort((a, b) => a.label.localeCompare(b.label)).map(choice).join('');
  return `<div class="character-picker"><style>${styles('character-picker')}</style>\n`
    + `<p data-role="status" role="status" aria-live="polite" aria-atomic="true">${initial.length} of ${MAX_SHOWN} picked.</p>\n`
    + '<div class="character-legend" data-role="legend" role="group" '
    + `aria-label="Selected characters; activate a button to remove it">${legend}</div>\n`
    + `<details><summary>Choose up to ${MAX_SHOWN} of ${names.length} characters</summary>`
    + '<label class="character-search">Search characters'
    + '<input data-role="search" type="search" placeholder="Character name" autocomplete="off"></label>'
    + `<div class="character-options" role="group" aria-label="Characters">${choices}</div>`
    + '<p data-role="no-matches" role="status" hidden>No matching characters.</p></details>\n'
    + `${chart('desktop', lines, labels, { width: 900, height: 280 })}\n`
    + `${chart('mobile', lines, labels, { width: 380, height: 260 })}\n`
    + `${periods.length ? '' : '<p>No periods have enough reported picks yet.</p>'}\n`
    + `${inlineScript(call(wirePicker, initial, MAX_SHOWN))}</div>`;
}
