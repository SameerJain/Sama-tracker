import { act } from './api.js';
import { typed } from './fields.js';
import { load } from './load.js';
import { markup } from './markup.js';
import { answerIn, failed, once, tell } from './page.js';
import { button, withData } from './parts.js';
import { run } from './replies.js';
import { previewMessage } from './sections/announce.js';
import { applyPreset, previewPreset, previewTracking, trackPlayers } from './setup-buttons.js';

const PROGRESS_MS = 2000;

// Post now: the latest automatic post of the picked kind, sent in its channel
async function forcePost(page) {
  const { $, win, snap } = page;
  const type = $('force-type').value;
  const label = snap.switches[type];
  tell(page, `Posting ${label}...`);
  // the weekly ones look up every player, so this says how far along they are
  let posting = true;
  const timer = win.setInterval(async () => {
    const { sent, waiting } = await act(page, 'force-progress', { type }, snap.current).catch(() => ({}));
    if (posting && sent && page.snap.current === snap.current) {
      tell(page, `Posting ${label}... ${sent} of ${sent + waiting} start.gg lookups.`);
    }
  }, PROGRESS_MS);
  try {
    const { sent } = await act(page, 'force', { type });
    tell(page, sent ? `Posted ${label} in its channel.` : `Nothing to post for ${label} yet.`);
  } catch (err) {
    failed(page, err);
  } finally {
    posting = false;
    win.clearInterval(timer);
  }
  await load(page);
}

function download({ doc, win }, name, data) {
  const file = doc.createElement('a');
  file.href = win.URL.createObjectURL(new win.Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  file.download = name;
  file.click();
  win.URL.revokeObjectURL(file.href);
}

// are you sure, under the button that asked. it starts on Cancel, so a second Enter can't go through by accident
function confirmFirst(page, pressed, { ask, reason, act: action, ...values }) {
  page.asking = pressed;
  page.out.innerHTML = markup`
    <div class="confirm" role="alertdialog" aria-label="Are you sure?">
      <p>${ask}</p>
      ${reason && markup`<label class="field"><span>${reason}</span><input data-field="reason" maxlength="200"></label>`}
      <div class="row">
        ${button(pressed.textContent, { 'data-act': action, ...withData(values), 'data-confirmed': 'yes', class: 'danger' })}
        ${button('Cancel', { 'data-act': 'cancel' })}
      </div>
    </div>`;
  page.out.querySelector('[data-act="cancel"]').focus();
}

function cancel(page) {
  page.out.innerHTML = '';
  page.asking?.focus();
}

const copyText = (page, text) =>
  page.win.navigator.clipboard.writeText(text).then(
    () => true,
    () => false,
  );

// something only the website can do, with the boxes in its section. server is for a button about one server on a page
// about all of them
async function pageAction(page, action, pressed) {
  if (action === 'cancel') return cancel(page);
  if (pressed.dataset.ask) return confirmFirst(page, pressed, pressed.dataset);
  const { act: _, confirmed, server, ...values } = pressed.dataset;
  const boxes = [...(pressed.closest('section')?.querySelectorAll('[data-field]') ?? [])];
  const fields = Object.fromEntries(boxes.map((box) => [box.dataset.field, box.value]));
  const { route } = page;
  tell(page, 'Working...');
  const done = await act(page, action, { ...fields, ...values, confirmed: confirmed === 'yes' }, server);
  // that logged them out everywhere, here too
  if (action === 'delete-data') return page.win.location.replace(`/login?problem=${done.kept ? 'reminders' : 'deleted'}`);
  // its answer belongs to a page they left
  if (page.route !== route) return load(page);
  if (done.file) download(page, done.file, done.data);
  const copied = !done.copy || (await copyText(page, done.copy));
  await load(page);
  if (copied) return tell(page, done.said);
  // some browsers don't allow it
  tell(page, 'Your browser blocked the copy. Select the text below instead.');
  page.out.insertAdjacentHTML('beforeend', markup`<textarea readonly rows="12" aria-label="Server summary">${done.copy}</textarea>`);
}

function runCommand(page, name, pressed) {
  const { run: _, ...values } = pressed.dataset;
  return run(page, name, typed(page, name, values));
}

// what a button on the page does, by the data- attribute it has. each gets that attribute's value and the button
const BUTTONS = {
  run: runCommand,
  act: pageAction,
  force: forcePost,
  preset: previewPreset,
  applyPreset,
  preview: previewTracking,
  track: trackPlayers,
  announce: previewMessage,
};

export function clicked(page, event) {
  const pressed = event.target.closest('button');
  const kind = pressed && Object.keys(BUTTONS).find((each) => each in pressed.dataset);
  if (!kind) return;
  return once(pressed, async () => {
    answerIn(page, pressed);
    try {
      await BUTTONS[kind](page, pressed.dataset[kind], pressed);
    } catch (err) {
      failed(page, err);
    }
  });
}
