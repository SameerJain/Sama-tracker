// builds this folder's pages, one for each game in the toggle at the top. the builder is series/shared/site.mjs
// and the page settings are in series/configs.mjs. index.html (Ultimate) builds last, since it writes the
// shared data/, images/ and README that the hub reads
import { buildSite } from '../series/shared/site.mjs';
buildSite('monday-night-smashball', { game: 'Melee', htmlFile: 'melee.html', writeFiles: false, dataFolder: 'melee' });
buildSite('monday-night-smashball');
