import { markup } from './markup.js';
import { sections } from './page.js';
import { button } from './parts.js';
import { activity, feedback, questions } from './sections/history.js';
import { matchmaking, organizers, pings, socialLinks } from './sections/people.js';
import { autoPosts, channels, features, funLimits } from './sections/settings.js';
import { emergency, heading, pauseServer, readyCheck } from './sections/status.js';
import { checks, forcePost, serverData } from './sections/tools.js';
import {
  archivedTournaments,
  savedList,
  slippiWatchlist,
  trackedPlayers,
  trackedTournaments,
  untrackedTournaments,
} from './sections/tracking.js';
import { usageTotals } from './sections/usage.js';
import { showStaged } from './switches.js';

// what's set up in this server from top to bottom, each part with what it means and the buttons that change it
const PARTS = [
  heading,
  emergency,
  pauseServer,
  readyCheck,
  usageTotals,
  features,
  channels,
  funLimits,
  autoPosts,
  trackedPlayers,
  trackedTournaments,
  untrackedTournaments,
  archivedTournaments,
  pings,
  organizers,
  savedList,
  slippiWatchlist,
  socialLinks,
  matchmaking,
  questions,
  feedback,
  activity,
  forcePost,
  checks,
  serverData,
];

// the sidebar: the overview, then every command in its group
export function drawNav({ $, snap, open }) {
  const item = (name, label) => button(label, { class: 'item', 'data-open': name, 'aria-current': open === name && 'page' });
  const areas = [...new Set(snap.commands.map(({ area }) => area))];
  const commandsIn = (area) => snap.commands.filter((command) => command.area === area);
  $('nav').innerHTML = markup`
    ${item('', 'Overview')}
    ${areas.map(
      (area) => markup`
      <h3>${area}</h3>
      ${commandsIn(area).map(({ name }) => item(name, `/${name}`))}`,
    )}`;
}

// on a phone the command list folds away behind the Commands button
export function showMenu({ $ }, on) {
  $('layout').classList.toggle('menu-open', on);
  $('menu').setAttribute('aria-expanded', String(on));
}

export function drawOverview(page) {
  page.$('view').innerHTML = markup`${PARTS.map((part) => part(page))}`;
  sections(page)[page.home].append(page.out);
  showStaged(page);
}

export function openOverview(page) {
  page.open = '';
  page.out.innerHTML = '';
  drawNav(page);
  drawOverview(page);
}
