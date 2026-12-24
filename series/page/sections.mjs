// which cards a page has and the order they come in, for the page and its side menu
import { doublesCard } from './cards/doubles.mjs';
import { allEventsCard } from './cards/all-events.mjs';
import { attendanceCard, crowdsCard, recentCard, seasonCard } from './cards/attendance.mjs';
import { meleeCard, redemptionCard, sidesCard } from './cards/brackets.mjs';
import { charactersCard } from './cards/characters.mjs';
import { attendedCard, bothSeriesCard, retentionCard, returnsCard } from './cards/community.mjs';
import { consistencyCard, rivalriesCard, upsetsCard } from './cards/competition.mjs';
import { mapCard, venuesCard } from './cards/places.mjs';
import { runsCard } from './cards/runs.mjs';
import { winnersCard } from './cards/winners.mjs';
import { archiveCard } from './cards/wrapped.mjs';
import { nasbCard, miscCard } from './cards/nasb.mjs';
import { card } from './page.mjs';

const doublesSection = ({ shownDoubles }) => shownDoubles.length > 0
  && { id: 'doubles', label: 'Doubles', html: doublesCard(shownDoubles) };
const aboutCard = () => ({
  id: 'about', label: 'About',
  html: card('about', 'Where the numbers come from',
    '<p>Competitive History and Data Analysis from Start.gg based off of specific tournament series</p>'),
});

// most interesting first for a casual reader, the competitive deep cuts last. a card with nothing to show gives back nothing
const SECTIONS = [
  ['History', [runsCard]],
  ['Attendance', [attendanceCard, mapCard, crowdsCard, returnsCard, retentionCard, recentCard, venuesCard, seasonCard]],
  ['Winners', [winnersCard]],
  ['Characters', [charactersCard]],
  ['Competition', [rivalriesCard, consistencyCard, upsetsCard, doublesSection, meleeCard, redemptionCard, sidesCard]],
  ['Community', [attendedCard, bothSeriesCard]],
  ['Full List', [allEventsCard]],
  ['Wrapped', [archiveCard], { seasonal: true }],
  ['About', [aboutCard]],
];
// the one-offs page stays short: 8 casual tournaments carry no rates, trends, winner rankings or character stats worth
// reading, so it keeps its explainer and lists
const SLIM_SECTIONS = [
  ['Tournaments', [doublesSection, recentCard, allEventsCard]],
  ['Attendance', [mapCard]],
  ['About', [aboutCard]],
];
// the NASB page is slimmer still: its few numbers, bracket list and explainer
const NASB_SECTIONS = [
  ['NASB brackets', [
    ({ nasb }) => ({ id: 'nasb-stats', label: 'The numbers', html: nasbCard(nasb) }),
    ({ nasb }) => ({ id: 'misc-brackets', label: 'Brackets', html: miscCard(nasb.brackets) }),
  ]],
  ['Attendance', [mapCard]],
  ['About', [aboutCard]],
];

export function sectionsOf(page) {
  const wide = page.slim ? SLIM_SECTIONS : SECTIONS;
  return (page.nasb ? NASB_SECTIONS : wide)
    .map(([name, builders, more]) => ({ name, ...more, cards: builders.map((build) => build(page)).filter(Boolean) }))
    .filter(({ cards }) => cards.length);
}
