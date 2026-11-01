// builds this folder's page. the builder is series/shared/site.mjs and the page settings are in series/configs.mjs.
// four views, picked by the switch at the top. index.html counts the off-week club nights since the rebrand and
// on-weeks-only.html leaves them out. the two every-ub ones are the same with every night from before the rebrand
// added in. winners and matchups only ever count on weeks
import { buildSite } from '../series/shared/site.mjs';
buildSite('ub-smash-royale');
buildSite('ub-smash-royale', { countOffweeks: false, htmlFile: 'on-weeks-only.html', writeFiles: false });
buildSite('ub-smash-royale', { everyEvent: true, htmlFile: 'every-ub-event.html', writeFiles: false, dataFolder: 'every-ub-event' });
buildSite('ub-smash-royale', { everyEvent: true, countOffweeks: false, htmlFile: 'every-ub-on-week.html', writeFiles: false, dataFolder: 'every-ub-on-week' });
