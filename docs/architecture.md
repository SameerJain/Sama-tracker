# SamaTracker maintenance guide

Start with the [README](../README.md) for what the bot does.

## Where to make changes

| Change | Start here | Check with |
| --- | --- | --- |
| Commands and visibility | `src/commands/definitions.js`, `src/commands/groups.js`, `src/commands/access.js`, `src/commands/help.js` | `test/bot/single.test.js`, `test/bot/definitions.test.js` |
| Server settings and presets | `src/commands/settings.js`, `src/commands/features.js`, `src/master/presets.js` | `test/bot/master.test.js`, `test/bot/switches.test.js` |
| Logging in, sessions and the recovery key | `src/master/login.js`, `src/master/discord-login.js`, `src/master/sessions.js` | `test/bot/login.test.js` |
| Who can do what on the website | `src/master/levels.js`, `src/master/access.js` | `test/bot/access.test.js` |
| HTTP, request limits and other sites' requests | `src/master/index.js`, `src/master/guard.js`, `src/health.js` | `test/bot/master.test.js`, `test/bot/health.test.js` |
| What the bot saves about a person | `src/master/my-data.js` | `test/bot/my-data.test.js` |
| Limits per server and on AI answers | `src/message-settings.js`, `src/ai/claude.js`, `src/ai/daily-limit.js` | `test/bot/public-limits.test.js` |
| Website pages, styles and interactions | `src/master/page/` | `test/bot/site-pages.test.js`, `test/bot/master-page.test.js` |
| Data recovery and server isolation | `src/store.js` | `test/bot/store-edges.test.js`, `test/bot/guilds.test.js` |
| Matchmaking and timed roles | `src/commands/matchmaking.js`, `src/tracker/maintenance.js` | `test/bot/matchmaking.test.js` |
| Tournament checks and reminders | `src/tracker/`, `src/startgg/queue.js` | `test/bot/dm.test.js`, `test/bot/requests.test.js`, `test/bot/sharing.test.js` |

The website sends a command to the same handler Discord uses, as the person who's logged in. Keep credentials and the Discord client on the server. Send the browser only what that person may see. The overview needs tournament summaries and the number of watched posts. It has no use for the full brackets or the message IDs.

Every request goes through the same steps in `src/master/index.js`: a limit per address, the session, a check that a change came from the site itself, what Discord says this person can do in that server right now, then `levels.js`. An action missing from `levels.js` is turned down, so add a new one there first.

## Behavior to keep

- **Recovery.** A missing, unreadable or wrongly shaped state file falls back to the backup. If neither existing file can be read, startup stops. To start fresh, move both files aside while the bot is stopped.
- **Matchmaking.** A temporary channel failure leaves the chosen destination intact. Searches reserve their slot before sending. Expiry runs even without a post channel and checks for renewals during Discord requests.
- **Confirmations.** A TO who loses permission cannot confirm a pending privileged change. The owner confirms a server preset or a bot-wide stop separately. A slow response from a previous server cannot replace a newer page.
- **Access.** Discord decides what someone can do in a server, on every request. When Discord doesn't answer, nobody but the bot's staff gets in.
- **Personal data.** Anything new saved about a person needs a row in `my-data.js`, so downloading and deleting cover it.
- **Automatic posts.** All tournaments use the server switches. Legacy overrides are ignored. Registration reminders go out 7 days, 3 days, 1 day and 6 hours ahead unless `/t-o schedule reg_reminders:` picks fewer. Next-opponent cards still work when the organizer does not call matches.
- **Background checks.** A manual check waits for the queued work. A completed check does not guarantee delivery to every recipient.
- **Helper.** Large tool results are bounded at record boundaries. Only delivered answers enter the conversation history.

## Delivery and timing

A reminder reserves a recipient across servers before sending. If Discord loses the response, the bot avoids sending a second DM. That can cost a reminder. Set results keep their own retry window because the channel needs a complete record. Exercise both paths before changing either policy.

The website saves settings immediately. Discord controls when an open client refreshes its picker. Tournament lookups share the start.gg queue. Keep its rate limit, per-server fairness and background slots when optimizing a slow report.

Run `npm test` and `npm run coverage` before shipping.
