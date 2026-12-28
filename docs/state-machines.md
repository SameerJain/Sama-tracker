# State machines

What the bot remembers, how it moves, and what must stay true. Everything is in `state.json` through `src/store.js` unless it says memory. Each server has its own copy, except the keys in `GLOBAL_KEYS`.

## Rules every check follows

- A check never overlaps itself. One extra run can wait, and more are dropped (`queued`, `src/tracker/shared.js:47`). Different checks can overlap.
- Five servers run at once, each with its own data and channel (`inEveryServer`, `src/tracker/channels.js:82`).
- Post first, then mark it, then `save()`. A crash can repeat a post from its last second. 1-hour DMs are marked first and saved after, see below.
- A failed send isn't marked, so the next check tries it again.
- After waiting on start.gg, look again at whatever a TO could have changed.
- Stopped (`emergency.killed`): no check starts, one already going skips the servers it hasn't got to, and results, top 8s and Tournament starting posts wait. Owner messages still go out.

## Tournament

`state.tournaments[id]`. Code: `saved-tournament.js`, `tournaments.js`, `results.js`, `starting.js` in `src/tracker/`.

| From | Event | To |
| --- | --- | --- |
| none | a tracked player signs up | saved |
| none, saved, archived | a TO adds it, or auto-track | tracked (`tracked`, `lastCheck` = now) |
| tracked | a TO stops it | saved, with `autoSkip`, no reminder or crew |
| saved | archived on the website | archived, nothing posts |
| tracked | start time | live, until 6 hours after its end |
| live | every event in scope is over | done (`doneAt`) |
| done | an event reopens, or tracking it brings in one still going | live (`doneAt` removed) |
| done, or 12 hours after the end | placements go out | posted (`resultsPosted`) |
| posted | placements or top 8 weren't final | projected, looked at hourly for 3 days, then edited |
| posted | top 8 failed to send | `top8Failed`, retried hourly for 3 days |
| any | deleted on start.gg, or old enough | forgotten |

- Tracked and archived are never both true.
- `doneAt` is only there while every event in scope is over. Sets, calls, next opponents and streams stop on it.
- `rollCallPosted`, `resultsPosted` and `top8Posted` only go from unset to true.
- A post in several messages carries on after the last one that went out (memory, `unfinished` in `posts.js`). A restart starts it over.

## Set posts

Lists of set ids, plus the posts still being watched. Code: `sets.js`, `calls.js`, `next.js`, `streams.js`, `pings.js`.

| Machine | From | Event | To |
| --- | --- | --- | --- |
| Result (`posted`, `resultPosts`) | unseen | finished | posted, watched an hour |
| | posted | winner or score changes | edited |
| | posted | reset or deleted | marked reset |
| | reset | reported again | edited back |
| Call (`called`, `callPosts`) | not called | called | called and pinged, watched 15 minutes |
| | called | back to waiting | crossed out, and can be called again |
| Next opponent (`nextPosted`, `nextPosts`) | unknown | both players known | posted, watched an hour |
| | posted | pairing changes | crossed out, and the new one posts |
| Stream (`streamed`, `streamPinged`) | off stream | on stream | waiting (memory, `firstSeen`) |
| | waiting | still there after the wait | posted and pinged |
| | waiting | gone or moved | forgotten, or waits again |
| | posted | someone turns pings on | only they get pinged |

- A set is announced once per kind, unless its call or pairing was taken back.
- One post that can't be edited never holds up the others. It stays watched and goes again.
- Edits never ping.

## Reminders and DMs

| Machine | From | Event | To |
| --- | --- | --- | --- |
| Registration reminder (`tournament.reminder.next`, `reminders.js:64`) | no time yet | close time read | waiting for step `next` |
| | waiting | a step is due | posted, `next` goes past every step already due |
| | waiting | last step, close time or start passed | finished |
| 1-hour DM (`dmsSent`, `dmRegSentFor`, `dmStartSentFor`, `dms.js:49`) | not due | within an hour | marked, then sent one by one |
| | sent | the time moves an hour or more | not due |
| Start DM (`startDms`, `dms.js:136`) | sent | tournament starts | edited to Started, once |

- After downtime only the latest reminder goes out.
- `dmsSent` is shared by every server, so two servers tracking one tournament send one DM.
- Nothing goes out for a tournament a TO stopped, even during a lookup.
- Open decision: what a crash halfway through the DMs should do. Today someone can miss theirs or get it twice.

## Owner's message to every server

`state.announcements[].waiting`. Code: `src/tracker/announcements.js:27`, `src/master/announce.js`.

| From | Event | To |
| --- | --- | --- |
| preview | confirmed | going out, `waiting` has every server that can get it |
| going out | a server gets it | that server leaves `waiting` |
| going out | a send fails | still waiting, next check |
| going out | nobody left, or an hour passed | finished |

- One sender at a time. The same text can't be sent again while it's going out.

## Logins and the recovery key

`state.webSessions`, by a hash of the cookie. Code: `src/master/sessions.js`, `login.js`, `discord-login.js`.

| From | Event | To |
| --- | --- | --- |
| logged out | back from Discord | logged in, and that browser's old login ends |
| logged out | right recovery key | recovery login |
| logged in | 7 days unused, 30 days, logging out, or a 6th browser | logged out |
| recovery login | an hour, logging out, or the key changes | logged out |

- An ended login is removed from the backup too, and starting from the backup logs everyone out.

## A server

`state.guilds[id]`, `blockedServers`, `serversOff`. Code: `src/index.js:152`, `src/master/server-data.js`, `src/master/server-controls.js`.

| From | Event | To |
| --- | --- | --- |
| unknown | bot added | joined, starting settings |
| unknown, left | bot added, but blocked | leaves again |
| joined | bot removed, or found missing at startup | left (`left`) |
| left | bot added | joined, same data |
| left | 30 or 90 days | deleted |
| joined, left | owner deletes everything | deleted |
| joined | switched off or on | no checks or commands, or back to normal |

- A check still running in a deleted server reads nothing and saves nothing (`forgotten` in `store.js`).
- A server the bot isn't in never gets a check.

## Slippi

`state.slippi[uid]`, `slippiWrapped`. Code: `src/tracker/slippi.js:61`.

| From | Event | To |
| --- | --- | --- |
| no rank this season | first rank | that's the best, no post |
| ranked | above this season's best | posted, new best |
| ranked | lower, or back to a rank they had | saved, no post |
| ranked | new season, pending or unranked | no rank this season |
| season going | history shows it ended in the last 7 days | one wrap-up |

- A rank that failed to post stays on the old one, so it's tried again.

## Discord events and roles

- `discordEvents[id]`: none, up, then gone or cancelled. One tournament gets one event, with asks for it taken one at a time (`src/discord-events.js:130`).
- Matchmaking, Reg Reminders and TO roles are made the first time someone needs them. Two people asking at once share one (`createRole`, `src/commands/to.js`).
- `matchmakingExpiry`: a timed role comes off when its time is up, and a renewal in between keeps it.

## Not fixed

- With no reminder role and over 80 people to ping, a failed second message pings the first 80 again.
- A tournament that's postponed after its Tournament starting post or last reminder doesn't get another.
- `called` and `streamed` keep 200 ids, and `dmsSent` 1,000. Past that, an old one could go out again.
