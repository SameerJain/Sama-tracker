// the box at the top of a page: which view of the series this is, the options that change it, and its main numbers
import { topTiles } from './cards/numbers.mjs';
import { esc } from './page.mjs';

// the selected pill is tinted by game, so the events row reads at a glance. other rows stay blue
const TINTS = {
  all: '#1e40af', royale: '#0284c7', ultimate: '#166534', melee: '#7c3aed', sf6: '#b0185c', rivals: '#a8560a', oneoffs: '#b45309',
  nasb: '#c2410c',
};
export const tintOf = (view) => TINTS[view?.events];

// the options this view sets, one for each thing a view can change. a view without one, like melee, doesn't show its row
export function optionsOf({ cfg, view }) {
  const axes = Object.entries(cfg.viewAxes ?? {}).filter(([key]) => view?.[key] !== undefined);
  return axes.map(([key, { label, options }]) => ({
    key, label, options, chosen: options[view[key]].label, isDefault: Object.keys(options)[0] === view[key],
  }));
}

// a press changes one option and keeps the others
function optionRow({ key, label, options }, { cfg, view }) {
  const keepsOthers = (other) => Object.keys(cfg.viewAxes)
    .every((axis) => axis === key || other[axis] === undefined || view[axis] === undefined || other[axis] === view[axis]);
  const buttons = Object.entries(options).map(([value, option]) => {
    const text = `${esc(option.label)}${option.hint ? `<small>${esc(option.hint)}</small>` : ''}`;
    if (view[key] === value) {
      const tint = key === 'events' ? tintOf(view) : null;
      return `<span class="on"${tint ? ` style="background:${tint};border-color:${tint}"` : ''} aria-current="page">${text}</span>`;
    }
    return `<a href="${esc(cfg.views.find((other) => other[key] === value && keepsOthers(other)).file)}">${text}</a>`;
  });
  return `<div class="viewrow"><span class="viewlabel">${esc(label)}</span>`
    + `<div class="viewseg" role="group" aria-label="${esc(label)}">${buttons.join('')}</div></div>`;
}

// switching views always lands at the top of the next page, never mid-page
export function viewBox(page) {
  const { cfg, view, nasb } = page;
  return `<div class="viewswitch" id="viewswitch">${optionsOf(page).map((row) => optionRow(row, page)).join('')}`
    + `<div class="viewtiles">${topTiles(page)}</div>${view ? `<p class="viewnote">${esc(view.note)}</p>` : ''}`
    + `${!nasb && cfg.viewHelp ? `<p><small>${esc(cfg.viewHelp)}</small></p>` : ''}</div>`;
}
