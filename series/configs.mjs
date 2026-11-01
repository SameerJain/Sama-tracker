// what each series page says and shows. folders and scrape settings are in series.json
export const VIEWER = {
  'monday-night-smashball': {
    title: 'Monday Night SmashBall @ Heart of the Game',
    short: 'MNSB',
    extras: ['melee', 'sides'],
    sideGroups: [
      { label: 'Randoms & Squad Strike', cls: 's', re: 'random' },
      { label: 'Rivals of Aether', cls: 'r', re: 'rival' },
      { label: 'Amateur bracket', cls: 'u', re: 'amature|amateur' },
      { label: 'Doubles', cls: 'm', re: 'doubles|dubs' },
      { label: 'Smash 4', cls: 's', re: 'smash 4' },
    ],
    allWinners: ['ultimate'],
    allNote: 'Every tournament analyzed, with a link to its start.gg page. Click any header to sort.',
    meleeNote: 'Melee brackets rarely report per-game characters on start.gg, so there is no character table here, only standings.',
    sidesNote: "Everything that isn't Ultimate or Melee singles. Street Fighter 6 brackets (50 of them) aren't covered here, since this is Smash only.",
    readme: (c) => `# Monday Night SmashBall @ Heart of the Game: Ultimate stats

View: open \`index.html\` in a browser (double-click). No server, no build, no internet needed.
Charts are static SVGs in \`images/\`, raw numbers in \`data/\` (JSON + CSV).

## What's inside

- ${c.n} tournaments at 85 S Rossler Ave, Buffalo, NY (series numbers 1–${c.highest(/smashball (\d+)/i)}).
  Numbering quirks found by scraping: #59 was skipped (58 → 60), #56 ran as
  "Lights Out", #67 ran unnumbered (2024-06-17), #69 ran as "69.0+1.0",
  #96 ran twice (96 and 96/2 on 2025-01-06), #146 ran as "SmashBall 146
  Holiday Party" (no "Monday" in the name). #72 came from a fourth TO.
- Largest: ${c.top.name}, ${c.top.attendees} attendees, ${c.top.date}.
- Ultimate only: ${c.ultEvents} Ultimate Singles events, ${c.totalSets.toLocaleString('en-US')} sets, ${c.totalGames.toLocaleString('en-US')} games with
  reported characters, ${c.charCount} distinct characters. Plus a Melee top-10 from ${c.meleeEvents} events.
- Winners merged by start.gg player id across alias/sponsor changes.
  Nights-attended ranking from full Ultimate and Melee entrant lists, one per player per night
  (${c.enteredCount} distinct players).
- Page also has rivalries from every singles set (a checkbox narrows them
  to sets with characters reported), top-4 consistency and recent form, favourites and
  upsets, year-over-year retention, seasonality, character
  usage with 95% ranges, character matchups, loyalty tiers, return rates,
  cumulative player growth and a Buffalo card for players in both series.

## Data files

- \`data/tournaments.json/.csv\`: all ${c.n} tournaments + Ultimate winner
- \`data/standings-ultimate.json\`: top 4 of each Ultimate event
- \`data/winners.json/.csv\`: wins/podiums per player, signature character
- \`data/characters.json/.csv\`: games + game-wins per character
- \`data/matchups.json/.csv\`: character vs character game records (every pair with a reported game)
- \`data/head-to-head.json/.csv\`: player rivalries from every completed singles set, with games won from reported set scores
- \`data/podium-rates.json/.csv\`: top-4 and title rates over nights entered
- \`data/favourites.json\`: favourites, upsets, first-time champions and title spread
- \`data/seasonality.json/.csv\`: tournaments and average attendance by month of year
- \`data/retention.json/.csv\`: loyalty tiers, histogram, return rates, newcomers by year, cumulative players
- \`data/cross-series.json/.csv\`: players entered in both series, combined events and wins
- \`data/charts-data.json\`: arrays backing the charts

## Rebuild

Research scrape lives in \`../research_notes/monday-night-smashball/\`
(\`tournaments.json\`, \`tournaments-events.json\`, \`standings.json\`,
\`chars-by-event.jsonl\`). To regenerate this folder:

\`\`\`sh
node monday-night-smashball/build.mjs
\`\`\`

To re-scrape start.gg (needs STARTGG_TOKEN in .env), see the scripts in
your temp dir: mnsg-step1/2/3/4u/scan/update (owner + NY date-chunk scan,
events, standings, character games).
`,
  },
  'ub-smash-royale': {
    title: 'UB Smash',
    formalTitle: 'University at Buffalo Competitive Smash Brothers History and Data Analysis',
    // start.gg's address for the 2019 and 2020 nights is only the town and the campus zip
    homeNames: { Buffalo: 'North Campus' },
    lede: 'Every University at Buffalo Super Smash Bros. tournament on start.gg, from the earliest in fall 2019 to today.',
    short: 'UB Smash',
    academic: true,
    extras: ['redemption'],
    allWinners: ['ultimate', 'redemption', 'melee'],
    allNote: 'Every tournament in this view, with a link to its start.gg page. Click any header to sort. Here off weeks count for attendance, seasonality and crowds, but not for winners or matchups; a redemption winner is shown only where an off week ran a redemption bracket.',
    viewHelp: 'Source: start.gg only. On weeks are the club\'s regular numbered nights, today\'s Smash Royales. Off weeks are the doubles, squad strike, randoms and other special nights in between.',
    viewAxes: {
      events: {
        label: 'Events',
        options: {
          all: { label: 'All of UB Smash', hint: 'since 2019' },
          royale: { label: 'Smash Royale', hint: 'since fall 2023' },
          melee: { label: 'Melee', hint: 'its own brackets' },
          oneoffs: { label: 'Casual one-offs', hint: 'kept separate' },
        },
      },
      nights: {
        label: 'Nights',
        options: {
          both: { label: 'On and off weeks' },
          on: { label: 'On weeks only' },
        },
      },
      where: {
        label: 'Where',
        options: {
          both: { label: 'Online and offline' },
          offline: { label: 'Offline only' },
          online: { label: 'Online only', hint: '2020 to 2021' },
        },
      },
    },
    // two of these are the nights since the fall 2023 rename, which keep winners, characters and matchups to on weeks
    views: [
      {
        file: 'index.html', events: 'all', nights: 'both', where: 'both',
        note: 'Every tournament, before and after the fall 2023 rename to Smash Royale, on and off weeks together. Every card counts all of them: winners, characters, matchups and rivalries too. Melee-only nights count toward attendance and the list.',
        listNote: 'Every tournament, with a link to its start.gg page. Click any header to sort. An off week\'s winner is its main bracket\'s, with the format beside it.',
      },
      {
        file: 'on-weeks.html', events: 'all', nights: 'on', where: 'both',
        note: 'Only the regular numbered nights, before and after the fall 2023 rename to Smash Royale. Every card counts just these.',
        listNote: 'Every on week, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'offline.html', events: 'all', nights: 'both', where: 'offline',
        note: 'Every tournament played in person, on and off weeks, before and after the fall 2023 rename to Smash Royale. Every card counts just these.',
        listNote: 'Every in-person tournament, with a link to its start.gg page. Click any header to sort. An off week\'s winner is its main bracket\'s, with the format beside it.',
      },
      {
        file: 'offline-on-weeks.html', events: 'all', nights: 'on', where: 'offline',
        note: 'Only the regular numbered nights played in person, before and after the fall 2023 rename to Smash Royale. Every card counts just these.',
        listNote: 'Every in-person on week, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'online.html', events: 'all', nights: 'both', where: 'online',
        note: 'The nights the club ran online during 2020 and 2021, on and off weeks. Every card counts just these.',
        listNote: 'Every online tournament, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'online-on-weeks.html', events: 'all', nights: 'on', where: 'online',
        note: 'Only the regular numbered online nights of 2020 and 2021. Every card counts just these.',
        listNote: 'Every online on week, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'royale.html', events: 'royale', nights: 'both',
        note: 'Since the fall 2023 rename. Off weeks count toward attendance, seasonality, crowds, loyalty and the list. Winners, characters and matchups stay on weeks only here. All of UB Smash counts them everywhere.',
      },
      {
        file: 'royale-on-weeks.html', events: 'royale', nights: 'on',
        note: 'Just the numbered Smash Royales, since the fall 2023 rename.',
      },
      {
        file: 'melee.html', events: 'melee',
        note: 'Every Melee bracket at UB on start.gg: UB Playing Melee, Midweek Melee at UB and the Melee brackets at Smash Royale. Every card counts Melee only.',
        listNote: 'Every UB Melee tournament, with a link to its start.gg page. Click any header to sort. At a Smash Royale the attendance is the Melee bracket\'s entrants.',
      },
      {
        file: 'one-offs.html', events: 'oneoffs',
        note: 'Casual tournaments run outside the competitive club, like the Student Gaming Association\'s and UBCon\'s. These stay fully separate: they aren\'t counted in any other view.',
        listNote: 'Every casual one-off, with a link to its start.gg page. Click any header to sort.',
      },
    ],
    // the runs of numbered nights, in the order they get to claim one. the names of the 2021 to 2023 club nights don't
    // say which run they're in, so those go by date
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
      { name: 'Smash Royale', season: 'Since fall 2023', re: /smash royale #\d+/i },
      { name: 'UB Playing Melee', season: '2023 to 2024', re: /ub playing melee/i },
      { name: 'Melee @ UB Smash Club', season: '2025', re: /melee @ ub/i },
      { name: 'Midweek Melee at UB', season: 'Since fall 2025', re: /midweek melee/i },
    ],
    readme: (c) => `# University at Buffalo Competitive Smash Brothers History and Data Analysis

View: open \`index.html\` in a browser (double-click). No server, no build, no internet needed.
Charts are static SVGs in \`images/\`, raw numbers in \`data/\` (JSON + CSV).

## What's inside

- ${c.n} tournaments: ${c.numbered} numbered (series numbered 1–${c.highest(/royale #(\d+)/i)}; #13 skipped over summer 2024)
  plus ${c.offweeks} off-week club nights in between them during term. The off weeks
  count for attendance, seasonality, crowds and loyalty, but not for Ultimate
  winners or matchups; they join the redemption ranking only where one of them
  ran a redemption bracket that reported standings. The options at the top of
  the page change the whole dataset:
  - \`index.html\`: all of UB Smash, every start.gg tournament since fall 2019, on and off
    weeks counted in every card, with Melee-only nights in attendance and the list.
  - \`on-weeks.html\`: the same, only the regular numbered nights.
  - \`royale.html\`: the nights since the fall 2023 rename to Smash Royale. Winners and
    matchups stay on weeks only in this one, and these are the numbers below.
  - \`royale-on-weeks.html\`: just the numbered Royales.
  - \`offline.html\` and \`offline-on-weeks.html\`: all of UB Smash played in person.
  - \`online.html\` and \`online-on-weeks.html\`: all of UB Smash played online, in 2020 and 2021.
  - \`melee.html\`: every Melee bracket at UB, on its own.
  - \`one-offs.html\`: casual tournaments outside the club, which no other view counts.
  Each has its own raw numbers in a folder under \`data/\`.
- UB's start.gg history starts at UB Smash Ultimate Singles Fall 2019 #6 (2019-10-30). No
  other Smash game has run at UB on start.gg. Before the rename a numbered singles night
  is an on week, and doubles and house-rule nights are off weeks. \`nights.json\` in each
  research folder lists every night and why.
- Largest: ${c.top.name}, ${c.top.attendees} attendees, ${c.top.date}.
- Winners merged by start.gg player id across alias/sponsor changes.
- Nights-attended ranking from full Ultimate and Melee entrant lists plus the
  off-week brackets, one per player per night (${c.enteredCount} distinct players).
- Redemption bracket ranked separately (${c.redemptionEvents} events).
- Page also has rivalries from every singles set (a switch narrows them
  to sets with characters reported, and an Include off weeks toggle adds the
  off-week nights' singles brackets on top of either), top-4 consistency and
  recent form, favourites and upsets, school-year retention, seasonality, character usage
  with 95% ranges, character matchups, loyalty tiers, return rates, cumulative
  player growth and a Buffalo card for players in both series.

## Data files

- \`data/tournaments.json/.csv\`: all ${c.n} tournaments + winners
- \`data/standings.json\`: top 4 of each event (Ultimate, Redemption, Melee)
- \`data/winners.json/.csv\`: wins/podiums per player
- \`data/matchups.json/.csv\`: character vs character game records (every pair with a reported game)
- \`data/head-to-head.json/.csv\`: player rivalries from every completed singles set, with games won from reported set scores
- \`data/podium-rates.json/.csv\`: top-4 and title rates over nights entered
- \`data/favourites.json\`: favourites, upsets, first-time champions and title spread
- \`data/seasonality.json/.csv\`: tournaments and average attendance by month of year
- \`data/retention.json/.csv\`: loyalty tiers, histogram, return rates, newcomers by year, cumulative players
- \`data/cross-series.json/.csv\`: players entered in both series, combined events and wins
- \`data/charts-data.json\`: arrays backing the charts

## Rebuild

Research scrape lives in \`../research_notes/ub-smash-royale/\`
(\`royale-all.json\`, \`tournaments-events.json\`, \`standings.json\`,
\`attendance-offweek.json\`, \`offweek-tournaments.json\`, and
\`offweek-chars-by-event.jsonl\` for the off-week singles sets).
Its \`pre-rebrand/\`, \`melee/\` and \`one-offs/\` folders hold the same files for those nights.
\`node --env-file=.env series/backfill-ub.mjs\` scrapes whatever a \`nights.json\` there adds.
To regenerate this folder:

\`\`\`sh
node ub-smash-royale/build.mjs
\`\`\`
`,
  },
};

// the third link in every series switcher: Samatracker, a static page with
// both series plus web versions of the bot's lookup commands. url is its
// Vercel address; empty means the switcher links at the hub relatively
// (works for local double-click viewing)
export const HUB = {
  title: 'Samatracker',
  short: 'Samatracker',
  url: 'https://samatracker.vercel.app',
  outDir: 'web',
};
