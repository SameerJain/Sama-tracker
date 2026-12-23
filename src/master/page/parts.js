import { attributes, markup } from './markup.js';

// the pieces the page's sections are put together from

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
export const dateTime = (at) => new Date(at * 1000).toLocaleString();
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

// names beside their values. a row that's false is left out
export const facts = (...rows) => markup`
  <dl>
    ${rows.filter(Boolean).map(([name, value]) => markup`<dt>${name}</dt><dd>${value}</dd>`)}
  </dl>`;

// each cell carries its column's name, which a phone shows above it once the rows stack
export function table(heads, rows, empty = '') {
  if (!rows.length) return markup`<p class="mute">${empty}</p>`;
  const cell = (value, column) => markup`<td${attributes({ 'data-label': heads[column] || false })}>${value}</td>`;
  return markup`
    <div class="scroll">
      <table>
        <tr class="head">${heads.map((head) => markup`<th>${head}</th>`)}</tr>
        ${rows.map((cells) => markup`<tr>${cells.map(cell)}</tr>`)}
      </table>
    </div>`;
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

export const button = (label, attrs) => markup`<button${attributes(attrs)}>${label}</button>`;
const withData = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`data-${key}`, value]));

// opens a command's page
export const openButton = (name, label) => button(label, { 'data-open': name });
// runs a command with these options
export const runButton = (name, label, values = {}) =>
  button(label, { 'data-run': name, ...withData(values), class: /^(Remove|Stop)/.test(label) && 'danger' });
// does something only this page can, with the boxes in its section that have a data-field. one with a question asks it
// first, and the answer to that is what sends it
export const actionButton = (action, label, { ask, ...values } = {}) =>
  button(label, { 'data-act': action, 'data-ask': ask, class: Boolean(ask) && 'danger', ...withData(values) });
