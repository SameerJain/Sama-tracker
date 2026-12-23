// the pieces of html every card is built from
import { readJSON } from '../shared/files.mjs';
import { dstr } from '../stats/dates.mjs';


export const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

export function trunc(value, length) {
  const text = String(value ?? '');
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

// a spreadsheet runs a cell starting with one of these as a formula, and a tag can start with anything. a plain number
// stays as it is
const FORMULA_START = /^[=@\t\r]|^[+-](?![\d.,]+%?$)/;
const csvCell = (value) => {
  const text = String(value ?? '');
  return `"${(FORMULA_START.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};
export const csv = (rows) => rows.map((row) => row.map(csvCell).join(',')).join('\n');

export const pill = (kind, text) => `<span class="pill ${kind}">${esc(text)}</span>`;

// detail most readers skip, one click away
export const fold = (label, html) => `<details class="fold"><summary>${esc(label)}</summary>${html}</details>`;

// a link to anything on start.gg: a tournament, an event or someone's profile
export const startggLink = (slug, text) => `<a href="https://www.start.gg/${esc(slug)}">${esc(text)}</a>`;
// a date where the year rides bold, so dates in a list scan faster. downloads and tooltips keep plain dstr
export const dateHtml = (startAt) => dstr(startAt).replace(/^\d+/, '<b>$&</b>');

// a number on a button that opens the list behind it
export const tile = (label, value, key) =>
  `<button type="button" class="viewtile clickable" data-k="${esc(key)}"><span>${esc(label)}</span><b>${esc(value)}</b></button>`;

// start.gg character icons, fetched once into char-icons/: game|name -> file. a missing name, like a new character or a
// rename, falls back to plain text and never a broken image
const CHAR_ICONS = readJSON(new URL('./char-icons.json', import.meta.url), {});
export function charHead(game, name) {
  const file = CHAR_ICONS[`${game}|${name}`];
  return file ? `<img class="chead" src="images/chars/${esc(file)}" alt="" loading="lazy">` : '';
}

// a count of people is a best guess, so it always reads as one
export const aboutCount = (count) => `~${count.toLocaleString('en-US')}`;
export const PLAYER_COUNT_NOTE = [
  'The player count is a best guess.',
  "Some people make a new start.gg account for less serious events so those results don't touch their main account's stats,",
  "and unless we know it's them they count twice.",
  'When a TO types someone in as a guest they usually get a new id, so guests with the same name count as one person,',
  "and join the start.gg account that's played under that name if there is one.",
  "Two accounts with the same name only count as one person once we've checked they never played on the same day.",
  'Otherwise they stay separate, since they could be two people.',
  "Someone who signed up and only ever got DQed doesn't count, unless they made a top 8,",
  "and a night someone only got DQed on doesn't count toward their events.",
].join(' ');

export function card(id, title, body, accent) {
  const attributes = `${id ? ` id="${id}"` : ''}${accent ? ` style="border-top:4px solid ${accent}"` : ''}`;
  return `<div class="card"${attributes}>${title ? `<h2>${title}</h2>` : ''}${body}</div>`;
}

export function coverageNote({ gamePercent, reportedGames, games, setPercent, fullSets, sets }) {
  const number = (count) => count.toLocaleString('en-US');
  const gameLine = gamePercent == null
    ? '<b>Game coverage: unavailable</b>. No set scores saved.'
    : `<b>Game coverage: ${gamePercent.toFixed(1)}%</b>. `
      + `${number(reportedGames)} of ${number(games)} scored games have both characters reported.`;
  const setLine = setPercent == null
    ? '<b>Set coverage: unavailable</b>. No finished sets saved.'
    : `<b>Set coverage: ${setPercent.toFixed(1)}%</b>. `
      + `Only ${number(fullSets)} of ${number(sets)} sets have both characters reported for every game.`;
  const warning = "<b>Character reporting is VERY THIN, so don't read too much into these numbers.</b>";
  return `<div class="coverage">${[warning, gameLine, setLine].map((line) => `<p>${line}</p>`).join('')}</div>`;
}

// a header's class carries to its whole column on phones: <th class="lo"> hides the column under 640px, <th class="tx">
// is a name column that wraps and breaks a long tag if it must, and <th class="wr"> wraps at spaces only. the rest stay
// on one line, so dates and scores never break. layout.css and phone.css have the rules, for up to 16 columns
const COLUMN_KINDS = ['lo', 'tx', 'wr'];
export function scrollTable(headers, rows, { full, ...attributes } = {}) {
  const columns = (headers.match(/<th\b[^>]*>/g) ?? []).flatMap((header, i) => {
    const classes = (header.match(/class="([^"]*)"/)?.[1] ?? '').split(' ');
    return COLUMN_KINDS.filter((kind) => classes.includes(kind)).map((kind) => `${kind}-${i + 1}`);
  });
  const classes = [...columns, attributes.class].filter(Boolean).join(' ');
  const written = Object.entries({ ...attributes, class: classes }).filter(([, value]) => value)
    .map(([name, value]) => ` ${name}="${value}"`);
  return `<div class="scroll"><table${full ? ' data-full="1"' : ''}${written.join('')}><tr>${headers}</tr>${rows}</table></div>`;
}

// every viewer links every other viewer, from the registry, so a new series only needs its series.json entry (plus its
// url) to join the switcher
export function seriesSwitcher(current, registry) {
  const links = Object.entries(registry).map(([slug, { switchLabel, short, name, url, outDir }]) => {
    const label = esc(switchLabel ?? short ?? name ?? slug);
    if (slug === current) return `<span class="pill u">${label}</span>`;
    return `<a class="series-link" href="${esc(url || `../${outDir.split('/').pop()}/index.html`)}">${label}</a>`;
  });
  return `<p class="series-switch">More: ${links.join(' · ')}</p>`;
}

// a live search box above a big table. the table needs the matching id
export function filterInput(id, tableId, placeholder) {
  const label = esc(placeholder);
  return `<p class="filterrow"><input class="tablefilter" id="${id}" data-table="${tableId}" type="search" `
    + `placeholder="${label}" aria-label="${label}"></p>`;
}
