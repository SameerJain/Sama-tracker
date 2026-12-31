# Sama-tracker



A Discord bot that follows tracked Smash players and local tournaments on start.gg and Slippi. It posts results and stream alerts in one channel, sends registration reminders, and answers slash commands with stats, head-to-heads and odds. Each server has its own track list, settings and channels.

<img src="screenshots/predict.png" alt="/predict" width="62%"> <img src="screenshots/h2h.png" alt="/h2h" width="36%">

<img src="screenshots/my-stats.png" alt="/my-stats" width="62%">

<img src="screenshots/sm4sh.png" alt="/sm4sh" width="33%"> <img src="screenshots/recent.png" alt="/recent" width="65%">

Made by Samatron. See it running in [this Discord server](https://discord.gg/VuMz7Y2k2).

[Get started](#get-started) · [The website](#the-website) · [Commands](#commands) · [Automatic posts](#automatic-posts) · [Run your own copy](#run-your-own-copy) · [Data and limits](#data-and-limits)

## Get started

1. **Add it to your server.** Press **Add it to your server** on the bot's website, or its **Add App** button in Discord. You need **Manage Server** there. A new server starts with everything optional off, so nothing posts until you say so.
2. **Pick the bot channel.** Log in on [the website](#the-website), open your server and pick a channel under **Posts and channels**. The first pick also saves your browser's time zone for the weekly posts. Or run `/t-o auto-posts channel:#channel`. Bot replies and automatic posts use that channel and its threads. Settings work privately anywhere, and matchmaking can use its own channels.
3. **Turn on what you want.** **Features** on the website, or `/t-o feature-select` and `/t-o auto-posts`. `/help` in the server says what's left to set up.
4. **Connect Discord on start.gg.** Once the bot recognizes your account, you can leave the player blank. If it hasn't seen you yet, paste your start.gg profile link in `/profile player:`. This keeps you off the public track list unless you choose to join it or a TO adds you.
5. **Set up the TO role.** `/t-o role set role:@TO(Buffalo)` uses a role already in the server, or `/t-o role add user:@someone` makes a **TO** role with no Discord permissions and gives it to someone. The same goes for pings: `/t-o role set-matchmaking game:Ultimate role:@wifi` points Ultimate matchmaking pings at your existing wifi role (and `game:Melee` for Melee), and `/t-o role set-reminders role:@wifi` does it for reg reminder pings. TOs use `/t-o tournament`, change `/t-o auto-posts` and can change tracking for anyone. See [TOs](#tos).
6. **Track your tournaments.** A TO's `/t-o tournament add tournament:<link>` posts every set, stream alert, match call, next opponent, placements and top 8 from a tournament, plus registration reminders, whichever of those `/t-o auto-posts` has on. Or let the bot track them: `/t-o auto-posts auto_track:MNSB` tracks any tournament with that in its name, and `auto_track_players:3` any tournament 3 tracked players register for, or any number up to 20. `/t-o tournament event tournament:<link>` makes a Discord event from a link that keeps up with start.gg, and `/t-o tournament list` shows everything tracked and what isn't.
7. **Track yourself.** Run `/player-track add` to share your placements, set results and stream alerts. If the bot can't find you, include your start.gg profile link. TOs can add anyone.
8. **Pick your pings.** `/notification-settings` pings you when your match is called, when your next opponent is set, when your set is on stream, or for registration reminders, plus 1-hour DMs before registration closes and before the start. Registration pings go to whoever's role a TO picked with `/t-o role set-reminders`, or the **Reg Reminders** role it makes. `/matchmaking role` gets you pinged when someone wants Ultimate or Melee games, and `/matchmaking search` asks. `/t-o auto-posts` controls posts for the whole server.
9. **Follow Slippi ranked.** `/slippi add` puts your connect code on the watchlist. Tracked players get added on their own once their code shows up on start.gg.
10. **Ask the helper.** `/ask-me` or a direct mention, like `@Sama-tracker how do I beat Snake as Mario in Ultimate`, answers in plain text. It's an AI, and says so if you ask. Ask about matchups, upcoming tournaments, registration, memes or bot commands, plus Buffalo results where **Buffalo data** is on. Replying to one of the bot's posts isn't a question, so it only answers when you type the mention. Direct mentions need no privileged Message Content intent. The **Smash helper** switch on the website or `/t-o feature-select group:ask on:True` controls both.

`/help` in Discord gives each command one line. `/help verbose:True` adds the `/t-o` commands, the options stat commands take and what posts on its own. Both answers are public by default. On the website, set **Features → Who sees /help** to **Only the person who asked** to make both private for that server. Until a server has a bot channel, `/help` works anywhere, answers privately and says how to start. In a DM it says what the bot does and how to add it to a server. Once people can log in to the website, `/help` ends with links to it, the support server and the privacy page.

## The website

Log in with Discord to set the bot up from a browser. It runs on the same address as the bot, and `/master` still works as a way in.

**Log in with Discord** is the only login, so there's no separate password to make, forget or have stolen. The site learns your name, picture, server list and whether you have two-factor on, and never your password, email or messages. **Trouble logging in?** on the login page covers a forgotten Discord password, a lost phone and a stolen account. Someone stays logged in for up to 30 days, or 7 days without a visit, in up to 5 browsers.

**Your servers** lists the ones with the bot that you can manage, and the ones you could add it to. What you can do in each comes from Discord, checked again as you go, so someone who loses their role is out within a minute.

| Who | What they can do on that server's pages |
| --- | --- |
| TO | Run commands, flip switches, pick channels, track people and tournaments, and pause the bot. The same things TOs change in Discord. |
| Manage Server | All of that, plus the Activity, Questions and Usage pages, presets, bulk tracking, **Post something now**, undoing changes, resetting settings, website-only controls and switching the `/t-o` setup commands off for TOs |
| Server owner | All of that, plus deleting everything saved for the server |
| Bot admin | Every server, except downloading its data and opening AI answers to it. The bot's owner picks admins. |
| Bot's owner | Everything |

Admins and the owner need two-factor on in Discord and a login from the last day. Deleting a server's data, downloading it, changing admins, rolling back and deploying ask for a login from the last 15 minutes.

The button in the top corner switches between light, dark and your device's own theme. On a phone, **Menu** opens the page list.

### Your account

**Account** shows where you're logged in, with a button to log each one out. **Your data** counts what the bot saved about you across every server. Download it as a file, or delete it. Deleting takes you off every ping list, removes your questions, feedback and saved accounts, and logs you out everywhere. A server that tracks you keeps tracking your public start.gg account without your Discord ID. The bot won't connect the two again until you log in, look yourself up with `/profile` or track yourself.

### Running commands

**Commands** lists everything the bot does in Discord. Each command has its own page and runs as your Discord account, with the same checks as in Discord. **Run here** shows the answer only on the page. **Run in Discord** also posts public answers in the server's bot channel, or in the stats channel if you set one with `/t-o channels`. Private answers stay on the page.

A command that's switched off has no **Run in Discord** button, and the page says where to turn it on. Without a bot channel, answers stay on the page, and commands that need to post, such as `/registration-warn` and the fun commands, ask you to pick one first. For `/samai image:`, use a link to a picture already in Discord. A button stays greyed out until its action is done.

### Server presets

Under **Features**, pick a preset to see every setting that will change. **Confirm** saves it and **Cancel** leaves everything alone. Little and Big server both turn on tournament tracking, matchmaking, notification settings, registration reminders and top 8s.

- **Little server** follows friends through sets, streams, match calls and placements. It turns on player tracking, the saved list and weekly recaps. Stat replies can be public or private.
- **Big server** makes stat replies private and turns off player tracking commands, the saved list and play-by-play posts. It keeps tracked players and personal preferences saved.
- **Trial Mode** is for admins and the bot's owner to show the bot to a server without getting in its way. Buffalo data, socials, the fun commands and `/go-bills` and `/go-sabres` are on, the last two only in the main channel. Every automatic post, deployment and Back online notice is off, along with the Smash helper, sam.ai, player and tournament tracking, matchmaking, pings and the `/t-o` setup commands. `/help` answers privately and the [fun post limits](#fun-commands) go back to where they start. Stat lookups, tournament lookups and Slippi stay however they were. Tick **Pause everything here after two weeks** to give the trial an end date. `/t-o pause` brings the bot back after that, and applying another preset ends the trial.

`/help` updates immediately and the new command list goes to Discord on save. You can adjust single switches after a preset. No preset changes channels, schedules or anything already saved, and Little and Big server leave Bills and Sabres settings alone.

Switches save in the order you flip them. If the bot rejects a change, use **Retry save** or flip the switch back. A rejected dropdown returns to its last saved value. Warnings beside the control explain missing permissions, missing channels or a Discord command refresh that failed.

### Bulk tracking

Under **Players**, open **Track players in bulk**. Paste a tournament link or slug to preview entrants with a start.gg profile, or choose **Preview server members**. The server option checks current membership and verifies Discord connections on start.gg for accounts the bot knows, including registrations at tracked tournaments. It skips bots and anyone it can't match, and never guesses a name.

Review the count and sample of tags, then press **Track players** within five minutes. Previewing the same tournament or server again within 2 minutes reuses the first lookup. Existing players keep their settings. A tournament with more than 256 people is turned down, see [Limits per server](#limits-per-server). This adds players to that server only. It doesn't track the tournament or change anyone's notification settings. The regular tournament check picks up new players within five minutes.

### Post something now

Under **Posts and channels**, pick an automatic post and press **Post now**. It sends the last post of that kind again right away, in the channel it normally goes to. Switches, schedules and what already went out never hold it back, so it works for a post that's turned off.

- A kind that never went out here uses the latest set or tournament it could have posted, looking back up to a year. Nobody gets pinged about an old set.
- **Registration reminders** sends the next reminder without using it up, and **Discord events** makes the missing ones.
- The weekly posts look up everyone they cover, so they can take a minute or so. The page counts the start.gg lookups as they go, and pressing the button again waits on the same post. They mark their week sent, so the scheduled one doesn't repeat it.
- With nothing to send, like nobody playing last week, the page says why and nothing goes out.

### Ready check

**Ready check** on **Overview** lists what to look at before a server relies on the bot: whether it's connected to Discord and start.gg, whether a main channel is picked and the bot can see it, send messages, show cards and attach pictures there, what works outside that channel, which automatic posts are on, whether something is tracked while they're all off, and permissions its role has but nothing uses. **Fix this** means something won't work. **Check this** is worth a look. What passed is folded away under them.

**Copy a summary** copies the server's setup and the check as plain text, with no names or ids of people.

### Usage

A server's **Usage** page shows the last 30 days: how many different people used the bot today, this week and this month, how many came back on another day, how many commands ran and how many worked, how long answers took, the 10 most used commands, and how often each automatic post went out. Button presses and answered @mentions count too. **Day by day** has the last 14 days.

**Admin → Usage** charts commands a day for every server together, ranks every command by how much it's used and in how many servers, and lists the ones nobody ran in 30 days. It also has the bot's uptime, how often start.gg asked it to slow down, and an estimate of what Claude's answers cost, split into fun posts and everything else (the Smash helper and sam.ai rewrites), by model and in total. The cost goes by the prices in `src/master/usage.js` and leaves out answers that timed out. sam.ai pays for its own.

**Admin → Features** is the owner's. For each group of commands and each automatic post, it shows how many servers have it on and how much it got used or posted in 30 days, and under **Settings**, what servers picked. It has no server names, only counts.

The owner's own commands and anything run on the website don't count, and neither do DMs. A post counts once however many messages it took. Posts are counted from the first version that has this page, so they start at 0. Only totals are saved, for 35 days. People are saved as a scrambled code that can't be turned back into an id without `MASTER_KEY`, or without `DISCORD_CLIENT_SECRET` when there's no key, and never with what they ran or typed. Changing that key starts the people counts over.

### Questions and activity

**Questions** shows the last 50 Smash helper replies sent in the server, newest first, with who asked. It includes `/ask-me` and direct mentions of Sama-tracker. Questions asked from the website and `/samai` are left out.

**Activity** lists who changed the server's setup, with which command or page button, and what each setting became: switches, schedule, language, channels, roles, TOs, tracked players and tournaments, the saved list and social links. It keeps the last 200 changes per server. What the bot does by itself, like auto-tracking a tournament, isn't listed.

**Undo** puts back switches, settings and channels. It stops if any of them changed again since, so it never undoes a newer change by accident. Role, TO, tracking, saved list and social link changes have no Undo here.

Questions, activity and resolved feedback are deleted after 90 days.

### Archiving tournaments

A tournament your tracked players entered shows under **Not tracked** on the **Tournaments** page. **Archive** takes it out of that list, Discord's pickers, `/today` and the Upcoming this week post, and **Archive all of these** does the whole list. Tracked players' own sets there still post in the channel. **Archived tournaments** has **Restore**, and tracking one again restores it too. Restoring one that's already over doesn't post its results. The bot forgets an archived tournament a month after it ends.

### Pausing one server

`/t-o pause` stops the bot in that server and nowhere else. Anyone with **Manage Server** can run it, and so can TOs, from any channel and without the website. **Overview** has the same buttons under **Pause**.

- `what:Everything` stops commands, buttons, mentions and automatic posts. Anyone who runs a command is told privately that the server is paused.
- `what:Automatic posts only` leaves commands working.
- `for:` takes 1 hour or 24 hours. Leave it out to stay paused until someone runs `/t-o pause what:Resume`.

Switches, tracked players and saved data stay as they are. Posts that came due during a pause are skipped, so nothing piles up when it ends. While a server is paused, the website can still run commands on the page but won't post in Discord.

### Server data

**Server data**, under **Settings**, covers everything saved for one server.

- **Reset settings** puts switches, schedule, language and separate channels back to how a new server starts. Tracked players, tournaments, roles, the main channel, fun post limits and a pause that's on stay.
- **Delete everything** clears the server's settings, tracked players, tournaments, pings, questions, feedback, activity and history from the saved file and its backup. There's no undo. If the bot is still in the server, it starts over like it just joined.
- **Download a copy** is the bot owner's. The JSON file has people's Discord ids in it, so keep it private.

### Running the bot

These pages are under **Admin**, for the bot's owner and the admins they pick.

- **Accounts** lists everyone who logged in, with buttons to log someone out everywhere, block them from the website, or make them an admin. Only the owner makes or removes admins. An account goes by itself 90 days after its last login.
- **Servers** lists every server with its size and use. The owner opens **AI answers** (the Smash helper, sam.ai and the fun commands) and **No limits** for each one. See [limits per server](#limits-per-server). **Controls** has what the owner can do about one server, see [below](#when-something-goes-wrong). **Run a check now** starts the tournament, reminder or DM check without waiting.
- **Features** is the owner's: what's used, what servers pick, and a switch for each feature in every server at once.
- **Usage** is the owner's too. Both are under [Usage](#usage).
- **Message servers** is the owner's: one message to every server, see [below](#messaging-every-server).
- **Feedback** lists what people sent with `/feedback`. Mark each one **Open**, **Investigating** or **Resolved**. Nobody gets told when a status changes. Someone can send 5 in 24 hours, and each server keeps its last 200.
- **Controls** is the owner's: stopping the bot, the model for fun posts, how much Claude can cost, how long to keep a server's data after it removes the bot, and the running version.
- **Log** has the last 1,000 staff logins and everything staff did.

### When something goes wrong

The owner has these on the website, from the smallest to the biggest. Each one works right away, asks first and goes in the log.

| Do this | Where | What happens |
|---|---|---|
| Switch one feature off everywhere | **Admin → Features** | That group of commands, or that post, stops in every server. Each server's own switch stays how it was. |
| **Switch off** a server | **Admin → Servers → Controls** | The bot stays there but does nothing: no commands, no posts, and nothing to change on the website but deleting its data. **Switch back on** skips what came due meanwhile. |
| **Leave** | the same place | The bot leaves the server. Its data stays until the usual cleanup, and they can add the bot back. |
| **Block** | the same place | The bot leaves, and leaves again if someone adds it back, until the owner unblocks it. |
| **Delete everything** | the same place | The bot leaves and that server's data is deleted. There's no undo, and it needs a recent login. |
| **Stop the bot** | **Admin → Controls** | Every server at once. |

Switching a server off or blocking it takes a reason, which only the owner sees.

**Stop the bot** stops Discord commands, @mentions and automatic posts on **every server**, and asks first. The website keeps working, and **Start it again** resumes. To stop the bot in one server, [pause it](#pausing-one-server) instead.

**Roll back** asks for confirmation and picks the most recent eligible deployment before the running one. If the running deployment is missing from Railway's last 10, use Railway to roll back. **Deploy the newest version** brings you back to the latest GitHub commit after a rollback. **Restart the bot** redeploys the current version and doesn't start a stopped bot. Railway gets one of these at a time, so a second press, even from another tab, waits for the first to finish. They need a Railway project token in `RAILWAY_TOKEN`. For private repositories, deploy through Railway or push to the connected branch.

The audit log records who requested a rollback, deployment or service restart. A second entry says whether Railway confirmed the request. If the bot shuts down first, check Railway for the outcome.

**When a server removes the bot**, its data is deleted 90 days later, or 30 if you pick that. A server that adds the bot back before then picks up where it left off. There's no keeping it for good, since start.gg's and Discord's terms want it gone once it isn't used.

**Download everything** saves a copy of all the bot's data, which is worth doing before anything risky. It holds everyone's data, so keep it private.

If Discord can't log you in, open `/login/recovery` and enter `MASTER_KEY`. That works as the bot's owner for an hour. Five wrong keys from one address block it for 15 minutes, and a key under 16 characters is turned down. Changing the key ends every recovery login.

### Messaging every server

**Admin → Message servers** posts what the owner writes in every server, for things like start.gg being down or a feature being switched off. **Preview** shows the card and how many servers it goes to, and **Send it** sends exactly that. It can't be taken back.

It goes in the server's bot updates channel, or its main one, whether or not bot updates are on there. It pings nobody. The title is in the server's language, and the message stays how it was typed, up to 2,000 characters. Servers that are paused, switched off or have no bot channel are skipped. If Discord doesn't take it somewhere, the bot tries again every minute for an hour. **Sent before** has the last 20 and how many servers each one reached.

It also goes out while the bot is stopped. The page only has this with `MULTI_GUILD=true`.

### Limits per server

A bot in many servers shares one start.gg allowance and one Claude bill, so with `MULTI_GUILD=true` a new server starts with these:

- 100 tracked players, and 10 tracked tournaments that aren't over.
- No tracking a tournament with more than 256 people in one event, or adding players in bulk from one with more than 256 people. The bot reads every set at a tracked tournament, and a major's would take all of start.gg's allowance. If an event grows past 256 after you track it, only your tracked players' sets in it get posted.
- 100 Slippi codes on the watchlist, 20 Discord events and 50 links in `/socials`.
- No commands that cost a Claude answer: the Smash helper, sam.ai and the fun commands. **AI answers** opens them, and the server's own switches decide from there.

Across every server, each person gets 25 questions a day between `/ask-me`, mentions and `/samai`, and Claude can cost $5 a day. After that the helper says to come back tomorrow and fun posts stop being made ahead. The owner changes both under **Admin → Controls**. Servers the bot was in before these limits keep everything they had. A single-server copy has the daily limits and nothing else here.

## Features

Open a server on the website and pick **Features**. A switch applies as soon as you flip it. Switching a group or post off keeps the server's saved players, tournaments, links and preferences for when you turn it back on. New servers start with the optional groups and automatic posts off. Existing servers keep their settings.

| Switches | What they control |
| --- | --- |
| Fun commands, Profile picture, sam.ai, Buffalo data, Socials | Game-specific posts, the bot's profile picture on its own switch, questions for sam.ai, Buffalo's tournaments, stats and data pages, and saved links |
| Smash helper | `/ask-me` and direct mentions, with read-only results lookups and web research. Turning this off silences mentions everywhere. |
| Matchmaking | Game roles, the channel for each game's search pings, and optional threads |
| Player tracking, Saved list | `/player-track` and `/t-o cleanup`, and `/t-o saved-list` |
| Tournament tracking | `/t-o tournament` |
| Pings, Bot status | `/notification-settings` and `/sama-status` |
| Slippi commands, Stat lookups, Tournament lookups | Slippi watchlist and ranks, player reports, and upcoming tournaments, brackets, streams and registration |
| Wrapped | `/wrapped`, only from December 16 through January 31 |
| Set results, Stream alerts, Match calls, Next opponents | Live tournament posts and their pings |
| Tournament starting, Tracked player placements, Top 8s | Upcoming tournament roll calls and bracket results |
| Registration reminders, Discord events | Registration reminders and 1-hour DMs, and automatic Discord events for tracked start.gg tournaments |
| Standings | Saved list tournament standings and separate weekly cards for tracked players and the saved list |
| Slippi ranks, Weekly recap for tracked players, Upcoming this week, Bills finals, Sabres finals, Bot updates, Archive refresh updates | Scheduled or automatic posts |
| Bills fan posts, Sabres fan posts | `/go-bills` and `/go-sabres`, the photo or GIF with a cheer. Each has its own switch, apart from the automatic final scores above. Choose where both commands work under **Posts and channels** on the website. DMs and group chats stay available. |
| TO setup | The `/t-o` setup commands: `auto-posts`, `standings`, `schedule`, `channels`, `feature-select` and `role`. Only someone with Manage Server can flip this one, on the website, and it does nothing without a website |
| Website-only controls | Takes the TO controls out of Discord's picker and `/help`: the setup commands, tracking and untracking tournaments, saved-list and socials changes, and cleanup. They only change on the website. `/t-o pause`, `/help`, `/t-o tournament list`, `/t-o saved-list show`, and everyone's own tracking and pings stay in Discord, and their replies point to the website for changes. Needs Manage Server to flip, and does nothing without a website |

The website puts a feature's commands and posts on one row, like Meme posts for the fun commands or Placements and top 8s for those two posts. Turning a group off takes its commands out of the server's command picker and both forms of `/help` right away, with nothing to save or redeploy. Discord can take a minute to catch up on an app that's already open, and a command sent anyway gets a private reply that it's off. **Run here** on the website still works for a command that's off. **TOs**, under **Settings**, isn't a switch: it picks the TO role, adds TOs and removes them with a button per TO, and works even with every group off. If Discord turns the new list down, like past its 200 new commands a server a day, the switch still saves and the reply says the picker hasn't changed yet. The automatic-post switches control what gets posted and what those help sections describe. With every switch off, only `/help` and `/t-o pause` are left in Discord. A server that had everything else off when **TO setup** got its switch has that off too, and so does a server the bot newly joins, so set those up on the website. While it's on, TOs can use `/t-o feature-select`, `/t-o auto-posts` and `/t-o standings` to change the same settings.


## Commands

### Options that work across commands

| Option | What it does |
| --- | --- |
| `profile` | On `/player-track add`, a start.gg profile link or its final ID, like `start.gg/user/abcd1234` or `abcd1234`. |
| `player`, `opponent` | A tracked or linked player. The stat commands also take a profile link or ID here, for anyone. Leave an optional `player` blank to look yourself up. `/player-track remove` takes tracked players only, and only TOs can pick someone else to change. |
| `player:all` | Everyone tracked, on `/tracked-upcoming`, `/recent` and `/notification-settings`. Changing everyone's pings takes a TO. |
| `verbose:True` | The longer report in the stats table below. Short reports with anything to show, other than `/progress` and `/predict`, have a **Full report** button that swaps in the verbose one. |
| `melee:True` | Limits `/stats`, `/h2h`, `/predict`, `/scout`, `/progress` and `/doubles` to Melee. All but `/doubles` add [Slippi ranked](#slippi-ranked) info. Slippi ranked is singles, so `/doubles` leaves it out. `/characters` uses `game:Melee` or `game:Ultimate` instead. |
| `since:2026-01-01` | Counts only sets since that date, on `/stats`, `/h2h`, `/scout` and `/predict`. |
| `venue` | Only offline or only online tournaments, on the same four. Leave it out for both. |

Filtered reports name their filters on the card, and **Full report** buttons keep them.

Player pickers start with the last 5 people you picked. Once you type, names that start with it come first. Names match regardless of case, spaces or punctuation, so `tea leo` finds `Tea | Leo`. A name typed in full works without picking it from the list. A typed name that matches nobody gets the closest one from the same list suggested: one with it in their name, or one a few letters off. A valid connect code typed into `/slippi rank` is looked up live instead.

### Tracking and accounts

| Command | What it does |
| --- | --- |
| `/player-track add` | Track your results with a start.gg profile link or ID. Leave `profile` blank to find your linked account. TOs can add anyone by profile or `user:@someone`. The server's automatic post settings and saved list control which results and streams appear, and the reply says so when they're all off. |
| `/player-track remove` | Stop tracking yourself, or anyone with `player:` if you're a TO. Asks first, then an **Undo** button puts them back with all their settings for a minute. |
| `/player-track list` | See all tracked players and tournaments. |
| `/t-o cleanup` | Untrack everyone whose start.gg Discord isn't in this server. Names them and asks first, then **Undo** puts them back for a minute. Players with no Discord on start.gg stay unless you add `no_discord:True`. TOs only. |
| `/tracked-upcoming [user:<member>] [game:<Ultimate\|Melee>]` | Upcoming tournaments tracked players are in: tracked tournaments, and any other live or upcoming one with 3 or more tracked players registered, Melee and Ultimate only. `game:` limits to one of those games; left out shows both. `player:` checks one person instead, live from start.gg when they're linked but not tracked. |
| `/recent [user:<member>]` | Your last 5 sets. With `player:all`, up to 20 sets, at most 3 per player, from up to 40 players: those with set results on first, then whoever played most recently. |
| `/run [user:<member>]` | Your run and next opponent in each current bracket, with the station and scheduled time when the TO set them. Each next opponent gets a head-to-head button for the short report, up to 5, singles only. Only you see it, and the head-to-heads its buttons run. |

Anyone can track and untrack themselves. The bot checks the Discord account connected on start.gg. Only TOs can do it for someone else. Players with no reported sets in 6 months come off the track list on their own.

`/player-track remove`, `/notification-settings player:all`, `/t-o cleanup`, `/t-o tournament remove` and a `/t-o auto-posts` or `/t-o standings` command that turns off two or more posts ask "Are you sure?" with buttons first, unless there'd be nothing to change. Only whoever ran the command can press them.

The bot checks your permissions again when you confirm a change or press **Undo**. If you lose the TO role, you can still undo your own player or Slippi removal. For changes that require a TO, you can try **Undo** again if you get the role back within the original minute.

#### Saved list

On a big server, everyone tracked can be more than you want posts about. The saved list is a set of tracked players a TO picks, like the 30 players from Buffalo in a 400-person server, and chosen posts can be narrowed to only them.

| Command | What it does |
| --- | --- |
| `/t-o saved-list show` | The list's name, who's on it, and which posts only cover it. Anyone can look. |
| `/t-o saved-list add player:<tracked player>` | Put a tracked player on the list. TOs only. |
| `/t-o saved-list remove player:<tracked player>` | Take someone off the list. TOs only. |
| `/t-o saved-list settings` | `name:` renames the list. `streams:`, `sets:`, `placements:`, `recap:`, `upcoming:` and `colors:` each pick **Saved list only** or **Everyone tracked**. Left blank, it shows the list. TOs only to change. |

Narrowed to the list, stream alerts only cover sets with someone from it, even at a tracked tournament that otherwise announces every set on stream. Set results work the same way, and tracked player placements only show the people on it and their upsets. The weekly recap only covers them. With `colors:`, the `set_colors` green and red only go by how someone on the list did, so a list member beating another tracked player shows green instead of gold. Someone untracked stops counting, and comes off the list the next time a TO changes it. All its replies are private and work in any channel. The **Players** page shows a filter switch for each of these posts.

### Automatic standings

To add a separate results post, open **Features** on the website or run `/t-o standings`. All three switches start off. A TO can turn on any combination.

| Switch | What goes to Discord |
| --- | --- |
| `saved_results` | One post per tournament with the saved players’ placements grouped by bracket. |
| `weekly_results` | One weekly standings card for all tracked players who competed, including anyone on the saved list. |
| `saved_weekly` | A separate weekly card just for players on the saved list who competed. |

Both weekly cards count singles sets across tournaments, excluding DQs. Players with more set wins rank higher. Fewer losses break a tie. Each row shows the player’s record and best reported finish when available.

The weekly cards use the recap schedule, Sunday at 9 pm New York time by default. Change it with `/t-o schedule`. They work even with the recap off. Empty standings are skipped. The switches leave regular placements, the weekly recap and `/t-o saved-list settings` filters alone.

### TOs

| Command | What it does |
| --- | --- |
| `/t-o role add user:<@someone>` | Give someone the **TO** role the bot made. TOs only. |
| `/t-o role set role:<@role>` | Use an existing server role for TO privileges. It can't be one people give themselves. Needs **Manage Server**. |
| `/t-o role set-matchmaking game:<Ultimate or Melee> role:<@role>` | Point Ultimate or Melee matchmaking pings at a role that already exists, like a wifi role. Needs **Manage Server**. |
| `/t-o role set-reminders role:<@role>` | Point reg reminder pings at a role that already exists, and give it to everyone who has them on. Needs **Manage Server**. |
| `/t-o role remove user:<@someone>` | Take the TO role the bot made off someone. Refuses to remove the last known TO. TOs only. |
| `/t-o role list` | The TOs. Anyone can look. |
| `/t-o pause what:<Everything, Automatic posts only or Resume> for:<1 hour or 24 hours>` | [Pause the bot in this server](#pausing-one-server), or turn it back on. TOs and **Manage Server**. |

TOs can change `/t-o auto-posts` and `/t-o standings`, manage tracking and channel pings for anyone, remove anyone from the Slippi watchlist, and use `/t-o tournament` and `/t-o cleanup`. Only TOs add or remove TOs. The role grants no Discord permissions.

If there is no TO role, someone with **Manage Server** can use `/t-o role add` to create it and give it to the person they choose. A role named `TO` also counts, and `/t-o role set` can select an existing one. Renaming the selected role does not break it. Matchmaking and reg reminder roles work the same way: the bot makes each one when first needed, a TO can point it at an existing role instead, and renaming that role keeps working. Until the role exists, **Manage Server** counts as TO access. Afterward, **Manage Server** can change the selected role but grants no other TO tools. `/t-o role list` shows TOs after they use a command.

The bot reads your server's own staff role and never adds or removes anyone on it. Do that in Discord's server settings. `/t-o role add` and `/t-o role remove` only work on a TO role the bot made, and stop working if someone gives that role Discord permissions, in the server or in any channel. A TO role the bot made before December 21, 2026 counts as the server's own, since it didn't keep track of which ones it made until then. To go back to a bot-made one, delete the old role and run `/t-o role add`.

Existing ping roles must already be mentionable, below the bot's role, and free of staff permissions. They cannot be managed integration roles, the TO role or @everyone: members can give themselves these roles. If one gains staff permissions later, the bot stops handing it out and makes its own instead. Remapping a matchmaking role clears its saved expiry timers so an old timer cannot remove the new role.

`/t-o` is hidden from everyone without **Manage Server**, so members only see the commands they can use. To let TOs without Manage Server see it, go to Server Settings > Integrations > Sama-tracker and allow the TO role on `/t-o`. Discord decides who sees them, and the bot still checks for the TO role.

### Notification settings

Discord and `/help verbose:True` show only the notifications available in this server. Match calls, next opponents and stream alerts each have their own switch. Registration reminders control `registration`, `dm_registration` and `dm_start` together. If all four posts are off, `/notification-settings` disappears. Turning posts back on restores each person’s saved choices. TOs can still turn posts on with `/t-o auto-posts`. Settings like event length and set colors appear in Discord when the corresponding post is on.

| Command | What it does |
| --- | --- |
| `/notification-settings` | Which of your pings are on, and the posts about you if you're tracked. Only you see it. |
| `/notification-settings calls:<on or off>` | Get pinged when your set is called, at any tournament with match calls on. Needs Discord connected on start.gg. One message per called set, with everyone in it who has this on, all four players for doubles. |
| `/notification-settings next:<on or off>` | Get pinged when your next opponent is set, at any tournament with next opponents on, round 1 included. Needs Discord connected on start.gg. One card per set, with everyone in it who has this on. |
| `/notification-settings streams:<on or off>` | Get pinged when your set is on stream, at any tournament with stream alerts on. Needs Discord connected on start.gg. |
| `/notification-settings registration:<on or off>` | Get pings for tracked tournaments, through whoever's role a TO picked with `/t-o role set-reminders`, or the **Reg Reminders** role it makes. Everyone with the role gets pinged, even when already registered. |
| `/notification-settings dm_registration:<on or off>` | Get a DM 1 hour before registration closes, with the tournament link, location and image. Skipped once you're registered, if start.gg has your Discord. Only while you're in this server. Only you can turn your DMs on. |
| `/notification-settings dm_start:<on or off>` | Get a DM 1 hour before the tournament starts, with the tournament link, location and image. Only while you're in this server. |
| `/notification-settings user:<@someone>` | Someone else's pings instead of yours, by server member. TOs only. Pick either `user` or `player`, not both. |
| `/notification-settings player:<name>` | Someone else's pings instead of yours, by tracked player. TOs only. |
| `/notification-settings player:all` | Every tracked player with Discord on start.gg. TOs only. Asks first. Players without Discord are skipped. |
| `/notification-settings all:<on or off>` | All available notifications at once. Appears when at least two are available. |

`/notification-settings` changes your own settings unless a TO picks `user:` or `player:`. Calls, next opponents and streams need Discord connected on start.gg. Those pings only go out when the server has the corresponding post turned on. Registration pings and DMs work without a start.gg account. Bulk `player:all` changes only tracked players. A TO can turn someone's DMs off but never on, since a DM has to be something you asked for. DMs go only to current server members, and none go out while the server has **Pings** off. Settings stay saved if someone leaves.

### Matchmaking

| Command | What it does |
| --- | --- |
| `/matchmaking role game:<Ultimate or Melee> duration:<hours>` | Give yourself the **Ultimate Matchmaking** or **Melee Matchmaking** role, or take it off if you have it. `duration` keeps it 0.5-24 hours, like 2 or 0.5 for 30 minutes, then it comes off on its own. Running it again without `duration` takes it off right away. Only you see the reply. |
| `/matchmaking search game:<Ultimate or Melee> message:<text>` | Ping that role with a card naming you and your message, like a netplay connect code or where you're playing. Posts where the command runs, or in that game's channel from `/matchmaking channel`. `message` is optional. `thread:True` starts a thread on your search to arrange games, named like `Melee:Sam (10/21)`. Only people with the role can use it, once every 10 minutes per game, so nobody can ping the role over and over. A search that couldn't post doesn't count. |
| `/matchmaking channel game:<Ultimate, Melee or All games> channel:<#channel>` | Set which channel that game's searches post in. `game:All games` sets every game to the same channel at once, and a game can still get its own channel after. Leave out `channel` to see where they go. `clear:True` goes back to posting where the command runs. Anyone can look, only TOs can change it. |

The bot makes each matchmaking role the first time someone asks for it, with no permissions and set so anyone can @mention it, so typing `@Melee Matchmaking` works without the commands. A TO can instead point each game's pings at a role that already exists, like a wifi role, with `/t-o role set-matchmaking game:Melee role:@wifi`. A role renamed in server settings keeps working either way. Timed roles are saved, so a restart doesn't cancel them. A saved search channel that gets deleted posts where the command runs instead, until a TO sets a new one. If an admin turns off mentions for a role, `/matchmaking search` says so instead of sending a ping nobody gets. Threads need **Create Public Threads** and **Send Messages in Threads** in the channel, and the search still posts when they are missing.

### Stats and matchups

| Command | Short report | With `verbose:True` |
| --- | --- | --- |
| `/my-stats` | Your record, latest results, who you play most and what's coming up. | — |
| `/rivals [player:<name>] [user:<member>]` | Who someone plays most, and their closest and toughest matchups. Those need 5 sets together. | — |
| `/milestones [player:<name>] [user:<member>]` | First event, first set win, first top 8, first bracket win, best finish and the next 100-set mark. | — |
| `/compare [opponent:<name or link/ID>] [player:<name>] [user:<member>] [since:<date>] [venue:<venue>]` | Two players side by side over the last 12 months, or since a date you pick: record, finishes and streaks, plus their record against opponents they share. | — |
| `/stats [user:<member>]` | Recent record, placements and biggest upset. | Lifetime results, opponents and seed performance. |
| `/doubles [user:<member>]` | Recent 2v2 record, top partners, best finish, biggest upset and latest events. | Up to 600 doubles sets: every partner's record and best finish together, teams played and lost to most, seeds, close sets and best finishes. |
| `/h2h opponent:<name or link/ID> [user:<member>]` | Overall record, last 10 meetings and one-line predicted odds. | Every meeting, splits, streaks and the same one-line odds. |
| `/predict opponent:<name or link/ID> [user:<member>]` | Estimated odds of winning, and why. | The full breakdown: how much each part counts, with bars, model numbers and how sure the odds are. |
| `/scout opponent:<player or link/ID> [user:<member>]` | Any opponent's form, how often they win game 3 and game 5 in Ultimate, characters, toughest opponents and worst matchups, plus your head-to-head. | More history, habits, game 3 and game 5 win rates in every game, stages and your odds. |
| `/progress [user:<member>]` | Last 30 days against the previous 30, with changes in win rates and placements. | More detail on each period, a 6-month trend and a win-rate graph. |
| `/characters [user:<member>]` | Reported characters in Ultimate or Melee. | More history, and other games with reported characters. |

Add `player:` to look up someone else, like `/h2h opponent:Sparg0 player:Leo`. `/scout` always compares the opponent with you. For `/stats`, `/progress`, `/characters`, `/doubles`, `/recent`, `/tracked-upcoming` and `/run`, `user:` opens Discord's member picker with usernames, avatars and status. Use it once the bot recognizes their Discord connection on start.gg. For `/h2h`, `/predict` and `/scout`, `user:` picks the opponent the same way instead of `opponent:`, picking either one but not both. Any `player:` or `opponent:` also takes a start.gg profile link or ID, like `start.gg/user/abcd1234`, so you can look up someone nobody tracked or linked. That only looks them up and doesn't track them. A pasted link or ID that matches no name shows up in the list as a start.gg lookup. A name that matches nobody gets the closest tracked or linked one suggested right away.

`/h2h` runs the same prediction as `/predict` but keeps it to one line, even with `verbose:True`. Both give Ultimate odds unless `melee:True`, even for two players who mostly play Melee, and say so when one of them has never played that game. Run `/predict` for the reasoning behind the odds, and add `verbose:True` for the full breakdown with bars and model numbers. `/scout` always compares the opponent with you, replies privately, and needs you tracked or linked, with Discord connected on start.gg.

> [!TIP]
> On a phone, skip the typing. Long-press a server member (right-click on desktop), open **Apps**, and pick **H2H with me** for `/h2h` or **Scout them** for `/scout`. Both find the member's start.gg the way `/profile` does, so the member has to be tracked, linked, or registered for a tournament the bot checks. Both also need you tracked or linked.

These reports count singles and leave DQs out of set records. `/scout`'s game 3 rate counts best-of-3 sets that went to game 3, and its game 5 rate best-of-5 sets that went to game 5, by the final score, so a best-of-5's game 3 never counts as a game 3. Sets without a reported score stay out. `/doubles` counts 2v2 sets only, for one player, with whoever they teamed with. Its placements come from the events those sets were in, so an event where they never played a set doesn't show. Characters and stages appear only when the TO reports them. `/characters` picks whichever of Ultimate or Melee has more reported games, or more sets if neither has reported characters.

### Wrapped

| Command | What it does |
| --- | --- |
| `/wrapped [period:<month or year>] [player:<name>] [user:<member>]` | One card of someone's month or year: tournaments, wins, bracket wins, sets, streak, most played, bracket demon and biggest upset. |

It's open from December 16 through January 31, by the clock in the server's timezone. Outside those dates it's hidden and nobody can turn it on, and a server that left it on gets it back in December. Each run reads start.gg again, so a December card includes everything finished so far. Left out, `period` is the year that's wrapping up, which in January is the one that just ended.

### Slippi ranked

| Command | What it does |
| --- | --- |
| `/slippi add code:<ABCD#123>` | Add your connect code to the watchlist, one per person. Leave out `code` to use the one on your start.gg, if you're tracked or linked, or the one you added in another server. TOs can add anyone's, and `user:@member` says whose it is. A TO's typed code with no `user` belongs to nobody, and the reply says so. |
| `/slippi remove` | Take yourself off the watchlist, or anyone with `player:<name>` if you're a TO. An **Undo** button puts them back with their rank history for a minute. After that the automatic search won't add them back, but `/slippi add` will. |
| `/slippi rank` | Rank, rating, this season's record, daily leaderboard placement, top 3 characters and the last 3 seasons. `player:` takes someone on the watchlist or any connect code. Left out, it's the code you're on the watchlist with, in this server or another, then the one on your start.gg. |
| `/slippi leaderboard` | Top 50 by rank, then rating, with each player's most played character. Anyone with no ranked sets this season stays off it, and the last line says how many that is. They come back once they play, even with a pending rank. |

A rank change post goes out only when a player reaches a rank above their best this season, including their placement out of Pending. Drops never post, and neither does climbing back to a rank they already had. A new season, or going back to Pending or Unranked, starts their best over.

Rank cards and rank change posts show slippi.gg's rank badge and start.gg's icon for the player's most played ranked character. The leaderboard shows the leader's badge. Slippi cards with no badge to show, like an empty leaderboard, show the Slippi logo.

Melee reports add Slippi ranked info for players on the watchlist. That covers reports run with `melee:True` and reports where everything found is Melee anyway. Players who aren't on the watchlist get the same report as always, with no extra lookups.

| Command | Slippi ranked adds |
| --- | --- |
| `/stats [user:<member>]` | Rank, rating, season record, daily leaderboard placement and top characters. |
| `/progress [user:<member>]` | The same, plus the change in rating since the end of last season. |
| `/h2h`, `/predict`, `/scout` | Rank, rating and season record for each player on the watchlist. When both players are ranked and the odds are for Melee, their ratings count toward the odds, even with no Melee sets to go on. Otherwise the ranks are only shown. |
| `/characters game:Melee` | Ranked characters this season with game counts, next to what TOs reported. |

`/predict melee:True` gives Slippi odds even when neither player has Melee sets on start.gg, so netplay-only players can compare. With only one of them ranked, it shows the ranks and no odds.

Netplay tournaments on start.gg ask for a connect code at registration, and start.gg keeps it. Once a day the bot looks for the codes of tracked players not yet on the watchlist, in their 8 newest finished online singles sets, checking each player at most once a week. Anyone found goes on the watchlist under their start.gg tag. Players outside the track list can use `/slippi add` themselves. Offline-only players and people who play other games online have no code there, so add them with `code:`.

Ranks use slippi.gg's cutoffs: Bronze 1 through Master 3 by rating, and Grandmaster for a Master rating with a placement on Slippi's daily leaderboards. A player with fewer than 5 ranked sets in the season is Pending. Slippi doesn't share ranked match results, so posts show the new rank and rating change, not who they played.

When a ranked season ends, the bot posts a wrap-up of it once: the watchlist's final ranks with ratings and records (the top 10), the 3 biggest rating gains on the season before, and the 3 characters the watchlist played most. Final ratings and records come from slippi.gg's season history, so a player who hasn't played the new season yet counts the same. Characters and daily leaderboard placements aren't in that history, so they come from the bot's last check before each player's reset. It goes out within 10 minutes of Slippi listing the season as finished, and a season that ended over a week before the bot sees it gets none. `/t-o auto-posts slippi:True` turns it on with the rank changes.

> [!NOTE]
> Slippi has no public API. The bot uses the one slippi.gg uses, so a change on Slippi's side can stop rank checks until the bot is updated. `/sama-status` shows when the last check failed.

### Tournaments

A tracked tournament posts every set, whoever played, plus its stream alerts, called sets, next opponents, placements and each event's top 8. Sets, stream alerts, match calls and next opponents go in its own thread. It also sends registration reminders. Every tracked tournament follows the same `/t-o auto-posts` switches, read at each check; a tournament has no settings of its own. Tracking players works alongside it: a tracked player's sets get posted at any tournament, tracked or not, but at an untracked one only theirs do.

**Auto-track.** `/t-o auto-posts auto_track:MNSB, Monday Night` tracks any tournament a tracked player enters if the name contains one of those terms (up to 10, not case sensitive, `none` clears them). `auto_track_players:3` tracks any tournament 3 or more tracked players register for. Any number from 1 to 20 works, and 0 turns it off. Either rule is enough. Neither ever tracks a tournament with an event of 128 or more entrants, since a major or regional would post thousands of sets, and a tournament a TO removes stays removed until a TO adds it back. New rules apply right away to tournaments tracked players have already entered.

| Command | What it does |
| --- | --- |
| `/t-o tournament add tournament:<link>` | Track a tournament: every finished set, stream alerts, match calls, next opponents, placements, top 8s and registration reminders, each following `/t-o auto-posts`. `add_event:on` also makes a Discord event. |
| `/t-o tournament remove tournament:<name>` | Stop tracking it and cancel its Discord event, if the bot made one. Asks first, then **Undo** tracks it again for a minute, with a new event. |
| `/t-o tournament event tournament:<link>` | Make a Discord event from a start.gg link, with the time and end time, venue, close time, events, streams and cover photo. It doesn't track the tournament. |
| `/t-o tournament list` | Every tracked tournament that hasn't posted its results yet, soonest first: when it starts or that it's going on, where, whether auto-track picked it and why, the next reg reminder, and its Discord event and threads once it has them. Then **Not tracked**: tournaments tracked players entered that nobody tracks, where only those players' sets post. Archived ones, parked from the website's [Tournaments page](#archiving-tournaments), are left out of this and of Discord's tournament pickers, but stay saved and can be restored there. Anyone can look. `/player-track list` has a one-line version under the players. |
| `/today` | Smash tournaments starting today, registrations closing in the next 3 days, and the next 7 days within 60 miles of Buffalo, from start.gg and the tournaments the bot follows. |
| `/bracket-path` | Bracket links for tracked tournaments, from 30 minutes before the start until 6 hours after the end. |
| `/stream_link` | Streams added on start.gg for tracked tournaments and tournaments tracked players entered, in the same window as `/bracket-path`. Twitch streams are links, and other sites show the stream name. If none are going on, none have a stream, or start.gg doesn't answer, it says to ask a TO in another channel. |
| `/who-registered tournament:<link>` | Registered server members, by name so nobody gets pinged. It reads the whole entrant list and shows everyone whose start.gg has a Discord connected that's in this server, tracked or not. `by_event:True` groups them by event. |
| `/registration-warn tournament:<link> user:<@someone>` | Ping someone with a registration link if they haven't registered. Each person gets one warning per tournament every 12 hours. Anyone can use it, up to 10 warnings in any 24 hours, and TOs as often as they like. |

`/t-o tournament` is for [TOs](#tos). A tournament gets tracked when a TO runs `/t-o tournament add` or an auto-track rule picks it.

`tournament` takes a start.gg link, or a tournament the bot already knows from the list: tracked ones and ones tracked players are in, soonest first. Tournaments nobody tracks are forgotten after they end. `/t-o tournament add` lists only ones that aren't tracked yet, and `/t-o tournament remove` only tracked ones. `/t-o tournament event` lists only upcoming ones, since Discord events have to start in the future, each once. `/t-o tournament add add_event:on` tracks the tournament and makes its Discord event. `/t-o tournament event` only makes the event. Both find an event made earlier for the same link instead of making another.

Discord events sync with start.gg every 15 minutes until they start. The bot copies changes to the name, times, cover, venue, registration close, streams, and events. Once the tournament is going, until it ends, the bot keeps updating the description and venue, so a stream a TO adds mid-tournament still shows. It cancels an event if start.gg deletes or unpublishes the tournament, or a TO stops tracking it. Changing the start.gg link does not cancel it because the bot uses the tournament ID. Discord edits remain until start.gg changes. The bot leaves ended, cancelled or manually deleted events alone. An event without an end time on start.gg runs `event_length` hours (5 unless the server changed it with `/t-o auto-posts event_length:`). A major or regional with no end time still gets 12 hours.

`/t-o auto-posts events:True` makes a Discord event on its own for each upcoming tracked tournament, once. An event a mod deletes isn't made again. It's off by default.

Tournament starting posts, registration reminders, the 1-hour DMs, `/tracked-upcoming` and `/who-registered` show the venue and its street address when the TO put them on start.gg, as a link that opens the address in Google Maps. Without an address they show the city. Discord events put the venue and address in their location, or the address alone when both don't fit Discord's 100 characters.

At a tracked tournament, placements include tracked players and other entrants whose start.gg Discord is in this server. Connecting Discord alone does not add someone. A hidden entrant list leaves just the tracked players. The Tournament starting post lists those same players by default, and `/t-o auto-posts starting_list` changes who it lists, see [Automatic posts](#automatic-posts).

Changes reach a tournament that's running at the next check: 30 seconds for sets, stream alerts, match calls and next opponents, 5 minutes for reminders and top 8s. Off means nobody: no card of that kind from that tournament and no pings, even for people with `/notification-settings` on. Sets turned on start from that moment, without posting the earlier backlog. Stream alerts, match calls and next opponents turned on include a set that's still going on. Reminders and top 8s that came due while off stay skipped. Cards already posted stay when a kind is turned off.

Settings a TO saved for one tournament before this, and `/player-track posts` turning a player's sets or streams off, are ignored: every tracked tournament and every tracked player follows `/t-o auto-posts`.

Reminders go out 7 days, 3 days, 1 day and 6 hours before registration closes, at every tournament; the 6-hour one is the last call. `/t-o schedule reg_reminders:` picks the usual four, just the last day (1 day and 6 hours), or the last call only (6 hours). If registration stays open past the tournament start, the start is the deadline. Past reminders are skipped, and a last call set within 6 hours goes out right away. Turning `registration` back on starts from the next one still to come.

`/notification-settings dm_registration` sends a DM 1 hour before registration closes. `/notification-settings dm_start` sends one 1 hour before the tournament starts. Both include the link, location, and image, need the tournament's `registration` on, and go only to current server members, checked right before each one goes out, so someone who left gets nothing. Leaving keeps your `/notification-settings` switches for if you rejoin. These are the only DMs the bot sends on its own, and the only commands it answers in a DM are `/help`, `/go-bills` and `/go-sabres`. A TO moving the time gets you a second DM only when it moved by an hour or more. Registration DMs skip registered players when start.gg has their Discord. If registration closes within an hour of the start, only the start DM goes out because it also has the registration link. Someone in two servers that both track the tournament gets each DM once.

Connect Discord on start.gg so the bot recognizes your registration and skips your registration DMs and `/registration-warn`. Channel reminders ping the **Reg Reminders** role for everyone with it. A hidden entrant list blocks these checks. `/registration-warn` sends no ping if registration is closed, the person is registered, the list is hidden, or someone already warned them about that tournament in the last 12 hours. That last one tells only whoever ran it, with when they can be warned again. Someone who isn't a TO and has sent 10 warnings in the last 24 hours gets told privately when they can send the next one, before the bot asks start.gg anything. Only warnings that pinged someone count toward the 10.

### Server and general

| Command | What it does |
| --- | --- |
| `/help` | One line per command, without the ones this server has off. `verbose:True` adds the `/t-o` commands, the options on stat commands and the automatic posts that are on. **Who sees /help** on the website controls who can see either reply. |
| `/ask-me prompt:<question>` | Plain-text Smash help, sourced matchup research, player lookups from a partial tag, saved Buffalo results, live start.gg profiles, upcoming tournaments and registration checks. The **Smash helper** switch controls both `/ask-me` and direct mentions. |
| `/t-o feature-select` | Which groups of commands are on in this server: Fun commands (`/64`, `/melee`, `/brawl`, `/sm4sh`, `/ult`, `/pplus`), Profile picture (`/view_pfp`), Bills fan posts (`/go-bills`), Sabres fan posts (`/go-sabres`), sam.ai, Buffalo data (`/today`, `/buffalo-data`, `/random-stat`), Socials (`/socials`, `/t-o socials`), Matchmaking (`/matchmaking`, `/t-o role set-matchmaking`), Player tracking (`/player-track`, `/t-o cleanup`), Saved list (`/t-o saved-list`), Tournament tracking (`/t-o tournament`), Pings (`/notification-settings`), Bot status (`/sama-status`), Feedback (`/feedback`), Slippi commands, Stat lookups (`/my-stats`, `/stats`, `/rivals`, `/milestones`, `/compare`, `/recent`, `/run`, `/progress`, `/h2h`, `/predict`, `/scout`, `/doubles`, `/characters`, `/profile`), Wrapped (`/wrapped`, which only turns on from December 16 through January 31), Tournament lookups (`/tracked-upcoming`, `/bracket-path`, `/stream_link`, `/who-registered`, `/registration-warn`). `group:` and `on:` turn one on or off. `stat_replies:` sets whether stat lookup answers are **Public, unless they ask for private** (the default), **Always private**, or **Always public**. Discord only offers `private:` in the first mode. `/scout`, `/run` and **Scout them** always answer privately. Anyone can look, only TOs can change them. Off groups are removed from the server's picker and help. Stale commands and buttons answer privately that the group is off. The setup commands can only be switched on the website, and only `/help` and `/t-o pause` have no switch. |
| `/t-o auto-posts` | Automatic posts, auto-track, threads, set colors, Discord event length, language and the main bot channel. Standings have their own switches below. Settings replies are private and work anywhere. Anyone can view them; only TOs can change them. It was called `/t-o settings`. |
| `/t-o standings` | [Automatic standings](#automatic-standings) for tournaments and the week. Anyone can check the switches privately. Only TOs can change them. |
| `/t-o schedule` | Day, time and timezone for the weekly recap and standings (`day`, `time`), Upcoming this week (`upcoming_day`, `upcoming_time`, `timezone`) and when registration reminders go out (`reg_reminders`). Replies are private and work anywhere; only TOs can change them. |
| `/t-o channels` | Route the tournament feed (`tournaments:`), bot updates and back-online notices (`updates:`), other automatic posts (`posts:`) or stat lookups (`stats:`) to separate channels. `same:` puts one area or all of them back in the main posts channel. Any area left unset uses the main posts channel, and a deleted or locked channel falls back there. Replies are private and work anywhere; only TOs can change them. |
| `/sama-status` | **Active** while running, **Down** while start.gg isn't answering, or **Stopped** on the website after its owner stops it. Shows uptime, deployment time and **Last commit**, the last start.gg, Slippi, Bills and Sabres checks, which team posts are off, player and tournament counts, requests waiting on start.gg, and why a post last missed its thread. A copy run on another computer also shows that computer's name. |
| `/profile` | Look up a start.gg profile. Pick a member with `user:`, enter a name, profile link or ID with `player:`, or leave both blank for yourself. |
| `/buffalo-data` | Links to both series data pages: the [Monday Night SmashBall data page](https://monday-night-smashball.vercel.app) and the [University at Buffalo Smash history and data page](https://ub-smash.vercel.app), with every tournament's attendance, winners, who came to the most events, counting Ultimate and Melee, and characters. |
| `/random-stat` | One fact from the saved Buffalo brackets. |
| `/feedback type:<bug, feature, incorrect or general> message:<message>` | Send a report to whoever runs the bot, with your name on it. Only available when the website is set up. |
| `/socials` | Saved streams and social links. |
| `/t-o socials add name:<who> link:<url>` | Save a link. `https://` is optional, and links with the same name share a line. |
| `/t-o socials remove link:<url>` | Remove a saved link, with an **Undo** button for a minute. |

The data pages merge accounts the same way, so someone with two start.gg accounts counts once, and they count singles top 8s the same way too. The pages are built in a repo of their own, apart from the bot. MNSB is Monday Night SmashBall, the Buffalo city local, and UB is the University at Buffalo.

start.gg can confirm a Discord connection but can't search by Discord ID. `/profile` checks tracked players, profiles the bot has seen and registration lists from tracked tournaments. It reuses those lists for 10 minutes. In multi-server mode it can recognize the same Discord account across servers. If the bot can't find you, connect Discord on start.gg and paste your own profile link in `/profile player:`. Disconnect on start.gg to remove the connection. `/scout` checks it live and the bot refreshes saved profiles daily.

`/t-o socials` is TOs only, like the rest of `/t-o`.

### Smash helper

By default, the helper answers direct mentions only in the main bot channel and its threads. Until you pick a main channel, it ignores mentions. To allow mentions elsewhere, someone with Manage Server chooses **Any channel** under **Posts and channels → Smash helper mentions** on the website. This setting applies to one server and leaves `/ask-me` in the main channel and its threads.

When the Smash helper is off or the bot is stopped, it ignores mentions everywhere. If you turn it off while a question is queued, any progress message already sent stays visible, but the bot sends no further updates or answer.

The helper uses `ANTHROPIC_API_KEY` and runs on Claude Haiku, with its own instructions and no sam.ai connection. It searches the public web, up to five searches a question in total, across both tries when its relevance check asks for a second one, for game-specific guides, official tournament pages, player pages and public Supermajor pages. It links a source only when it is worth opening, like a guide, a video timestamp or a registration page, and adds no sources list to quick answers. Its YouTube tool reads public captions with timestamp links, preferring English captions for English questions. It mentions a video only with its link, and names only the bot's real commands. A tournament lookup also reads who's registered, as tags only and not for tournaments over 200 people, and the top 8 of each bracket that has started. Captions can be inaccurate or unavailable and do not show on-screen gameplay. This is not a Supermajor API. It explains registration but never registers anyone, changes settings or assigns roles.

When someone names a player, the helper picks the most likely person instead of asking. With no exact saved tag, the archive lookup returns up to five close tags, the whole tag, part of it or a typo or two off, most active first, with their games. With nobody saved, it searches start.gg profiles and public pages for the tag. It says who it picked and why, names a real alternative, and keeps two accounts apart unless something like a shared profile link ties them together. By default it looks for upcoming Smash and Rivals events within 60 miles of Buffalo, including Toronto. A named tournament can be anywhere. For upstate New York it checks the first page of statewide results. For majors and regionals it looks for a confirmed tier, city, game and date on calendars and organizer pages. The word “major” in an event name alone doesn't qualify it. Times come in Buffalo time. It knows the local series by their start.gg names, so UB Smash means SMASH ROYALE #N, and when the next one is not posted yet it gives the last one's date and entrants per bracket from the archive and how often recent ones ran. It also answers common questions about registering, check-in, brackets and the local series pages.

Saved public brackets live in `src/buffalo/events/`, with the same brackets combined in `src/buffalo/archive.json` so the bot reads one file at startup. The archive includes partial UB/MNSB snapshots and completed pulls from Erie, Niagara, Chautauqua and Cattaraugus counties, plus online events owned by organizers with at least three recorded local tournaments. Discovery uses county boundaries and reads every game's brackets, including doubles and side events. It is a growing archive, not every tournament ever held. A saved entrant is not proof of physical attendance; guests and separate accounts remain separate. Set records exclude DQs, and games count only reported nonnegative scores. Ask for a game, dates and a precise player tag or profile to narrow the sample.

Live player lookups can read all finished singles placements returned by start.gg, grouped by game, and pages of up to 40 singles sets. One page is not an all-time set record. Three AI questions can run at once; up to 20 more wait, with at most three waiting per person. Mentions show Discord's typing line, `/ask-me` shows Discord's thinking line, and a queued question shows its position first, then replaces it with the answer. Each running question has a 75-second deadline and six research turns. A separate relevance check can request one correction; if that check is unavailable, an already-produced answer still goes out. Failed answers say so instead of substituting unrelated archive counts, and an AI account out of credits replies "Error code 67."

The helper answers in the language of the question. It gives a date or result up front, explains a player's level with a telling result, and focuses matchup advice on situations you can practice. It links useful sources and skips search recaps. Most replies stay under 600 characters, with a limit of 1,500.

For follow-ups, the helper remembers only the last two exchanges for the same person in the same channel for 10 minutes, in memory for up to 100 conversations. It does not read the channel's conversation history. YouTube transcripts are cached for an hour, up to 10 videos. Excerpts contain at most 200 caption segments and 16,000 text characters, with a continuation time. Web searches incur Anthropic's search charges. Without a key, or if AI fails, the helper gives a clear failure and any matching saved player record it can provide.

`node --env-file=.env series/buffalo/collect.mjs` resumes the full collection; `--max-events=80` bounds a batch and `--aggregate-only` rebuilds the combined archive file offline. Each bracket saves atomically and failed lookups preserve older results. The **Buffalo archive** GitHub Actions workflow runs daily with the repository's encrypted `STARTGG_TOKEN`, collects up to 80 brackets, runs coverage, then commits only `src/buffalo/`. That push reaches Railway like other master updates. It keeps backfilling older brackets over successive runs.

### Fun commands

`/64`, `/melee`, `/brawl`, `/sm4sh`, `/ult` and `/pplus` are each a different character with their own Smash take. With `ANTHROPIC_API_KEY` set, Claude writes each post in that character from the game's talking points. The bot's owner picks the model for new posts under **Admin → Controls** on the website (Claude Sonnet 5.5 by default; Haiku 5.5 makes cheaper, shorter posts). It's one setting for the whole bot, and posts already queued keep the model they were made with until you press **Clear the queue** there, which throws every waiting post away and makes fresh ones. About 1 post in 7 also draws on the game's scene history, year by year, with its top players. Every post comes with a SmashWiki screenshot. Each command keeps 5 posts made ahead so it replies right away, and ones already queued survive a restart. Without `ANTHROPIC_API_KEY`, each command replies with its catchphrase, which is also the fallback if a fetch fails with the key set.

So nobody can flood a channel, one person waits 30 seconds between fun posts, everyone together waits 5, and a server gets 10 a minute. That covers these commands plus `/go-bills` and `/go-sabres`. Someone who goes too fast gets a private reply saying when to try again. The bot's owner and admins change the numbers for a server under **Features → Fun post limits** on the website, where 0 turns a limit off.

`/go-bills` and `/go-sabres` work in any channel by default. On the website, set **Posts and channels → Bills and Sabres fan commands** to **Main bot channel** to limit both commands to that server’s main channel and its threads. Anyone who tries elsewhere gets a private reply pointing them there. Choose **Any channel** to lift the restriction. This setting leaves DMs, group chats and automatic final scores alone. For group chats, turn on **User Install** under Installation in the Developer Portal and add the bot to your account. Each command posts a cheer with a photo two times out of three, or a GIF from the team’s official GIPHY channel the third, with a link to the source. The photos are a list checked by hand in `src/fun/photos.js`: players, fans, stadiums and logos from Wikimedia Commons, the teams' own sites and news sites, each credited to its source. If one has been taken down, the bot picks another. The Sabres also use the NHL's own photos of the current roster. The two teams have separate rotations and five queued posts each. Both survive restarts. A small set of official GIFs fills in if GIPHY is down.

`/t-o auto-posts bills:True` and `/t-o auto-posts sabres:True` turn on final scores independently. Both start off. The bot posts the score and the opposing team’s logo, green for a win and red for a loss. When ESPN has the box score, Bills cards include quarters, yards and turnovers. Sabres cards include goals by period, shots and hits. Turning a team on within 12 hours of the start of a game picks up its final score. Neither feature needs AI or an API key.

`/samai prompt:<question> image:<attachment>` asks [sam.ai](https://sam-ai-olive.vercel.app), Samatron's AI chat, one question and posts its answer under the question. It's one message, not a conversation, so sam.ai doesn't see earlier questions. `image:` adds a picture for sam.ai to comment on, and the card shows it. Ask something, add a picture, or both. Answers can end with a few web sources. A question can be up to 4,000 characters, the most sam.ai reads, and the bot waits up to 2 minutes for the answer. sam.ai keeps a log of the questions it gets. Through the bot, they stop after 100 a day in every server together, since sam.ai's own spending is not counted in the bot's AI budget. On a Spanish server, Claude Sonnet rewrites the answer in Spanish in the same voice when `ANTHROPIC_API_KEY` is set. Without the key, or if the rewrite fails, the answer stays in English. `/samai link:True` only replies privately with the sam.ai link. Any `prompt` or `image` with it is ignored and never sent to sam.ai.

`/view_pfp` posts the bot's profile picture at full size, the meme image its avatar comes from. It has its own **Profile picture** switch, separate from the meme posts.

## Automatic posts

The Discord connection on start.gg identifies you for commands. `/player-track` follows a player publicly. `/notification-settings` controls pings. Tracking a tournament covers its whole bracket. Registered server members can appear in its Tournament starting post and placements. Anyone can appear in its sets, streams, or top 8.

Ping changes apply during a tournament. Turning calls or streams on catches one that is still active, even if its card already posted for someone else, and next opponents do the same for an hour after the card.

Use `/t-o standings` for the three [standings switches](#automatic-standings) and `/t-o auto-posts` for the other posts. Run either command without options to check its switches privately. Each switch applies across the server.

| Automatic post (option) | When it posts | Who appears and what controls it |
| --- | --- | --- |
| Set results (`sets`) | Every finished set at a tracked tournament. Anywhere else, when a tracked player finishes a set. | A tracked tournament includes everyone. Anywhere else, tracked players. |
| Stream alerts (`streams`) | Every set on stream or next in the stream queue at a tracked tournament. Anywhere else, when a tracked player has a set there. A new alert waits 30 seconds to confirm. | A tracked tournament includes everyone. Anywhere else, tracked players. `/notification-settings streams` pings whoever is playing. |
| Match calls (`calls`) | When start.gg marks a set called: every one at a tracked tournament, and anywhere else ones with someone who has `/notification-settings calls` on. The ping includes the station when available. At a netplay event it shows each side's Slippi connect code from their start.gg registration, so they can add each other without opening start.gg. A call taken back gets crossed out. | One card per set names everyone in it. `/notification-settings calls` controls each person's ping. |
| Next opponents (`next`) | A set that hasn't started, once both players are known and it's the soonest one either of them has left in the event: called, queued, ready, then waiting, then by round. Every one at a tracked tournament except round 1, so a bracket or pool starting isn't a wall of cards. Anywhere else, ones with someone who has `/notification-settings next` on, round 1 included. Shows the station and scheduled time when the TO set them. | One card per set. `/notification-settings next` pings whoever is in it. In a round-robin pool that's one card per player until they play it, though a player can show up on someone else's card too. |
| Tournament starting (`starting`) | An hour before a tournament with at least 3 people to list, saying the tournament is about to start, with the stream links from its start.gg page. A stream a TO adds, swaps or removes on start.gg later gets edited into the post within 5 minutes, until the tournament is over. Skipped when the list is longer than `starting_max`, 32 by default, so a big bracket isn't dumped in the channel. It's checked again until the start, in case people drop out or a TO raises the limit. | At a tracked tournament, `/t-o auto-posts starting_list` picks who appears: **Server members who entered** (the default: tracked players plus anyone registered whose Discord is connected on start.gg and in this server), **Everyone entered**, or **Tracked players only**. At any other tournament, the tracked players who entered. Connecting Discord alone does not add someone. |
| Saved list tournament standings (`saved_results`) | At the same time as placements, even when placements are off. | Saved players only, grouped by event in one tournament post. |
| Tracked player placements (`placements`, was `results`) | With the top 8 as soon as every event finishes at a tracked tournament. If start.gg leaves an event active after every standing is final, they go out after a 1-hour correction window instead. Otherwise they go out 12 hours after the tournament ends. Unfinished placements are marked as projected. Notable upset wins by tracked players go under the placements. | Tracked players appear. At a tracked tournament, registered server members whose Discord is connected on start.gg appear too. |
| Top 8s (`top8`) | As soon as every event finishes at a tracked tournament, or 1 hour after every standing is final when start.gg still calls it active. Delayed or failed top 8s retry as described below. | Everyone in each top 8 appears, tracked or not. |
| Registration reminders (`registration`) | At the deadlines under [Tournaments](#tournaments). | The card lists no players. `/notification-settings registration` hands out the **Reg Reminders** role and pings it for everyone with it. |
| Registration DMs | 1 hour before registration closes at a tracked tournament. | DM with the tournament link, location and image. `/notification-settings dm_registration` controls who gets one, skipped once registered when start.gg has their Discord. Only to current server members. Needs `registration` on. |
| Start DMs | 1 hour before a tracked tournament starts. | DM with the tournament link, location and image. `/notification-settings dm_start` controls who gets one, only to current server members. Needs `registration` on. When registration closes within an hour of the start, only this one goes out. |
| Discord events (`events`) | Off by default. Within 5 minutes of an upcoming tournament getting tracked, up to 20 at once. | `/t-o auto-posts events` controls it. With it off, a tournament only gets one from `/t-o tournament event` or `add_event:on`. |
| Slippi ranks (`slippi`) | Within 10 minutes of a watchlist player moving to another rank. A new season reset is not posted, the wrap-up covers it. | `/slippi add` and `/slippi remove` control the watchlist. Tracked players can be discovered from connect codes entered on start.gg. Linked-only players cannot. |
| Slippi season wrap-ups (`slippi`) | Once per ranked season, within 10 minutes of Slippi listing it as finished. | Watchlist players with sets that season. Final ranks, biggest climbers and most played characters. `/t-o auto-posts slippi` controls it with rank changes. |
| Bills finals (`bills`) | Off by default. Within 5 minutes of each Bills game ending, with quarters and yards. | No player appears. |
| Sabres finals (`sabres`) | Off by default. Within 5 minutes of each Sabres game ending, with goals by period, shots and hits. | No player appears. |
| Weekly standings (`weekly_results`, `saved_weekly`) | At recap time, even with the recap off. | Separate cards for tracked players and the saved list. Each switch works independently. |
| Weekly recap (`recap`) | Sunday at 9 pm New York time by default. A notable upset win by a tracked player goes on top. | Tracked players with a non-DQ singles set that week appear. There is no separate player switch. |
| Upcoming this week (`upcoming`) | Its own post, Sunday at 9 pm New York time by default. `/t-o schedule` (`upcoming_day`, `upcoming_time`, `timezone`) moves it. Nothing posts when nobody is registered. | Tournaments starting before the next one, with every tracked player registered for each, or only the saved list when `/t-o saved-list` narrows it. |
| Bot updates (`updates`) | Once per deployment in every server's bot channel. Missed notices retry every minute, including after channel setup or a restart. Turning updates off leaves **Back online** under its own switch. | Shows the deployment time and commit message. If **Back online** is on, the same card includes any downtime of 10 minutes or more. |
| Archive refresh updates (`archive_updates`) | Lets the bot update post go out for the daily Buffalo tournament data refresh too. That refresh redeploys the bot with nothing new in it, so this starts off. Needs `updates` on. | No player appears. The same card as a bot update. |
| Back online | On the website, turn on **Features → Back online** to announce outages of 10 minutes or more. New servers start with this off. Existing servers keep it on until you turn it off. | Turning it off hides the notice, downtime on bot updates and the line in `/help verbose:True`. |

Set result cards put the winner on the left with a W and the loser on the right with an L. A winner seeded 7 or more placement tiers lower, like seed 17 over seed 2, gets Major upset. Tournament placements and the weekly recap list the same kind of wins by tracked players as notable upsets. `/t-o auto-posts set_colors` colors them green for a tracked win, red for a loss, gold when two tracked players meet and blue when nobody tracked played. Off, every card stays blue. Only a tracked player's first DQ per event is posted, so no-shows at a tracked tournament stay out. Top 8s list everyone, one card per event. An event that has not started holds the top 8 until the tournament's end time. If all standings are final but the TO leaves the event active, a 1-hour correction window starts; after it, the bot treats the tournament as finished and `/run` leaves it out. A top 8 lookup that fails at placements time holds them back 12 hours, then they go without it. A top 8 that fails to send retries for up to 3 days.

Each card's side color says what kind of post it is. Only set results and Bills and Sabres finals use the `set_colors` green, red and blue, and a set the TO resets turns grey. Gold marks a set between two tracked players and `/h2h`, `/predict` and `/scout`'s matchup card. Match calls, next opponents, `/run`, and `/bracket-path`, `/stream_link` and `/tracked-upcoming` once a tournament starts are magenta, next to Twitch purple for stream alerts. Registration reminders and the start DM are orange, and dark orange for the last call, its DM and `/registration-warn`. Placements, top 8s and the weekly recap are yellow, thread cards blue, `/sama-status` and bot updates pink, and lookups and Tournament starting posts violet. Slippi cards take the rank's color, or Slippi green without one.

Singles stream alerts, match calls and next opponents get a **Head to head** button for the short report that replies privately to whoever presses it. It comes off when the set ends or is deleted, or 12 hours after the post.

The set, stream, match call and next opponent checks run every 30 seconds, and the tournament, reminder and DM checks every 5 minutes. Commands and checks take turns in start.gg's line. Among the checks, sets going on now go first and the slower ones get every third turn. A check that runs long starts again when it's done instead of piling up. A reminder's close time is read hourly, then every 5 minutes once it's nearly due. Someone with next opponents on and nothing to play is looked at every 5 minutes, and every 30 seconds once they're in a tournament. Past 500 tracked players across all servers, new sign-ups are looked for less often, up to every half hour. Each asks start.gg only about players with that switch on, 20 players per request and 15 for next opponents, so the checks stay small however many players are tracked. Next opponents for `/notification-settings next` also take 1 request per 8 of those people with 4 or more unplayed sets at a tournament going on, like early in a round-robin pool, to read the rest of their sets there. A tracked tournament with next opponents on reads every unplayed set in its started events, 40 to a page, so a 64-player bracket starts at about 4 requests and drops as sets get played. With nobody to look for, the next opponent check asks start.gg nothing. A tracked tournament that's going on adds one request per 20 of its events for its new sets, and one per live tournament for its stream queue. When the stream check finds a new set on stream, it asks again 30 seconds later to confirm. A set in a stream queue links that queue's stream. Rechecking recent set results, match calls and next opponents takes one request per 50 posts, plus 1 per 10 set results whose winner or score changed. The bot checks ESPN daily for the teams you enable. It checks every 5 minutes from an hour before a game until the final or 8 hours after the start. Failed checks retry in 5 minutes. Servers share one schedule request per team, plus the Sabres playoff schedule from April through June. Each new final gets a box score lookup. A Tournament starting post adds one request for its streams, and with **Everyone entered** one for the entrant list plus one per 5 people for their events. 1-hour DMs look a tournament up every 5 minutes, only in the 3 hours before one is due, plus one request for who's registered before a registration DM.

After the bot has been down, set results from the last 3 hours still post and older ones are skipped. This catch-up works even when **Back online** is off. See [When something is down](#when-something-is-down) for what people see.

### Fixing posts that turn out wrong

TOs report the wrong winner, fix it a minute later, or call a set and take it back. The bot edits what it posted to match.

| Post | What changes |
| --- | --- |
| Set results | For an hour after a result posts, the bot checks it again every 2 minutes. If the TO changes the winner or score, the card is replaced with the new result marked **Corrected by TO**. If the TO resets or deletes the set, the card turns grey and its title starts with **Reset by TO**. If the set is reported again within that hour, the card shows the new result. |
| Match call pings | For 15 minutes after a call, the bot checks it every 30 seconds. If the set goes back to waiting, the ping is crossed out with "Uncalled by the TO", and calling it again pings again. This needs the `calls` switch on. |
| Next opponents | For an hour after a card posts, the bot checks who is in the set every 2 minutes. If the TO fixes or resets a result and someone else lands in it, the card is crossed out with "Changed by the TO" and the new pairing posts if it's someone's next. A set that empties and fills again with the same two posts nothing new, and one the TO changes back posts again. |
| Discord events | Checked every 15 minutes until they start, then only for the description and venue until they end. A new time, end time, cover photo, name, venue, close time, streams or event list on start.gg gets edited in, and a tournament deleted there gets its event cancelled. Nothing is posted about it. |
| Placements and top 8s | Projected placements are checked hourly for 3 days. Once start.gg has every placement final, or every event in the top 8 finished, the post is edited to the final standings. If the final version no longer splits into the same number of messages, it goes out as a new post saying so. A top 8 with nothing reported when placements posted goes out as a new message once the bracket is finished. |

Some TOs tag an event with the wrong game, like a "Melee Singles" tagged as Ultimate. When an event's name says Melee and its tag says Ultimate, or the other way around, the bot goes by the name. That covers `melee:True`, `game:` and the game shown on cards. Events whose name mentions both games, or another game like Project+, keep their tag.

### Turning posts on and off

In `/t-o auto-posts`, TOs can change any of the sixteen switches `sets`, `streams`, `calls`, `next`, `starting`, `placements`, `top8`, `registration`, `events`, `slippi`, `recap`, `upcoming`, `bills`, `sabres`, `updates` and `archive_updates`, plus who Tournament starting posts list (`starting_list`) and their limit (`starting_max`), auto-track (`auto_track`, `auto_track_players`), the thread mode, event length, set colors, language and the bot channel. Use `/t-o schedule` for the recap, weekly standings and Upcoming this week schedules (`day`, `time`, `upcoming_day`, `upcoming_time` and `timezone`). Every tournament follows the switches. `placements` was called `results`, and a saved `results` setting carries over. Standings, Bills finals, Sabres finals, Discord events, `archive_updates` and `set_colors` start off. Turning `events` on checks for Create Events first, and it makes events for upcoming tournaments already tracked. The `/notification-settings` DMs go by each person's own setting and `registration`. Match calls only ping people who turned on `/notification-settings calls`, next opponents only ping people with `/notification-settings next` on, stream alerts only ping whoever is playing with `/notification-settings streams` on, and top 8s only come from tracked tournaments.

Turning off two or more switches that are on, in one command, asks first, the way `/t-o cleanup` does. Only whoever ran it can press **Turn them off** or **Cancel**, the buttons work for 5 minutes, and Cancel changes nothing. Everything else in the same command goes through with the press. One switch at a time, or ones already off, change right away.

```text
/t-o auto-posts sets:False streams:False
/t-o standings saved_results:True weekly_results:True saved_weekly:True
/t-o schedule day:Sunday time:20:00 timezone:America/New_York
```

Times use 24-hour `HH:MM` in the chosen timezone, with daylight saving. Settings save right away and survive restarts. A stream alert, match call or next opponent still going on posts at the next check when its type is turned back on. Anything else that came due while a type was off stays skipped after you turn it back on. Schedule changes apply to the next recap, weekly standings or Upcoming this week. Everyone's own `/notification-settings` pings still apply on top.

Each server has a main bot channel, picked with `/t-o auto-posts channel:#channel`. Commands and automatic posts use it and its threads by default; a command used elsewhere gets a private reply pointing there. TOs can also split areas into separate channels with `/t-o channels`: `tournaments:` for the live tournament feed, saved list tournament standings and threads, `updates:` for bot updates and back-online notices, `posts:` for registration reminders, Slippi ranks, weekly recap, weekly standings, Upcoming this week, Bills and Sabres finals, and `stats:` for stat lookup commands and their buttons. `same:` puts one area or all of them back in the main channel. `/t-o auto-posts`, `/t-o standings`, `/t-o schedule`, `/t-o channels` and `/t-o feature-select` work privately anywhere so a TO can change channels at any time. `/matchmaking` works elsewhere and keeps its own per-game channel settings.

### Language

`/t-o auto-posts language:Español` switches everything the bot says in the server to Spanish: `/help`, every reply, card, button, automatic post and DM. `language:English` switches back, and English is the default. The language saves with the other settings, so it stays through restarts and new deploys. Command and option names stay in English, since they're what you type, but their descriptions switch. The bot registers that server's commands again in the new language, so the descriptions change right away. Other servers keep theirs.

Names from start.gg stay as start.gg has them, like tournaments, events, rounds and players, and Discord shows dates and times in each person's own language. Fun posts are written in Spanish with the same characters and talking points. Each one keeps 5 posts made ahead. Switching the language rewrites queued posts into the new one; if another server still uses the old language, its queue stays intact and rewritten copies fill the new queue. Samatracker and the series data pages stay in English.

### Threads

`/t-o auto-posts threads` decides where set results, stream alerts, match calls and next opponents go, so a big weekend doesn't flood the channel. A tracked tournament posts every set, so it always gets a thread. It has three modes:

| Mode | Where they go |
| --- | --- |
| **Off, post in the channel** | The channel, except a tracked tournament's, which go in its thread. This is the default. |
| **One thread per tournament** | A thread for each tournament, named after it. |
| **One thread per event** | A thread for each event, like `Genesis 11 · Ultimate Singles`. A tournament where tracked players enter three events gets three threads. |

The first set result, stream alert, match call or next opponent from a tournament, or from an event in the per-event mode, posts a card with its name in the channel and starts a thread on it. The bot pins each card so the thread stays easy to find, as many at once as there are tournaments and events going, and deletes the "pinned a message to this channel" notice Discord posts under each pin. The pin stays. Every card from a tournament, its event cards included, stays pinned until the tournament is over, then they all come down together: once placements post or 6 hours after the end. Later ones from it go in the thread, pings included. Tournament starting posts, placements and top 8s stay in the channel in every mode. Discord has no threads inside threads, so the per-event threads sit side by side in the channel. Each card names its tournament and event.

The bot needs **Create Public Threads** and **Send Messages in Threads** in the channel. Picking either thread mode checks for both and names any that are missing instead of switching. Pinning thread cards needs **Pin Messages**, which Discord split off from Manage Messages in 2026; without it threads still work but the cards stay unpinned, and picking a posts channel says so. Finding the pin notice to delete it needs **Read Message History**; without it the notice stays. If a post can't go in its thread later, say a permission was removed or a moderator locked the thread, it posts in the channel and `/sama-status` shows why. A deleted thread gets replaced on the next post. Threads archive after a day without posts and reopen when the next one goes in. Switching to **Off** sends everything back to the channel, except a tracked tournament's, which keep their thread. Switching modes keeps the old threads, so going back to a mode reuses them for 14 days. A server that turned threads on before there were three modes keeps one thread per tournament.

## Run your own copy

See the [architecture guide](docs/architecture.md) for the runtime, website and regression tests. Research notes comparing Sama-tracker with similar trackers are in [Baseline and adjacent tournament tools](<docs/smash-tracker-comparison/baseline and tournament tools.md>), [Discord trackers most similar to Sama-tracker](<docs/smash-tracker-comparison/discord trackers.md>) and [Smash statistics, player-following, and archives](<docs/smash-tracker-comparison/stats and archives.md>).

You need Node.js 22.9 or newer, a Discord bot and a start.gg API token. Your copy serves the one server in `GUILD_ID` and `CHANNEL_ID`, unless you set `MULTI_GUILD=true` to serve every server it's invited to. The invite link for that is `https://discord.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=2269710095862784&scope=bot%20applications.commands`, with the app's client id from the Developer Portal in place of `YOUR_CLIENT_ID`.

1. Create a bot in the [Discord Developer Portal](https://discord.com/developers/applications). Invite it with the `bot` and `applications.commands` scopes and these permissions: View Channel, Send Messages, Embed Links and Attach Files. For threads, add Create Public Threads and Send Messages in Threads, plus Pin Messages so thread cards get pinned and Read Message History so their pin notices get deleted. For `/t-o tournament event`, `add_event:on` and `/t-o auto-posts events`, add Create Events so it can make scheduled events and keep them up to date, and Manage Events so it can also update one a mod made. Manage Roles lets `/t-o role` make and hand out the TO role, `/notification-settings registration` hand out the Reg Reminders role, and `/matchmaking role` make and hand out the matchmaking roles. Reg reminder pings work without it, and without a TO role Manage Server counts as a TO. It needs no privileged intents. With `MULTI_GUILD=true` commands register in each server, so invite it to as many servers as you like and run `/t-o auto-posts channel:#channel` in each.
2. Create a start.gg API token under Settings > Developer Settings.
3. Copy [.env.example](.env.example) to `.env` and fill it in. Single-server builds need `GUILD_ID` and `CHANNEL_ID` for their one server and channel. Multi-server builds set `MULTI_GUILD=true`. A new multi-server copy leaves `GUILD_ID` and `CHANNEL_ID` out. A bot switching from single-server keeps both, so that server's track list, settings and posts channel move over.
4. Install and start it:

   ```sh
   npm install
   npm start
   ```

5. Move the bot's role above **Reg Reminders** so it can hand out that role. Keep the name `Reg Reminders`, since `/notification-settings registration` looks for it. The TO and matchmaking roles the bot makes start below its own. If you make them yourself, use `/t-o role set` for a TO role with another name, and keep roles the bot hands out below its role.
6. For [the website](#the-website), copy the client secret from the Developer Portal's **OAuth2** page into `DISCORD_CLIENT_SECRET`, and add the site's address plus `/login/callback` under **Redirects** there, like `https://your-app.up.railway.app/login/callback`. **Admin → Controls** shows the exact address. Turn two-factor on for the Discord account that owns the bot, since the owner's pages need it. The login page says so when the secret is missing or wrong, and Discord shows its own error when the redirect doesn't match.
7. The bot never assigns TO roles on startup or when it joins a server. To use an existing staff role, run `/t-o role set` with **Manage Server**.

| Variable | Required | What it's for |
| --- | --- | --- |
| `DISCORD_TOKEN` | Yes | The bot's token from the Developer Portal. |
| `STARTGG_TOKEN` | Yes | The start.gg API token. |
| `GUILD_ID` | Single-server, or switching to multi-server | The server. Single-server commands register here. With `MULTI_GUILD=true` it's only used to move this server's track list and settings into its own entry, so keep it set when switching a single-server bot over, and leave it out of a new multi-server copy. |
| `CHANNEL_ID` | Single-server, or switching to multi-server | The initial bot channel for replies and automatic posts. A TO can replace it with `/t-o auto-posts channel:` in either mode. |
| `MULTI_GUILD` | No | Set to `true` to serve every server the bot is invited to, each with its own track list, settings and `/t-o auto-posts channel` posts channel. Its commands only work in servers, apart from `/help`, `/go-bills` and `/go-sabres`. Off by default. Switching either way clears the other mode's commands at startup, so none show twice. |
| `ANTHROPIC_API_KEY` | No | Claude Sonnet writes fun posts and rewrites `/samai` answers in Spanish on Spanish servers. Claude Haiku answers `/ask-me` and direct mentions with web research. |
| `DISCORD_CLIENT_SECRET` | For the website | The client secret under **OAuth2** in the Developer Portal. Without it nobody can log in with Discord. |
| `MASTER_KEY` | No | The owner's [recovery key](#running-the-bot), for when Discord can't log anyone in. Make it long and random, 32 characters or more. Under 16 is turned down. |
| `SITE_URL` | With your own domain | The website's address, like `https://bot.example.com`. Left out, it's the domain Railway gave the service, or `http://localhost` with the port when run anywhere else. |
| `RAILWAY_TOKEN` | Only for the emergency deployment controls | A Railway project token (project settings > Tokens). **Admin → Controls** uses it to roll back to the previous deployment, deploy the latest commit again, restart the service and show the last deployment's status. Without it those buttons are hidden, and stopping the bot still works. |
| `YOUTUBE_API_KEY` | No | YouTube videos for fun posts. Enable YouTube Data API v3 in a Google Cloud project and create an API key. OAuth isn't needed. |
| `ALERT_WEBHOOK` | No | A webhook in a private Discord channel of yours, made under that channel's Integrations. The bot posts there when something needs you. |
| `CONTACT_EMAIL` | No | An address to show on the website's privacy page, next to the support server. |
| `STATE_DIR` | No | Where `state.json` lives. See [Hosting](#hosting). |

> [!WARNING]
> Run one copy of the bot total. It serves every server it's invited to from that one copy. A second copy posts everything twice and shares start.gg's rate limit with the first.

### Hosting

The bot keeps running when start.gg is down or turns down `STARTGG_TOKEN`, so the website, matchmaking and Slippi still work, and every check picks back up once start.gg answers. A start.gg token lasts a year. With `ALERT_WEBHOOK` set, the bot says so in your own Discord channel when the token stops working, when saving fails, when it had to start from the backup and when something breaks, at most once an hour for each.

Keep `state.json` on persistent storage so tracking and settings survive redeploys. With `MULTI_GUILD=true` one file holds every server under `state.guilds[guildId]`, each with its own players, tournaments, settings and posts channel. Every save also refreshes an hourly `state.json.bak`, which the bot falls back to if the main file ever reads corrupt. To reset the data on purpose, stop the bot, delete `state.json` and `state.json.bak`, and start it again; deleting only `state.json` recovers the backup instead. The bot stores it in `STATE_DIR`, else Railway's `RAILWAY_VOLUME_MOUNT_PATH` if set, else `data/` in the project folder.

**Node host.** Use systemd or pm2 to keep `npm start` running.

**Docker.** The volume keeps state across container rebuilds. To mount it somewhere else, set `STATE_DIR` to match.

```sh
docker build -t sama-tracker .
docker run -d --name sama-tracker --restart unless-stopped --env-file .env -v sama-data:/app/data sama-tracker
```

**Railway.** Deploy this repository and Railway builds the included Dockerfile. Add the required `.env.example` values under the service's Variables, plus any optional keys. Attach a persistent volume, and the bot uses its path unless `STATE_DIR` says otherwise. Every push to master redeploys it, and each new deployment posts a bot update where it posts everything else: the one channel, or each server's posts channel with `MULTI_GUILD=true`. Set the service's healthcheck path to `/health` so Railway waits for the new version to log in before switching traffic to it. It listens on Railway's `PORT`, or 3000 when that's unset. A port something else already holds gets logged, and the bot runs on without the healthcheck. The old version saves and signs off when Railway stops it. A volume can't be mounted on two deploys at once, so a redeploy still has a short gap while the new one starts, and sets from the last 3 hours post on catch-up.

### Development

`npm run dev` restarts on file changes. `npm run check` syntax-checks every file with node's own parser. `npm test` runs against fake Discord and start.gg responses and posts nothing. `npm run coverage` runs the same tests and fails if any line isn't covered. `npm run format` lays out the web pages, their styles and their browser code with Prettier. Both `npm start` and `npm run dev` join the real server with the tokens in `.env`, so don't run them next to a deployed copy.

`scripts/backtest.js` checks the `/predict` odds against sets the tracked players already played each other. Each set gets predicted from only what happened before it, and it prints log loss, Brier score and how often favourites at each level of confidence won. Fetching uses the start.gg token and shares its rate limit with a deployed copy, so save the histories once and score the saved copy after each change to `src/stats/predict.js`:

```sh
node --env-file=.env scripts/backtest.js --save data/backtest.json
node scripts/backtest.js --load data/backtest.json
```

## Data and limits

Every card message has a picture: the player's or tournament's start.gg image when there is one. Set result, stream, match call and next opponent cards fall back to the tracked player's picture when the tournament has none, and a message with no picture of its own shows the bot's avatar. Discord can't always load start.gg's pictures from a link, so command replies upload them with the message, up to 10 files and 8MB. A start.gg picture that won't download comes off the card, and the avatar shows if that leaves the message with none. Plain text replies, like errors and on/off confirmations, have none.

start.gg can leave out scores, seeds, characters and stages, and the bot leaves them unknown. Sets link their VOD when the TO adds one on start.gg.

`/random-stat` reads the saved Buffalo archive, not start.gg, so it answers right away. New brackets get added about a day after they finish. The percentage on an upset is the winner's chance from the sets before it, not from seeds, and both players need 10 of those. `/wrapped` asks start.gg every time instead of using saved histories. `/today` looks 60 miles around Buffalo for the next 7 days and shares one start.gg search between everyone who asks within 5 minutes. `/my-stats` covers the last 90 days and `/compare` the last 12 months unless you set `since:`. `/rivals` and `/milestones` read every finished set, so the first one for someone can take a minute. Rivals and closest or toughest matchups need 5 sets together.

Predictions are for Ultimate unless `melee:True` asks for Melee. They estimate odds from head-to-head results, common opponents, seeding, and Slippi ratings when both players are ranked and the game is Melee. With no Melee sets, the odds come from Slippi alone. Newer sets count more, and thin data pulls the odds toward 50%.

Slippi rank checks ask about 20 watchlist players per request, one request a second. The connect code search asks start.gg about 10 players per request. Melee reports refresh a watchlist player's Slippi profile at most every 30 minutes and wait up to 3 seconds for it before falling back to the last rank check's numbers. If the Slippi section doesn't fit on a card, the report goes out without it.

### Speed and waiting

start.gg allows 80 requests a minute. A first lookup can take tens of seconds, or about a minute for a large report. Commands asking start.gg the same question at the same time share one request. A report with `since` asks for sets updated from that date on and checks when each set finished, so editing an old result doesn't make it count. Long lookups show progress while they load.

The bot reuses set, character, doubles, event and head-to-head histories for 10 minutes, and short `/stats` results for 3 minutes. After that you can still get the saved results right away, with a line saying how old they are, while the bot checks for changes. Run the command again to see the update. Once a copy is 30 minutes old, or if you ask for pages the bot hasn't seen, it waits for start.gg. If start.gg fails, you get the saved copy as long as it's had a full read in the last 6 hours. Every minute that the queue is clear, the bot can refresh one frequently requested history before it expires.

Histories from the last 6 hours, up to 100 MB of them, survive a restart in `history.sqlite` beside `state.json`, so someone looked up before a deploy usually costs one request after it instead of their whole history. On Railway, mount the same volume for both. If SQLite is unavailable the bot keeps histories in memory. Every server shares the underlying start.gg results. Each reply uses the settings for the server that asked. The bot remembers missing profile and tournament links for 5 minutes, button player lookups and start.gg pictures for 10 minutes, and character art until restart.

A **Full report** press on `/h2h` reuses its report's lookup, so it asks start.gg for nothing new. The other full reports read further back, but keep the pages the short report already has. Pressing a Full report button that's already loading shares the first lookup instead of asking again. The second press hears start.gg is on it. Pressing any other button again before your first press of it has answered only tells you one press is enough, so a report never posts twice. A press that expires before the bot can answer runs once more on its own, landing as a new message that pings whoever pressed instead of the timeout. Private and ephemeral reports retry by DM so they stay private.

Your commands take turns with start.gg one at a time. A command sent while your last one is still loading answers right away. If it needs start.gg, it says **Queued** with about how long your last one has left, counting everyone else's commands, and starts when that one finishes. Commands that don't need start.gg, like `/help`, don't wait. Up to 3 can wait behind the one running, and past that the bot asks you to try again. When start.gg is backed up for everyone, new commands ask you to try again in a minute instead of queueing. Every other request goes to the background checks while they have any waiting, so automatic posts keep moving during busy events. With `MULTI_GUILD=true` every server shares start.gg's 80 a minute, so servers take turns first and then the commands in each: a server with ten commands loading gets one request per round, the same as a server with one. The automatic checks ask start.gg once for anything two servers both need in the same check, like a tournament they both track, instead of once per server. They also ask in one go which tracked players in any server had a set in the last hour, so a server with nobody playing costs next to nothing. The more servers have an event going on at once, the slower automatic posts get: in a simulation of 100 servers with 8 players each, 10 events running and every post on, results went out one to two minutes after start.gg had them, instead of within about 30 seconds.

A public report that finishes more than a minute after you ran it goes out as a new message that pings you, and the loading reply is removed. Private answers, like `/scout`, stay private and don't ping.

A command that fails says whose side it failed on: start.gg not answering, start.gg having trouble or limiting the bot, start.gg turning down the bot's token, Slippi, sam.ai, Discord missing a permission, or a bug in the bot itself. The details go in the bot's logs. A start.gg request that times out or gets a 5xx error is tried twice more before that.

### When something is down

| What's down | What people see |
| --- | --- |
| The bot itself, like a crash or a Railway outage | Discord's own "The application did not respond". The bot isn't running, so it can't answer or change that text, and its name shows offline in the member list. With **Back online** enabled, the bot reports outages of 10 minutes or more in the updates channel. It says how long it was down and asks people to resend missed commands. If a deployment notice goes out at the same time, it includes those details. A crash within a second of a post can post it once more after the restart, since the bot saves at most once a second. A normal redeploy saves first, so it never does. |
| start.gg | Once start.gg has sent nothing but timeouts and 5xx errors for 2 minutes, commands that need it answer right away with "start.gg has been down since ..." instead of each waiting about 90 seconds on retries. One command a minute still goes through to check, the automatic checks keep asking, and the first answer ends it for everyone. Meanwhile the bot's status in the member list reads "start.gg is down" and `/sama-status` shows since when. |
| Slippi | Melee reports wait 3 seconds for Slippi, then use the last rank check's numbers, so they still go out. `/slippi` commands say Slippi didn't answer, and `/sama-status` shows when the last rank check failed. |
| Discord | Commands say Discord is having trouble. Automatic posts that fail get retried where the post type does that, like top 8s. |

Keeping Discord events up to date costs one start.gg request per upcoming event every 15 minutes, or every 6 hours while it's far off.

<details>
<summary>History limits and placement math</summary>

| Command | History checked |
| --- | --- |
| `/stats [user:<member>]` | Latest 15 standings and 30 singles sets. With `melee:True`, standings are filtered by game and older pages are read for 30 Melee sets, or all there are if fewer. |
| `/stats verbose:True` | Every finished singles event and up to 3,000 sets. |
| `/doubles [user:<member>]` | Latest 30 doubles sets and the events they're from. With `melee:True`, up to 300 sets are read for 30 Melee ones. |
| `/doubles verbose:True` | Up to 600 doubles sets and the events they're from. |
| `/h2h` | Every meeting with the opponent, plus up to 600 sets per player for the one-line odds, in either report length. |
| `/predict` | Every meeting between the two players, plus up to 600 sets per player. Verbose breaks down the same prediction. |
| `/scout` | Up to 600 sets per player and 400 sets for the opponent's characters. |
| `/scout verbose:True` | Up to 1,200 opponent sets, 800 for characters and stages, every finished event, and 600 of your sets. |
| `/characters [user:<member>]` | Up to 400 sets, or 1,600 with verbose. Verbose shows up to 6 games. |
| `/progress [user:<member>]` | 60 days, or 180 with verbose, split into 30-day periods. |

`melee:True` filters the history each report checks, and the limits above still apply. `/h2h` and `/predict` check every meeting. Short `/stats` and `/doubles` read back far enough to fill their Melee set windows when they can. `since` and `venue` filter the same history: short `/stats` reads back far enough to fill its 30-set window for those too, and anything older than the checked history stays out.

`/progress` counts a placement toward the period when the event started. Average finishes account for bracket size. Seed comparisons use placement tiers, so seed 6 finishing 5th counts as on seed.

</details>
