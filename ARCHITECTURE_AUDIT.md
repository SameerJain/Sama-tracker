# SamaTracker Discord bot architecture audit

13 December 2026 · Local master at `260ad4d` plus the requested bot and dashboard changes. Line references refer to this working tree. The archive refresh since `561d9aa` changed only Buffalo data.

**Keep the current bot.** A player command is easy to follow from its definition to its handler. The hard parts are deciding which server is active, what a failed external call means, and whether an earlier decision is still valid after an asynchronous operation. Start with state recovery and matchmaking. Neither needs a framework, a new database or a rewrite.

This is a read-only review of the Discord runtime, including its owner controls. The separate series websites, the quality of individual archive records and production data are outside scope. I made no changes to address the debt below. The new command names, dashboard interactions, helper answers and question feed were requested separately.

> **Follow-up, 15 December 2026.** This audit describes the December 13 checkout. See the [current architecture and fixes](docs/architecture.md) for file locations, regression coverage and remaining tradeoffs.

## How the bot works today

```text
Discord gateway
  src/index.js  bootSingle / bootMulti, registerCommands, event listeners
    ├─ interactions → commands/turns.js → commands/index.js → feature handlers
    │                    └─ command scheduling           ├─ embeds + translations
    │                                                   └─ Discord replies / buttons
    └─ direct mentions → mentions.js ─┐
                  /ask-me handler ────┴─ ask.js → archive / start.gg / research tools
                                             → delivered replies → ask-history.js
Owner web controls → health.js → master.js → standIn → same command handlers
                                          → checkAction → scheduled checks
Timers → tracker/maintenance.js → guild + channel context → tracker/*.js → Discord

Shared by these paths
  store.js → guildLocal + state proxy → one state.json and a periodic backup
  message-settings.js → command visibility, post eligibility and saved lists
  startgg.js → startgg/queue.js → start.gg     slippi.js → Slippi
```

**Follow a change by feature**

| Task | Start here | Check next |
| --- | --- | --- |
| Track a player | `src/commands/definitions.js:170`, `src/commands/index.js:95–97` | `src/commands/players.js:24` (`trackAdd`), `:60` (`trackRemove`), `src/commands/index.js:485` (`trackList`). The saved subset has its own `src/commands/list.js:32–59`. |
| Enable a feature | `src/commands/settings.js:293` (`commandGroups`) | `src/message-settings.js:118` (`commandsOn`), `src/commands/index.js:39,195,434` and `src/embeds/system.js:324` (`help`). Check registration, dispatch, autocomplete and both help languages. |
| Change an automatic post | `src/commands/settings.js:37,181` (`configureSettings`, `applySettings`) | `src/message-settings.js:37–51,134–151` for time, scope and saved list. Then the specific check, for example `src/tracker/sets.js:39` (`postNewSets`). |
| Answer a question | `src/commands/index.js:522` (`askMe`) or `src/mentions.js:10` (`handleMention`) | `src/ask.js:138,181` (`askSmash`, `answerQuestion`), `src/ask-history.js:7` (`logAskHistory`), `src/master.js:121,149` (`readSnapshot`). The short conversation context and the saved owner feed have different lifetimes. |

## Evidence and scope

I enumerated relative imports and re-exports in all **89** JavaScript modules under `src/`, resolved paths, then checked reachability from `src/index.js` and strongly connected components. All 379 distinct static edges resolved. Every module was reachable. There were no static cycles. Adding literal dynamic imports found one two-module cycle, described below. Reachability cannot establish whether a particular branch is used.

Direct importer counts include re-exports. `src/startgg.js` has 37, `src/store.js` 35 (33 import `state`), `src/message-settings.js` 25, `src/embeds/index.js` 24 and `src/i18n.js` 23. `src/commands/index.js` imports 24 local modules and `src/tracker/maintenance.js` imports 18. A shared API entry point is cheap to depend on. Mutating a shared object across an await is where the cost shows up.

I checked named export candidates against source, tests, scripts and series imports, and traced duplicate decisions by hand. I used isolated Node processes, temporary files and fake Discord objects for the reproductions. No production files, credentials, Discord messages or model calls were used for those checks. The tests include 111 `*.test.js` files. There is no traffic sample here. No estimate of feature popularity or production incident rate follows from the code.

## Prioritized debt register

Severity measures what a user stands to lose. Cost estimates recurring maintenance effort, risk estimates the chance of changing behavior in a fix, and benefit estimates the value of that fix. H, M and L mean high, medium and low. A reproduced finding has a controlled example. Verified means the code path is present. A hypothesis still needs a test or a product decision.

| Order | Finding | Evidence | Severity | Cost | Risk | Benefit |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | A usable backup can be overwritten after a bad load | Reproduced | H | M | M | H |
| 2 | A temporary channel failure can move a matchmaking ping | Reproduced | H | L | L | H |
| 3 | An old expiry can remove a renewed role | Reproduced | M | M | M | H |
| 4 | Timed roles depend on a usable posting channel | Verified path | M | M | M | H |
| 5 | Overlapping searches can ping twice | Reproduced | M | L | L | M |
| 6 | A confirmation uses the earlier permission decision | Verified path, policy open | M | M | M | M |
| 7 | Manual checks report completion when queued | Reproduced | M | L | L | M |
| 8 | DM and set delivery handle interruptions differently | Verified tradeoff | M | M | H | M |
| 9 | Guild setup and command publication span several entry points | Verified structure | M | H | M | M |
| 10 | Disabled post options still look active to maintainers | Verified | L | M | L | M |
| 11 | Some tool results can end mid-record | Hypothesis about answer quality | L | L | L | M |
| 12 | Internal constants and helpers appear public | Static candidates | L | L | L | L |

### Fix first

**1. Protect the last usable state.** `src/store.js:230–245` (`load`) returns defaults immediately when the primary file is absent. A parsed array also becomes defaults through `withDefaults` at `:141–147`. With an example player in `state.json.bak`, both a missing file and `[]` produced an empty player list. Calling `flushSave` then left the backup empty too (`:287,341–354`). A malformed primary containing only `{` recovered that same player. `test/store-edges.test.js:131` covers the malformed case. Add fixtures for missing primary, wrong root type, a genuinely empty installation and a deliberately reset server. Check the backup before defaulting, validate its root too and preserve it until recovery is confirmed. Document how to reset intentionally so a deleted primary cannot silently resurrect old data.

**2. Preserve the matchmaking destination.** `src/commands/matchmaking.js:213–234` (`matchmakingSearch`) converts every channel fetch exception into a missing channel. A simulated timeout removed the saved destination and sent one role ping in the invoking channel. Distinguish confirmed deletion from timeouts and denied access. Keep the configured channel and answer privately on transient failure. Retain the intentional deleted-channel behavior in `test/matchmaking.test.js:567` and the send-failure case at `:580`.

### Next correctness work

**3. Respect renewals.** `src/commands/matchmaking.js:111–155` (`checkMatchmakingExpiry`) collects due keys, discards their timestamps and waits for members. Moving a timer from 5 to 5000 during the fetch at time 10 still removed the role once and deleted the new timer. Keep the observed deadline and role ID. Recheck before removal and before clearing the timer. Cover renewal during the removal itself and a role replacement through `src/commands/to.js:209`. Existing tests cover renewal and expiry separately at `test/matchmaking.test.js:371,402`.

**4. Make role expiry independent of posting.** `src/commands/index.js:151–153` (`wrongChannel`) lets matchmaking run anywhere. In multi-server mode `src/tracker/maintenance.js:191–211,448` routes expiry through `eachGuild`, which skips servers without a usable channel. Expiry can wait indefinitely even when the bot can manage roles. Test a joined guild with no post channel. Give this check a guild independently of the post channel, preserving the existing server scope and the skip for departed guilds.

**5. Close the interval before a successful ping.** Two simultaneous fake searches for the same user, game and server both posted. `src/commands/matchmaking.js:194–197,219–220,232–237` reads the cooldown before sending and writes it afterward. `src/commands/turns.js:22–49` (`inTurn`) starts handlers immediately and only queues start.gg work. Reserve that search key while sending, release on failure and start the cooldown on success. A second game or server should still work immediately.

**6. Decide when authority expires.** `src/commands/settings.js:91,119,222–230` checks TO status before saving a pending change. `src/commands/confirm.js:76–86` (`handleChoice`) checks the user and guards concurrent presses. The settings callback then applies the pending change without checking the current TO role. Verify the expected rule with a test where permissions change between request and confirmation, extending `test/misclicks.test.js:435`. If current authority is required, check it in the privileged action. Leave self-service and owner interactions intact.

**7. Say what the check button did.** In a controlled check blocked on a promise, `await check()` completed before the work finished. `src/tracker/shared.js:153–164` (`queued`) returns no completion promise. `src/master.js:453–458` (`checkAction`) awaits it and `src/master-page.js:19–23` displays a completed action. In multi-server mode the underlying checks cover eligible servers (`src/tracker/maintenance.js:210–218,437–440`, `test/master.test.js:290`). The smallest fix is to say the check was queued and show its scope. Keep the scheduler's coalescing behavior.

**8. Define what counts as sent.** `src/tracker/reminders.js:104–130,171–188` marks the deadline and per-user deduplication keys before `dmUser` can fail. This avoids duplicate DMs between servers but can suppress a retry after a temporary failure. `src/tracker/sets.js:86–113,125–127` sends a result before recording its ID, with a bounded history and delayed saves in `src/store.js:314–335`. A crash can replay a public result. These are different delivery choices. Simulate a failed fetch, an ambiguous send and a restart at each boundary before changing either. Preserve cross-server deduplication (`test/dm.test.js:436`). Avoid a blanket retry loop.

### Simplify when touching the area

**9. Keep the server boundary visible.** `src/commands/index.js:74–79` (`inGuild`), `src/master.js:155–160` (`withGuild`), `src/mentions.js:42–44` and `src/tracker/maintenance.js:198–202` each arrange a server context. The proxy in `src/store.js:251–280` also serves the root outside one. Keep the tracker-specific channel context and each entry point's different access checks. If the shared initialization changes, put just the repeated `forGuild` and `guildLocal.run` step together. Test two concurrent servers with matching user IDs and different switches.

The one deferred dependency cycle is `src/commands/index.js:19` importing settings and `src/commands/settings.js:213–215` (`refreshCommands`) importing the router for `registeredCommands` at `src/commands/index.js:39`. There is no observed startup failure from this cycle. If registration changes, place the command selection function next to the definitions or in a small registration module, with the same language and group filters for startup and refresh. Keep one owner for publication order. The dashboard serializes one tab's switches (`src/master-page.js:378–409`). Concurrent updates from other clients remain an untested ordering risk.

**10. Remove confusing inactive paths only after checking compatibility.** `src/message-settings.js:10–30` builds `TOURNAMENT_POSTS` from flags that no switch currently sets. `src/commands/index.js:56–63` still includes player and tournament post options in autocomplete tables while the handlers at `:98,131` are commented out. `src/commands/settings.js:438–562` contains retired per-player controls. Compare the commented tests beginning at `test/switches.test.js:30` with the active server-wide rule at `:467`. Remove retired examples and unreachable entries together when the intended behavior is confirmed. Preserve `src/store.js:158–185` (`renameSwitches`, `cleanState`), `src/tracker/maintenance.js:361` (`migrateTournamentPosts`) and existing message buttons until old-state and stored-button fixtures pass.

**11. Give the helper complete records.** `src/ask.js:181–211` (`answerQuestion`) slices a serialized tool response at 30,000 characters. A long response can end inside a field. Whether this explains any particular answer is unproven. Test oversized results with the most relevant event near the cutoff. Prefer complete, bounded records with an explicit indication of more data. Keep the public reply free of internal search notes. Mocked tests at `test/ask.test.js:112,128,192` check output cleanup, relevance repair and query construction. They cannot prove that a model rates a player accurately or classifies a real event correctly.

**12. Narrow exports without deleting working logic.** No external named consumer turned up for `DEFAULT_EVENT_LENGTH_HOURS` or `DEFAULT_STARTING_MAX` (`src/message-settings.js:56,77,106`), `UNDO_SECONDS` (`src/commands/confirm.js:6,65,102`), `LEADERBOARD_SHOWN` (`src/embeds/slippi.js:7,80–87`) or `sharedGame` (`src/predict.js:61,299`). All have local uses. Treat them as potential private declarations. Check namespace access and scripts before dropping an export. Re-export files such as `src/tracker.js:1–20` give callers a stable entry point and are worth keeping.

## Historical pressure and boundaries

I counted non-merge commits by current file path in the 191-commit history through `260ad4d`. Of those, 22 commits touching current JavaScript in `src/` had a subject matching fix, bug, wrong, regression, crash, broken, prevent, repair or restore, including common suffixes. Counts miss renames and vague titles. A broad commit counts once for each path it touched. These numbers indicate where to read history, not how many bugs a module caused.

| File | Commits touching path | Matching subjects | Interpretation |
| --- | ---: | ---: | --- |
| `src/embeds/system.js` | 94 | 15 | Help changes alongside almost every command. See duplicate help fix `0219b4b`. |
| `src/commands/definitions.js` | 67 | 9 | Central Discord schema, also consumed by the web view. |
| `src/store.js` | 57 | 12 | Shared persistence and migration behavior. |
| `src/commands/index.js` | 53 | 7 | Routing, gates, autocomplete and registration. |
| `src/commands/settings.js` | 50 | 10 | Settings, channels, socials and notifications share a module. |
| `src/tracker.js` | 49 | 10 | Mostly re-exports today, so old churn overstates today's load. |

The 853-line `src/commands/settings.js` has independently changing responsibilities. If notification behavior changes, start with `changePings` at `:627`, `setRegRole` at `:647` and `notify` at `:800`, leaving `configureChannels` at `:339` alone. In `src/master.js` (668 lines), `readOption` at `:226`, `standIn` at `:315` and the HTTP page at `:468` change for different reasons. Keep the adapter because it avoids a second implementation of the commands. In `src/startgg/sets.js` (660 lines), `toSet` at `:67` and `fromSide` at `:131` normalize results shared across history, stream and correction queries (`:198,579,615`). Only move a query family if the normalized result stays identical. A long list of definitions or translations by itself is no reason to split a file.

`1089e6c` fixed a startup import missing from the image. Keep `test/image.test.js:23` when moving files. `77a01f6` made registration server-specific. `68997c4` touched identity, confirmations and matchmaking together. Before moving a feature, run the server isolation and registration tests along with the feature tests.

## Proposed map and incremental plan

```text
Discord / owner dashboard / background scheduler
  → authenticate and select guild, then apply the relevant channel rules
  → Discord command routing or scheduled feature check
      ├─ player tracking and saved list
      ├─ settings and command selection → one publication path
      ├─ matchmaking → role expiry using guild membership
      ├─ notifications → delivery decisions and recipient state
      └─ Smash helper → bounded evidence → reply → delivered history
  → existing Discord, start.gg and Slippi adapters
  → existing per-server store with explicit recovery on load
```

The map describes ownership. Most boxes already exist. Keep changes independently reversible.

1. **Pin the failure cases.** Start with `test/store-edges.test.js` and `test/matchmaking.test.js`. Add temporary-file and delayed-promise fixtures for findings 1–5. Confirm they fail for the intended reason. Keep the existing successful paths as controls.
2. **Protect the data, then the destination.** Change recovery on its own, with no change to the saved schema. Separately distinguish temporary channel failures from deletion. Check an ordinary restart and a server with no saved channel.
3. **Handle races one at a time.** Cover renewals, expiry without a post channel and overlapping pings independently. Check that a failed send immediately permits a retry. Decide the confirmation and DM policies before changing their behavior. Make manual checks describe their actual scope.
4. **Simplify along the next requested feature.** Move registration only when it has a single tested owner. Trim obsolete controls and unnecessary exports separately. Leave scheduling, cache and storage design intact unless the tests expose a specific problem.

For every step, retain the command matrix at `test/commands.test.js:381`, bilingual limits at `test/definitions.test.js:70–75`, server switches at `test/switches.test.js:407–467`, request fairness at `test/requests.test.js:17–103` and shared-request isolation at `test/sharing.test.js:37–114`. Preserve `src/startgg/queue.js:170,239` (`query`, `fitPage`). Use `npm test` and `npm run coverage` as regression checks. Line execution alone cannot prove the ordering of two replies or recovery after an interrupted write.

## Changes checked separately

The requested web fixes have targeted tests for form navigation, failed command registration, five fast changes, rejected saves and a server switch during a save (`test/master.test.js:546,627,646,663,684,787`). `test/ask-history.test.js:79–129` distinguishes delivered Discord helper replies from previews, failed replies and sam.ai. The tournament tool now has a statewide query for upstate New York (`src/ask.js:88–104`, `src/startgg/tournaments.js:164–170`). The first page is incomplete evidence for a regional calendar. No live model or tournament data was used to assume that a major exists or that none is scheduled.
