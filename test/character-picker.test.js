import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { characterPicker } from '../series/shared/character-picker.mjs';
import { multiline } from '../series/shared/charts.mjs';
import { ULTIMATE_ROSTER } from '../series/shared/compute.mjs';

const periods = [2023, 2024];
const characters = ULTIMATE_ROSTER.slice(0, 10).map((name, i) => ({
  name, picks: (i + 1) * 100, shares: { 2023: i / 100, 2024: (10 - i) / 100 },
}));
const fixture = (extra = {}) => ({ roster: ULTIMATE_ROSTER, characters, periods, labels: ['2023–24', '2024–25'], ...extra });
const scriptOf = (html) => html.match(/<script>([\s\S]*?)<\/script>/)[1];

class Element {
  constructor(extra = {}) {
    this.listeners = {};
    this.attributes = {};
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.hidden = false;
    Object.assign(this, extra);
  }
  addEventListener(type, callback) { (this.listeners[type] ??= []).push(callback); }
  fire(type) { for (const callback of this.listeners[type] ?? []) callback({ type, target: this }); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  closest() { return this.label; }
  focus() { this.focused = true; }
}

// execute the actual embedded handlers against the controls and two sets of SVG groups
function mount(extra = {}) {
  const args = fixture(extra);
  const html = characterPicker(args);
  const names = [...new Set(args.roster)];
  const choices = [...html.matchAll(/<input type="checkbox" value="([^"]*)" data-color="([^"]*)"( checked)?>/g)].map((match) => {
    const decode = (value) => value.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    return new Element({ value: decode(match[1]), dataset: { color: match[2] }, checked: Boolean(match[3]), disabled: false, label: new Element() });
  });
  const groups = [0, 1].flatMap(() => names.map((name) => new Element({ dataset: { character: name } })));
  const controls = Object.fromEntries(['cap', 'search', 'status', 'legend', 'clear', 'restore', 'no-matches'].map((role) => [role, new Element()]));
  controls.cap.value = String(names.length);
  controls.search.value = '';
  const root = {
    ownerDocument: { createElement: () => new Element() },
    querySelector: (selector) => controls[selector.match(/data-role="([^"]*)"/)[1]],
    querySelectorAll: (selector) => selector === '.character-series' ? groups : choices,
  };
  runInNewContext(scriptOf(html), { document: { currentScript: { parentElement: root } } });
  const selected = () => choices.filter((input) => input.checked).map((input) => input.value);
  const toggle = (name, checked) => {
    const input = choices.find((choice) => choice.value === name);
    assert.equal(input.disabled, false, `${name} must be enabled to change it`);
    input.checked = checked;
    input.fire('change');
  };
  const cap = (value, event = 'input') => {
    controls.cap.value = String(value);
    controls.cap.fire(event);
  };
  const visible = (chart) => groups.slice(chart * names.length, (chart + 1) * names.length).filter((group) => group.attributes.display === 'inline').map((group) => group.dataset.character);
  return { html, choices, groups, controls, selected, toggle, cap, visible };
}

test('renders all 86 roster checkboxes and both complete charts, including zero-data characters', () => {
  const html = characterPicker(fixture());
  assert.equal(ULTIMATE_ROSTER.length, 86);
  assert.equal([...html.matchAll(/<input type="checkbox"/g)].length, 86);
  assert.equal([...html.matchAll(/class="character-series"/g)].length, 172);
  assert.match(html, /type="number" min="1" max="86" step="1" value="86"/);
  assert.match(html, /width="900" height="280" viewBox="0 0 900 280"/);
  assert.match(html, /width="380" height="260" viewBox="0 0 380 260"/);
  assert.equal([...html.matchAll(/<g class="character-series" data-character="Sora" display="none" aria-hidden="true">/g)].length, 2);
  const sora = html.match(/data-character="Sora"[^>]*>([\s\S]*?)<\/g>/)[1];
  assert.match(sora, /data-x="2023–24" data-y="0\.0%" data-name="Sora"/);
  assert.match(sora, /data-x="2024–25" data-y="0\.0%" data-name="Sora"/);
  assert.doesNotMatch(html, /NaN|undefined|import\(/);
});

test('defaults to the top six by picks even when supplied in ascending order', () => {
  const picker = mount();
  assert.deepEqual(picker.selected().sort(), characters.slice(-6).map((character) => character.name).sort());
  assert.match(picker.controls.status.textContent, /6 of 86 characters selected\. Limit: 86\./);
  assert.ok(picker.choices.every((choice) => !choice.disabled));
  assert.deepEqual(picker.visible(0), picker.visible(1));
});

test('honors explicit initial choices, dedupes them and ignores names outside the roster', () => {
  const picker = mount({ selected: ['Sora', 'Mario', 'Sora', 'Not a character'] });
  assert.deepEqual(picker.selected().sort(), ['Mario', 'Sora']);
  picker.controls.clear.fire('click');
  assert.deepEqual(picker.selected(), []);
  assert.deepEqual(picker.visible(0), []);
  assert.deepEqual(picker.visible(1), []);
  assert.match(picker.controls.status.textContent, /Selection cleared/);
  picker.controls.restore.fire('click');
  assert.deepEqual(picker.selected().sort(), ['Mario', 'Sora']);
  assert.match(picker.controls.status.textContent, /Initial selection restored/);
});

test('checkboxes immediately toggle the matching groups in both charts and preserve point interactions', () => {
  const picker = mount({ selected: ['Mario'] });
  picker.toggle('Sora', true);
  for (const chart of [0, 1]) assert.deepEqual(picker.visible(chart), ['Mario', 'Sora']);
  picker.toggle('Mario', false);
  for (const chart of [0, 1]) assert.deepEqual(picker.visible(chart), ['Sora']);
  const groups = picker.groups.filter((group) => group.dataset.character === 'Mario');
  assert.ok(groups.every((group) => group.attributes['aria-hidden'] === 'true'));
  assert.match(picker.html, /<circle class="dot"[^>]*data-x="2023–24" data-y="0\.0%" data-name="Mario"/);
});

test('cap can reach the entire roster and disables only unchecked choices when full', () => {
  const picker = mount({ selected: ['Mario'] });
  picker.cap(2);
  picker.toggle('Sora', true);
  assert.ok(picker.choices.filter((choice) => choice.checked).every((choice) => !choice.disabled));
  assert.ok(picker.choices.filter((choice) => !choice.checked).every((choice) => choice.disabled));
  assert.match(picker.controls.status.textContent, /Limit reached\. Uncheck a character or raise the limit/);
  picker.toggle('Mario', false);
  assert.ok(picker.choices.every((choice) => !choice.disabled));
  picker.cap(86);
  for (const name of ULTIMATE_ROSTER.filter((name) => name !== 'Sora')) picker.toggle(name, true);
  assert.equal(picker.selected().length, 86);
  assert.equal(picker.visible(0).length, 86);
  assert.equal(picker.visible(1).length, 86);
  assert.ok(picker.choices.every((choice) => !choice.disabled));
});

test('lowering the cap trims the most recent selections and announces their names', () => {
  const picker = mount({ selected: ['Sora', 'Mario'] });
  picker.toggle('Kirby', true);
  picker.toggle('Link', true);
  picker.cap(2);
  assert.deepEqual(picker.selected().sort(), ['Mario', 'Sora']);
  assert.match(picker.controls.status.textContent, /Limit lowered; removed the most recently selected: Kirby, Link\./);
  picker.cap(2, 'change');
  assert.match(picker.controls.status.textContent, /removed the most recently selected: Kirby, Link\./);
  for (const chart of [0, 1]) assert.deepEqual(picker.visible(chart), ['Mario', 'Sora']);
});

test('normalizes cap bounds and decimals, and lets the number field be edited while empty', () => {
  const picker = mount({ selected: ['Mario'] });
  picker.cap(0);
  assert.equal(picker.controls.cap.value, '1');
  picker.cap(-4);
  assert.equal(picker.controls.cap.value, '1');
  picker.cap(900);
  assert.equal(picker.controls.cap.value, '86');
  picker.cap(4.9);
  assert.equal(picker.controls.cap.value, '4');
  picker.cap('');
  assert.equal(picker.controls.cap.value, '');
  picker.cap('', 'change');
  assert.equal(picker.controls.cap.value, '4');
  picker.cap('not a number', 'change');
  assert.equal(picker.controls.cap.value, '4');
});

test('restoring after lowering the cap restores every initial choice and explains the raised cap', () => {
  const picker = mount({ selected: ['Sora', 'Mario', 'Link'] });
  picker.cap(1);
  assert.deepEqual(picker.selected(), ['Sora']);
  picker.controls.clear.fire('click');
  picker.controls.restore.fire('click');
  assert.deepEqual(picker.selected().sort(), ['Link', 'Mario', 'Sora']);
  assert.equal(picker.controls.cap.value, '3');
  assert.match(picker.controls.status.textContent, /Initial selection restored\. Limit raised to 3 to fit it\./);
});

test('search filters checkboxes case-insensitively without changing selections or SVG visibility', () => {
  const picker = mount({ selected: ['Mario', 'Sora'] });
  picker.controls.search.value = '  SAMUS  ';
  picker.controls.search.fire('input');
  assert.deepEqual(picker.choices.filter((choice) => !choice.label.hidden).map((choice) => choice.value), ['Dark Samus', 'Samus', 'Zero Suit Samus']);
  assert.deepEqual(picker.selected(), ['Mario', 'Sora']);
  assert.deepEqual(picker.visible(0), ['Mario', 'Sora']);
  picker.controls.search.value = 'no such character';
  picker.controls.search.fire('input');
  assert.equal(picker.controls['no-matches'].hidden, false);
  picker.controls.search.value = '';
  picker.controls.search.fire('input');
  assert.ok(picker.choices.every((choice) => !choice.label.hidden));
  assert.equal(picker.controls['no-matches'].hidden, true);
});

test('selected legend buttons remove a character from both charts and move keyboard focus', () => {
  const picker = mount({ selected: ['Sora', 'Mario'] });
  assert.equal(picker.controls.legend.children[0].children[1].textContent, 'Sora');
  picker.controls.legend.children[0].fire('click');
  assert.deepEqual(picker.selected(), ['Mario']);
  assert.deepEqual(picker.visible(0), ['Mario']);
  assert.deepEqual(picker.visible(1), ['Mario']);
  assert.equal(picker.controls.legend.children[0].focused, true);
  picker.controls.legend.children[0].fire('click');
  assert.deepEqual(picker.selected(), []);
  assert.equal(picker.controls.clear.focused, true);
});

test('unsafe names and period labels cannot escape HTML attributes or the inline script', () => {
  const name = '</ScRiPt><img src=x onerror="bad()">&\u2028\u2029';
  const label = '"><svg onload="bad()">';
  const args = { roster: [name, 'Zero'], characters: [{ name, picks: 1, shares: { 2023: 0.25 } }], periods: [2023], labels: [label], selected: [name] };
  const picker = mount(args);
  assert.equal([...picker.html.matchAll(/<script>/g)].length, 1);
  assert.equal([...picker.html.matchAll(/<\/script>/gi)].length, 1);
  assert.doesNotMatch(picker.html, /<img\b|<svg onload|<\/ScRiPt>/);
  assert.match(picker.html, /data-character="&lt;\/ScRiPt&gt;&lt;img src=x onerror=&quot;bad\(\)&quot;&gt;&amp;/);
  assert.match(picker.html, /data-x="&quot;&gt;&lt;svg onload=&quot;bad\(\)&quot;&gt;"/);
  assert.match(scriptOf(picker.html), /\\u003c\/ScRiPt\\u003e/);
  assert.match(scriptOf(picker.html), /\\u2028\\u2029/);
  assert.doesNotMatch(scriptOf(picker.html), /innerHTML/);
  assert.deepEqual(picker.selected(), [name]);
  assert.equal(picker.controls.legend.children[0].children[1].textContent, name);
});

test('multiline wraps each series, escapes group names and keeps at least 30px right padding', () => {
  const series = [
    { label: 'A "&<>', color: '#123456', points: [0.1, 0.2] },
    { label: 'Zero', color: '#654321', points: [0, 0], visible: false },
  ];
  const svg = multiline(series, ['2023', '2024'], { width: 380 });
  assert.match(svg, /<g class="character-series" data-character="A &quot;&amp;&lt;&gt;">/);
  assert.match(svg, /<g class="character-series" data-character="Zero" display="none" aria-hidden="true">/);
  const groups = [...svg.matchAll(/<g class="character-series"[^>]*>([\s\S]*?)<\/g>/g)];
  assert.equal(groups.length, 2);
  for (const [, group] of groups) {
    assert.equal([...group.matchAll(/<polyline /g)].length, 1);
    assert.equal([...group.matchAll(/<circle class="dot"/g)].length, 2);
  }
  assert.ok([...svg.matchAll(/\bcx="([\d.]+)"/g)].every((match) => Number(match[1]) <= 350));
});

test('uses scoped responsive styles and labeled native controls without fixed minimum widths', () => {
  const html = characterPicker(fixture());
  assert.match(html, /\.character-picker \.character-chart svg\{[^}]*width:100%;max-width:100%;height:auto/);
  assert.match(html, /minmax\(min\(100%,180px\),1fr\)/);
  assert.match(html, /@media\(max-width:640px\)/);
  assert.match(html, /<label class="character-cap">Simultaneous character limit <input/);
  assert.match(html, /<label class="character-search">Search characters<input/);
  assert.match(html, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.doesNotMatch(html, /linear-gradient|<script src=|min-width:\s*\d+[1-9]px/);
});

test('small or empty rosters and missing shares or periods render without invalid charts', () => {
  const picker = mount({ roster: ['Mario', 'Sora'], characters: [], periods: [], labels: [] });
  assert.deepEqual(picker.selected(), ['Mario', 'Sora']);
  assert.match(picker.html, /min="1" max="2" step="1" value="2"/);
  assert.match(picker.html, /No periods have enough reported picks yet/);
  assert.doesNotMatch(picker.html, /NaN|undefined/);
  assert.equal(characterPicker(fixture({ roster: [] })), '<p>No characters available.</p>');
});
