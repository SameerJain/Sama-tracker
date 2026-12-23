// reads the sites built in series/sites, for the tests that check a page against its own numbers and lists
import { readdirSync, readFileSync } from 'node:fs';

export const UB = 'series/sites/ub-smash-royale';
export const MNSB = 'series/sites/monday-night-smashball';
const pagesIn = (site) => readdirSync(site).filter((file) => file.endsWith('.html')).map((file) => `${site}/${file}`);
export const UB_PAGES = pagesIn(UB);
export const BUILT = [...pagesIn(MNSB), ...UB_PAGES];

// a page is a few megabytes, so each is only read once
function once(work) {
  const done = new Map();
  return (input) => {
    if (!done.has(input)) done.set(input, work(input));
    return done.get(input);
  };
}
export const readPage = once((file) => readFileSync(file, 'utf8'));
// what a page has before its scripts run
export const readMarkup = once((file) => readPage(file).replace(/<script\b[\s\S]*?<\/script>/g, ''));
export const readSaved = (file) => JSON.parse(readFileSync(`series/data/${file}`, 'utf8'));

export const textOf = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
export const numberIn = (text) => Number(text.replace(/[^\d]/g, ''));

// what a popup opens, with each list's link numbers put back as the links
export const popupsOf = once((page) => {
  const table = JSON.parse(page.match(/const WINLINKS = (.*);/)[1]);
  const popups = JSON.parse(page.match(/const WININFO = (.*);/)[1]);
  for (const popup of Object.values(popups)) {
    if (popup.links) popup.links = popup.links.map((i) => table[i]);
    if (popup.sets) popup.sets = popup.sets.map(([i, id, text]) => ({ ...table[i], id, text }));
  }
  return popups;
});

// one card's html, up to the next card or section, or null on a page without it
export function cardOf(page, id) {
  const start = page.indexOf(`<div class="card" id="${id}"`);
  if (start < 0) return null;
  const card = page.slice(start + 1);
  return card.slice(0, card.search(/<div class="card"|<div class="sectionhead"|<\/body>/));
}

// a table's rows under its headers, each as its cells' html. from is the table's id, or text just before it
export function rowsOf(html, from) {
  const start = html.indexOf(from.startsWith('<') ? from : `id="${from}"`);
  if (start < 0) return null;
  const rows = html.slice(start, html.indexOf('</table>', start)).split(/<tr\b[^>]*>/).filter((row) => row.startsWith('<td'));
  return rows.map((row) => [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((cell) => cell[1]));
}

// the numbers at the top of a card or page by their label, with the popup each opens
export const tilesOf = (html) => Object.fromEntries([...html.matchAll(/(?:data-k="([^"]+)")?><span>([^<]+)<\/span><b>([^<]*)<\/b>/g)]
  .map(([, key, label, value]) => [label, { key: key?.replaceAll('&amp;', '&'), value }]));

export const sectionsOf = (page) => [...page.matchAll(/<div class="sectionhead">([^<]+)/g)].map((head) => head[1]);
export const cardIdsOf = (page) => [...page.matchAll(/<div class="card" id="([^"]+)"/g)].map((card) => card[1]);
