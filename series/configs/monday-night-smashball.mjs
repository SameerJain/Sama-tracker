import { mondayReadme } from './readmes.mjs';

const listOf = (what) => `Every ${what}, with a link to its start.gg page. Click any header to sort.`;
const onlyGame = (game) => `Only the ${game} brackets at Monday Night SmashBall that have sets on start.gg. `
  + `Every card counts ${game} only.`;

export default {
  title: 'Monday Night SmashBall @ Heart of the Game',
  formalTitle: 'Monday Night SmashBall Competitive History and Data Analysis on Start.gg',
  lede: 'Every Monday Night SmashBall tournament on start.gg, from #1 in January 2023 to today.',
  short: 'MNSB',
  // vercel web analytics, which also has to be enabled on the monday-night-smashball project
  analytics: true,
  extras: ['melee', 'sides'],
  sinceNote: 'The first Monday Night SmashBall on start.gg.',
  numbersNote: 'This is every Monday Night SmashBall on start.gg. Each game or format at an event is its own bracket, which is why '
    + 'there are more brackets than events. Sets and games come from the Ultimate and Melee brackets. '
    + 'Click a number to see what\'s in it.',
  // start.gg's names put the number after SmashBall, with or without a #. a number joined to letters or a $ is something else,
  // like SF6 or a $100 pot bonus. a title with no number is one past the night before
  numberedSeries: [
    { name: 'Monday Night SmashBall', season: 'Since 2023', re: /smash\s*ball/i, numberRe: /smash\s*ball.*?(?<![a-z\d$])(\d+)/i },
  ],
  sideGroups: [
    { label: 'Randoms & Squad Strike', cls: 's', re: 'random' },
    { label: 'Rivals of Aether II', cls: 'r', re: 'rival' },
    { label: 'Amateur bracket', cls: 'u', re: 'amature|amateur' },
    { label: 'Smash 4', cls: 's', re: 'smash 4' },
  ],
  allWinners: ['ultimate'],
  allNote: listOf('tournament'),
  meleeNote: 'Melee brackets hardly ever report characters on start.gg, so there\'s no character table here, just standings.',
  sidesNote: "Everything that isn't Ultimate or Melee singles. Street Fighter 6 and Rivals of Aether have their own pages.",
  viewAxes: {
    events: {
      label: 'Game',
      options: {
        ultimate: { label: 'Ultimate' },
        melee: { label: 'Melee' },
        sf6: { label: 'Street Fighter 6' },
        rivals: { label: 'Rivals of Aether' },
      },
    },
  },
  views: [
    {
      file: 'index.html', events: 'ultimate', totals: true,
      note: 'Every Monday Night SmashBall. Winners, characters and head-to-heads are Ultimate only. Events, players, attendance and the '
        + 'sets total count the whole night, Melee included. Melee, Street Fighter 6 and Rivals of Aether have their own pages.',
    },
    {
      file: 'melee.html', events: 'melee',
      note: 'Only the Melee brackets at Monday Night SmashBall. Every card counts Melee only.',
      listNote: listOf('night with a Melee bracket'),
    },
    {
      file: 'sf6.html', events: 'sf6',
      note: onlyGame('Street Fighter 6'),
      listNote: listOf('night with a Street Fighter 6 bracket that was played'),
    },
    {
      file: 'rivals.html', events: 'rivals',
      note: onlyGame('Rivals of Aether'),
      listNote: listOf('night with a Rivals of Aether bracket that was played'),
    },
  ],
  readme: mondayReadme,
};
