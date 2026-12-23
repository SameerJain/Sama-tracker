# Monday Night SmashBall @ Heart of the Game: Ultimate stats

View: open `index.html` in a browser (double-click). No server, no build, no internet needed.
Charts are static SVGs in `images/`, raw numbers in `data/` (JSON + CSV).

## What's inside

- 190 events at the Buffalo local, Heart of the Game, 85 S Rossler Ave, Buffalo, NY (series numbers 1–192).
  The Ultimate | Melee | Street Fighter 6 | Rivals of Aether toggle at the top switches the whole page between games:
  `index.html` has Ultimate results, with the whole night in its events, players, attendance and sets total.
  `melee.html` is Melee brackets only.
- Largest Attendance: Monday Night SmashBall 100 $100 POT BONUS @ Heart Of The Game, 58 attendees, 2025-02-03.
- Ultimate only: 190 Ultimate Singles events, 8,486 sets, 4,908 games with
  reported characters, 86 distinct characters. Plus Melee brackets from 54 events, with their own page.
- Winners merged by start.gg player id across alias/sponsor changes. Singles and doubles wins
  stay separate; each partner gets credit for a doubles win.
  Events-attended ranking from full Ultimate, side bracket and Melee entrant lists, one per player per event
  (Unique lifetime players: ~406, a best guess).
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

- `data/tournaments.json/.csv`: every tournament + Ultimate winner
- `data/standings-ultimate.json`: top 8 of each Ultimate event
- `data/winners.json/.csv`: singles wins and every top-8 finish per player, signature character
- `data/characters.json/.csv`: games + game-wins per character
- `data/matchups.json/.csv`: character vs character game records (every pair with a reported game)
- `data/head-to-head.json/.csv`: player most played H2Hs from every completed singles set, with games won from reported set scores
- `data/top8-rates.json/.csv`: top-8 and tournament-win rates over events entered
- `data/favourites.json`: favourites, upsets, first-time champions and tournament-win spread
- `data/seasonality.json/.csv`: tournaments and average attendance by month of year
- `data/retention.json/.csv`: attendance histogram, return rates, newcomers by year, cumulative players
- `data/cross-series.json/.csv`: players entered in both series, combined events and wins
- `data/charts-data.json`: arrays backing the charts

## Sources and coverage

The overview's Events, Unique lifetime players, Most wins and Largest Attendance
boxes open their source lists. Placement counts link to their brackets, and each year's champion cells open who won and which tournaments. Attendance, retention, return rates and event counts open who or what they count. Character
popups list the actual players, with start.gg profiles where available, and source
tournaments. All links except same-page menu anchors open a new tab.

Doubles have their own event, team and partner-win tables and
`data/doubles.json`, and each game's page shows only that game's doubles. Team records
stay separate from singles, while attendance counts each person once per local date. The scheduled refresh collects
new doubles and rechecks recent results.

Notable upsets rank local sets by the pregame prediction's estimated winner
chance, lowest first, using cached start.gg singles from other tournaments as
well as this local. The page shows up to 10, only sets with a pregame chance under 30%,
so it can show fewer. Records and head-to-heads are from before each set.
The numbers behind each ranking are in `data/global-upsets.json`; records
include no results after the target set.

The Melee page has its own list, from Melee sets and Melee history only, with its
numbers in `data/melee/global-upsets.json`. A set counts once both players' histories
are cached, and `node --env-file=.env series/backfill/upsets.mjs --game melee --fetch`
adds anyone new.

## Rebuild

Research scrape lives in `../../data/monday-night-smashball/`
(`tournaments.json`, `tournaments-events.json`, `standings.json`,
`chars-by-event.jsonl`). To regenerate this folder:

```sh
node series/sites/monday-night-smashball/build.mjs
```

To re-scrape start.gg (needs STARTGG_TOKEN in .env), see the scripts in
your temp dir: mnsg-step1/2/3/4u/scan/update (owner + NY date-chunk scan,
events, standings, character games).
