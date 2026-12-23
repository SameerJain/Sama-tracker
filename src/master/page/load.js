import { getSnapshot } from './api.js';
import { offer } from './fields.js';
import { markup } from './markup.js';
import { drawOverview, openOverview } from './overview.js';
import { inStorage, say, serverName } from './page.js';
import { options } from './parts.js';
import { drawSaveBar } from './switches.js';

function showPanel({ $ }) {
  for (const id of ['signin', 'intro']) $(id).hidden = true;
  for (const id of ['server', 'layout', 'menu', 'lock']) $(id).hidden = false;
}

function drawServers({ $, snap: { servers, current } }) {
  const choices = servers.length ? servers.map(({ id, name }) => [id, name]) : [['', 'This server']];
  $('guild').innerHTML = markup`${options(choices, current)}`;
  $('guild').value = current ?? '';
}

// who's in the server, by their start.gg tag when the bot knows it and their discord name when it doesn't
function readPeople(page) {
  const { members, links, players } = page.snap;
  page.people = new Map([
    ...members.map(({ id, name }) => [id, name]),
    ...Object.entries(links).map(([id, { tag }]) => [id, tag]),
    ...Object.values(players)
      .filter(({ discordId }) => discordId)
      .map(({ discordId, tag }) => [discordId, tag]),
  ]);
  offer(
    page,
    'people',
    [...page.people].map(([value, name]) => ({ name, value })),
  );
}

// asks the bot for the picked server and draws it. fresh is the first load or a new server, which goes back to the
// overview since its channels and roles differ
export async function load(page, fresh = true) {
  const { $ } = page;
  page.password = $('pw').value;
  inStorage(page, (storage) => storage.setItem('master_pw', page.password));
  page.loads += 1;
  const request = page.loads;
  if (fresh) say(page, 'Opening...');
  try {
    const snap = await getSnapshot(page, $('guild').value);
    // a newer request is on its way, or already here
    if (request !== page.loads) return;
    page.snap = snap;
  } catch (err) {
    if (request !== page.loads) return;
    $('signin').hidden = false;
    return say(page, err.message, true);
  }
  if (page.stagedFor !== page.snap.current) page.staged.clear();
  page.confirming = '';
  drawSaveBar(page);
  showPanel(page);
  drawServers(page);
  readPeople(page);
  if (fresh) {
    openOverview(page);
    say(page, `Opened ${serverName(page)}.`);
  } else if (!page.open) {
    drawOverview(page);
  }
}
