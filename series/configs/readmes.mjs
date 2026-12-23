// the README each series' folder gets with a build. every line's text is what people see, so none of it is wrapped here
const HOW_TO_VIEW = `View: open \`index.html\` in a browser (double-click). No server, no build, no internet needed.
Charts are static SVGs in \`images/\`, raw numbers in \`data/\` (JSON + CSV).`;

const CHART_AND_MAP = `- The attendance chart shows every event by default, with an optional Play and speed control, and numbers that build up as it plays.
- The player map on every page shows totals per place, from the locations people put on their start.gg profile. A city with
  fewer than 3 people counts toward its region or state, and no per-player location is saved in this repo or on the pages.`;

const SHARED_FILES = `- \`data/matchups.json/.csv\`: character vs character game records (every pair with a reported game)
- \`data/head-to-head.json/.csv\`: player most played H2Hs from every completed singles set, with games won from reported set scores
- \`data/top8-rates.json/.csv\`: top-8 and tournament-win rates over events entered
- \`data/favourites.json\`: favourites, upsets, first-time champions and tournament-win spread
- \`data/seasonality.json/.csv\`: tournaments and average attendance by month of year
- \`data/retention.json/.csv\`: attendance histogram, return rates, newcomers by year, cumulative players
- \`data/cross-series.json/.csv\`: players entered in both series, combined events and wins
- \`data/charts-data.json\`: arrays backing the charts`;

const SOURCES = `## Sources and coverage

The overview's Events, Unique lifetime players, Most wins and Largest Attendance
boxes open their source lists. Placement counts link to their brackets, and each year's champion cells open who won and which tournaments. Attendance, retention, return rates and event counts open who or what they count. Character
popups list the actual players, with start.gg profiles where available, and source
tournaments. All links except same-page menu anchors open a new tab.

Doubles have their own event, team and partner-win tables and
\`data/doubles.json\`, and each game's page shows only that game's doubles. Team records
stay separate from singles, while attendance counts each person once per local date. The scheduled refresh collects
new doubles and rechecks recent results.`;

const MELEE_UPSETS = `The Melee page has its own list, from Melee sets and Melee history only, with its
numbers in \`data/melee/global-upsets.json\`. A set counts once both players' histories
are cached, and \`node --env-file=.env series/backfill/upsets.mjs --game melee --fetch\`
adds anyone new.`;

const thousands = (n) => n.toLocaleString('en-US');

export const mondayReadme = (c) => `# Monday Night SmashBall @ Heart of the Game: Ultimate stats

${HOW_TO_VIEW}

## What's inside

- ${c.events} events at the Buffalo local, Heart of the Game, 85 S Rossler Ave, Buffalo, NY (series numbers 1–${c.highest(/smashball (\d+)/i)}).
  The Ultimate | Melee | Street Fighter 6 | Rivals of Aether toggle at the top switches the whole page between games:
  \`index.html\` has Ultimate results, with the whole night in its events, players, attendance and sets total.
  \`melee.html\` is Melee brackets only.
- Largest Attendance: ${c.top.name}, ${c.top.attendees} attendees, ${c.top.date}.
- Ultimate only: ${c.ultEvents} Ultimate Singles events, ${thousands(c.totalSets)} sets, ${thousands(c.totalGames)} games with
  reported characters, ${c.charCount} distinct characters. Plus Melee brackets from ${c.meleeEvents} events, with their own page.
- Winners merged by start.gg player id across alias/sponsor changes. Singles and doubles wins
  stay separate; each partner gets credit for a doubles win.
  Events-attended ranking from full Ultimate, side bracket and Melee entrant lists, one per player per event
  (Unique lifetime players: ~${thousands(c.enteredCount)}, a best guess).
- Known multiple accounts share the same identity mapping as UB Smash and the hub, and
  guests with the same name count as one person. A night someone only got DQed on doesn't count for them, unless they
  made a top 8 that night, and someone with nothing but those isn't counted.
  Attendance counts a person once per date, with no attendance tiers. Character
  cards show reporting percentages with counts and denominators. The character
  timeline lets you pick up to 5 characters at once.
${CHART_AND_MAP}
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
${SHARED_FILES}

${SOURCES}

Notable upsets rank local sets by the pregame prediction's estimated winner
chance, lowest first, using cached start.gg singles from other tournaments as
well as this local. The page shows up to 10, only sets with a pregame chance under 30%,
so it can show fewer. Records and head-to-heads are from before each set.
The numbers behind each ranking are in \`data/global-upsets.json\`; records
include no results after the target set.

${MELEE_UPSETS}

## Rebuild

Research scrape lives in \`../../data/monday-night-smashball/\`
(\`tournaments.json\`, \`tournaments-events.json\`, \`standings.json\`,
\`chars-by-event.jsonl\`). To regenerate this folder:

\`\`\`sh
node series/sites/monday-night-smashball/build.mjs
\`\`\`

To re-scrape start.gg (needs STARTGG_TOKEN in .env), see the scripts in
your temp dir: mnsg-step1/2/3/4u/scan/update (owner + NY date-chunk scan,
events, standings, character games).
`;

export const ubReadme = (c) => `# University at Buffalo Competitive Smash Brothers History and Data Analysis

${HOW_TO_VIEW}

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
  off-week brackets, once per person per date (Unique lifetime players: ~${thousands(c.enteredCount)}, a best guess).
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
${CHART_AND_MAP}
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
${SHARED_FILES}

${SOURCES}

Notable upsets rank local sets by the pregame prediction's estimated winner
chance, lowest first, using cached start.gg singles from other tournaments as
well as UB. Each view shows up to 10, only sets with a pregame chance under 30%,
so some views have fewer. Records and head-to-heads are from before each set. The numbers
behind each ranking are in each view's \`global-upsets.json\`; records include
no results after the target set.

${MELEE_UPSETS}

Discovery requires a verified Buffalo/Amherst NY campus venue or a
Buffalo-specific institution name. Online archives also accept recognized club
names. The letters UB alone, or an organizer alone, do not identify the university.

## Rebuild

Research scrape lives in \`../../data/ub-smash-royale/\`
(\`royale-all.json\`, \`tournaments-events.json\`, \`standings.json\`,
\`attendance-offweek.json\`, \`offweek-tournaments.json\`, and
\`offweek-chars-by-event.jsonl\` for the off-week singles sets).
Its \`pre-rebrand/\`, \`melee/\` and \`one-offs/\` folders hold the same files for those nights.
\`node --env-file=.env series/backfill/ub.mjs\` scrapes whatever a \`nights.json\` there adds.
To regenerate this folder:

\`\`\`sh
node series/sites/ub-smash-royale/build.mjs
\`\`\`
`;
