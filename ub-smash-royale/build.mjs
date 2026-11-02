// builds this folder's pages, one for each set of options at the top. the builder is series/shared/site.mjs and the
// page settings are in series/configs.mjs. royale.html is the one that writes data/, images/ and the README, since the
// hub reads those
import { buildSite } from '../series/shared/site.mjs';
const SLUG = 'ub-smash-royale';
buildSite(SLUG, { everyEvent: true, writeFiles: false, dataFolder: 'all' });
buildSite(SLUG, { everyEvent: true, countOffweeks: false, htmlFile: 'on-weeks.html', writeFiles: false, dataFolder: 'all-on-weeks' });
buildSite(SLUG, { everyEvent: true, offweeksOnly: true, countOffweeks: true, htmlFile: 'off-weeks.html', writeFiles: false, dataFolder: 'all-off-weeks' });
buildSite(SLUG, { htmlFile: 'royale.html' });
buildSite(SLUG, { countOffweeks: false, htmlFile: 'royale-on-weeks.html', writeFiles: false, dataFolder: 'royale-on-weeks' });
buildSite(SLUG, { everyEvent: false, offweeksOnly: true, countOffweeks: true, htmlFile: 'royale-off-weeks.html', writeFiles: false, dataFolder: 'royale-off-weeks' });
buildSite(SLUG, { everyEvent: true, place: 'offline', htmlFile: 'offline.html', writeFiles: false, dataFolder: 'offline' });
buildSite(SLUG, { everyEvent: true, place: 'offline', countOffweeks: false, htmlFile: 'offline-on-weeks.html', writeFiles: false, dataFolder: 'offline-on-weeks' });
buildSite(SLUG, { everyEvent: true, place: 'offline', offweeksOnly: true, countOffweeks: true, htmlFile: 'offline-off-weeks.html', writeFiles: false, dataFolder: 'offline-off-weeks' });
buildSite(SLUG, { everyEvent: true, place: 'online', htmlFile: 'online.html', writeFiles: false, dataFolder: 'online' });
buildSite(SLUG, { folder: 'melee', game: 'Melee', countOffweeks: false, htmlFile: 'melee.html', writeFiles: false, dataFolder: 'melee' });
buildSite(SLUG, { folder: 'one-offs', countOffweeks: false, htmlFile: 'one-offs.html', writeFiles: false, dataFolder: 'one-offs', slim: true });
buildSite(SLUG, { folder: 'one-offs', countOffweeks: false, htmlFile: 'nasb.html', writeFiles: false, dataFolder: 'nasb', slim: true, nasbOnly: true });
