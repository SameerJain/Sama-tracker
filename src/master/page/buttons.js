import { act } from './api.js';
import { openCommand } from './command-page.js';
import { typed } from './fields.js';
import { load } from './load.js';
import { markup } from './markup.js';
import { drawOverview, openOverview, showMenu } from './overview.js';
import { once, say, sections, tell } from './page.js';
import { button } from './parts.js';
import { run } from './replies.js';
import { applyPreset, previewPreset, previewTracking, trackPlayers } from './setup-buttons.js';

const PROGRESS_MS = 2000;

const CHECKED = {
  tournaments: 'Checked the tournaments.',
  reminders: 'Sent the registration reminders that were due, if any.',
  dms: 'Sent the 1-hour DMs that were due, if any.',
};

async function check(page, name) {
  tell(page, 'Checking...');
  await act(page, 'check', { name });
  tell(page, CHECKED[name]);
}

// Post now: the latest automatic post of the picked kind, sent in its channel
async function forcePost(page) {
  const { $, win, snap } = page;
  const type = $('force-type').value;
  const label = snap.switches[type];
  tell(page, `Posting ${label}...`);
  // the weekly ones look up every player, so this says how far along they are
  let posting = true;
  const timer = win.setInterval(async () => {
    const { sent, waiting } = await act(page, 'force-progress', { type }).catch(() => ({}));
    if (posting && sent) tell(page, `Posting ${label}... ${sent} of ${sent + waiting} start.gg lookups.`);
  }, PROGRESS_MS);
  try {
    const { sent } = await act(page, 'force', { type });
    tell(page, sent ? `Posted ${label} in its channel.` : `Nothing to post for ${label} yet.`);
  } catch (err) {
    tell(page, err.message, true);
  } finally {
    posting = false;
    win.clearInterval(timer);
  }
  await load(page, false);
}

const EMERGENCY_DONE = {
  kill: 'Bot killed. Nothing runs until you turn it back on.',
  restart: 'The bot is back on.',
  rollback: 'Rolling back. This page can stop working for a minute.',
  deploy: 'Deploying the latest version. This page can stop working for a minute.',
  'restart-service': 'Restarting the bot. This page can stop working for a minute.',
};

// the emergency section's buttons. kill and roll back open a question first, and only its confirm button sends them
async function pressEmergency(page, pressed) {
  const [, asked] = pressed.match(/^(.+)-open$/) ?? [];
  if (asked || pressed === 'cancel') {
    page.confirming = asked ?? '';
    return drawOverview(page);
  }
  const op = pressed.replace('-confirm', '');
  const server = page.snap.current;
  page.confirming = '';
  say(page, 'Working...');
  try {
    await act(page, 'emergency', { op, confirmed: true });
    if (page.snap.current !== server) return;
    say(page, EMERGENCY_DONE[op]);
  } catch (err) {
    say(page, err.message, true);
  }
  await load(page, false);
}

function download({ doc, win }, name, data) {
  const file = doc.createElement('a');
  file.href = win.URL.createObjectURL(new win.Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  file.download = name;
  file.click();
  win.URL.revokeObjectURL(file.href);
}

// something only this page can do, with the boxes in its section
async function pageAction(page, action, pressed) {
  const { ask, act: _, confirmed, ...values } = pressed.dataset;
  if (action === 'cancel') {
    page.out.innerHTML = '';
    return;
  }
  if (ask) {
    page.out.innerHTML = markup`
      <div class="confirm" role="alert">
        <p>${ask}</p>
        ${button(pressed.textContent, { 'data-act': action, 'data-confirmed': 'yes', class: 'danger' })} ${button('Cancel', {
          'data-act': 'cancel',
        })}
      </div>`;
    return;
  }
  const boxes = [...pressed.closest('section').querySelectorAll('[data-field]')];
  const fields = Object.fromEntries(boxes.map((box) => [box.dataset.field, box.value]));
  const { said, file, data, copy } = await act(page, action, { ...fields, ...values, confirmed: confirmed === 'yes' });
  if (file) download(page, file, data);
  const copied =
    !copy ||
    (await page.win.navigator.clipboard.writeText(copy).then(
      () => true,
      () => false,
    ));
  await load(page, false);
  if (copied) return tell(page, said);
  // some browsers only allow it from a page of its own
  tell(page, 'Your browser blocked the copy. Select the text below instead.');
  page.out.insertAdjacentHTML('beforeend', markup`<textarea readonly rows="12" aria-label="Server summary">${copy}</textarea>`);
}

function runCommand(page, name, pressed) {
  const { run: _, ...values } = pressed.dataset;
  return run(page, name, typed(page, name, values));
}

// what a button on the page does, by the data- attribute it has. each gets that attribute's value and the button
const BUTTONS = {
  run: runCommand,
  act: pageAction,
  emergency: pressEmergency,
  force: forcePost,
  check,
  preset: previewPreset,
  applyPreset,
  preview: previewTracking,
  track: trackPlayers,
};

export function clicked(page, event) {
  const pressed = event.target.closest('button');
  if (!pressed) return;
  const { open } = pressed.dataset;
  if (open !== undefined) {
    showMenu(page, false);
    page.win.scrollTo(0, 0);
    return open ? openCommand(page, open) : openOverview(page);
  }
  const kind = Object.keys(BUTTONS).find((each) => each in pressed.dataset);
  if (!kind) return;
  return once(pressed, async () => {
    // the answer goes in the section the button is in
    const home = pressed.closest('section');
    page.home = sections(page).indexOf(home);
    home.append(page.out);
    try {
      await BUTTONS[kind](page, pressed.dataset[kind], pressed);
    } catch (err) {
      tell(page, err.message, true);
    }
  });
}
