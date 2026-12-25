import { ask } from './api.js';
import { clicked } from './buttons.js';
import { pick, saveSetting } from './dropdowns.js';
import { load } from './load.js';
import { newPage, once, say } from './page.js';
import { filterRows } from './parts.js';
import { press } from './replies.js';
import { followLink, openPath } from './router.js';
import { flip, saveSwitches } from './saving.js';
import { showMenu } from './views.js';

function changed(page, { target }) {
  if (target.dataset.setting) return saveSetting(page, target);
  if (target.dataset.picker) return pick(page, target);
  if (target.getAttribute('role') === 'switch') flip(page, target);
}

function pressReply(page, event) {
  const pressed = event.target.closest('[data-press]');
  if (pressed) once(pressed, () => press(page, pressed));
}

const logOut = (page) =>
  ask(page, '/api/logout', {}).then(
    () => page.win.location.replace('/'),
    (err) => say(page, err.message, true),
  );

const page = newPage(document, window);
const { $, doc, win } = page;

$('menu').onclick = () => showMenu(page, !$('layout').classList.contains('menu-open'));
$('saveall').onclick = () => saveSwitches(page);
$('view').onclick = (event) => clicked(page, event);
$('view').onchange = (event) => changed(page, event);
$('view').oninput = ({ target }) => {
  if ('filter' in target.dataset) filterRows(target);
};
$('view').onkeydown = ({ key }) => {
  if (key === 'Escape') page.out.querySelector('[data-act="cancel"]')?.click();
};
page.out.onclick = (event) => pressReply(page, event);
doc.addEventListener('click', (event) => {
  if (event.target.closest('[data-again]')) return load(page);
  const out = event.target.closest('[data-logout]');
  return out ? once(out, () => logOut(page)) : followLink(page, event);
});
win.addEventListener('popstate', () => openPath(page));
openPath(page, false);
