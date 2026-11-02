import { multiline } from './charts.mjs';
import { esc } from './page.mjs';

const CSS = `
.character-picker{min-width:0;max-width:100%;color:var(--fg,#222);overflow-wrap:anywhere}
.character-picker *{box-sizing:border-box}
.character-picker .character-controls,.character-picker .character-legend{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 0}
.character-picker button,.character-picker input{font:inherit;color:inherit;background:var(--card,#fff);border:1px solid var(--line,#ddd);border-radius:3px;max-width:100%}
.character-picker button{padding:5px 9px;cursor:pointer;white-space:normal;text-align:left;overflow-wrap:anywhere}
.character-picker button:focus-visible,.character-picker input:focus-visible,.character-picker summary:focus-visible{outline:2px solid var(--accent,#2563eb);outline-offset:2px}
.character-picker .character-cap{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.character-picker input[type="number"]{width:5em;padding:4px 6px}
.character-picker details{border:1px solid var(--line,#ddd);padding:8px;min-width:0}
.character-picker summary{cursor:pointer}
.character-picker .character-search{display:block;margin:10px 0}
.character-picker input[type="search"]{display:block;width:100%;min-width:0;margin-top:4px;padding:6px}
.character-picker .character-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:4px;max-height:300px;overflow:auto}
.character-picker .character-choice{display:flex;align-items:center;gap:7px;min-width:0;padding:5px 3px;cursor:pointer}
.character-picker input[type="checkbox"]{flex:none;margin:0;accent-color:var(--accent,#2563eb)}
.character-picker .character-choice:has(input:disabled){opacity:.6;cursor:default}
.character-picker .character-swatch{display:inline-block;width:12px;height:12px;margin-right:6px;border:1px solid currentColor;vertical-align:middle}
.character-picker .character-chart{width:100%;min-width:0;overflow:hidden}
.character-picker .character-chart svg{display:block;width:100%;max-width:100%;height:auto}
.character-picker .character-mobile{display:none}
.character-picker [hidden]{display:none!important}
@media(max-width:640px){.character-picker .character-desktop{display:none}.character-picker .character-mobile{display:block}.character-picker input{font-size:16px}}
`;

// this function is embedded in the fragment; keep it independent of module imports
function wirePicker(root, initial) {
  const choices = Array.from(root.querySelectorAll('input[type="checkbox"]'));
  const groups = Array.from(root.querySelectorAll('.character-series'));
  const byName = new Map(choices.map((input) => [input.value, input]));
  const capInput = root.querySelector('[data-role="cap"]');
  const search = root.querySelector('[data-role="search"]');
  const status = root.querySelector('[data-role="status"]');
  const legend = root.querySelector('[data-role="legend"]');
  const clear = root.querySelector('[data-role="clear"]');
  const restore = root.querySelector('[data-role="restore"]');
  const noMatches = root.querySelector('[data-role="no-matches"]');
  const chosen = new Set(initial);
  let cap = choices.length;

  function render(notice = '') {
    const full = chosen.size >= cap;
    for (const input of choices) {
      input.checked = chosen.has(input.value);
      input.disabled = full && !input.checked;
    }
    for (const group of groups) {
      const visible = chosen.has(group.dataset.character);
      group.setAttribute('display', visible ? 'inline' : 'none');
      group.setAttribute('aria-hidden', String(!visible));
    }
    status.textContent = `${chosen.size} of ${choices.length} characters selected. Limit: ${cap}.`
      + (full ? ' Limit reached. Uncheck a character or raise the limit to select another.' : '')
      + (notice ? ` ${notice}` : '');
    legend.replaceChildren();
    for (const name of chosen) {
      const button = root.ownerDocument.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', `Remove ${name} from the chart`);
      const swatch = root.ownerDocument.createElement('span');
      swatch.className = 'character-swatch';
      swatch.style.background = byName.get(name).dataset.color;
      swatch.setAttribute('aria-hidden', 'true');
      const label = root.ownerDocument.createElement('span');
      label.textContent = name;
      button.append(swatch, label);
      button.addEventListener('click', () => {
        const index = Array.from(chosen).indexOf(name);
        chosen.delete(name);
        render();
        (legend.children[Math.min(index, legend.children.length - 1)] ?? clear).focus();
      });
      legend.append(button);
    }
    if (!chosen.size) legend.textContent = 'No characters selected. Choose characters below.';
  }

  for (const input of choices) input.addEventListener('change', () => {
    if (input.checked && chosen.size < cap) chosen.add(input.value);
    else chosen.delete(input.value);
    render();
  });

  function changeCap(event) {
    // leave an empty field alone while someone types its replacement
    if (event.type === 'input' && capInput.value === '') return;
    const value = capInput.value === '' ? cap : Number(capInput.value);
    const previous = cap;
    cap = Math.max(1, Math.min(choices.length, Number.isFinite(value) ? Math.trunc(value) : cap));
    capInput.value = String(cap);
    if (cap === previous) return;
    const removed = Array.from(chosen).slice(cap);
    for (const name of removed) chosen.delete(name);
    render(removed.length ? `Limit lowered; removed the most recently selected: ${removed.join(', ')}.` : '');
  }
  capInput.addEventListener('input', changeCap);
  capInput.addEventListener('change', changeCap);

  search.addEventListener('input', () => {
    const query = search.value.trim().toLocaleLowerCase();
    let matches = 0;
    for (const input of choices) {
      const match = input.value.toLocaleLowerCase().includes(query);
      input.closest('label').hidden = !match;
      if (match) matches++;
    }
    noMatches.hidden = matches > 0;
  });
  clear.addEventListener('click', () => {
    chosen.clear();
    render('Selection cleared.');
  });
  restore.addEventListener('click', () => {
    const raised = cap < initial.length;
    if (raised) cap = initial.length;
    capInput.value = String(cap);
    chosen.clear();
    for (const name of initial) chosen.add(name);
    render(`Initial selection restored.${raised ? ` Limit raised to ${cap} to fit it.` : ''}`);
  });
  render();
}

export function characterPicker({ roster, characters, periods, labels, selected = [] }) {
  const names = [...new Set(roster)];
  if (!names.length) return '<p>No characters available.</p>';
  const byName = new Map(characters.map((character) => [character.name, character]));
  const explicit = [...new Set(selected)].filter((name) => names.includes(name));
  const picks = (name) => byName.get(name)?.picks
    ?? Object.values(byName.get(name)?.shares ?? {}).reduce((sum, share) => sum + share, 0);
  const initial = explicit.length ? explicit : [...names].sort((a, b) => picks(b) - picks(a)).slice(0, 6);
  const series = names.map((name, i) => ({
    label: name,
    color: `hsl(${Math.round(i * 137.508 % 360)},65%,45%)`,
    points: periods.map((period) => byName.get(name)?.shares?.[period] ?? 0),
    visible: initial.includes(name),
  }));
  const colorOf = new Map(series.map((line) => [line.label, line.color]));
  const legend = initial.map((name) => `<button type="button" aria-label="${esc(`Remove ${name} from the chart`)}"><span class="character-swatch" style="background:${colorOf.get(name)}" aria-hidden="true"></span>${esc(name)}</button>`).join('');
  const options = [...names].sort((a, b) => a.localeCompare(b)).map((name) => `<label class="character-choice"><input type="checkbox" value="${esc(name)}" data-color="${colorOf.get(name)}"${initial.includes(name) ? ' checked' : ''}><span>${esc(name)}</span></label>`).join('');
  // '<' also covers mixed-case closing script tags and HTML comment openers
  const json = JSON.stringify(initial).replace(/[<>&\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const axisLabels = periods.map((period, i) => labels?.[i] ?? String(period));
  return `<div class="character-picker"><style>${CSS}</style>
<h3>Characters over time</h3>
<p><small>Share of reported character picks in each period. Hover a dot to preview; click for the numbers. Characters without reported picks show 0%.</small></p>
<div class="character-controls"><label class="character-cap">Simultaneous character limit <input data-role="cap" type="number" min="1" max="${names.length}" step="1" value="${names.length}"></label><button data-role="clear" type="button">Clear selection</button><button data-role="restore" type="button">Restore initial selection</button></div>
<p><small>Choose a limit from 1 to ${names.length}. At the limit, only unchecked characters are disabled. Lowering the limit keeps the earliest selections and removes the most recent. Restoring raises the limit if needed to fit the initial selection.</small></p>
<p data-role="status" role="status" aria-live="polite" aria-atomic="true">${initial.length} of ${names.length} characters selected. Limit: ${names.length}.</p>
<div class="character-legend" data-role="legend" role="group" aria-label="Selected characters; activate a button to remove it">${legend}</div>
<details><summary>Choose characters (${names.length})</summary><label class="character-search">Search characters<input data-role="search" type="search" placeholder="Character name" autocomplete="off"></label><div class="character-options" role="group" aria-label="Characters">${options}</div><p data-role="no-matches" role="status" hidden>No matching characters.</p></details>
<div class="character-chart character-desktop" role="group" aria-label="Character shares over time">${multiline(series, axisLabels, { width: 900, height: 280 })}</div>
<div class="character-chart character-mobile" role="group" aria-label="Character shares over time">${multiline(series, axisLabels, { width: 380, height: 260 })}</div>
${periods.length ? '' : '<p>No periods have enough reported picks yet.</p>'}
<script>(${wirePicker.toString()})(document.currentScript.parentElement, ${json});</script></div>`;
}
