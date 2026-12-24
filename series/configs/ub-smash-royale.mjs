import { ubReadme } from './readmes.mjs';

const BOTH_ERAS = 'from before and after the club became the Smash Royale Series';
const JUST_THESE = 'Every card counts just these.';
const APART = 'Singles and doubles wins stay separate.';
const MAIN_BRACKET = 'winner is from its main bracket, with the format next to it.';

const listOf = (what) => `${what}, with a link to its start.gg page. Click any header to sort.`;
const offWeeks = (what) => `${what}, with a link to its start.gg page and the winner of its main bracket, with the format next to it. `
  + 'Click any header to sort.';

// the api only gives these nights the 14260 zip. each one's start.gg details page names its room in the Student Union
const STUDENT_UNION_NIGHTS = [180082, 181357, 183062, 184187, 186087, 194153, 196005, 198608, 200016, 202082, 203347];

export default {
  title: 'UB Smash',
  formalTitle: 'University at Buffalo Competitive Smash Brothers History and Data Analysis on Start.gg',
  favicon: 'favicon.svg',
  // addresses that name a street, not a building. UB Playing Melee's own start.gg pages say they're in the Student Union. a night
  // with only a zip and no room on its page is N/A
  homeNames: {
    Buffalo: 'N/A',
    '45 Lee Rd': 'Clemens Hall',
    '170 Founders Prom': 'Norton Hall',
    '150 Mary Talbert Way': 'Student Union',
    'Mary Talbert Way #150': 'Student Union',
  },
  venues: Object.fromEntries(STUDENT_UNION_NIGHTS.map((id) => [id, 'Student Union'])),
  lede: 'Every University at Buffalo Super Smash Bros. tournament on start.gg, from the earliest in fall 2019 to today.',
  short: 'UB Smash',
  // vercel web analytics, which also has to be enabled on the ub-smash project
  analytics: true,
  academic: true,
  sinceNote: 'The first UB tournament on start.gg. UB ran Smash events before that, going back to Smash 64 in 1999, '
    + "and those aren't counted here.",
  numbersNote: 'This is every UB event on start.gg: Ultimate, Melee, NASB and the casual ones on the Misc. page. Two tournaments on the '
    + 'same date count as one event. Each game or format at an event is its own bracket, which is why there are more brackets than '
    + 'events. Click a number to see what\'s in it.',
  extras: ['redemption'],
  allWinners: ['ultimate', 'redemption'],
  meleePage: true,
  allNote: listOf('Every tournament in this view'),
  viewHelp: 'Everything here is from start.gg. On weeks are the more legit tournaments, the regular competitive 1v1 ranked events, like '
    + 'today\'s Smash Royales. Off weeks are the fun events in between, with stuff like doubles, squad strike and randoms.',
  viewAxes: {
    events: {
      label: 'Events',
      options: {
        all: { label: 'All of UB Smash', hint: 'since 2019' },
        royale: { label: 'Smash Royale Series', hint: 'since fall 2023' },
        melee: { label: 'Melee' },
        oneoffs: { label: 'Misc. Events' },
        nasb: { label: 'NASB' },
      },
    },
    nights: {
      label: 'Weeks',
      options: {
        both: { label: 'On and off weeks' },
        on: { label: 'On weeks only' },
        off: { label: 'Off weeks only' },
      },
    },
    where: {
      label: 'Where',
      options: {
        both: { label: 'Online and offline' },
        offline: { label: 'Offline only' },
        online: { label: 'Online only' },
      },
    },
  },
  views: [
    {
      file: 'index.html', events: 'all', nights: 'both', where: 'both', numbers: true,
      note: 'The numbers up top count every UB tournament once, including Melee-only events and Misc. Events. The cards below count on '
        + `and off weeks, ${BOTH_ERAS}. Melee and Misc. Events have their own pages.`,
      listNote: 'Every on-week and off-week event, with a link to its start.gg page and its own attendance. Click any header to sort. '
        + `For an off week, the ${MAIN_BRACKET}`,
    },
    {
      file: 'on-weeks.html', events: 'all', nights: 'on', where: 'both',
      note: `Only the regular numbered events, ${BOTH_ERAS}. ${JUST_THESE}`,
      listNote: listOf('Every on week'),
    },
    {
      file: 'off-weeks.html', events: 'all', nights: 'off', where: 'both',
      note: `Only off-week club events, ${BOTH_ERAS}. ${JUST_THESE} ${APART}`,
      listNote: offWeeks('Every off week'),
    },
    {
      file: 'offline.html', events: 'all', nights: 'both', where: 'offline',
      note: `Every tournament played in person, on and off weeks, ${BOTH_ERAS}. ${JUST_THESE}`,
      listNote: `${listOf('Every in-person tournament')} For an off week, the ${MAIN_BRACKET}`,
    },
    {
      file: 'offline-on-weeks.html', events: 'all', nights: 'on', where: 'offline',
      note: `Only the regular numbered events played in person, ${BOTH_ERAS}. ${JUST_THESE}`,
      listNote: listOf('Every in-person on week'),
    },
    {
      file: 'offline-off-weeks.html', events: 'all', nights: 'off', where: 'offline',
      note: `Only off-week club events played in person, ${BOTH_ERAS}. ${JUST_THESE} ${APART}`,
      listNote: offWeeks('Every in-person off week'),
    },
    {
      file: 'online.html', events: 'all', where: 'online',
      note: `Every UB event played online: on weeks, off weeks and one-off events other groups ran. ${JUST_THESE}`,
      listNote: listOf('Every online tournament'),
    },
    {
      file: 'royale.html', events: 'royale', nights: 'both',
      note: 'Since the club became the Smash Royale Series, on and off weeks together. Every card counts all of them.',
      listNote: `${listOf('Every tournament since the Smash Royale Series started')} For an off week, the ${MAIN_BRACKET}`,
    },
    {
      file: 'royale-on-weeks.html', events: 'royale', nights: 'on',
      note: 'Just the numbered Smash Royales.',
      listNote: listOf('Every numbered Smash Royale'),
    },
    {
      file: 'royale-off-weeks.html', events: 'royale', nights: 'off', everyEvent: false,
      note: `Only off-week club events since the club became the Smash Royale Series. ${JUST_THESE} ${APART}`,
      listNote: offWeeks('Every off week since the Smash Royale Series started'),
    },
    {
      file: 'melee.html', events: 'melee',
      note: 'Every Melee bracket at UB on start.gg: UB Playing Melee, Midweek Melee at UB and the Melee brackets in the Smash Royale '
        + 'Series. Every card counts Melee only.',
      listNote: `${listOf('Every UB Melee tournament')} At a Smash Royale the attendance is the Melee bracket's entrants.`,
    },
    {
      file: 'one-offs.html', events: 'oneoffs',
      note: 'One-off tournaments other groups ran at UB, like SGA, UBCon and other student groups. They aren\'t on weeks or off weeks, '
        + 'and there are no attendance charts here.',
      listNote: listOf('Every one-off'),
    },
    {
      file: 'nasb.html', events: 'nasb',
      note: 'Only the Nickelodeon All-Star Brawl side brackets from UB club events. Every number here counts just these, and none of '
        + 'them count toward Ultimate or Melee.',
    },
  ],
  // the runs of numbered nights, in the order they get to claim one. the names of the 2021 to 2023 club nights don't say which run
  // they're in, so those go by date
  numberedSeries: [
    { name: 'UB Smash Ultimate Doubles', season: '2019 to 2020', re: /ub smash ultimate doubles/i },
    { name: 'UB Smash Ultimate Singles', season: 'Fall 2019', re: /singles fall 2019/i },
    { name: 'UB Smash Ultimate Singles', season: 'Spring 2020', re: /singles spring 2020/i },
    { name: 'UB Smash Singles Online', season: 'Spring 2020', re: /ub smash (ultimate )?singles online/i },
    { name: 'UB Esports Online Smash', season: 'Fall 2020', re: /ub esports online smash/i },
    { name: 'UB Smash Offline', season: 'Fall 2020', re: /ub smash offline/i },
    { name: 'UB Smash Online', season: 'Winter and spring 2021', re: /ub smash (winter|spring)/i, from: '2021-01-01', to: '2021-08-01' },
    { name: 'UB Smash Club', season: 'Fall 2021', re: /ub smash club/i, from: '2021-08-01', to: '2022-01-01' },
    { name: 'UB Smash Club', season: 'Spring 2022', re: /ub smash club/i, from: '2022-01-01', to: '2022-08-01' },
    { name: 'UB Smash Club', season: '2022 to 2023', re: /ub smash club/i, from: '2022-08-01', to: '2023-08-01' },
    { name: 'Smash Royale Series', season: 'Since fall 2023', re: /smash royale #\d+/i },
    { name: 'UB Playing Melee', season: '2023 to 2024', re: /ub playing melee/i },
    { name: 'Melee @ UB Smash Club', season: '2025', re: /melee @ ub/i },
    { name: 'Midweek Melee at UB', season: 'Since fall 2025', re: /midweek melee/i },
  ],
  readme: ubReadme,
};
