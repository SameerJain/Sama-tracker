import { openCommand } from './command-page.js';
import { attributes, markup } from './markup.js';
import { commandOf, sections, serverName } from './page.js';
import { avatarOf, face, filterRows } from './parts.js';
import { data, profile, sessions } from './sections/account.js';
import { aiLimits, backup, developerStats, emergency, funPosts, log, retention } from './sections/controls.js';
import { activity, feedback, latestChanges, questions } from './sections/history.js';
import { matchmaking, organizers, pings, socialLinks } from './sections/people.js';
import { sentMessages, writeMessage } from './sections/announce.js';
import { commandFeatures, mostUsed, pickedSettings, postFeatures } from './sections/popular.js';
import { addServer, blockedServers, everyServer, myServers } from './sections/servers.js';
import { autoPosts, channels, features, funLimits, presets, replies } from './sections/settings.js';
import { heading, pauseServer, readyCheck } from './sections/status.js';
import { checks, commandList, forcePost, serverData } from './sections/tools.js';
import {
  archivedTournaments,
  savedList,
  slippiWatchlist,
  trackedPlayers,
  trackedTournaments,
  untrackedTournaments,
} from './sections/tracking.js';
import { botUsage, serverUsage } from './sections/usage.js';
import { users } from './sections/users.js';
import { showStaged } from './switches.js';

// every page of each area by the end of its address, with its parts from top to bottom. needs is what has to be in what the
// bot sent for the page to be there at all, since it only sends what this person can see
const TABS = {
  server: [
    { tab: '', name: 'Overview', parts: [heading, readyCheck, pauseServer, latestChanges] },
    { tab: 'features', name: 'Features', parts: [presets, features, replies, funLimits] },
    { tab: 'posts', name: 'Posts and channels', parts: [channels, autoPosts, forcePost] },
    { tab: 'players', name: 'Players', parts: [trackedPlayers, savedList, slippiWatchlist] },
    { tab: 'tournaments', name: 'Tournaments', parts: [trackedTournaments, untrackedTournaments, archivedTournaments] },
    { tab: 'pings', name: 'Pings', parts: [pings, matchmaking] },
    { tab: 'commands', name: 'Commands', parts: [commandList] },
    { tab: 'activity', name: 'Activity', parts: [activity], needs: 'activity' },
    { tab: 'questions', name: 'Questions', parts: [questions], needs: 'askHistory' },
    { tab: 'usage', name: 'Usage', parts: [serverUsage], needs: 'usage' },
    { tab: 'settings', name: 'Settings', parts: [organizers, socialLinks, serverData] },
  ],
  servers: [{ tab: '', name: 'Your servers', parts: [myServers, addServer] }],
  account: [{ tab: '', name: 'Your account', parts: [profile, sessions, data] }],
  admin: [
    { tab: '', name: 'Accounts', parts: [users] },
    { tab: 'servers', name: 'Servers', parts: [everyServer, blockedServers, checks] },
    { tab: 'features', name: 'Features', parts: [commandFeatures, postFeatures, pickedSettings], needs: 'popular' },
    { tab: 'usage', name: 'Usage', parts: [botUsage, mostUsed], needs: 'usage' },
    { tab: 'feedback', name: 'Feedback', parts: [feedback] },
    { tab: 'message', name: 'Message servers', parts: [writeMessage, sentMessages], needs: 'announcements' },
    { tab: 'controls', name: 'Controls', parts: [emergency, funPosts, aiLimits, retention, backup, developerStats], needs: 'emergency' },
    { tab: 'log', name: 'Log', parts: [log], needs: 'audit' },
  ],
};

const tabsFor = ({ route, snap }) => TABS[route.area].filter(({ needs }) => !needs || needs in snap);
const NOT_HERE = { name: 'Page not found', parts: [() => markup`<p>This page doesn't exist, or it isn't one you can open.</p>`] };

function openTab(page) {
  const { command, tab } = page.route;
  const found = tabsFor(page).find((each) => each.tab === tab);
  return found && (!command || (tab === 'commands' && commandOf(page, command))) ? found : NOT_HERE;
}

// on a phone the page list folds away behind the Menu button
export function showMenu({ $ }, on) {
  $('layout').classList.toggle('menu-open', on);
  $('menu').setAttribute('aria-expanded', String(on));
}

// what's worth knowing on every page
function notices({ me: { viewer, stopped, unsure }, route, snap, win }) {
  const again = `/login/start?again&next=${win.location.pathname}`;
  const setupIsOff = snap.level === 'to' && snap.settings.commandsOff.includes('setup');
  return [
    (snap.stopped ?? stopped) &&
      markup`The bot is stopped on every server, so nothing posts or answers.
        ${viewer.owner && markup` <a href="/admin/controls">Start it again</a>`}`,
    snap.serverOff &&
      markup`The bot's owner switched it off in this server, so nothing posts or answers and nothing here can change.
        ${viewer.owner && markup` <a href="/admin/servers">Switch it back on</a>`}`,
    viewer.recovery && 'You logged in with the recovery key. It lasts an hour.',
    viewer.locked && markup`${viewer.locked} <a href="${again}">Log in again</a>`,
    route.area === 'servers' && unsure && "Discord didn't answer about every server, so one can be missing here. Refresh in a minute.",
    setupIsOff &&
      'Setup is switched off here for TOs. Someone with Manage Server can change settings, or switch it back on under Features.',
  ].filter(Boolean);
}

const here = (on) => attributes({ 'aria-current': on && 'page' });

function drawNav(page) {
  const { $, route, snap } = page;
  const tabs = tabsFor(page);
  const base = route.id ? `/servers/${route.id}` : `/${route.area}`;
  // a page of its own has nothing to list
  $('layout').classList.toggle('alone', tabs.length < 2);
  $('menu').hidden = tabs.length < 2;
  $('nav').innerHTML = markup`
    ${route.id && markup`<p class="server">${face(snap.icon, snap.name)}<b>${snap.name}</b></p>`}
    ${tabs.map(({ tab, name }) => markup`<a href="${base}${tab && `/${tab}`}"${here(tab === route.tab)}>${name}</a>`)}`;
}

function drawAccount({ $, me: { viewer }, route }) {
  const isStaff = viewer.owner || viewer.admin;
  const area = (path, name, on) => markup`<a href="${path}"${here(on)}>${name}</a>`;
  $('account').innerHTML = markup`
    ${area('/servers', 'Your servers', route.area === 'servers')}
    ${isStaff && area('/admin', 'Admin', route.area === 'admin')}
    ${area('/account', markup`${face(avatarOf(viewer), viewer.name)}<span>${viewer.name}</span>`, route.area === 'account')}
    <button type="button" class="logout" data-logout>Log out</button>`;
}

// everything around the open page
export function drawFrame(page) {
  drawAccount(page);
  page.$('notices').innerHTML = markup`${notices(page).map((text) => markup`<p class="notice">${text}</p>`)}`;
}

// where the keyboard can stop
const STOPS = 'a, button, input, select, textarea, summary';
const nameOfStop = (stop) => stop?.getAttribute('aria-label') ?? stop?.textContent;

// drawing a page again would lose where the keyboard was, what was unfolded and what a list was narrowed to. each goes back
// by its place, since a page keeps its order. a pressed button that's gone, like a removed row's, leaves the keyboard at the
// answer
function keepPlace(page) {
  const { $, doc, pressed } = page;
  const all = (selector) => [...$('view').querySelectorAll(selector)];
  const unfolded = all('details').map(({ open }) => open);
  const typed = all('[data-filter]').map(({ value }) => value);
  const stops = all(STOPS);
  const last = stops.includes(doc.activeElement) ? doc.activeElement : pressed;
  const [place, name] = [stops.indexOf(last), nameOfStop(last)];
  return () => {
    page.pressed = null;
    all('details').forEach((each, i) => {
      each.open = Boolean(unfolded[i]);
    });
    all('[data-filter]').forEach((box, i) => {
      box.value = typed[i] ?? '';
      filterRows(box);
    });
    if (!last) return;
    const same = all(STOPS)[place];
    (nameOfStop(same) === name ? same : page.out).focus({ preventScroll: true });
  };
}

const heading1 = (name) => markup`<h1 tabindex="-1">${name}</h1>`;

// the open page from top to bottom, with the last answer back in the section it was in
export function draw(page) {
  const { $, out } = page;
  const { name, parts } = openTab(page);
  const putBack = keepPlace(page);
  $('view').innerHTML = markup`${heading1(name)}${parts.map((part) => part(page))}`;
  (sections(page)[page.home] ?? $('view')).append(out);
  showStaged(page);
  putBack();
}

// draws a page someone just came to, and puts them at its top
export function arrive(page) {
  const { $, doc, moved, route, win } = page;
  const found = openTab(page);
  const isCommand = route.command && found !== NOT_HERE;
  drawNav(page);
  if (isCommand) openCommand(page, route.command);
  else draw(page);
  doc.title = [isCommand ? `/${route.command}` : found.name, route.id && serverName(page), 'Sama-tracker'].filter(Boolean).join(' | ');
  if (!moved) return;
  win.scrollTo(0, 0);
  $('view').querySelector('h1').focus({ preventScroll: true });
}

// what's there instead when the bot didn't send what the page needs
export function drawProblem({ $, doc }, why) {
  $('layout').classList.toggle('alone', true);
  $('menu').hidden = true;
  doc.title = "Can't open this page | Sama-tracker";
  $('view').innerHTML = markup`
    ${heading1("Can't open this page")}
    <p role="alert">${why}</p>
    <div class="row"><button type="button" data-again>Try again</button><a class="button" href="/servers">Your servers</a></div>`;
}
