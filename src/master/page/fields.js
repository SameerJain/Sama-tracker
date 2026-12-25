import { act } from './api.js';
import { attributes, markup } from './markup.js';
import { commandOf } from './page.js';
import { options } from './parts.js';

// discord's numbers for the kinds of option a form handles
const BOOLEAN = 5;
const USER = 6;
const CHANNEL = 7;
const ROLE = 8;
const ATTACHMENT = 11;
const NUMBERS = [4, 10];

// what an option's list offers, or nothing when it's typed in
function choicesFor({ snap }, { type, choices, channel_types: channelTypes }) {
  if (type === BOOLEAN)
    return [
      ['true', 'True'],
      ['false', 'False'],
    ];
  if (choices) return choices.map(({ value, name }) => [value, name]);
  if (type === CHANNEL) {
    const channels = snap.channels.filter((channel) => !channelTypes || channelTypes.includes(channel.type));
    return channels.map(({ id, name }) => [id, `#${name}`]);
  }
  if (type === ROLE) return snap.roles.map(({ id, name }) => [id, `@${name}`]);
}

function hintFor({ type, min_value: min, max_value: max }) {
  if (type === USER) return 'Discord name, start.gg tag or ID';
  if (type === ATTACHMENT) return 'Link to a picture in Discord';
  if (NUMBERS.includes(type) && min !== undefined) return `${min} to ${max}`;
}

function textBox(option) {
  const suggestions = option.autocomplete && `ac-${option.name}`;
  const attrs = attributes({
    'data-opt': option.name,
    type: NUMBERS.includes(option.type) ? 'number' : 'text',
    list: option.type === USER ? 'people' : suggestions,
    placeholder: hintFor(option),
  });
  return markup`<input${attrs}>${suggestions && markup`<datalist id="${suggestions}"></datalist>`}`;
}

const listBox = ({ name, required }, choices) => markup`
  <select data-opt="${name}">
    ${options([['', required ? 'Pick one' : 'Optional'], ...choices])}
  </select>`;

// one box for an option, the way discord shows it: a list for choices, channels, roles and true or false
export function field(page, option) {
  const choices = choicesFor(page, option);
  return markup`
    <label class="field">
      <span><code>${option.name}</code>${option.required && markup` <em>required</em>`}</span>
      ${choices ? listBox(option, choices) : textBox(option)}
      <small>${option.description}</small>
    </label>`;
}

// the page keeps every value as text, so each one goes back to its option's type before it's sent
export function typed(page, name, values) {
  const { options: known } = commandOf(page, name);
  const read = ([key, value]) => {
    const type = known.find((option) => option.name === key)?.type;
    if (type === BOOLEAN) return [key, value === 'true'];
    return [key, NUMBERS.includes(type) ? Number(value) : value];
  };
  return Object.fromEntries(Object.entries(values).map(read));
}

// what's filled in on the open command's page. a name that was offered stands for its id
export function readValues(page) {
  const values = {};
  for (const input of page.$('opts').querySelectorAll('[data-opt]')) {
    if (input.value === '') continue;
    values[input.dataset.opt] = page.picks[input.getAttribute('list')]?.get(input.value) ?? input.value;
  }
  return typed(page, page.open, values);
}

// fills a list with names. two people with the same name show their ids, so the wrong one can't go through
export function offer({ $, picks }, list, choices) {
  const names = choices.map(({ name }) => name);
  const shared = new Set(names.filter((name, i) => names.indexOf(name) !== i));
  picks[list] = new Map(choices.filter(({ name }) => !shared.has(name)).map(({ name, value }) => [name, value]));
  $(list).innerHTML = markup`${choices.map(({ name, value }) =>
    shared.has(name) ? markup`<option value="${value}">${name}</option>` : markup`<option value="${name}"></option>`,
  )}`;
}

// everyone the page has a name for
export function offerPeople(page) {
  offer(
    page,
    'people',
    [...page.people].map(([value, name]) => ({ name, value })),
  );
}

// asks the bot's own autocomplete. each box starts with its first choices, and typing narrows them. a box for a person only
// adds to the names it had
export async function suggest(page, input) {
  const name = page.open;
  const { opt: option } = input.dataset;
  const { choices } = await act(page, 'autocomplete', { name, option, value: input.value }).catch(() => ({ choices: [] }));
  if (page.open !== name) return;
  const list = input.getAttribute('list');
  if (list !== 'people') return offer(page, list, choices);
  for (const { name: found, value } of choices) if (!page.people.has(value)) page.people.set(value, found);
  offerPeople(page);
}
