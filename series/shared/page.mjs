// the page shell every series shares: css, cards, tables and the browser js
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openLinksInNewTabs } from './browser-links.mjs';

// starts every inline script the builder writes. tags are saved before this build picks it, so a script that slipped into
// a page through one can't carry it, and only a script that does gets a hash in the page's policy. withPolicy strips it
export const TRUSTED = `/*${randomBytes(16).toString('hex')}*/`;

// vercel web analytics on plain html, which has no package to install: its queue, then its script. vercel only serves
// that path once analytics is enabled on the project and it's deployed again. the page's policy has to allow both
export const ANALYTICS_PATH = '/_vercel/insights/';
export const ANALYTICS_TAGS = `<script>${TRUSTED}window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };</script><script defer src="${ANALYTICS_PATH}script.js"></script>`;

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export { dstr } from './compute.mjs';
export const trunc = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
// a spreadsheet runs a cell starting with one of these as a formula, and a tag can start with anything. a plain number stays as it is
const plainCell = (c) => { const text = String(c ?? ''); return /^[=@\t\r]|^[+-](?![\d.,]+%?$)/.test(text) ? `'${text}` : text; };
export const csv = (rows) => rows.map((r) => r.map((c) => `"${plainCell(c).replace(/"/g, '""')}"`).join(',')).join('\n');
// data going inside a <script>. <!-- would stop the next </script> closing it, so nothing in it can look like html
export const scriptJson = (value) => JSON.stringify(value).replace(/[<>&]|\p{Zl}|\p{Zp}/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
export const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`;
// the series' next event: its name, when and where, and a way to sign up. no link means no card, and one that's started
// comes off when the page opens, since a page can sit for two days between builds
export function nextEventCard(next, { now = Date.now() / 1000, tz = 'America/New_York', homeNames = {} } = {}) {
  if (!next?.slug || !(next.startAt > now)) return '';
  const at = next.startAt * 1000;
  const date = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(at);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(at);
  const address = next.venueAddress?.trim() || [next.city, next.addrState].filter(Boolean).join(', ');
  const known = homeNames[address.split(',')[0].trim()];
  const venue = next.venueName?.trim() || (known && known !== 'N/A' ? known : '');
  const where = next.isOnline ? 'Online' : [venue && `<b>${esc(venue)}</b>`, address && `<a href="https://www.google.com/maps/search/?api=1&amp;query=${esc(encodeURIComponent(address))}">${esc(address)}</a>`].filter(Boolean).join('<br>');
  const row = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  return `<div class="card nextevent" data-until="${Number(next.startAt)}"><h2>Next event</h2><p class="nextevent-name">${esc(next.name)}</p>`
    + `<dl class="nextevent-facts">${row('Date', esc(date))}${row('Time', esc(time))}${where ? row('Location', where) : ''}</dl>`
    + `<a class="nextevent-go" href="https://www.start.gg/${esc(next.slug)}">Register on start.gg</a></div>`;
}
// detail most readers skip, one click away
export const fold = (label, html) => `<details class="fold"><summary>${esc(label)}</summary>${html}</details>`;
// start.gg character icons, fetched once into series/shared/char-icons: game|name -> file.
// missing names (a new character, a rename) fall back to plain text, never a broken image
const CHAR_ICONS = (() => { try { return JSON.parse(readFileSync(new URL('./char-icons.json', import.meta.url), 'utf8')); } catch { return {}; } })();
export function charHead(game, name) {
  const file = CHAR_ICONS[`${game}|${name}`];
  return file ? `<img class="chead" src="images/chars/${esc(file)}" alt="" loading="lazy">` : '';
}

// a count of people is a best guess, so it always reads as one
export const aboutCount = (n) => `~${n.toLocaleString('en-US')}`;
export const PLAYER_COUNT_NOTE = 'The player count is a best guess. Some people make a new start.gg account for less serious events so those results don\'t touch their main account\'s stats, and unless we know it\'s them they count twice. When a TO types someone in as a guest they usually get a new id, so guests with the same name count as one person, and join the start.gg account that\'s played under that name if there is one. Two accounts with the same name only count as one person once we\'ve checked they never played on the same day. Otherwise they stay separate, since they could be two people. Someone who signed up and only ever got DQed doesn\'t count, unless they made a top 8, and a night someone only got DQed on doesn\'t count toward their events.';

export const CSS = [
  ':root{--bg:#fff;--fg:#222;--line:#ddd;--head:#f2f2f2;--headhov:#e2e2e2;--card:#fff}',
  'body.dark{--bg:#16181d;--fg:#e6e6e8;--line:#3a3f47;--head:#22262e;--headhov:#2c313a;--card:#1b1f26}',
  'body[data-view="all"]{--bg:#eaf0fb;--fg:#172b4d;--line:#bdcde6;--head:#dce7f7;--headhov:#cbdcf3;--card:#f7faff;--accent:#1e40af}',
  'body[data-view="all"].dark{--bg:#0c162b;--fg:#e0eafa;--line:#304566;--head:#1c2d49;--headhov:#283d5e;--card:#132039;--accent:#93b7ff}',
  'body[data-view="royale"]{--bg:#e9f7ff;--fg:#123651;--line:#acd7ee;--head:#d4efff;--headhov:#bde5fc;--card:#f5fcff;--accent:#0369a1}',
  'body[data-view="royale"].dark{--bg:#082438;--fg:#def5ff;--line:#28566e;--head:#153e56;--headhov:#1b506d;--card:#0e3046;--accent:#7dd3fc}',
  'body[data-view="melee"]{--bg:#f1eafa;--fg:#35204f;--line:#cfbae5;--head:#e7d9f5;--headhov:#d9c3ee;--card:#faf6ff;--accent:#7134b5}',
  'body[data-view="melee"].dark{--bg:#1d112e;--fg:#f0e3ff;--line:#53366e;--head:#3a224e;--headhov:#4b2e63;--card:#2a193d;--accent:#d0a3ff}',
  'body[data-view="sf6"]{--bg:#fdeef3;--fg:#4f1530;--line:#ecbdd0;--head:#fadbe7;--headhov:#f5c6d9;--card:#fff8fb;--accent:#b0185c}',
  'body[data-view="sf6"].dark{--bg:#260a18;--fg:#ffe1ee;--line:#6a2c48;--head:#431729;--headhov:#572036;--card:#321020;--accent:#ff8fc0}',
  'body[data-view="ultimate"]{--bg:#ecf6ee;--fg:#14361f;--line:#b4d8bd;--head:#d9eedf;--headhov:#c6e5cf;--card:#f7fcf8;--accent:#166534}',
  'body[data-view="ultimate"].dark{--bg:#0a1f12;--fg:#dcf5e3;--line:#2b5a3a;--head:#173a24;--headhov:#1f4a2f;--card:#102a1a;--accent:#86efac}',
  'body[data-view="rivals"]{--bg:#fdf3e3;--fg:#4a2e08;--line:#e9cf9f;--head:#fbe7c4;--headhov:#f7d9a3;--card:#fffaf0;--accent:#a8560a}',
  'body[data-view="rivals"].dark{--bg:#241505;--fg:#ffe9c7;--line:#6a4a1c;--head:#3f2a0e;--headhov:#523714;--card:#2e1d09;--accent:#fbbf6b}',
  'body[data-view="oneoffs"]{--bg:#fff6d5;--fg:#493b12;--line:#ddca86;--head:#f9eab5;--headhov:#f0da8a;--card:#fffcef;--accent:#87610a}',
  'body[data-view="oneoffs"].dark{--bg:#29220c;--fg:#fff1be;--line:#695a29;--head:#44391a;--headhov:#584a22;--card:#352c12;--accent:#f3d66c}',
  'body[data-view="nasb"]{--bg:#fff1e6;--fg:#5b2c0e;--line:#e8c39a;--head:#ffe0c2;--headhov:#ffd0a3;--card:#fffaf3;--accent:#c2410c}',
  'body[data-view="nasb"].dark{--bg:#231105;--fg:#ffddba;--line:#6b3d17;--head:#3d2410;--headhov:#4e2f14;--card:#2c1a0b;--accent:#fb923c}',
  'body[data-view] a,body[data-view] nav.side a.active{color:var(--accent)}',
  'body[data-view] .series-switch .pill{background:var(--accent)}',
  'body[data-view].dark .series-switch .pill{color:var(--bg)}',
  'body[data-view] .viewseg .on{background:#1e40af;border-color:#1e40af}',
  'body[data-view="royale"] .viewseg .on{background:#0369a1;border-color:#0369a1}',
  'body[data-view="melee"] .viewseg .on{background:#7134b5;border-color:#7134b5}',
  'body[data-view="sf6"] .viewseg .on{background:#b0185c;border-color:#b0185c}',
  'body[data-view="ultimate"] .viewseg .on{background:#166534;border-color:#166534}',
  'body[data-view="rivals"] .viewseg .on{background:#a8560a;border-color:#a8560a}',
  'body[data-view="oneoffs"] .viewseg .on{background:#87610a;border-color:#87610a}',
  'body[data-view="nasb"] .viewseg .on{background:#c2410c;border-color:#c2410c}',
  // override inline card accents only on UB views, keeping their view palettes
  'body[data-view] .card{border-top:1px solid var(--line)!important}',
  'body{font-family:Arial,Helvetica,sans-serif;max-width:1100px;margin:0 auto;padding:16px;color:var(--fg);background:var(--bg)}',
  'table{border-collapse:collapse;width:100%;font-size:13px;white-space:nowrap}',
  'th,td{border:1px solid var(--line);padding:4px 8px;text-align:left}',
  'th{background:var(--head)}',
  'th:hover{background:var(--headhov)}',
  'img{max-width:none;display:block}',
  'body.dark .scroll svg,body.dark .scroll img{filter:invert(0.88) hue-rotate(180deg)}',
  'body[data-view].dark .scroll svg{filter:none}',
  'body[data-view].dark svg text{fill:var(--fg)}',
  'body[data-view].dark svg line:not([class]){stroke:var(--line)}',
  '.card{background:var(--card);border:1px solid var(--line);border-radius:2px;padding:12px;margin:16px 0;overflow:hidden}',
  'small{color:#888}',
  '.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}',
  '.toggles{font-size:13px;margin:6px 0}',
  '.toggles label{margin-right:12px;white-space:nowrap}',
  'nav{font-size:14px;margin:8px 0;display:flex;flex-wrap:wrap;column-gap:12px}',
  'nav a{margin-right:12px}',
  '.pill{display:inline-block;padding:1px 8px;border-radius:2px;font-size:11px;color:#fff;white-space:nowrap}',
  '.pill.u{background:#4c78a8}',
  '.pill.m{background:#7c3aed}',
  '.pill.r{background:#8c564b}',
  '.pill.s{background:#9467bd}',
  '.pill.d{background:#2ca02a}',
  '.pill.onw{background:#0e7c7b}',
  '.pill.off{background:#555}',
  '#toolbar{position:fixed;top:10px;left:10px;z-index:70;display:flex;gap:6px}',
  '#toolbar button{font-size:13px;padding:4px 10px;border:1px solid var(--line);border-radius:2px;background:var(--card);color:var(--fg);cursor:pointer}',
  'body.nav-hidden nav{display:none}',
  'rect.clickable:hover{opacity:.7}',
  '.dot{cursor:pointer}',
  '.dot:hover{stroke:var(--fg);stroke-width:2}',
  '#attended.hide-few tr[data-events="1"],#attended.hide-few tr[data-events="2"]{display:none!important}',
  '.matrix table{font-size:11px}',
  '.matrix th,.matrix td{padding:2px 4px}',
  '.matrix table tr>th:first-child{position:sticky;left:0;z-index:2}',
  '.matrix table tr:first-child th{position:sticky;top:0;z-index:1}',
  '.matrix table tr:first-child th:first-child{z-index:3}',
  '#linetip{position:fixed;z-index:80;pointer-events:none;background:var(--card);color:var(--fg);border:1px solid var(--line);border-radius:2px;padding:6px 8px;font-size:12px;line-height:1.5;display:none;box-shadow:0 2px 8px rgba(0,0,0,.25);white-space:pre-line;max-width:calc(100vw - 16px);box-sizing:border-box;overflow-wrap:anywhere}',
  '.matrix td{cursor:pointer}',
  '.matrix .hl-line{box-shadow:inset 0 0 0 100px rgba(255,196,0,.30)}',
  '.matrix td.hl-cell{box-shadow:inset 0 0 0 100px rgba(255,160,0,.55);outline:3px solid #e65100;outline-offset:-3px;font-weight:700}',
  '@media(min-width:641px){',
  'body{box-sizing:border-box;max-width:1308px;padding-left:208px}',
  'body.nav-hidden{padding-left:16px}',
  '#toolbar{left:max(10px,calc(50% - 646px))}',
  'nav.side{flex-direction:column;flex-wrap:nowrap;scrollbar-width:thin;position:fixed;left:max(8px,calc(50% - 646px));top:56px;width:150px;max-height:calc(100vh - 72px);overflow:hidden auto;box-sizing:border-box;background:var(--card);border:1px solid var(--line);border-radius:2px;padding:10px 12px}',
  'nav.side a{display:block;margin:0 0 8px;flex:none}',
  'nav.side .navhead{flex:none}',
  'nav.side a.navtop{display:none}',
  '}',
  '@media(max-width:640px){',
  'body{padding:44px 8px 8px}',
  'h1{font-size:22px}',
  'table{font-size:12px}',
  'th,td{padding:3px 6px}',
  '.card{padding:8px;margin:12px 0}',
  '}',
].join('');

export function card(id, title, bodyHtml, accent) {
  return `<div class="card"${id ? ` id="${id}"` : ''}${accent ? ` style="border-top:4px solid ${accent}"` : ''}>${title ? `<h2>${title}</h2>` : ''}${bodyHtml}</div>`;
}

export function coverageNote(coverage) {
  const number = (n) => n.toLocaleString('en-US');
  const games = coverage.gamePercent == null
    ? '<p><b>Game coverage: unavailable</b>. No set scores saved.</p>'
    : `<p><b>Game coverage: ${coverage.gamePercent.toFixed(1)}%</b>. ${number(coverage.reportedGames)} of ${number(coverage.games)} scored games have both characters reported.</p>`;
  const sets = coverage.setPercent == null
    ? '<p><b>Set coverage: unavailable</b>. No finished sets saved.</p>'
    : `<p><b>Set coverage: ${coverage.setPercent.toFixed(1)}%</b>. Only ${number(coverage.fullSets)} of ${number(coverage.sets)} sets have both characters reported for every game.</p>`;
  return `<div class="coverage"><p><b>Character reporting is VERY THIN, so don't read too much into these numbers.</b></p>${games}${sets}</div>`;
}
// a header's class carries to its whole column on phones: <th class="lo">
// hides the column under 640px, <th class="tx"> is a name column that wraps
// and breaks a long tag if it must, and <th class="wr"> wraps at spaces
// only. the rest stay on one line, so dates and scores never break
export function scrollTable(headersHtml, rowsHtml, full, attrs = '') {
  const heads = headersHtml.match(/<th\b[^>]*>/g) ?? [];
  const cols = heads.flatMap((th, i) => {
    const cls = (th.match(/class="([^"]*)"/)?.[1] ?? '').split(/\s+/);
    return ['lo', 'tx', 'wr'].filter((k) => cls.includes(k)).map((k) => `${k}-${i + 1}`);
  });
  let a = attrs;
  if (cols.length) a = /class="/.test(a) ? a.replace('class="', `class="${cols.join(' ')} `) : `${a} class="${cols.join(' ')}"`.trim();
  return `<div class="scroll"><table${full ? ' data-full="1"' : ''}${a ? ' ' + a : ''}><tr>${headersHtml}</tr>${rowsHtml}</table></div>`;
}
// the column rules scrollTable's classes point at, for up to 16 columns
const nthRule = (cls, rule) => Array.from({ length: 16 }, (_, i) => `.${cls}-${i + 1} tr>:nth-child(${i + 1})`).join(',') + `{${rule}}`;

// every viewer links every other viewer, generated from the registry so a new
// series only needs its series.json entry (plus its url) to join the switcher
export function seriesSwitcher(current, registry, hub) {
  const links = Object.entries(registry).map(([slug, reg]) => {
    const label = esc(reg.switchLabel ?? reg.short ?? reg.name ?? slug);
    if (slug === current) return `<span class="pill u">${label}</span>`;
    return `<a class="series-link" href="${esc(reg.url || `../${reg.outDir}/index.html`)}">${label}</a>`;
  });
  if (hub) {
    const label = esc(hub.short ?? hub.title ?? 'Hub');
    const href = hub.url || (hub.outDir ? `../${hub.outDir}/index.html` : null);
    if (href && current === '__hub__') links.push(`<span class="pill s">${label}</span>`);
    else if (href && hub.linked === false) { /* hidden from series pages */ }
    else if (href) links.push(`<a class="series-link hub-link" href="${esc(href)}">${label}</a>`);
  }
  return `<p class="series-switch">More: ${links.join(' · ')}</p>`;
}

// a live search box above a big table. the table needs the matching id
export function filterInput(id, tableId, placeholder) {
  return `<p class="filterrow"><input class="tablefilter" id="${id}" data-table="${tableId}" type="search" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}"></p>`;
}

// the menu marks the card being read and keeps that link in view, up and down on a computer and sideways on a phone
export const CLIENT_JS_NAV = `if ('IntersectionObserver' in window) {
  const nav = document.querySelector('nav.side');
  const links = new Map([...nav.querySelectorAll('a')].map((a) => [a.getAttribute('href').slice(1), a]));
  const reveal = (a) => {
    if (nav.scrollHeight > nav.clientHeight + 1) nav.scrollTop = a.offsetTop - (nav.clientHeight - a.offsetHeight) / 2;
    if (nav.scrollWidth > nav.clientWidth + 1) nav.scrollLeft = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
  };
  const watcher = new IntersectionObserver((seen) => {
    for (const entry of seen) {
      if (!entry.isIntersecting) continue;
      links.forEach((a) => a.classList.remove('active'));
      const link = links.get(entry.target.id);
      if (link) {
        link.classList.add('active');
        reveal(link);
      }
    }
  }, { rootMargin: '-15% 0px -75% 0px' });
  document.querySelectorAll('.card[id]').forEach((c) => watcher.observe(c));
}`;


// on top of the base css: the switcher, footer, search boxes and the phone rules. on a phone the line
// charts swap to a compact svg and low-value columns drop. the matchup matrix is the one thing left
// to scroll sideways
export const CSS_EXTRA = [
  // nothing behind a popup moves, and a scroll that reaches the end of its list stops there
  'html{scrollbar-gutter:stable}',
  'html.popup-open,html.popup-open body{overflow:hidden}',
  '#winmodal{touch-action:none}',
  '#winmodal>div{overscroll-behavior:contain;touch-action:pan-y}',
  '.series-switch{font-size:13px;margin:6px 0 0;color:#888}',
  '.pagehead h1{font-weight:600;font-size:30px;line-height:1.2;margin:8px 0 4px}',
  '.lede{font-size:15px;margin:0;color:#666}',
  'body.dark .lede{color:#aaa}',
  '.viewswitch{background:var(--card);border:1px solid var(--line);border-radius:2px;padding:12px 14px;margin:14px 0}',
  '.viewrow{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:0 0 8px}',
  '.viewlabel{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#888;width:56px;flex:none}',
  '.viewseg{display:flex;flex-wrap:wrap;gap:6px;flex:1 1 auto}',
  '.viewseg a,.viewseg span{display:block;font-size:13px;padding:6px 12px;border:1px solid var(--line);border-radius:2px;color:var(--fg);text-decoration:none;line-height:1.25}',
  '.viewseg a:hover{border-color:#4c78a8;background:var(--head)}',
  '.viewseg .on{background:#4c78a8;border-color:#4c78a8;color:#fff;font-weight:600}',
  '.viewseg small{display:block;font-size:11px;font-weight:400}',
  '.viewseg .on small{color:#e6edf5}',
  '.viewtiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:8px;margin:12px 0 8px}',
  '.viewtile{font:inherit;text-align:left;color:var(--fg);background:var(--card);border:1px solid var(--line);border-radius:2px;padding:8px 10px;min-width:0}',
  'button.viewtile{cursor:pointer}button.viewtile:hover{background:var(--head)}',
  '.viewtile span{display:block;font-size:12px;color:var(--fg)}',
  '.sourcecell{font:inherit;color:var(--accent,#286297);background:none;border:0;padding:0;text-decoration:underline;text-underline-offset:2px;cursor:pointer}',
  '.clickable:focus-visible,.sourcecell:focus-visible{outline:2px solid var(--accent,#286297);outline-offset:3px}',
  '.viewtile b{display:block;font-size:15px;overflow-wrap:anywhere}',
  '.numbertiles .viewtile b{font-size:22px}',
  '.viewnote{font-size:14px;margin:8px 0 4px}',
  '.sectionhead{font-size:21px;margin:28px 0 -4px;padding-bottom:4px;border-bottom:2px solid var(--line)}',
  '.navtop{display:none}',
  '.morebars summary,.fold summary{cursor:pointer;font-size:13px;color:#4c78a8;padding:4px 0 10px}',
  '.navhead{display:block;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#888;margin:10px 0 6px}',
  'nav.side a.active{font-weight:700;color:#4c78a8}',
  '.navnow{font-size:12px;line-height:1.3;padding-bottom:8px;border-bottom:1px solid var(--line);color:var(--fg);text-decoration:none}',
  '.navnow small{display:block;font-size:10px;letter-spacing:.06em;text-transform:uppercase}',
  '.twocol{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:4px 24px}',
  'ul.plain{margin:6px 0;padding-left:18px;font-size:14px}',
  'ul.plain li{margin:0 0 5px}',
  '.swatch{display:inline-block;width:10px;height:10px;border-radius:2px}',
  '.swatch.round{border-radius:50%}',
  '.swatch.square{border-radius:0}',
  '.playbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:8px 0;font-size:13px}',
  '#runs-play,.playbtn{font:inherit;font-size:13px;padding:5px 16px;border:1px solid #f58518;border-radius:2px;background:#f58518;color:#fff;font-weight:600;cursor:pointer}',
  '#runs-slider,.playrange{flex:1 1 180px;min-width:120px}',
  '#runs-now,.playnow{flex:1 1 100%;min-height:1.4em}',
  '.playspeed{white-space:nowrap}',
  '.playspeed select{font:inherit;font-size:13px;padding:3px 4px;border:1px solid var(--line);border-radius:2px;background:var(--card);color:var(--fg)}',
  '.resetflag{display:inline-block;padding:0 8px;border-radius:2px;background:#e45756;color:#fff;font-size:12px;font-weight:600}',
  '.hub-link{font-weight:bold}',
  '.filterrow{margin:6px 0}',
  '.tablefilter{font:inherit;font-size:13px;padding:5px 10px;border:1px solid var(--line);border-radius:2px;background:var(--card);color:var(--fg);width:min(320px,100%);box-sizing:border-box}',
  // charts fill their card and shrink to it, so a phone never scrolls sideways to see one
  '.scroll{min-width:0;max-width:100%}',
  '.scroll svg{width:100%;max-width:100%;height:auto;display:block}',
  '.card,.viewswitch,.character-picker{min-width:0}',
  'input,select,button,textarea{max-width:100%}',
  '.switches{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}',
  '.switches .seg{margin:0}',
  '.seg-toggle{font:inherit;font-size:13px;padding:6px 14px;border:1px solid var(--line);border-radius:2px;background:var(--card);color:var(--fg);cursor:pointer}',
  '.seg-toggle.on{background:#f28e2b;border-color:#f28e2b;color:#fff;font-weight:600}',
  '.seg{display:inline-flex;border:1px solid var(--line);border-radius:2px;overflow:hidden;margin:6px 0}',
  '.seg button{font:inherit;font-size:13px;padding:6px 14px;border:0;background:var(--card);color:var(--fg);cursor:pointer}',
  '.seg button+button{border-left:1px solid var(--line)}',
  '.seg button.on{background:#f28e2b;color:#fff;font-weight:600}',
  '.bars{font-size:12px;margin:4px 0 12px}',
  '.bar{display:grid;grid-template-columns:var(--lw) minmax(0,1fr);align-items:center;column-gap:8px;margin:0 0 5px}',
  '.bar-l{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.bar-t{position:relative;display:flex;align-items:center;gap:6px;min-width:0}',
  '.bar-f{display:block;flex:none;height:18px;width:var(--w);min-width:2px;border-radius:2px}',
  '.bar-h{position:absolute;left:0;top:50%;transform:translateY(-50%);height:26px;width:max(var(--w),var(--hit,44px));border-radius:2px;cursor:pointer}',
  '.bar-h:hover{background:rgba(0,0,0,.08)}',
  '.bar-v{white-space:nowrap}',
  '.rostergrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;margin:10px 0}',
  '.rostergrid span{display:flex;align-items:center;gap:6px;font-size:14px}',
  '.rostergrid .chead{height:32px;margin:0}',
  '.chead{height:1.3em;width:auto;display:inline;vertical-align:-0.25em;margin-left:4px}',
  'body.dark .scroll img.chead{filter:none}',
  '.chart-narrow{display:none}',
  '.nw{white-space:nowrap}',
  'tr.few td{color:#888}',
  '.stat{font-size:15px}',
  '.coverage{border-left:3px solid var(--accent,#4c78a8);padding:2px 12px;margin:12px 0}',
  '.coverage p{margin:6px 0}',
  '.tally{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:2px 16px;margin:4px 0 8px}',
  '.tally dt{font-size:12px}',
  '.tally dd{font-size:18px;margin:0;font-variant-numeric:tabular-nums}',
  '.sumlist{border-collapse:collapse;margin:2px 0 6px;width:auto}',
  '.sumlist td{border:0;padding:2px 14px 2px 0;background:none;white-space:normal}',
  '.sumlist td:last-child{text-align:right;padding-right:0;font-variant-numeric:tabular-nums;white-space:nowrap}',
  '.sumlist .sumtotal td{border-top:1px solid var(--line);font-weight:600}',
  '.tally>div,.viewtile{display:flex;flex-direction:column;justify-content:space-between}',
  '.rowsbtn{font:inherit;font-size:13px;margin:0 0 6px;padding:4px 10px;border:1px solid var(--line);border-radius:2px;background:var(--card);color:var(--fg);cursor:pointer}',
  // the history box is long, so it runs tighter than other cards to fit more on a screen
  '#runs h2{margin:4px 0 6px}',
  '#runs h3{margin:10px 0 4px}',
  '#runs h4{margin:2px 0}',
  '#runs .playbar{margin:4px 0;gap:4px 12px}',
  '#runs th,#runs td{padding:1px 6px}',
  '#runs .bars{margin:2px 0 4px}',
  '#runs .bar{margin:0 0 2px}',
  '#runs .bar-f{height:14px}',
  '#runs .bar-h{height:16px}',
  '.picker{font:inherit;font-size:14px;padding:4px 8px;border:1px solid var(--line);border-radius:2px;background:var(--card);color:var(--fg);max-width:100%}',
].join('')
  + '@media (max-width:640px){' + [
    'body{padding:10px;overflow-x:clip}',
    'img{max-width:100%}',
    'h1{font-size:22px;margin:8px 0 4px}',
    '.card h2{font-size:18px}',
    '.card h3{font-size:16px}',
    '#toolbar{position:static;display:flex;gap:6px;margin:0 0 4px}',
    // a bar that stays at the top of the screen and scrolls sideways, since this page is long on a phone
    'nav.side,body.nav-hidden nav.side{display:flex;flex-wrap:nowrap;gap:2px;overflow-x:auto;position:sticky;top:0;z-index:40;margin:8px -10px;padding:4px 10px;background:var(--bg);border-bottom:1px solid var(--line);scrollbar-width:none}',
    'nav.side a{white-space:nowrap;flex:none;margin:0;padding:7px 8px;font-size:13px}',
    '.navhead,.navnow{display:none}',
    '.navtop{display:block;font-weight:600}',
    '#navtoggle{display:none}',
    '.card,.viewswitch{scroll-margin-top:46px}',
    '.viewswitch{padding:10px}',
    '.viewseg small{display:none}',
    '.viewseg a,.viewseg span{padding:7px 10px}',
    '.viewrow{gap:3px 12px}',
    '.viewtiles{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}',
    '.tally{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 12px}',
    // a last tile on its own takes the whole row instead of leaving two empty spaces beside it
    '.viewtiles>:last-child:nth-child(3n+1){grid-column:1/-1}',
    // iOS zooms the whole page in when a box under 16px is tapped, and stays zoomed
    '.playspeed select{font-size:16px}',
    '.rowsbtn,#toolbar button{padding:8px 12px}',
    '#misc-brackets th,#misc-brackets td{padding:3px 4px}',
    '#winmodal-x{padding:8px 14px!important}',
    '.viewtile{padding:5px 7px}',
    '.viewtile span{font-size:10px}',
    '.viewtile b{font-size:13px}',
    '.pagehead h1{font-size:23px}',
    '.viewlabel{width:100%}',
    '.sectionhead{font-size:19px;margin:20px 0 -2px}',
    '.card{padding:10px;margin:12px 0}',
    'table{font-size:12px}',
    'th,td{padding:3px 6px}',
    'th{white-space:normal}',
    '.matrix table th{white-space:nowrap}',
    '.wrap2 td:nth-child(2){white-space:normal;min-width:100px;overflow-wrap:anywhere}',
    '.matrix table{font-size:10px}',
    '.matrix th,.matrix td{padding:2px 3px}',
    '.tablefilter,.picker{font-size:16px}',
    '.bar{grid-template-columns:minmax(0,min(var(--lw),38%)) minmax(0,1fr)}',
    '.chart-wide{display:none}',
    '.chart-narrow{display:block}',
  ].join('')
  + nthRule('lo', 'display:none') + nthRule('tx', 'white-space:normal;overflow-wrap:anywhere;min-width:7em') + nthRule('wr', 'white-space:normal') + '}'
  // iOS only sends a tap to the page from something that looks clickable
  + '@media (pointer:coarse){svg:has(.dot){cursor:pointer}}'
  // and zooms the page into a box under 16px whatever the screen's width, so a phone on its side and an iPad need this too
  + '@media (pointer:coarse){.tablefilter,.picker,.playspeed select,.character-picker input,.character-picker select{font-size:16px}}'
  // a phone on its side doesn't blow the text up, and native controls and scrollbars follow dark mode
  + 'html{-webkit-text-size-adjust:100%;text-size-adjust:100%}body.dark{color-scheme:dark}'
  + '.nextevent{padding:18px 20px}.nextevent h2{margin:0;font-size:12px;letter-spacing:.08em;text-transform:uppercase;font-weight:600}'
  + '.nextevent-name{font-size:26px;line-height:1.25;font-weight:600;margin:6px 0 14px;overflow-wrap:anywhere}'
  + '.nextevent-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:12px 24px;margin:0 0 16px}.nextevent-facts dt{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#888}.nextevent-facts dd{margin:3px 0 0;font-size:16px;overflow-wrap:anywhere}'
  + 'a.nextevent-go,body[data-view] a.nextevent-go{display:inline-block;padding:9px 18px;font-weight:600;text-decoration:none;border-radius:2px;background:var(--accent,#4c78a8);color:var(--card)}';

export const MODAL_HTML = '<div id="winmodal" role="dialog" aria-modal="true" aria-labelledby="winmodal-title" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:90">'
  + '<div style="background:var(--card);color:var(--fg);width:min(520px,92vw);box-sizing:border-box;margin:8vh auto;padding:16px;border-radius:2px;max-height:76vh;overflow:auto">'
  + '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3 id="winmodal-title" style="margin:0"></h3>'
  + '<button id="winmodal-x" aria-label="close" style="font-size:16px;padding:2px 10px;border:1px solid var(--line);border-radius:2px;background:var(--card);color:var(--fg);cursor:pointer">✕</button></div>'
  + '<div id="winmodal-list" style="margin-top:8px"></div></div></div>';

// the click popup for a page's WININFO map: a bar or dot's X and Y, an optional mini chart,
// then its list, tournament links or plain names. the modal div has to stay outside any script block
export function clientModal(winInfo) {
  // the same tournament sits in hundreds of lists, so each link is written once and the lists hold its number
  const numbers = new Map(), table = [];
  const numbered = (link) => {
    const text = JSON.stringify(link);
    if (!numbers.has(text)) { numbers.set(text, table.length); table.push(link); }
    return numbers.get(text);
  };
  const compact = Object.fromEntries(Object.entries(winInfo).map(([key, { links, sets, ...info }]) => [key, {
    ...info,
    ...(links ? { links: links.map(numbered) } : {}),
    ...(sets ? { sets: sets.map((set) => [numbered(set.link), set.id, set.text]) } : {}),
  }]));
  return `<script>${TRUSTED}const WINLINKS = ${scriptJson(table)};
const WININFO = ${scriptJson(compact)};
let modalFrom = null;
// a finger can't land on a dot a few pixels wide, so on a touch screen a tap takes the nearest one
const TAP_PX = 24;
const nearestDot = (event) => {
  const svg = event.target.closest?.('svg');
  if (!svg || !matchMedia('(pointer:coarse)').matches) return null;
  let best = null, bestDist = TAP_PX;
  for (const dot of svg.querySelectorAll('.dot')) {
    const box = dot.getBoundingClientRect();
    if (!box.width) continue;
    const dist = Math.hypot(box.left + box.width / 2 - event.clientX, box.top + box.height / 2 - event.clientY);
    if (dist < bestDist) { bestDist = dist; best = dot; }
  }
  return best;
};
document.addEventListener('click', (event) => {
    const r = event.target.closest?.('.clickable, .dot') ?? nearestDot(event);
    if (!r || event.target.closest('a')) return;
    const info = WININFO[r.dataset.k];
    const x = r.dataset.x, y = r.dataset.y;
    const hasXY = x !== undefined || y !== undefined;
    if (!info && !hasXY) return;
    modalFrom = r;
    document.getElementById('winmodal-title').textContent = info ? info.title : (r.dataset.name || x || '');
    const list = document.getElementById('winmodal-list');
    list.innerHTML = '';
    const line = (text) => {
      const div = document.createElement('div');
      div.style.padding = '3px 0';
      div.textContent = text;
      list.appendChild(div);
    };
    if (hasXY && !info) line('X: ' + (x ?? '') + ' \\u00b7 Y: ' + (y ?? ''));
    if (r.dataset.name && hasXY && !info) line(r.dataset.name);
    if (info && info.items) list.insertAdjacentHTML('beforeend', info.items.map((t) => '<div style="padding:3px 0">' + t + '</div>').join(''));
    if (info && info.html) list.insertAdjacentHTML('beforeend', info.html);
    // from names other lists to show together, so a total's popup can't drift from the numbers beside it
    const links = info && (info.from ? info.from.flatMap((k) => WININFO[k]?.links ?? []) : info.links);
    if (links) {
      let html = '', lastG = undefined;
      for (const l of links.map((i) => WINLINKS[i])) {
        // links carrying a series group render under a colored series header, in first-seen order
        const g = l.g || null;
        if (g !== lastG) {
          lastG = g;
          if (g) html += '<div style="padding:6px 0 2px"><span class="swatch" style="background:' + l.c + '"></span> <b>' + l.g + '</b></div>';
        }
        // a link can bring others from the same row, like two tournaments that were one event
        const also = (l.also ?? []).map((a) => ' + <a href="' + a.u + '">' + a.n + '</a>').join('');
        html += '<div style="padding:3px 0' + (g ? ';margin-left:14px' : '') + '"><a href="' + l.u + '">' + l.n + '</a>' + also + ' <small>' + l.d + '</small></div>';
      }
      list.insertAdjacentHTML('beforeend', html);
    }
    // a set shares its event's link, and start.gg only opens a set under its event's path
    if (info && info.sets) list.insertAdjacentHTML('beforeend', info.sets.map(([i, id, text]) => {
      const l = WINLINKS[i];
      return '<div style="padding:3px 0"><a href="' + l.u + (id ? '/set/' + id : '') + '">' + l.n + '</a> <small>' + l.d + ' \\u00b7 ' + text + '</small></div>';
    }).join(''));
    document.getElementById('winmodal').style.display = 'block';
    document.documentElement.classList.add('popup-open');
    document.getElementById('winmodal-x').focus();
});
const closeModal = () => { document.getElementById('winmodal').style.display = 'none'; document.documentElement.classList.remove('popup-open'); modalFrom?.focus(); };
document.getElementById('winmodal-x').onclick = closeModal;
document.getElementById('winmodal').onclick = (e) => { if (e.target.id === 'winmodal') closeModal(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.getElementById('winmodal').style.display !== 'none') closeModal(); });</script>`;
}

// the browser js every page shares. no backticks in it, since it goes out inside a template literal.
// a cell's data-v, when it has one, sorts in place of its text, for cells
// like "57% 4/7" or a 13–13 record. makeSortable is global so a table built
// later in the browser (the matchup picker) can sort too
export const CLIENT_JS_SORT = `
const sortVal = (c) => (c.dataset.v !== undefined ? c.dataset.v : c.textContent.trim());
function makeSortable(t) {
  if (!t.rows.length) return;
  const head = t.rows[0];
  [...head.cells].forEach((th, i) => {
    th.style.cursor = 'pointer';
    th.title = 'click to sort';
    th.onclick = () => {
      const dir = th.dataset.dir === '1' ? -1 : 1;
      head.parentNode.querySelectorAll('th').forEach((h) => delete h.dataset.dir);
      th.dataset.dir = String(dir);
      const rows = [...t.rows].slice(1);
      const num = rows.every((r) => { const v = sortVal(r.cells[i]); return v === '' || /^-?[0-9.,%]+$/.test(v); });
      rows.sort((a, b) => {
        const x = sortVal(a.cells[i]), y = sortVal(b.cells[i]);
        if (!num) return x.localeCompare(y) * dir;
        const nx = x === '' ? -Infinity : parseFloat(x.replace(/,/g, ''));
        const ny = y === '' ? -Infinity : parseFloat(y.replace(/,/g, ''));
        return (nx - ny) * dir;
      });
      rows.forEach((r) => r.parentNode.appendChild(r));
      if (t._apply) t._apply();
    };
  });
}
document.querySelectorAll('table').forEach(makeSortable);`;

export const CLIENT_JS_UI = `
(${openLinksInNewTabs.toString()})();
// the next event comes off once it's started, since the page can be up to two days old
document.querySelectorAll('[data-until]').forEach((el) => { if (Number(el.dataset.until) * 1000 <= Date.now()) el.remove(); });
// chart layer toggles
document.querySelectorAll('.toggles input').forEach((cb) => {
  cb.onchange = () => document.querySelectorAll('.attchart .' + cb.dataset.t).forEach((el) => { el.style.display = cb.checked ? '' : 'none'; });
});
// matchup matrix: click a cell to highlight its whole row and column, with
// the clicked cell picked out stronger. clicking it again clears it. one
// delegated listener, so the generated full-roster matrix is covered too
document.addEventListener('click', (e) => {
  const td = e.target.closest ? e.target.closest('.matrix td') : null;
  if (!td) return;
  const table = td.closest('table');
  const wasCell = td.classList.contains('hl-cell');
  table.querySelectorAll('.hl-line, .hl-cell').forEach((c) => c.classList.remove('hl-line', 'hl-cell'));
  if (wasCell) return;
  const col = td.cellIndex;
  for (const row of table.rows) { if (row.cells[col]) row.cells[col].classList.add('hl-line'); }
  for (const c of td.parentNode.cells) c.classList.add('hl-line');
  td.classList.add('hl-cell');
});
// line hover: the tooltip only shows with the mouse right on a line. it snaps to the nearest point
// and reads out that point's date and value, using the axis scale the svg carries
const SNAP_PX = 6;
const lineTip = document.createElement('div');
lineTip.id = 'linetip';
document.body.appendChild(lineTip);
const hideSnap = (svg) => {
  lineTip.style.display = 'none';
  const dot = svg && svg.querySelector('.snapdot');
  if (dot) dot.style.display = 'none';
};
// the points a line is drawn through, whichever shape draws it
const geoPoints = (el) => {
  const tag = el.tagName.toLowerCase();
  if (tag === 'polyline') return el.getAttribute('points').trim().split(/\\s+/).map((pair) => { const a = pair.split(','); return { x: +a[0], y: +a[1] }; });
  if (tag === 'line') return [{ x: +el.getAttribute('x1'), y: +el.getAttribute('y1') }, { x: +el.getAttribute('x2'), y: +el.getAttribute('y2') }];
  if (tag === 'path') {
    const tokens = el.getAttribute('d').match(/[MHVL]|-?\\d+\\.?\\d*/g) || [];
    const pts = [];
    let cmd = '', x = 0, y = 0;
    for (let i = 0; i < tokens.length; i++) {
      if (/[MHVL]/.test(tokens[i])) { cmd = tokens[i]; continue; }
      if (cmd === 'M') { x = +tokens[i]; y = +tokens[++i]; }
      else if (cmd === 'H') x = +tokens[i];
      else if (cmd === 'V') y = +tokens[i];
      else continue;
      pts.push({ x, y });
    }
    return pts;
  }
  return [];
};
// nearest point on the drawn line to p, and how far away it is
const closestOnLine = (p, pts) => {
  let best = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    const dist = Math.hypot(p.x - q.x, p.y - q.y);
    if (!best || dist < best.dist) best = { ...q, dist };
  }
  return best;
};
document.querySelectorAll('svg .hit').forEach((el) => {
  el.addEventListener('mousemove', (e) => {
    const svg = el.closest('svg');
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    if (!el._pts) el._pts = geoPoints(el);
    const snap = closestOnLine(p, el._pts);
    // only when the mouse is on the line itself, not merely near it
    if (!snap || snap.dist > SNAP_PX) { hideSnap(svg); return; }
    const d = svg.dataset;
    const w = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width ? svg.viewBox.baseVal.width : svg.width.baseVal.value;
    const h = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.height ? svg.viewBox.baseVal.height : svg.height.baseVal.value;
    const px = (snap.x - +d.padl) / Math.max(1, w - +d.padl - +d.padr);
    const py = 1 - (snap.y - +d.padt) / Math.max(1, h - +d.padt - +d.padb);
    const xVal = +d.x0 + px * (+d.x1 - +d.x0);
    const yVal = Math.max(0, py * +d.ymax);
    const xDate = new Date(xVal * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    // the marker, snapped onto the line at that point
    let dot = svg.querySelector('.snapdot');
    if (!dot) {
      dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('class', 'snapdot');
      dot.setAttribute('r', '4.5');
      dot.setAttribute('fill', '#fff');
      dot.setAttribute('stroke', '#222');
      dot.setAttribute('stroke-width', '2');
      dot.style.pointerEvents = 'none';
      svg.appendChild(dot);
    }
    dot.setAttribute('cx', snap.x.toFixed(1));
    dot.setAttribute('cy', snap.y.toFixed(1));
    dot.style.display = '';
    lineTip.textContent = (el.dataset.series || 'line') + '\\nX: ' + xDate + '\\nY: ' + Math.round(yVal);
    lineTip.style.display = 'block';
    // the box sits beside the snapped point, flipping at the right/bottom edge
    const at = svg.createSVGPoint();
    at.x = snap.x; at.y = snap.y;
    const c = at.matrixTransform(svg.getScreenCTM());
    const tw = lineTip.offsetWidth, th = lineTip.offsetHeight;
    let lx = c.x + 16, ly = c.y + 16;
    if (lx + tw > window.innerWidth - 8) lx = c.x - tw - 16;
    if (ly + th > window.innerHeight - 8) ly = c.y - th - 16;
    lineTip.style.left = lx + 'px';
    lineTip.style.top = ly + 'px';
  });
  el.addEventListener('mouseleave', (e) => hideSnap(el.closest('svg')));
});
// chart dots preview their data on hover, the same lines a click would open,
// so nobody has to click to see what a dot is. the box follows the mouse and
// goes away when it leaves the dot. touch screens keep the click popup
document.querySelectorAll('svg .dot').forEach((d) => {
  const place = (e) => {
    const tw = lineTip.offsetWidth, th = lineTip.offsetHeight;
    let lx = e.clientX + 16, ly = e.clientY + 16;
    if (lx + tw > window.innerWidth - 8) lx = e.clientX - tw - 16;
    if (ly + th > window.innerHeight - 8) ly = e.clientY - th - 16;
    lineTip.style.left = lx + 'px';
    lineTip.style.top = ly + 'px';
  };
  d.addEventListener('mouseenter', (e) => {
    const lines = [];
    try { if (typeof WININFO !== 'undefined' && WININFO[d.dataset.k]) lines.push(WININFO[d.dataset.k].title); } catch (err) {}
    if (d.dataset.x !== undefined || d.dataset.y !== undefined) lines.push('X: ' + (d.dataset.x ?? '') + ' \u00b7 Y: ' + (d.dataset.y ?? ''));
    if (d.dataset.name) lines.push(d.dataset.name);
    if (!lines.length) {
      const t = d.querySelector('title');
      if (t) lines.push(t.textContent);
    }
    if (!lines.length) return;
    lineTip.textContent = lines.join('\\n');
    lineTip.style.display = 'block';
    place(e);
  });
  d.addEventListener('mousemove', (e) => { if (lineTip.style.display === 'block') place(e); });
  d.addEventListener('mouseleave', () => { lineTip.style.display = 'none'; });
});
// dark mode
const darkBtn = document.getElementById('darkbtn');
const setDark = (on) => { document.body.classList.toggle('dark', on); darkBtn.textContent = on ? 'Light' : 'Dark'; try { localStorage.setItem('dark', on ? '1' : '0'); } catch (e) {} };
try { if (localStorage.getItem('dark') === '1') setDark(true); } catch (e) {}
darkBtn.onclick = () => setDark(!document.body.classList.contains('dark'));
// sidebar show/hide
const navToggle = document.getElementById('navtoggle');
const setNav = (hidden) => { document.body.classList.toggle('nav-hidden', hidden); navToggle.textContent = hidden ? 'Menu' : 'Hide menu'; try { localStorage.setItem('navhidden', hidden ? '1' : '0'); } catch (e) {} };
try { if (localStorage.getItem('navhidden') === '1') setNav(true); } catch (e) {}
navToggle.onclick = () => setNav(!document.body.classList.contains('nav-hidden'));
// calendar vs academic year view (only on pages with the yearview radios)
document.querySelectorAll('input[name="yearview"]').forEach((r) => {
  r.onchange = () => {
    document.querySelectorAll('[data-yearview]').forEach((el) => { el.style.display = el.dataset.yearview === r.value ? '' : 'none'; });
  };
});
// searchable tables: an input.tablefilter narrows another table's rows live.
// clearing it hands back to that table's own show-all/less state, if it has one.
// the table is looked up on every input, since a view switch can point the box at another one
document.querySelectorAll('input.tablefilter').forEach((box) => {
  box.addEventListener('input', () => {
    const t = document.getElementById(box.dataset.table);
    if (!t) return;
    const q = box.value.trim().toLowerCase();
    if (!q && t._apply) { t._apply(); return; }
    [...t.rows].slice(1).forEach((r) => { r.style.display = (!q || r.textContent.toLowerCase().includes(q)) ? '' : 'none'; });
  });
});
// attended card: hide players with only 1-2 events (swap to the shorter 3+ chart, hide table rows)
const fewToggle = document.getElementById('fewtoggle');
if (fewToggle) {
  fewToggle.onchange = () => {
    document.getElementById('attended').classList.toggle('hide-few', fewToggle.checked);
    const all = document.getElementById('attp-all');
    const reg = document.getElementById('attp-regular');
    if (all) all.style.display = fewToggle.checked ? 'none' : '';
    if (reg) reg.style.display = fewToggle.checked ? '' : 'none';
  };
}
// table tools: show all/less toggle on long tables (click any header to sort)
document.querySelectorAll('.scroll > table').forEach((t) => {
  const n = t.rows.length - 1, LIMIT = 15;
  if (n <= 30 || t.hasAttribute('data-full')) return;
  let collapsed = true;
  const bar = document.createElement('div');
  const btn = document.createElement('button');
  btn.className = 'rowsbtn';
  btn.textContent = 'show all ' + n + ' rows';
  const apply = () => {
    btn.textContent = collapsed ? 'show all ' + n + ' rows' : 'show less';
    [...t.rows].slice(1).forEach((r, i) => { r.style.display = (!collapsed || i < LIMIT) ? '' : 'none'; });
  };
  t._apply = apply;
  btn.onclick = () => { collapsed = !collapsed; apply(); };
  bar.appendChild(btn);
  t.parentNode.insertBefore(bar, t);
  apply();
});`;
