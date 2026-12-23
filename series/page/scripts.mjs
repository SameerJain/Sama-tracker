// puts browser code and its data into a page. the code itself is in browser/, as real functions
import { randomBytes } from 'node:crypto';
import { chartTips } from './browser/chart-tips.mjs';
import { openLinksInNewTabs } from './browser/links.mjs';
import { highlightMatrix } from './browser/matchups.mjs';
import { followMenu } from './browser/menu.mjs';
import { wireControls } from './browser/page-controls.mjs';
import { wirePopup } from './browser/popup.mjs';
import { sortTables } from './browser/sort.mjs';
import { wireTables } from './browser/tables.mjs';

// starts every inline script the builder writes. tags are saved before this build picks it, so a script that slipped into
// a page through one can't carry it, and only a script that does gets a hash in the page's policy. withPolicy strips it
export const TRUSTED = `/*${randomBytes(16).toString('hex')}*/`;

// vercel web analytics on plain html, which has no package to install: its queue, then its script. vercel only serves
// that path once analytics is enabled on the project and it's deployed again. the page's policy has to allow both
export const ANALYTICS_PATH = '/_vercel/insights/';
export const ANALYTICS_TAGS = `<script>${TRUSTED}window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };`
  + `</script><script defer src="${ANALYTICS_PATH}script.js"></script>`;

// data going inside a <script>. <!-- would stop the next </script> closing it, so nothing in it can look like html.
// Zl and Zp are the two unicode line breaks, which would end a line of script
const escapeChar = (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`;
export const scriptJson = (value) => JSON.stringify(value).replace(/[<>&]|\p{Zl}|\p{Zp}/gu, escapeChar);

// a function goes in as its own source, so it can't use anything from the module around it. what it needs comes in as
// arguments: data as json, or another function
const inPage = (value) => (typeof value === 'function' ? `(${value})` : scriptJson(value));
export const call = (fn, ...args) => `(${fn})(${['document', 'window', ...args.map(inPage)].join(', ')});`;
export const inlineScript = (...lines) => `<script>${TRUSTED}${lines.join('\n')}</script>`;

export const PAGE_SCRIPTS = [
  inlineScript(call(sortTables)),
  inlineScript(call(openLinksInNewTabs), call(wireControls), call(highlightMatrix), call(wireTables)),
  inlineScript(call(followMenu)),
].join('\n');

// the lists behind a page's popups. the same tournament sits in hundreds of them, so each link is written once and the
// lists hold its number
export function popupScript(popups) {
  const numbers = new Map();
  const links = [];
  const numbered = (link) => {
    const text = JSON.stringify(link);
    if (!numbers.has(text)) numbers.set(text, links.push(link) - 1);
    return numbers.get(text);
  };
  const compact = Object.fromEntries(Object.entries(popups).map(([key, popup]) => {
    const small = { ...popup };
    if (popup.links) small.links = popup.links.map(numbered);
    if (popup.sets) small.sets = popup.sets.map((set) => [numbered(set.link), set.id, set.text]);
    return [key, small];
  }));
  return inlineScript(
    `const WINLINKS = ${scriptJson(links)};`,
    `const WININFO = ${scriptJson(compact)};`,
    `(${wirePopup})(document, window, WININFO, WINLINKS);`,
    `(${chartTips})(document, window, WININFO);`,
  );
}
