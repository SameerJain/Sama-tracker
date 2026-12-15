# Sama-tracker — agent context (read this first)

Distilled 2026-12-15 so a session can skip `AGENTS.md` (88k chars) and
`README.md` (90k). Read this, then grep `AGENTS.md` by heading only for the
one section you need. Current in-flight work lives in `HANDOFF.md` (repo
root) — check it and `git status` before assuming anything is committed.

## What this is

Discord bot (owner: Samatron) for the Buffalo Smash Discord: follows Smash
players/tournaments on start.gg, posts results, answers slash commands,
follows Slippi ranked. Plain JS ESM, Node 22.9+, no build/TS/linter. Deps:
`discord.js`, `@anthropic-ai/sdk` only. Push to `master` = Railway deploy.

## Token-saving kit (use in this order)

1. **This file** — map + traps below.
2. **Graphify graph** (`graphify-out/`, gitignored, built from `src/` only;
   refreshed 2026-12-15: 1357 nodes, 5527 edges, 50 communities). Query it
   before grep/read:
   - `graphify def <name>` — where defined (cheapest)
   - `graphify callers <name>` — every call site + rg cross-check
   - `graphify query "<question>" --budget 1500`
   - `graphify path "A" "B"`, `graphify explain "<node>"`
   - `graphify update src` after code changes (AST only, no LLM cost)
   - Hubs: `graphify-out/GRAPH_REPORT.md` (god nodes, communities).
   - `series/` is NOT in the graph — grep there.
3. **Claude-Mem** — search memory before re-deriving: smart search
   (index → timeline → fetch only chosen IDs). Open work state is injected
   at session start; write to it as you go (`work_state_write`).
4. **Skill router** (loads 0–1 skills instead of a catalog):
   `si route "<task>" --strict` (fallback: same args to
   `python C:/Users/samee/.agents/skills/agent-token-saver-skill-router/scripts/agent_token_saver.py`).
   If `si` dies with a `\U` SyntaxError after a reinstall, make line 2 of
   `~/.local/bin/si` a raw docstring (`r"""`). Ponytail always applies: smallest complete change,
   audit touched files first, review + debt count after.
5. **Grep by heading**: `grep -n "^#" AGENTS.md` gives the index
   (Guardrails, Definition of done, Discord limits, How it fits together,
   Multi-server, start.gg requests, Slippi, Command replies, State,
   Background posts, Spanish, Fun commands, Prediction model, Vocabulary
   and ids, Tests, Series pages, Style). Read only your section.

## Code map (`src/`)

- `index.js` startup/registration, `master.js`+`master-page.js` `/master`
  web view (runs real handlers via stand-in interactions), `health.js`.
- `commands/` definitions.js (Discord limits!), index.js routing,
  handlers by area, shared.js (`sendEmbeds`, `failureMessage`), turns.js
  (`inTurn` per-person queue), history.js caches, confirm.js buttons.
- `embeds/` every card; shared.js helpers/colors/`FOOTER`, `messages()`
  embed-limit splitting. Every bot message gets a picture (avatar last
  resort; `sendEmbeds`/`withPictures` upload start.gg images).
- `startgg/` + `startgg.js` all start.gg queries via one rate-limited
  `query()` (800ms gap, 80/min). `fitPage` splits pages that bust the
  1000-object complexity limit; page-1 `totalPages` is the only reliable end.
- `tracker/` background loops + auto-posts (sets, streams, calls, next
  opponents, tournaments, recaps, threads). One file per kind.
- `store.js` `state` + `save()` (schema in top comment). State is a Proxy:
  per-server keys resolve via `guildLocal` AsyncLocalStorage; never keep a
  server's channel/data in a module variable — checks run concurrently.
- `message-settings.js` `SWITCHES` (the one list of auto-post switches),
  `postsOn()` resolves server switch vs per-tournament override.
- `i18n.js` + `i18n/es/` Spanish: call `t` at send time, never at import.
- `slippi.js`/`slippi/` Slippi GraphQL (internal.slippi.gg, 1/sec turns);
  `predict.js` `/predict` log-odds model; `fun/` game characters
  (`makeFun`, Claude `claude-sonnet-5-5` since 2026-12-15; helper in
  `ask.js` stays haiku); `espn.js` Bills/Sabres; `accounts.js` linking;
  `reports.js` period summaries. `series/` + `monday-night-smashball/`,
  `ub-smash-royale/` are static Vercel pages — separate deploy, and the bot
  must never import from outside `src/` (Docker copies `src/` only).

## Guardrails (non-negotiable)

- Never run `npm start`/`npm run dev` — `.env` is production; a local copy
  double-posts and splits the rate limit. Verify with `npm test` only.
- `.env` secrets never in output/commits/logs. Commit/push only when the
  owner asks. Finish changes end to end; hand nothing back half-done.
- Every line gets a test (`npm run coverage` gate vs
  `test/coverage-baseline.json`; it can only go down via `--update` after
  covering). New command/subcommand needs a `runs` row in
  `test/commands.test.js`.

## Definition of done (user-visible change)

1. Code in `src/`. 2. User text: `definitions.js` + `help()` in
`embeds/system.js` + reply strings. 3. README rows + any quoted numbers.
4. Tests covering every added line. 5. `npm test` green and
`definitions.js` within Discord limits (names ≤32, descriptions ≤100,
25 options/level, required before optional — `test/definitions.test.js`
checks). Counts drift: verify, don't trust memory (35 commands at last
count in AGENTS.md).

## Traps that bite

- Handlers: check input, `deferReply()` before first start.gg call (3s
  Discord limit); slow work via `withCountdown`/`sendEmbeds`. Throw
  `ApiError` for API failures; specific user messages reply + return.
- Ids: `userId` (keys `state.players`) ≠ `playerId` (sets) ≠ entrant id
  (`set.winnerId` vs `side.id`). `discordId` from start.gg connection is
  the only proof of ownership. Slot score −1 = DQ. States: 1 waiting,
  2 live, 3 done, 4 ready, 6 called, 7 queued.
- Posts: call `messageEnabled`/`postsOn` right before sending, with due
  time (except documented live exceptions: streams/calls/next/events).
  Every post records itself in state or a restart repeats it.
- Multi-server: one posts channel per server (`postsChannelId()`); each
  server registers its own commands in its own language. New per-server
  key → `emptyGuild`; one-per-bot → `empty` + `GLOBAL_KEYS`.
- Spanish: whole sentences through `t` (fragments can't reorder);
  `node scripts/spanish.js` must pass (`test/spanish.test.js` enforces).
- start.gg: new paginated query gets `$perPage` + `fitPage`, page sizes
  near hand-tuned limits (40 sets, 30 filtered/2v2, 10 with games).
- Series pages: rebuild all + `node series/build-all.mjs`, then
  `node series/refresh.mjs --deploy-only`; never deploy one page alone.
  User-typed text is hostile: always `esc`/`scriptJson`/`csv` (see
  AGENTS.md "Site security"). No script reads the URL.
- Tests: copy the preamble in any `test/*.test.js` (temp `STATE_DIR`,
  delete `ANTHROPIC_API_KEY`, fake fetch by GraphQL text). Run whole
  `test/master.test.js`, never one test by name. `/master` in a real
  browser needs an LF copy (CRLF = blank page).

## Cheat sheet

```
npm test                         # full suite (~1350 tests, 20-60s)
npm run coverage                 # gate vs baseline
node scripts/check.js            # repo checks
node scripts/spanish.js          # Spanish completeness
graphify def/callers/query ...   # graph first, grep second
node series/build-all.mjs        # rebuild both series pages
node series/refresh.mjs --deploy-only   # deploy series pages
```

Deep dives: `AGENTS.md` sections above · `graphify-out/GRAPH_REPORT.md` ·
`HANDOFF.md` (current state) · `ARCHITECTURE_AUDIT.md` (owner-gated, not
started). `AGENTS.md`/`CLAUDE.md`/`graphify-out/` are gitignored/local;
this file is tracked so any clone gets it.
