// what a browser tab and a shared link say: the series, what this view narrows it to and its numbers
import path from 'node:path';
import { count } from '../../src/format.js';
import { aboutCount } from './page.mjs';
import { dstr } from '../stats/dates.mjs';
import { LINK_PREVIEWS, previewPage, previewTags, savePreview } from './preview.mjs';
import { optionsOf, tintOf } from './view-box.mjs';

const capitalized = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// a page's own numbers. the NASB page has different ones
function headlines({ nasb, shown, biggest, biggestInPerson }) {
  if (nasb) {
    const players = aboutCount(nasb.board.length);
    return {
      amount: count(nasb.played.length, 'bracket'), rest: `${players} players and ${count(nasb.entries, 'entry', 'entries')}`,
      tiles: [
        ['Brackets', nasb.played.length], ['Players', players], ['Entries', nasb.entries], ['Biggest bracket', nasb.biggest[0].entrants],
      ],
    };
  }
  const players = aboutCount(shown.uniqueEntrants);
  const sets = shown.sets.toLocaleString('en-US');
  const crowd = biggestInPerson.length
    ? ['Biggest in-person crowd', biggestInPerson[0].attendees] : ['Biggest crowd', biggest[0].attendees];
  return {
    amount: count(shown.nights, 'event'), rest: `${players} players and ${sets} sets`,
    tiles: [['Events', shown.nights], ['Players', players], ['Sets', sets], crowd],
  };
}

// the page's title and its link preview tags, with the page its preview picture gets made from saved for later
export function shareTags(page, icon) {
  const { cfg, series, slug, root, htmlFile, view, nasb, countedNights } = page;
  const { amount, rest, tiles } = headlines(page);
  const narrowed = optionsOf(page).filter((option) => !option.isDefault).map((option) => option.chosen);
  const since = `since ${dstr((nasb?.played ?? countedNights)[0].startAt).slice(0, 4)}`;
  const title = `${[cfg.title, ...narrowed].join(' · ')}: ${amount} ${since}`;
  if (!LINK_PREVIEWS) return { title, tags: '' };
  // under the build's own root, or a test building a fixture under a real slug writes its numbers into the real picture
  savePreview(slug, htmlFile, previewPage({
    name: cfg.title, sub: capitalized([...narrowed, since].join(' · ')), icon, tiles, color: tintOf(view) ?? tintOf({ events: 'all' }),
    host: series.url ? new URL(series.url).host : series.name,
  }), path.join(root, 'series/.previews'));
  const tags = previewTags({
    title, description: `${amount}, ${rest} ${since}. Every number comes from start.gg.`,
    siteName: series.name, siteUrl: series.url, file: htmlFile, version: amount.replace(/\D/g, ''),
  });
  return { title, tags };
}
