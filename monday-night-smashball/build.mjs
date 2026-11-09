// builds this folder's pages, one for each game in the toggle at the top. the builder is series/shared/site.mjs
// and the page settings are in series/configs.mjs. index.html (Ultimate) builds last, since it writes the
// shared data/, images/ and README that the hub reads
import { buildSite } from '../series/shared/site.mjs';
buildSite('monday-night-smashball', { game: 'Melee', htmlFile: 'melee.html', writeFiles: false, dataFolder: 'melee' });
buildSite('monday-night-smashball', { folder: 'sf6', game: 'Street Fighter 6', countOffweeks: false, htmlFile: 'sf6.html', writeFiles: false, dataFolder: 'sf6' });
buildSite('monday-night-smashball', { folder: 'rivals', game: 'Rivals of Aether', countOffweeks: false, htmlFile: 'rivals.html', writeFiles: false, dataFolder: 'rivals' });
buildSite('monday-night-smashball');
