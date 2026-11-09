# Samatracker

The web companion to the Sama-tracker Discord bot. No server, no secrets, no
start.gg token: `index.html` reads the cached bundle in `data/buffalo.json`
and Slippi lookups go straight from the visitor's browser to slippi.gg.

View: serve the folder with any static server, since a page opened straight from
disk can't read its own data file or load modules. `data/buffalo.json` and `lib/`
have to exist first, so build them with `node web/build.mjs` (it only reads the
saved research for both series, including UB's pre-rebrand events).

`lib/` is the bot's own code, copied in by the build: `src/format.js` for counts,
placements and medals, `src/slippi/shared.js` for ranks, connect codes and Slippi
profiles, and the rank badges from `src/assets`. The shared series link helper
is copied to `lib/browser-links.js`. So a rank or a plural reads the
same here as in Discord. Both files import nothing, which is what lets a browser
load them, so keep it that way.

## What's inside

Web versions of the bot's lookups (a bot-command → web mapping lives on the
page itself). Everything portable runs here; live tournaments, server roles
and pings, and AI posts stay in Discord.

- Buttons to both data pages (Buffalo's Monday Night SmashBall city local and University at Buffalo Smash).
- Clickable overview boxes: Events, Unique lifetime players, Most wins and Largest Attendance.
  Each opens the cached source tournaments, players or winning brackets. The player
  count shows a ~ since it's a best guess: guests with the same name count as one
  person, and two real accounts with one name stay separate.
- Player lookup: events, every singles top-8 finish, characters, first and last appearance.
  Full cards carry follow, "this is me" and head-to-head buttons.
  Character coverage shows the percentage and counts of scored games with both
  characters reported, and sets with at least one character game. Missing scores
  stay outside the game denominator.
  Both series use the same account mapping: shared player ids and profile links,
  plus the owner-confirmed Kabayeezy and MRW guest ids. Saved follows resolve old
  guest ids to the consolidated person.
  CGK and KingCoreyFTW have reviewed guest-account groups. CoreyIsHot stays
  separate: the accounts entered the same brackets as separate players.
  Placement cells and character names open source lists; character popups list
  the actual players with their start.gg profiles where available.
- Head-to-head: the set and game record from every Ultimate Singles set the
  two played at either series, plus shared tournaments and finals.
  Odds need live set histories, so those stay `/predict` in Discord.
- Followed: a track list in this browser's localStorage, like `/track`
  without posting anything. "This is me" is `/link` without an account.
- Buffalo overall: players in both series, by combined events.
- Series leaders and recent tournaments across both series.
- Doubles event results, top 8s, team set records and partner-win credits, with
  Ultimate and Melee in separate tables. Team wins never join singles totals, and entering singles
  and doubles on one night never adds a second attendance entry.
- Notable upsets ranked by pregame prediction from cached start.gg singles histories,
  including other tournaments, using results from before each set only. Each list shows up
  to 10, only sets with a pregame chance under 30%, so a list can be shorter.
- The tab icon is UB Smash's, copied from `ub-smash-royale/favicon.svg` when the page builds.
- Each series' events and players match its own home page: every saved folder, each counted once
  by `series/shared/totals.mjs`, and a person on both series counts once in the total.
- Every link except same-page hash anchors opens a new tab, including popup links.
- Slippi ranked lookup by connect code, with the same rank badges as the bot's
  cards, plus a watchlist kept in the browser's own localStorage (this device
  only, and it never pings anyone). "Refresh ranks" asks slippi.gg again.
- Status card with the bundle's freshness, so the staleness is visible.

## Rebuild

```sh
node series/build-all.mjs
```

That rebuilds both series viewers and this bundle. Or just the bundle:

```sh
node web/build.mjs
```

## Deploy

A third Vercel project rooted at `web/`, live at
https://samatracker.vercel.app (like the two series projects are rooted at
their folders). A Windows task runs `node series/refresh.mjs`, which refreshes
each series every 2 days and deploys this with them, straight from disk with no
commit or push. `node series/refresh.mjs --deploy-only` redeploys all three as
they are. Its address lives in `HUB.url` in
`series/configs.mjs`, which the series switchers link at. `linked: false` next to
it takes it off both series pages. That's how it is for now, since this page is
behind them. It still deploys and still works at its address, and taking `linked`
out brings the link back.

## Security

The build writes `vercel.json` and `.vercelignore` into each site's folder, from
`series/shared/security.mjs`, so every deploy sends the headers. Change them
there, since a build overwrites both files. A script can only run from this site,
and the only other site the page can ask anything is Slippi. Nothing can put the
page in a frame. A new script, style or outside request has to fit that policy, so
keep scripts in `.js` files and styles in `styles.css`, with no `onclick=` or
`style=` in the HTML, including HTML that `app.js` writes.

## More analysis ideas (not built yet)

Cheap ones, from data already scraped: repeat finals (the same pair meeting
in two finals), first-time winners per year, attendance records by weekday
venue, character loyalty (players who never switch), longest gaps between
tournament wins. Pricier ones, needing new scraping: upset rate by seed tier per
series, month-over-month newcomer stickiness per TO era.
