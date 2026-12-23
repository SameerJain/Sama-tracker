// builds this folder's pages with series/page/site.mjs, one for each game in the toggle at the top. the options are in
// series/page/load.mjs. index.html (Ultimate) has no data folder of its own, so it's the one whose data/, images/ and
// README the hub reads
import { buildSite } from '../../page/site.mjs';

const PAGES = [
  { htmlFile: 'melee.html', dataFolder: 'melee', game: 'Melee' },
  { htmlFile: 'sf6.html', dataFolder: 'sf6', folder: 'sf6', game: 'Street Fighter 6', countOffweeks: false },
  { htmlFile: 'rivals.html', dataFolder: 'rivals', folder: 'rivals', game: 'Rivals of Aether', countOffweeks: false },
  { htmlFile: 'index.html' },
];
for (const page of PAGES) buildSite('monday-night-smashball', page);
