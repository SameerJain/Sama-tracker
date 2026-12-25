import { ask, getServer } from './api.js';
import { offerPeople } from './fields.js';
import { say } from './page.js';
import { arrive, draw, drawFrame, drawProblem } from './views.js';

// who's in the server, by their start.gg tag when the bot knows it and their discord name when it doesn't
function readPeople(page) {
  const { members, links = {}, players } = page.snap;
  page.people = new Map([
    ...members.map(({ id, name }) => [id, name]),
    ...Object.entries(links).map(([id, { tag }]) => [id, tag]),
    ...Object.values(players)
      .filter(({ discordId }) => discordId)
      .map(({ discordId, tag }) => [discordId, tag]),
  ]);
  offerPeople(page);
}

// asks the bot for what the open page shows and draws it, the first time and again after every change
export async function load(page) {
  const { route, win } = page;
  const { current, loading } = page.snap;
  page.loads += 1;
  const request = page.loads;
  // the server list is part of who they are
  const isList = route.area === 'servers';
  const me = page.me && !isList ? page.me : ask(page, '/api/me');
  const asked = isList ? me : route.id ? getServer(page, route.id) : ask(page, `/api/${route.area}`);
  // both are waited for below, one after the other
  asked.catch(() => {});
  try {
    page.me = await me;
    const snap = await asked;
    // a newer request is on its way, or already here
    if (request !== page.loads) return;
    page.snap = { ...snap, current };
  } catch (err) {
    if (request !== page.loads) return;
    if (err.status === 401) return win.location.replace(`/login?next=${encodeURIComponent(win.location.pathname)}`);
    // their admin tools went off while this was open. the top of the page says why, once it knows
    if (err.again) page.me = await ask(page, '/api/me').catch(() => page.me);
    if (page.me) drawFrame(page);
    return loading ? drawProblem(page, err.message) : say(page, err.message, true);
  }
  if (route.id) readPeople(page);
  drawFrame(page);
  if (loading) arrive(page);
  // a command's page has what they typed on it
  else if (!page.open) draw(page);
}
