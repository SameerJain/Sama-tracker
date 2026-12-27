import { attributes, markup } from './markup.js';
import { commandPath } from './page.js';

// the pieces the pages are put together from

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
export const dateTime = (at) => new Date(at * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
export const dateOnly = (at) => new Date(at * 1000).toLocaleDateString([], { dateStyle: 'medium' });
export const mute = (text) => markup`<span class="mute">${text}</span>`;
export const actions = (...buttons) => markup`<div class="row">${buttons}</div>`;
export const folded = (title, body) => markup`<details><summary>${title}</summary>${body}</details>`;

export const section = (title, about, body) => markup`
  <section>
    <h2>${title}</h2>
    <p class="about">${about}</p>
    ${body}
  </section>`;

// a link only when it's a web address, so a javascript: one from somewhere else is plain text
export const webAddress = (url) => (/^https?:\/\//.test(url ?? '') ? url : null);
export const link = (url, text) =>
  webAddress(url) ? markup`<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>` : text;
export const startggLink = (slug, text) => link(slug && `https://www.start.gg/${slug}`, text);

// a server's or a person's picture, or their first letter without one
export const face = (url, name) =>
  url
    ? markup`<img class="face" src="${url}" alt="" width="32" height="32" loading="lazy">`
    : markup`<span class="face" aria-hidden="true">${[...name][0]}</span>`;
export const avatarOf = ({ id, avatar }) => avatar && `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=64`;

// names beside their values. a row that's false is left out
export const facts = (...rows) => markup`
  <dl>
    ${rows.filter(Boolean).map(([name, value]) => markup`<dt>${name}</dt><dd>${value}</dd>`)}
  </dl>`;

// a number with a bar for how much it is of the most one. the number is what a screen reader gets
export const meter = (count, most, text = count) => markup`
  <span class="meter">
    <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
      <rect width="${most ? Math.round((count / most) * 100) : 0}" height="8"/>
    </svg>
    ${text}
  </span>`;

// a longer table gets a box that narrows it down
const LONG = 20;
const FILTER = markup`<input type="search" data-filter aria-label="Filter this list" placeholder="Filter this list">`;

// each cell carries its column's name, which a phone shows above it once the rows stack
export function table(heads, rows, empty = '') {
  if (!rows.length) return markup`<p class="mute">${empty}</p>`;
  const cell = (value, column) => markup`<td${attributes({ 'data-label': heads[column] || false })}>${value}</td>`;
  return markup`
    <div class="list">
      ${rows.length > LONG && FILTER}
      <div class="scroll">
        <table>
          <thead><tr>${heads.map((head) => (head ? markup`<th scope="col">${head}</th>` : markup`<td></td>`))}</tr></thead>
          <tbody>${rows.map((cells) => markup`<tr>${cells.map(cell)}</tr>`)}</tbody>
        </table>
      </div>
    </div>`;
}

// leaves only the rows with what's typed in them
export function filterRows(box) {
  const wanted = box.value.trim().toLowerCase();
  for (const row of box.closest('.list').querySelector('tbody').querySelectorAll('tr')) {
    row.hidden = !row.textContent.toLowerCase().includes(wanted);
  }
}

export const options = (choices, picked) =>
  choices.map(
    ([value, label]) => markup`
  <option${attributes({ value, selected: String(value) === String(picked) })}>${label}</option>`,
  );

// a list or a switch that says beside itself what became of a change
export const dropdown = (attrs, choices, picked) => markup`
  <span class="switch">
    <select${attributes(attrs)}>${options(choices, picked)}</select>
    <small role="status"></small>
  </span>`;
export const toggle = (attrs, label, on) => markup`
  <span class="switch">
    <label class="flip">
      <input${attributes({ type: 'checkbox', role: 'switch', 'aria-label': label, ...attrs, checked: Boolean(on) })}>
      <span aria-hidden="true"></span>
    </label>
    <small role="status"></small>
  </span>`;

export const button = (label, attrs) => markup`<button type="button"${attributes(attrs)}>${label}</button>`;
export const withData = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`data-${key}`, value]));
// a list has the same button on every row, so a screen reader gets told whose it is
const forWho = (label, about) => about && `${label}: ${about}`;

// opens a command's page
export const commandLink = (page, name, label) => markup`<a class="button" href="${commandPath(page, name)}">${label}</a>`;
// runs a command with these options
export const runButton = (name, label, values = {}, about = false) =>
  button(label, {
    'data-run': name,
    ...withData(values),
    'aria-label': forWho(label, about),
    class: /^(Remove|Stop)/.test(label) && 'danger',
  });
// does something only the website can, with the boxes in its section that have a data-field. one with a question asks it
// first, and the answer to that is what sends it. reason also asks why, for the bot's own log
export const actionButton = (action, label, { ask, reason, about, ...values } = {}) =>
  button(label, {
    'data-act': action,
    'data-ask': ask,
    'data-reason': reason,
    'aria-label': forWho(label, about),
    class: Boolean(ask) && 'danger',
    ...withData(values),
  });
