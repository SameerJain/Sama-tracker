// what a shared link shows. Discord and iMessage read these tags and won't show an svg, so a page's picture is a png:
// a small page of its numbers, screenshotted by a headless browser. the source stays out of the deployed folder and
// only gets rewritten when a number changed, so a png is only redone then
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { esc } from './page.mjs';

// on again, on the owner's word on 2026-12-01, after being off from 2026-11-03. false takes the tags and pictures
// back out, and web/index.html has the hub's tags by hand
export const LINK_PREVIEWS = true;

const SOURCES = fileURLToPath(new URL('../.previews/', import.meta.url));
const WIDTH = 1200, HEIGHT = 630;
// the laptop the scheduled refresh runs on has these. PREVIEW_BROWSER points at any other chromium
const BROWSERS = [
  process.env.PREVIEW_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];

const previewFile = (file) => `images/previews/${path.basename(file, '.html')}.png`;

// version changes the picture's address when its numbers do, since Discord keeps a picture by its address
export function previewTags({ title, description, siteName, siteUrl, file, version }) {
  const property = (name, value) => `<meta property="${name}" content="${esc(value)}">`;
  const tags = [`<meta name="description" content="${esc(description)}">`, property('og:type', 'website'), property('og:site_name', siteName), property('og:title', title), property('og:description', description)];
  // these have to be full addresses, and a series has none until it's deployed
  if (siteUrl) {
    tags.push(property('og:url', `${siteUrl}/${file === 'index.html' ? '' : file}`), property('og:image', `${siteUrl}/${previewFile(file)}?v=${encodeURIComponent(version)}`),
      property('og:image:width', WIDTH), property('og:image:height', HEIGHT), property('og:image:alt', `${title}. ${description}`), '<meta name="twitter:card" content="summary_large_image">');
  }
  return tags.join('');
}

// the numbers get shrunk to about a third in a Discord embed, so they stay big
export function previewPage({ name, sub, tiles, host, color, icon, source = 'All from start.gg' }) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
html,body{width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden}
body{background:${color};color:#fff;font-family:"Segoe UI",system-ui,sans-serif;padding:40px 52px 32px;display:flex;flex-direction:column}
header{display:flex;align-items:center;gap:26px}
img{width:96px;height:96px;flex:none;border-radius:2px;background:#fff;padding:8px}
h1{font-size:${name.length > 30 ? 46 : 68}px;line-height:1.05;font-weight:800}
p{font-size:30px;margin-top:6px}
.tiles{flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:26px 0 20px}
.tile{background:rgba(255,255,255,.15);border-radius:2px;padding:12px 28px;display:flex;flex-direction:column;justify-content:center}
.tile b{font-size:78px;line-height:1.05;font-weight:800}
.tile span{font-size:30px}
footer{display:flex;justify-content:space-between;font-size:25px}
</style></head><body>
<header>${icon ? `<img src="${icon}" alt="">` : ''}<div><h1>${esc(name)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div></header>
<div class="tiles">${tiles.map(([label, value]) => `<div class="tile"><b>${esc(value)}</b><span>${esc(label)}</span></div>`).join('')}</div>
<footer><span>${esc(host)}</span><span>${esc(source)}</span></footer>
</body></html>`;
}

export function savePreview(slug, file, html, dir = SOURCES) {
  const source = path.join(dir, slug, file);
  mkdirSync(path.dirname(source), { recursive: true });
  let saved = null;
  try { saved = readFileSync(source, 'utf8'); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  if (saved !== html) writeFileSync(source, html);
}

// makes the pictures whose numbers changed. a picture is never why a build or deploy fails: one that won't render
// logs, keeps the old png and gets tried again next time
// the same tiles a page's picture shows, whichever page it is
export const pageTiles = ({ nasb, shown, players, inPerson, crowd }) => (nasb
  ? [['Brackets', nasb.played.length], ['Players', players], ['Entries', nasb.entries], ['Biggest bracket', nasb.biggest?.entrants ?? '—']]
  : [['Events', shown.nights], ['Players', players], ['Sets', shown.sets.toLocaleString('en-US')], [inPerson ? 'Biggest in-person crowd' : 'Biggest crowd', crowd?.attendees ?? '—']]);

export const hubTiles = (bundle) => {
  const number = (value) => value.toLocaleString('en-US');
  return [['Players', `~${number(bundle.players.length)}`], ['Events', number(bundle.series.reduce((sum, s) => sum + s.nights, 0))], ['Head-to-heads', number(Object.keys(bundle.h2h).length)], ['Series', bundle.series.length]];
};

// every site's pictures, once they've all built
export function renderAllPreviews(registry, root, options) {
  for (const [slug, cfg] of Object.entries(registry)) renderPreviews(slug, path.join(root, cfg.outDir), options);
  renderPreviews('web-hub', path.join(root, 'web'), options);
}

export function renderPreviews(slug, outDir, { dir = SOURCES, browsers = BROWSERS, run = spawnSync } = {}) {
  const from = path.join(dir, slug);
  if (!existsSync(from)) return 0;
  const older = (png, source) => !existsSync(png) || statSync(png).mtimeMs < statSync(source).mtimeMs;
  const stale = readdirSync(from).filter((file) => file.endsWith('.html') && older(path.join(outDir, previewFile(file)), path.join(from, file)));
  if (!stale.length) return 0;
  const browser = browsers.find((each) => each && existsSync(each));
  if (!browser) {
    console.error(`[${slug}] previews: no browser found, ${stale.length} keep their old pictures`);
    return 0;
  }
  // its own profile, or an open Edge takes the job over and no picture comes back
  const profile = mkdtempSync(path.join(tmpdir(), 'series-preview-'));
  let made = 0;
  for (const file of stale) {
    const source = path.join(from, file), png = path.join(outDir, previewFile(file));
    mkdirSync(path.dirname(png), { recursive: true });
    run(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--force-device-scale-factor=1',
      `--user-data-dir=${profile}`, `--window-size=${WIDTH},${HEIGHT}`, `--screenshot=${png}`, pathToFileURL(source).href], { stdio: 'ignore', timeout: 60000 });
    if (older(png, source)) console.error(`[${slug}] previews: ${file} didn't render, keeping the old picture`);
    else made++;
  }
  // the browser can hold its profile for a moment after it quits. a leftover in the temp folder hurts nothing
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* left for the system */ }
  console.log(`[${slug}] previews: ${made} made`);
  return made;
}
