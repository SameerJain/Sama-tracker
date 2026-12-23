import { clicked } from './buttons.js';
import { pick, saveSetting } from './dropdowns.js';
import { load } from './load.js';
import { openOverview, showMenu } from './overview.js';
import { inStorage, newPage, once } from './page.js';
import { press } from './replies.js';
import { flip, saveSwitches } from './saving.js';

function changed(page, { target }) {
  if (target.dataset.setting) return saveSetting(page, target);
  if (target.dataset.picker) return pick(page, target);
  if (target.getAttribute('role') === 'switch') flip(page, target);
}

function pressReply(page, event) {
  const pressed = event.target.closest('[data-press]');
  if (pressed) once(pressed, () => press(page, pressed));
}

const page = newPage(document, window);
const { $ } = page;

$('pw').value = inStorage(page, (storage) => storage.getItem('master_pw')) ?? '';
$('pw').onkeydown = ({ key }) => {
  if (key === 'Enter') load(page);
};
$('load').onclick = () => load(page);
// forgets the password in this tab, for a shared phone or computer
$('lock').onclick = () => {
  inStorage(page, (storage) => storage.removeItem('master_pw'));
  page.win.location.reload();
};
$('guild').onchange = () => load(page);
$('menu').onclick = () => showMenu(page, !$('layout').classList.contains('menu-open'));
$('saveall').onclick = () => saveSwitches(page);
$('nav').onclick = (event) => clicked(page, event);
$('view').onclick = (event) => clicked(page, event);
$('view').onchange = (event) => changed(page, event);
page.out.onclick = (event) => pressReply(page, event);
// the browser's Back lands here instead of leaving the panel, since opening a command pushed a history entry
page.win.addEventListener('popstate', () => page.open && openOverview(page));
if ($('pw').value) load(page);
