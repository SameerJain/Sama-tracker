// what each series page says and shows. folders and scrape settings are in series.json
export const VIEWER = {
  'monday-night-smashball': {
    title: 'Monday Night SmashBall @ Heart of the Game',
    formalTitle: 'Monday Night SmashBall Competitive History and Data Analysis on Start.gg',
    lede: 'Every Monday Night SmashBall tournament on start.gg, from #1 in January 2023 to today.',
    short: 'MNSB',
    // vercel web analytics, which also has to be enabled on the monday-night-smashball project
    analytics: true,
    extras: ['melee', 'sides'],
    sinceNote: 'The first Monday Night SmashBall on start.gg.',
    numbersNote: 'This is every Monday Night SmashBall on start.gg. Each game or format at an event is its own bracket, which is why there are more brackets than events. Sets and games come from the Ultimate and Melee brackets. Click a number to see what\'s in it.',
    // start.gg's names put the number after SmashBall, with or without a #. a number joined to letters or a $ is
    // something else, like SF6 or a $100 pot bonus. a title with no number is one past the night before
    numberedSeries: [{ name: 'Monday Night SmashBall', season: 'Since 2023', re: /smash\s*ball/i, numberRe: /smash\s*ball.*?(?<![a-z\d$])(\d+)/i }],
    sideGroups: [
      { label: 'Randoms & Squad Strike', cls: 's', re: 'random' },
      { label: 'Rivals of Aether II', cls: 'r', re: 'rival' },
      { label: 'Amateur bracket', cls: 'u', re: 'amature|amateur' },
      { label: 'Smash 4', cls: 's', re: 'smash 4' },
    ],
    allWinners: ['ultimate'],
    allNote: 'Every tournament, with a link to its start.gg page. Click any header to sort.',
    meleeNote: 'Melee brackets hardly ever report characters on start.gg, so there\'s no character table here, just standings.',
    sidesNote: "Everything that isn't Ultimate or Melee singles. Street Fighter 6 and Rivals of Aether have their own pages.",
    about: [
      'Every number here comes from start.gg. This is Monday Night SmashBall, a Buffalo local at Heart of the Game, from #1 to today.',
    ],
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
        note: 'Every Monday Night SmashBall. Winners, characters and head-to-heads are Ultimate only. Events, players, attendance and the sets total count the whole night, Melee included. Melee, Street Fighter 6 and Rivals of Aether have their own pages.',
      },
      {
        file: 'melee.html', events: 'melee',
        note: 'Only the Melee brackets at Monday Night SmashBall. Every card counts Melee only.',
        listNote: 'Every night with a Melee bracket, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'sf6.html', events: 'sf6',
        note: 'Only the Street Fighter 6 brackets at Monday Night SmashBall that have sets on start.gg. Every card counts Street Fighter 6 only.',
        listNote: 'Every night with a Street Fighter 6 bracket that was played, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'rivals.html', events: 'rivals',
        note: 'Only the Rivals of Aether brackets at Monday Night SmashBall that have sets on start.gg. Every card counts Rivals of Aether only.',
        listNote: 'Every night with a Rivals of Aether bracket that was played, with a link to its start.gg page. Click any header to sort.',
      },
    ],
    readme: (c) => `# Monday Night SmashBall @ Heart of the Game: Ultimate stats

View: open \`index.html\` in a browser (double-click). No server, no build, no internet needed.
Charts are static SVGs in \`images/\`, raw numbers in \`data/\` (JSON + CSV).

## What's inside

- ${c.events} events at the Buffalo local, Heart of the Game, 85 S Rossler Ave, Buffalo, NY (series numbers 1–${c.highest(/smashball (\d+)/i)}).
  The Ultimate | Melee | Street Fighter 6 | Rivals of Aether toggle at the top switches the whole page between games:
  \`index.html\` has Ultimate results, with the whole night in its events, players, attendance and sets total.
  \`melee.html\` is Melee brackets only.
- Largest Attendance: ${c.top.name}, ${c.top.attendees} attendees, ${c.top.date}.
- Ultimate only: ${c.ultEvents} Ultimate Singles events, ${c.totalSets.toLocaleString('en-US')} sets, ${c.totalGames.toLocaleString('en-US')} games with
  reported characters, ${c.charCount} distinct characters. Plus Melee brackets from ${c.meleeEvents} events, with their own page.
- Winners merged by start.gg player id across alias/sponsor changes. Singles and doubles wins
  stay separate; each partner gets credit for a doubles win.
  Events-attended ranking from full Ultimate, side bracket and Melee entrant lists, one per player per event
  (Unique lifetime players: ~${c.enteredCount.toLocaleString('en-US')}, a best guess).
- Known multiple accounts share the same identity mapping as UB Smash and the hub, and
  guests with the same name count as one person. A night someone only got DQed on doesn't count for them, unless they
  made a top 8 that night, and someone with nothing but those isn't counted.
  Attendance counts a person once per date, with no attendance tiers. Character
  cards show reporting percentages with counts and denominators. The character
  timeline lets you pick up to 5 characters at once.
- The attendance chart shows every event by default, with an optional Play and speed control, and numbers that build up as it plays.
- The player map on every page shows totals per place, from the locations people put on their start.gg profile. A city with
  fewer than 3 people counts toward its region or state, and no per-player location is saved in this repo or on the pages.
- Page also has most played H2Hs from every singles set (a checkbox narrows them
  to sets with characters reported), top-8 consistency, notable upsets and
  upsets, year-over-year retention, seasonality, character
  usage with 95% ranges, character matchups, return rates,
  cumulative player growth and a Buffalo card for players in both series.

## Data files

- \`data/tournaments.json/.csv\`: every tournament + Ultimate winner
- \`data/standings-ultimate.json\`: top 8 of each Ultimate event
- \`data/winners.json/.csv\`: singles wins and every top-8 finish per player, signature character
- \`data/characters.json/.csv\`: games + game-wins per character
- \`data/matchups.json/.csv\`: character vs character game records (every pair with a reported game)
- \`data/head-to-head.json/.csv\`: player most played H2Hs from every completed singles set, with games won from reported set scores
- \`data/top8-rates.json/.csv\`: top-8 and tournament-win rates over events entered
- \`data/favourites.json\`: favourites, upsets, first-time champions and tournament-win spread
- \`data/seasonality.json/.csv\`: tournaments and average attendance by month of year
- \`data/retention.json/.csv\`: attendance histogram, return rates, newcomers by year, cumulative players
- \`data/cross-series.json/.csv\`: players entered in both series, combined events and wins
- \`data/charts-data.json\`: arrays backing the charts

## Sources and coverage

The overview's Events, Unique lifetime players, Most wins and Largest Attendance
boxes open their source lists. Placement counts link to their brackets, and each year's champion cells open who won and which tournaments. Attendance, retention, return rates and event counts open who or what they count. Character
popups list the actual players, with start.gg profiles where available, and source
tournaments. All links except same-page menu anchors open a new tab.

Doubles have their own event, team and partner-win tables and
\`data/doubles.json\`, and each game's page shows only that game's doubles. Team records
stay separate from singles, while attendance counts each person once per local date. The scheduled refresh collects
new doubles and rechecks recent results.

Notable upsets rank local sets by the pregame prediction's estimated winner
chance, lowest first, using cached start.gg singles from other tournaments as
well as this local. The page shows up to 10, only sets with a pregame chance under 30%,
so it can show fewer. Records and head-to-heads are from before each set.
The numbers behind each ranking are in \`data/global-upsets.json\`; records
include no results after the target set.

The Melee page has its own list, from Melee sets and Melee history only, with its
numbers in \`data/melee/global-upsets.json\`. A set counts once both players' histories
are cached, and \`node --env-file=.env series/backfill-upsets.mjs --game melee --fetch\`
adds anyone new.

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
    formalTitle: 'University at Buffalo Competitive Smash Brothers History and Data Analysis on Start.gg',
    favicon: 'favicon.svg',
    // addresses that name a street, not a building. UB Playing Melee's own start.gg pages say they're in the Student Union.
    // a night with only a zip and no room on its page is N/A
    homeNames: {
      Buffalo: 'N/A', '45 Lee Rd': 'Clemens Hall', '170 Founders Prom': 'Norton Hall',
      '150 Mary Talbert Way': 'Student Union', 'Mary Talbert Way #150': 'Student Union',
    },
    // the api only gives these nights the 14260 zip. each one's start.gg details page names its room in the Student Union
    venues: Object.fromEntries([180082, 181357, 183062, 184187, 186087, 194153, 196005, 198608, 200016, 202082, 203347].map((id) => [id, 'Student Union'])),
    lede: 'Every University at Buffalo Super Smash Bros. tournament on start.gg, from the earliest in fall 2019 to today.',
    short: 'UB Smash',
    // vercel web analytics, which also has to be enabled on the ub-smash project
    analytics: true,
    academic: true,
    sinceNote: "The first UB tournament on start.gg. UB ran Smash events before that, going back to Smash 64 in 1999, and those aren't counted here.",
    numbersNote: 'This is every UB event on start.gg: Ultimate, Melee, NASB and the casual ones on the Misc. page. Two tournaments on the same date count as one event. Each game or format at an event is its own bracket, which is why there are more brackets than events. Click a number to see what\'s in it.',
    extras: ['redemption'],
    allWinners: ['ultimate', 'redemption'],
    meleePage: true,
    allNote: 'Every tournament in this view, with a link to its start.gg page. Click any header to sort.',
    viewHelp: 'Everything here is from start.gg. On weeks are the more legit tournaments, the regular competitive 1v1 ranked events, like today\'s Smash Royales. Off weeks are the fun events in between, with stuff like doubles, squad strike and randoms.',
    about: [
      'Every number on this page comes from start.gg. UB has been running Smash on and off since the original Smash 64 came out in 1999, long before start.gg existed, so this only covers the start.gg years and not the whole history of the club. It starts at UB Smash Ultimate Singles Fall 2019 #6 on 2019-10-30, the first UB event on start.gg.',
      'New events get added every 2 days. If it has Royale in the name it\'s an on week, and if it\'s named like a club event it\'s an off week. Melee-only events go to Melee and any other UB event goes to Misc. Events. It doesn\'t matter who ran it.',
    ],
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
        note: 'The numbers up top count every UB tournament once, including Melee-only events and Misc. Events. The cards below count on and off weeks, from before and after the club became the Smash Royale Series. Melee and Misc. Events have their own pages.',
        listNote: 'Every on-week and off-week event, with a link to its start.gg page and its own attendance. Click any header to sort. For an off week, the winner is from its main bracket, with the format next to it.',
      },
      {
        file: 'on-weeks.html', events: 'all', nights: 'on', where: 'both',
        note: 'Only the regular numbered events, from before and after the club became the Smash Royale Series. Every card counts just these.',
        listNote: 'Every on week, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'off-weeks.html', events: 'all', nights: 'off', where: 'both',
        note: 'Only off-week club events, from before and after the club became the Smash Royale Series. Every card counts just these. Singles and doubles wins stay separate.',
        listNote: 'Every off week, with a link to its start.gg page and the winner of its main bracket, with the format next to it. Click any header to sort.',
      },
      {
        file: 'offline.html', events: 'all', nights: 'both', where: 'offline',
        note: 'Every tournament played in person, on and off weeks, from before and after the club became the Smash Royale Series. Every card counts just these.',
        listNote: 'Every in-person tournament, with a link to its start.gg page. Click any header to sort. For an off week, the winner is from its main bracket, with the format next to it.',
      },
      {
        file: 'offline-on-weeks.html', events: 'all', nights: 'on', where: 'offline',
        note: 'Only the regular numbered events played in person, from before and after the club became the Smash Royale Series. Every card counts just these.',
        listNote: 'Every in-person on week, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'offline-off-weeks.html', events: 'all', nights: 'off', where: 'offline',
        note: 'Only off-week club events played in person, from before and after the club became the Smash Royale Series. Every card counts just these. Singles and doubles wins stay separate.',
        listNote: 'Every in-person off week, with a link to its start.gg page and the winner of its main bracket, with the format next to it. Click any header to sort.',
      },
      {
        file: 'online.html', events: 'all', where: 'online',
        note: 'Every UB event played online: on weeks, off weeks and one-off events other groups ran. Every card counts just these.',
        listNote: 'Every online tournament, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'royale.html', events: 'royale', nights: 'both',
        note: 'Since the club became the Smash Royale Series, on and off weeks together. Every card counts all of them.',
        listNote: 'Every tournament since the Smash Royale Series started, with a link to its start.gg page. Click any header to sort. For an off week, the winner is from its main bracket, with the format next to it.',
      },
      {
        file: 'royale-on-weeks.html', events: 'royale', nights: 'on',
        note: 'Just the numbered Smash Royales.',
        listNote: 'Every numbered Smash Royale, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'royale-off-weeks.html', events: 'royale', nights: 'off', everyEvent: false,
        note: 'Only off-week club events since the club became the Smash Royale Series. Every card counts just these. Singles and doubles wins stay separate.',
        listNote: 'Every off week since the Smash Royale Series started, with a link to its start.gg page and the winner of its main bracket, with the format next to it. Click any header to sort.',
      },
      {
        file: 'melee.html', events: 'melee',
        note: 'Every Melee bracket at UB on start.gg: UB Playing Melee, Midweek Melee at UB and the Melee brackets in the Smash Royale Series. Every card counts Melee only.',
        listNote: 'Every UB Melee tournament, with a link to its start.gg page. Click any header to sort. At a Smash Royale the attendance is the Melee bracket\'s entrants.',
      },
      {
        file: 'one-offs.html', events: 'oneoffs',
        note: 'One-off tournaments other groups ran at UB, like SGA, UBCon and other student groups. They aren\'t on weeks or off weeks, and there are no attendance charts here.',
        about: [
          'Everything here comes from start.gg. This page has the saved casual Ultimate tournaments at UB.',
          'The tournament tables cover SGA events, UBCon, Lambda Theta Phi, UB Esports Welcome Week and the joint student-group tournament. A bracket being listed doesn\'t mean it actually ran.',
          'These casual tournaments don\'t count toward the competitive Ultimate or Melee views, and there are no attendance charts here.',
        ],
        listNote: 'Every one-off, with a link to its start.gg page. Click any header to sort.',
      },
      {
        file: 'nasb.html', events: 'nasb',
        note: 'Only the Nickelodeon All-Star Brawl side brackets from UB club nights. Every number here counts just these, and none of them count toward Ultimate or Melee.',
        about: [
          'The Nickelodeon All-Star Brawl (NASB) side brackets from UB club nights on start.gg. They never count toward Ultimate or Melee stats.',
          'A bracket being listed doesn\'t mean it actually ran, and entrant counts are sign-ups, not who showed up.',
        ],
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
      { name: 'Smash Royale Series', season: 'Since fall 2023', re: /smash royale #\d+/i },
      { name: 'UB Playing Melee', season: '2023 to 2024', re: /ub playing melee/i },
      { name: 'Melee @ UB Smash Club', season: '2025', re: /melee @ ub/i },
      { name: 'Midweek Melee at UB', season: 'Since fall 2025', re: /midweek melee/i },
    ],
    readme: (c) => `# University at Buffalo Competitive Smash Brothers History and Data Analysis

View: open \`index.html\` in a browser (double-click). No server, no build, no internet needed.
Charts are static SVGs in \`images/\`, raw numbers in \`data/\` (JSON + CSV).

## What's inside

- ${c.events} events: ${c.numbered} numbered (series numbered 1–${c.highest(/royale #(\d+)/i)}; #13 skipped over summer 2024)
  plus ${c.offweeks} off-week club events in between them during term. On weeks are the traditional
  competitive 1v1 ranked events, and off weeks are fun events with extra modes. Every view with off weeks
  counts them in every card, and the numbers at the top of a page always count that view,
  in any game. Its running totals finish on the same numbers.
  The options at the top of the page change the whole dataset:
  - \`index.html\`: all of UB Smash, every start.gg tournament since fall 2019. The numbers at the
    top, the running totals and the by-the-numbers card are one count of all of it, Melee-only
    events and Misc. Events included, with each date, bracket, set and person counted once.
    Click a number to see what it counts. The cards below count on and off weeks, and
    Melee-only events are on the Melee page instead.
  - \`on-weeks.html\`: the same, only the regular numbered events.
  - \`off-weeks.html\`: the same, only off-week club events.
  - \`royale.html\`: the nights since the fall 2023 rebrand and consolidation into the Smash Royale Series, on
    and off weeks together. These are the numbers below.
  - \`royale-on-weeks.html\`: just the numbered Royales.
  - \`royale-off-weeks.html\`: just the off-week club events since the rebrand and consolidation.
  - \`offline.html\` and \`offline-on-weeks.html\`: all of UB Smash played in person.
  - \`offline-off-weeks.html\`: all of UB Smash's off-week club events played in person.
  - \`online.html\`: one combined archive of every UB event played online, one-offs and
    the 2020 UB Smash Offline nights included (their own pages call them online), with no
    separate on-week or off-week view.
  - \`melee.html\`: every Melee bracket at UB, on its own.
  - \`one-offs.html\`: casual tournaments, with no attendance charts or winner rankings.
  - \`nasb.html\`: only the NASB side brackets, with their own numbers, top finishers and
    bracket list. NASB never counts toward Ultimate or Melee stats.
  Each has its own raw numbers in a folder under \`data/\`.
  All three off-weeks-only views count off weeks in every card, including winners,
  characters, matchups and rivalries. Singles and doubles wins stay separate, with
  each partner credited for a doubles win. Top-8 consistency and upsets
  use singles brackets only.
- All UB views use the blue Smash logo as their tab icon. Venue labels name the building,
  from start.gg's address or the event's own page: Clemens Hall, Norton Hall, O'Brian Hall
  and the Student Union. A night with nothing better than a zip says N/A.
- The light and dark themes are dark blue for all of UB Smash, brighter blue for
  Royale, purple for Melee, yellow for miscellaneous events and orange for NASB. The numbered-series
  chart uses blue circles for Ultimate and purple squares for Melee.
- UB's start.gg history starts at UB Smash Ultimate Singles Fall 2019 #6 (2019-10-30). No
  other Smash game has run at UB on start.gg. Before the rebrand and consolidation a numbered singles event
  is an on week, and doubles and house-rule nights are off weeks. \`nights.json\` in each
  research folder lists every event and why.
- Largest Attendance: ${c.top.name}, ${c.top.attendees} attendees, ${c.top.date}.
- Winners merged by start.gg player id across alias/sponsor changes.
- Events-attended ranking from full Ultimate, side bracket and Melee entrant lists plus the
  off-week brackets, once per person per date (Unique lifetime players: ~${c.enteredCount.toLocaleString('en-US')}, a best guess).
  Two tournaments on one date share a night. Aliases merge by player id, saved
  profile links or the confirmed ids in \`series/player-aliases.json\`. Guests with the
  same name count as one person, joined to a start.gg account with that name if there is one.
  A night someone only got DQed on doesn't count for them, unless they made a top 8 that night, and someone with nothing but those isn't counted.
  Two real accounts with one name stay separate unless a check of their start.gg sets says they're one person.
- Character cards, matchups and character history show the percentage and counts
  of scored games with both characters reported, and the percentage of sets with
  both characters reported for every game. Unscored games stay outside the game total.
  The over-time chart lets you pick from the full Ultimate roster, up to 5 characters at once.
- First tournament wins exclude redemption brackets.
  Timeline playback has a speed control, shows the top 5 winners per game and keeps cumulative
  brackets, nights, Unique lifetime players, recorded sets and games played.
- The attendance chart shows every event by default, with an optional Play and speed control, and numbers that build up as it plays.
- The player map on every page shows totals per place, from the locations people put on their start.gg profile. A city with
  fewer than 3 people counts toward its region or state, and no per-player location is saved in this repo or on the pages.
- Redemption bracket, another nickname for an amateur bracket, ranked separately (${c.redemptionEvents} events).
- Page also has most played H2Hs from every singles set (a switch narrows them
  to sets with characters reported), top-8 consistency and
  notable upsets, school-year retention, seasonality, character usage
  with 95% ranges, character matchups, return rates, cumulative
  player growth and a Buffalo card for players in both series.

## Data files

- \`data/tournaments.json/.csv\`: every tournament + winners
- \`data/standings.json\`: top 8 of each event (Ultimate, Redemption, Melee)
- \`data/winners.json/.csv\`: singles wins and every top-8 finish per player
- \`data/matchups.json/.csv\`: character vs character game records (every pair with a reported game)
- \`data/head-to-head.json/.csv\`: player most played H2Hs from every completed singles set, with games won from reported set scores
- \`data/top8-rates.json/.csv\`: top-8 and tournament-win rates over events entered
- \`data/favourites.json\`: favourites, upsets, first-time champions and tournament-win spread
- \`data/seasonality.json/.csv\`: tournaments and average attendance by month of year
- \`data/retention.json/.csv\`: attendance histogram, return rates, newcomers by year, cumulative players
- \`data/cross-series.json/.csv\`: players entered in both series, combined events and wins
- \`data/charts-data.json\`: arrays backing the charts

## Sources and coverage

The overview's Events, Unique lifetime players, Most wins and Largest Attendance
boxes open their source lists. Placement counts link to their brackets, and each year's champion cells open who won and which tournaments. Attendance, retention, return rates and event counts open who or what they count. Character
popups list the actual players, with start.gg profiles where available, and source
tournaments. All links except same-page menu anchors open a new tab.

Doubles have their own event, team and partner-win tables and
\`data/doubles.json\`, and each game's page shows only that game's doubles. Team records
stay separate from singles, while attendance counts each person once per local date. The scheduled refresh collects
new doubles and rechecks recent results.

Notable upsets rank local sets by the pregame prediction's estimated winner
chance, lowest first, using cached start.gg singles from other tournaments as
well as UB. Each view shows up to 10, only sets with a pregame chance under 30%,
so some views have fewer. Records and head-to-heads are from before each set. The numbers
behind each ranking are in each view's \`global-upsets.json\`; records include
no results after the target set.

The Melee page has its own list, from Melee sets and Melee history only, with its
numbers in \`data/melee/global-upsets.json\`. A set counts once both players' histories
are cached, and \`node --env-file=.env series/backfill-upsets.mjs --game melee --fetch\`
adds anyone new.

Discovery requires a verified Buffalo/Amherst NY campus venue or a
Buffalo-specific institution name. Online archives also accept recognized club
names. The letters UB alone, or an organizer alone, do not identify the university.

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

// how the both-series card names the two, the same way round on each series' page
export const BOTH_SERIES = 'University at Buffalo Smash and Monday Night SmashBall (Buffalo\'s current local tournament not affiliated with UB)';

// the third link in every series switcher: Samatracker, a static page with
// both series plus web versions of the bot's lookup commands. url is its
// Vercel address; empty means the switcher links at the hub relatively
// (works for local double-click viewing). linked: false hides it from the series pages while the hub stays private
export const HUB = {
  title: 'Samatracker',
  short: 'Samatracker',
  url: 'https://samatracker.vercel.app',
  outDir: 'web',
  linked: false,
};
