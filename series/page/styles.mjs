// a page's css lives in styles/, one file per topic, and goes into the page as one <style> with the spacing squeezed out
import { readFileSync } from 'node:fs';

const squeeze = (css) => css
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ')
  .replace(/ ?([{};,>!]) ?/g, '$1')
  .replace(/: /g, ':')
  .replace(/;}/g, '}')
  .trim();

export const styles = (...names) => names
  .map((name) => squeeze(readFileSync(new URL(`./styles/${name}.css`, import.meta.url), 'utf8')))
  .join('');

// a later file wins, so the phone and touch rules come after what they change
export const PAGE_CSS = styles(
  'themes', 'base', 'matrix', 'layout', 'header', 'sections', 'controls', 'charts', 'cards', 'phone', 'touch', 'next-event',
);
