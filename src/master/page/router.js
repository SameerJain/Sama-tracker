import { load } from './load.js';
import { say } from './page.js';
import { drawSaveBar } from './switches.js';
import { arrive, showMenu } from './views.js';

// which page an address is for. a server's are /servers/<id>/<tab>, and a command's page goes on with its name
export function routeOf(path) {
  const [area, ...rest] = path.split('/').filter(Boolean);
  if (area !== 'servers' || !rest.length) return { area, tab: rest.join('/'), command: '' };
  const [id, tab = '', ...command] = rest;
  return { area: 'server', id, tab, command: command.join(' ') };
}

// shows what the address says. pages of one server share what the bot sent, so moving between them asks for nothing.
// moved is false for the first one, where the browser already put the keyboard at the top
export async function openPath(page, moved = true) {
  const { $, snap, win } = page;
  const route = routeOf(win.location.pathname);
  const current = route.id ?? route.area;
  Object.assign(page, { route, moved, open: '', home: 0, pressed: null, asking: null });
  page.out.innerHTML = '';
  say(page, '');
  showMenu(page, false);
  if (current === snap.current && !snap.loading && current !== 'servers') return arrive(page);
  page.snap = { current, loading: true };
  page.staged.clear();
  drawSaveBar(page);
  $('nav').innerHTML = '';
  $('view').innerHTML = '<p class="mute">Loading…</p>';
  await load(page);
}

export function go(page, path) {
  page.win.history.pushState(null, '', path);
  return openPath(page);
}

// a plain click on a link to one of these pages opens it without loading the whole site again. one meant for a new tab
// stays the browser's
export function followLink(page, event) {
  const path = event.target.closest('a')?.getAttribute('href') ?? '';
  const isPlain = !event.button && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
  if (!isPlain || !/^\/(servers|account|admin)\b/.test(path)) return;
  event.preventDefault();
  return go(page, path);
}
