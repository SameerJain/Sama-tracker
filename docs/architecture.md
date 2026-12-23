# SamaTracker maintenance guide

Start with the [README](../README.md) for what the bot does.

## Where to make changes

| Change | Start here | Check with |
| --- | --- | --- |
| Commands and visibility | `src/commands/definitions.js`, `src/commands/groups.js`, `src/commands/access.js`, `src/commands/help.js` | `test/bot/single.test.js`, `test/bot/definitions.test.js` |
| Server settings and presets | `src/commands/settings.js`, `src/commands/features.js`, `src/master/presets.js` | `test/bot/master.test.js`, `test/bot/switches.test.js` |
| Owner login, HTTP and request limits | `src/master/index.js` | `test/bot/master.test.js`, `test/bot/health.test.js` |
| Dashboard markup, styles and interactions | `src/master/page/` | `test/bot/master.test.js`, `test/bot/ask-history.test.js` |
| Data recovery and server isolation | `src/store.js` | `test/bot/store-edges.test.js`, `test/bot/guilds.test.js` |
| Matchmaking and timed roles | `src/commands/matchmaking.js`, `src/tracker/maintenance.js` | `test/bot/matchmaking.test.js` |
| Tournament checks and reminders | `src/tracker/`, `src/startgg/queue.js` | `test/bot/dm.test.js`, `test/bot/requests.test.js`, `test/bot/sharing.test.js` |

The dashboard sends a command to the same handler Discord uses. Keep credentials and the Discord client on the server. Send the browser only what it displays. The overview needs tournament summaries and the number of watched posts. It has no use for the full brackets or the message IDs.

## Behavior to keep

- **Recovery.** A missing, unreadable or wrongly shaped state file falls back to the backup. If neither existing file can be read, startup stops. To start fresh, move both files aside while the bot is stopped.
- **Matchmaking.** A temporary channel failure leaves the chosen destination intact. Searches reserve their slot before sending. Expiry runs even without a post channel and checks for renewals during Discord requests.
- **Confirmations.** A TO who loses permission cannot confirm a pending privileged change. The owner confirms a server preset or a bot-wide stop separately. A slow response from a previous server cannot replace a newer dashboard selection.
- **Automatic posts.** All tournaments use the server switches. Legacy overrides are ignored. Registration reminders go out 7 days, 3 days, 1 day and 6 hours ahead unless `/t-o schedule reg_reminders:` picks fewer. Next-opponent cards still work when the organizer does not call matches.
- **Background checks.** A manual check waits for the queued work. A completed check does not guarantee delivery to every recipient.
- **Helper.** Large tool results are bounded at record boundaries. Only delivered answers enter the conversation history.

## Delivery and timing

A reminder reserves a recipient across servers before sending. If Discord loses the response, the bot avoids sending a second DM. That can cost a reminder. Set results keep their own retry window because the channel needs a complete record. Exercise both paths before changing either policy.

The dashboard saves settings immediately. Discord controls when an open client refreshes its picker. Tournament lookups share the start.gg queue. Keep its rate limit, per-server fairness and background slots when optimizing a slow report.

Run `npm test` and `npm run coverage` before shipping. Coverage also rebuilds the series viewers. Use a clean checkout when there are unrelated local changes to the generated pages.
