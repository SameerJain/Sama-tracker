import { commandOf } from './page.js';

// a flipped switch saves itself right away, see saving.js. until that lands it's staged, which only holds its place across
// redraws, so moving around mid-save never flips it back from an old snapshot

const isStandings = (page, post) => commandOf(page, 't-o standings').options.some(({ name }) => name === post);

// the three kinds of switch: whether one is on in the last snapshot, and the command that changes it
const KINDS = {
  settings: {
    isOn: ({ settings }, key) => Boolean(settings[key === 'set_colors' ? 'setColors' : key]),
    command: (page, key, on) => [isStandings(page, key) ? 't-o standings' : 't-o auto-posts', { [key]: on }],
  },
  group: {
    isOn: ({ settings }, key) => !settings.commandsOff.includes(key),
    command: (page, key, on) => ['t-o feature-select', { group: key, on }],
  },
  list: {
    isOn: ({ savedList }, key) => savedList.posts.includes(key),
    command: (page, key, on) => ['t-o saved-list settings', { [key]: on ? 'list' : 'everyone' }],
  },
};

// a switch as it was left
export function readSwitch(input) {
  const kind = Object.keys(KINDS).find((each) => input.hasAttribute(`data-${each}-switch`));
  const selector = `data-${kind}-switch`;
  const key = input.getAttribute(selector);
  return { id: `${kind}:${key}`, kind, key, selector: `[${selector}="${key}"]`, on: input.checked };
}

export const isSaved = ({ snap }, { kind, key, on }) => KINDS[kind].isOn(snap, key) === on;
export const commandFor = (page, { kind, key, on }) => KINDS[kind].command(page, key, on);

export function stage(page, entry) {
  page.staged.set(entry.id, entry);
  page.stagedFor = page.snap.current;
}

// what a switch or a dropdown says beside itself. there's none when its page isn't the open one anymore
export function note(input, text) {
  if (input) input.closest('.switch').querySelector('small').textContent = text;
}

// a saved list switch also says who its post covers
export function noteScope(input, { kind, on }) {
  if (kind !== 'list') return;
  input.closest('dd').querySelector('[data-scope]').textContent = on ? 'Only the saved list' : 'Everyone tracked';
}

// puts the staged switches back where they were left, after a page is drawn again
export function showStaged({ $, staged, saving }) {
  for (const entry of staged.values()) {
    const input = $('view').querySelector(entry.selector);
    if (!input) continue;
    input.checked = entry.on;
    note(input, saving ? 'Saving…' : 'Not saved yet.');
    noteScope(input, entry);
  }
}

export function drawSaveBar({ $, staged, saving }, problem = '') {
  $('savebar').hidden = staged.size === 0;
  $('saveall').disabled = saving || staged.size === 0;
  const waiting = staged.size ? 'Not saved. Press Retry save.' : '';
  $('savecount').textContent = problem || (saving ? 'Saving…' : waiting);
}
