import { readFileSync, readdirSync } from 'node:fs';
import { extname } from 'node:path';
import { isMultiGuild, state } from '../store.js';
import { botPicture } from './bot.js';
import { callbackUrl, ownPage } from './discord-login.js';
import { siteUrl } from './guard.js';
import { escapeHtml } from './page/markup.js';

// the website's pages and files. every page is one layout with its own middle part. none of them has anything private in it:
// the ones for a logged in person ask for that once they're open

const FOLDER = new URL('./page/', import.meta.url);
const read = (name, encoding = 'utf8') => readFileSync(new URL(name, FOLDER), encoding);

// the page's own files by their address. a request only gets one by asking for exactly one of these, never by a path of
// its own
const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const FILES = new Map(readdirSync(FOLDER, { recursive: true })
  .filter((name) => TYPES[extname(name)])
  .map((name) => name.replaceAll('\\', '/'))
  .map((name) => [`/assets/${name}`, { type: TYPES[extname(name)], body: read(name, extname(name) === '.png' ? null : 'utf8') }]));

// the pages only run and look like the site's own files, and talk only to this host. pictures come from start.gg, discord
// and uploads shown as data. no other site can put one in a frame, where it could trick someone into pressing something
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "img-src 'self' https: data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
].join('; ');
const HEADERS = { 'content-security-policy': POLICY, 'referrer-policy': 'no-referrer' };

const LAYOUT = read('layout.html');
// only the pages that are the same for everyone belong in a search engine
const HIDDEN = '<meta name="robots" content="noindex,nofollow" />';
const page = (file, title, robots = HIDDEN) => LAYOUT.replace('<!-- title -->', () => title)
  .replace('<!-- robots -->', () => `${robots}${preview(title)}`)
  .replace('<!-- page -->', () => read(`${file}.html`));
const ABOUT = 'A Discord bot that posts Smash results, streams and match calls from start.gg and answers with stats.';
const PITCH = `<meta name="description" content="${ABOUT}" />`;

// what discord shows under a link to the site. it needs the picture's whole address, and can't show an svg
const preview = (title) => `
    <meta property="og:site_name" content="Sama-tracker" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${ABOUT}" />
    <meta property="og:image" content="${siteUrl()}/assets/preview.png" />
    <meta name="twitter:card" content="summary_large_image" />`;

const NAME = 'Sama-tracker';
const PAGES = {
  '/': page('home', `${NAME}: Smash results from start.gg in Discord`, PITCH),
  '/login': page('login', `Log in | ${NAME}`),
  '/login/help': page('login-help', `Trouble logging in | ${NAME}`),
  '/login/recovery': page('recovery', `Recovery key | ${NAME}`),
  '/privacy': page('privacy', `Privacy | ${NAME}`, ''),
  '/terms': page('terms', `Terms | ${NAME}`, ''),
};
const APP = page('app', NAME);
const MISSING = page('missing', `Page not found | ${NAME}`);

// why a login didn't work, by the word login.js sends the browser back with
const PROBLEMS = {
  cancelled: 'You said no on Discord, so nothing happened. Log in again when you want to.',
  expired: 'That login took too long or started in another browser. Try it again from here.',
  busy: 'A lot of people are logging in right now. Try again in a minute.',
  slow: 'That was a lot of tries. Wait 10 minutes, then try again.',
  discord: "Discord didn't finish the login. Try again, and if it keeps happening, Discord may be down.",
  starting: 'The bot is still starting. Try again in a minute.',
  off: "Logging in with Discord isn't set up on this bot yet. If you run it, open its app in Discord's Developer Portal and go to OAuth2. Put the client secret in DISCORD_CLIENT_SECRET where the bot is hosted, and add <code><!-- callback --></code> under Redirects.",
  secret: "Discord turned down the bot's client secret. If you run this bot, copy it again from OAuth2 in Discord's Developer Portal into DISCORD_CLIENT_SECRET where the bot is hosted.",
  blocked: "This account can't use the website. Ask in the support server if you think that's wrong.",
  deleted: "Your data is deleted and you're logged out everywhere.",
  reminders: "Your data is deleted and you're logged out everywhere. Discord didn't let the bot take the registration reminder role off you in every server, so ask a mod to take it off where you still have it.",
};

const APP_PATH = /^\/(servers|account|admin)(\/[\w-]+)*$/;

function pageAt(path) {
  if (Object.hasOwn(PAGES, path)) return { status: 200, html: PAGES[path] };
  return APP_PATH.test(path) ? { status: 200, html: APP } : null;
}

const ADD = '<a class="button primary" href="/login/add">Add to Discord</a>';

// /privacy has to say what the owner picked under Admin, Controls. a bot in one server has nothing to come back to
const keptFor = ({ days }) => (isMultiGuild()
  ? `the server's data is deleted after ${days} days, and the support server is where to ask for it sooner`
  : 'the support server is where to ask for its data to be deleted');

// CONTACT_EMAIL is for people who can't or won't use the support server
const byEmail = (address) => (address ? `, or email <a href="mailto:${escapeHtml(address)}">${escapeHtml(address)}</a>` : '');

function filledIn(html, query, loggedIn) {
  const [problem, next] = [query.get('problem'), query.get('next')];
  const picture = botPicture();
  return html
    .replace('<!-- account -->', () => (loggedIn ? '<a href="/servers">Your servers</a>' : '<a href="/login">Log in</a>'))
    .replace('<!-- bot-picture -->', () => (picture ? `<img src="${picture}" alt="" width="96" height="96" />` : ''))
    .replace('<!-- kept -->', () => keptFor(state.retention))
    .replaceAll('<!-- email -->', () => byEmail(process.env.CONTACT_EMAIL))
    // a single-server build has nowhere else to go
    .replace('<!-- add -->', () => (isMultiGuild() ? ADD : ''))
    .replace('href="/login/start"', () => (next ? `href="/login/start?next=${ownPage(next)}"` : 'href="/login/start"'))
    .replace('<!-- problem -->', () => (Object.hasOwn(PROBLEMS, problem ?? '') ? `<p class="problem" role="alert">${PROBLEMS[problem]}</p>` : ''))
    .replace('<!-- callback -->', () => escapeHtml(callbackUrl()));
}

const asPage = (status, html, query, loggedIn) => (
  { status, type: 'text/html; charset=utf-8', headers: HEADERS, text: filledIn(html, query, loggedIn) });

// the page or file at an address, or null
export function pageFor(path, query, loggedIn) {
  if (FILES.has(path)) return { status: 200, type: FILES.get(path).type, text: FILES.get(path).body };
  const found = pageAt(path);
  return found && asPage(found.status, found.html, query, loggedIn);
}

export const missingPage = (loggedIn) => asPage(404, MISSING, new URLSearchParams(), loggedIn);
