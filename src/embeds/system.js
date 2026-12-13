import { escapeMarkdown } from 'discord.js';
import { startggUrl } from '../startgg.js';
import { commandsOn, postsOn } from '../message-settings.js';
import { SAM_AI } from '../samai.js';
import { colors, FOOTER, baseEmbed, shortSchedule, withLines, withSections, playerLink, count, t } from './shared.js';
import { locationText } from './tournaments.js';

// opt-out off: every tournament follows /t-o auto-posts for now, so none has its own settings to list
// // kinds a tracked tournament can have off, named for the list. each follows /t-o auto-posts until a TO overrides it.
// // a custom reminder schedule shows with it, so TOs can see which tournaments don't use the default
// const TOURNAMENT_OFF = {
//   sets: () => t('sets off'), streams: () => t('stream alerts off'), calls: () => t('match calls off'), next: () => t('next opponents off'),
//   top8: () => t('top 8s off'), registration: () => t('reg reminders off'),
// };

// tracked tournaments that aren't over, soonest first
function stillTracked(tournaments) {
  return Object.values(tournaments).filter((tournament) => tournament.tracked && !tournament.resultsPosted)
    .sort((a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity));
}

// opt-out off: offNotes, what a tracked tournament had off and its own reminder times
// // what a tracked tournament has off, and its own reminder times. only what's off, since everything starts on
// function offNotes(tournament) {
//   const notes = Object.entries(TOURNAMENT_OFF).filter(([name]) => !postsOn(name, tournament)).map(([, note]) => note());
//   if (postsOn('registration', tournament) && Array.isArray(tournament.tracked.schedule)) {
//     notes.push(t`reminders ${shortSchedule(tournament.tracked.schedule)}`);
//   }
//   return notes;
// }

// how a tracked tournament got tracked, when auto-track did it, so a TO can tell why one they never added posts
function trackedNotes(tournament) {
  const { by, because } = tournament.tracked;
  if (by !== 'auto') return [];
  if (because?.name) return [t`tracked on its own, its name has ${escapeMarkdown(because.name)}`];
  return [t`tracked on its own, ${count(because?.players ?? 0, 'tracked player')} registered`];
}

// tournaments tracked players entered that nobody tracks and that aren't over, soonest first. only those
// players' sets and streams post from them, which is what people don't expect
function untracked(tournaments, now) {
  return Object.values(tournaments).filter((tournament) => !tournament.tracked && !tournament.resultsPosted && (tournament.userIds ?? []).length
    && now <= (tournament.endAt ?? tournament.startAt ?? 0))
    .sort((a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity));
}

// /t-o tournament list: each tracked tournament with when and where, what it has off, its next reg reminder, and
// its Discord event and threads once it has them. /player-track list has the one-line version under the players.
// reminders are next reminder times by tournament id, events are state.discordEvents and threads state.threads
export function tournamentList(tournaments, { now, reminders = {}, events = {}, threads = {}, guildId = null, players = {} } = {}) {
  const tracked = stillTracked(tournaments);
  const lines = tracked.flatMap((tournament) => {
    const { startAt, endAt, slug } = tournament;
    const live = Boolean(startAt) && startAt <= now && now < (endAt ?? Infinity);
    let when = `<t:${startAt}:f> · <t:${startAt}:R>`;
    if (!startAt) when = t('No start time yet');
    else if (live) when = t`Going on now, started <t:${startAt}:R>`;
    const notes = [when, locationText(tournament), ...trackedNotes(tournament)];
    if (reminders[tournament.id]) notes.push(t`next reminder <t:${reminders[tournament.id]}:R>`);
    const event = events[tournament.id];
    if (guildId && event?.eventId && !event.gone) notes.push(`[${t('Discord event')}](https://discord.com/events/${guildId}/${event.eventId})`);
    // its own thread, or one per event, whose slugs start with the tournament's
    const own = Object.entries(threads).filter(([key, thread]) => thread?.id && (key === slug || key.startsWith(`${slug}/`)));
    notes.push(...own.map(([, thread]) => `<#${thread.id}>`));
    return [`**[${escapeMarkdown(tournament.name)}](${startggUrl(slug)})**`, notes.join(' · '), ''];
  });
  if (!tracked.length) lines.push(t('None yet. A TO can track one with `/t-o tournament add`.'), '');
  // opt-out off: lines.push(t('-# Each follows /t-o auto-posts until a TO changes it with `/t-o tournament posts`. Only what is off shows here'));
  lines.push(t('-# Every set from these posts, whoever plays, along with whatever else `/t-o auto-posts` has on'));
  const others = untracked(tournaments, now);
  if (others.length) {
    lines.push('', t('**Not tracked**'), t('-# Only tracked players\' sets post from these. `/t-o tournament add` one to post every set'));
    lines.push(...others.map((tournament) => {
      const who = (tournament.userIds ?? []).map((id) => players[id]?.tag).filter(Boolean).map(escapeMarkdown);
      const when = tournament.startAt ? ` · <t:${tournament.startAt}:d>` : '';
      return `[${escapeMarkdown(tournament.name)}](${startggUrl(tournament.slug)})${when}${who.length ? ` · ${who.join(', ')}` : ''}`;
    }));
  }
  const embed = baseEmbed(colors.brand).setTitle(t`Tracked tournaments · ${tracked.length}`);
  const image = tracked.find((tournament) => tournament.images?.[0]?.url)?.images[0].url;
  if (image) embed.setThumbnail(image);
  return withLines(embed, lines);
}

// tracked players, then tracked tournaments that aren't over. linked is how many people linked their own start.gg without being tracked
export function trackedList(players, linked = 0, tournaments = {}) {
  const all = Object.values(players).sort((a, b) => a.tag.localeCompare(b.tag));
  const embed = baseEmbed(colors.brand).setTitle(t`Tracking ${all.length}`);
  // opt-out off: every tracked player has set results and stream alerts on for now, so there's nothing to note.
  // with /player-track posts back, each line noted the ones that differ from a new player, who has both off:
  // const lines = all.map((player) => {
  //   const notes = [player.setResults !== false && t('set results on'), player.streamAlerts !== false && t('stream alerts on')].filter(Boolean);
  //   return notes.length ? `${playerLink(player)} · ${notes.join(' · ')}` : playerLink(player);
  // });
  const lines = all.map((player) => playerLink(player));
  if (!all.length) lines.push(t('Nobody yet. `/player-track add` with your start.gg profile link tracks you.'));
  // opt-out off: lines.push('', t('-# Their placements get posted here, plus their sets and streams once `/player-track posts` turns them on. Anyone can track or untrack themselves, and TOs can do it for anyone. Players with no reported sets in 6 months come off the list on their own, and `/t-o cleanup` untracks anyone whose start.gg Discord isn\'t in this server. `/link` your own start.gg instead to use the lookups without being posted'));
  lines.push('', t('-# Their placements, sets and streams get posted here, at any tournament. Tracking needs a start.gg profile link: `/player-track add` with yours, or `/link` it so commands know who you are. Anyone can track or untrack themselves, and TOs can do it for anyone. Players with no reported sets in 6 months come off the list on their own, and `/t-o cleanup` untracks anyone whose start.gg Discord isn\'t in this server. `/link` your own start.gg instead to use the lookups without being posted'));
  if (linked) lines.push(t`-# ${count(linked, 'more person', 'more people')} linked, for lookups only`);

  const tracked = stillTracked(tournaments);
  const tournamentLines = tracked.map((tournament) => {
    const when = tournament.startAt ? ` · <t:${tournament.startAt}:d>` : '';
    return `[${escapeMarkdown(tournament.name)}](${startggUrl(tournament.slug)})${when}${trackedNotes(tournament).map((note) => ` · ${note}`).join('')}`;
  });
  if (!tracked.length) tournamentLines.push(t('None yet. A TO can track one with `/t-o tournament add`.'));
  // opt-out off: tournamentLines.push('', t('-# Each follows /t-o auto-posts until a TO changes it with `/t-o tournament posts`. Only what is off shows here. `/t-o tournament list` has more on each'));
  tournamentLines.push('', t('-# Every set from these posts, whoever plays. Anywhere else only tracked players\' sets do. `/t-o tournament list` has more on each'));
  return [...withLines(embed, lines), ...withLines(baseEmbed(colors.brand).setTitle(t`Tracked tournaments · ${tracked.length}`), tournamentLines)];
}

// /t-o role list. tos are discord ids, shown as mentions, which never ping from a card. role is the role's name in
// the server, null when it hasn't been made yet
export function toList(tos, role) {
  const embed = baseEmbed(colors.brand).setTitle(t`TOs · ${tos.length}`);
  const lines = role
    ? (tos.length ? tos.map((id) => `<@${id}>`) : [t('Nobody the bot has seen yet.')])
    : [t('There\'s no TO role yet, so anyone with Manage Server counts as a TO. `/t-o role add` makes the role, or `/t-o role set` uses one already in the server.')];
  lines.push('', t('-# TOs can control automatic messages, track, untrack, change posts and set pings for anyone, take anyone off the Slippi watchlist, and use `/t-o tournament` and `/t-o cleanup`. TOs add and remove each other with `/t-o role add` and `/t-o role remove`'));
  if (role) lines.push(t`-# Someone handed the ${escapeMarkdown(role)} role in server settings shows up here once they use a command`);
  return embed.setDescription(lines.join('\n'));
}

const SITES = {
  'x.com': 'X', 'twitter.com': 'X', 'twitch.tv': 'Twitch', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube',
  'instagram.com': 'Instagram', 'tiktok.com': 'TikTok', 'bsky.app': 'Bluesky', 'kick.com': 'Kick',
  'facebook.com': 'Facebook', 'threads.net': 'Threads', 'discord.gg': 'Discord', 'discord.com': 'Discord',
};

// other sites show the whole link. try/catch so one bad saved link can't break /socials
function socialLink(url) {
  let site;
  try {
    site = SITES[new URL(url).hostname.replace(/^(www|m|mobile)\./, '')];
  } catch {
    return String(url);
  }
  return site ? `[${site}](${url})` : url;
}

// /data: the series data pages on Vercel. the addresses are written out here because the bot's
// image only has src/, so it can't read them from series/configs.mjs
export function dataPages() {
  const lines = [
    t('**Monday Night SmashBall** · [Data analysis](https://monday-night-smashball.vercel.app)'),
    t('**University at Buffalo Smash** · [History and data analysis](https://ub-smash.vercel.app)'),
    '',
    t('-# Every tournament in each series: attendance over time, biggest crowds, winners, who came to the most nights, Ultimate or Melee, and characters reported on start.gg'),
  ];
  return [baseEmbed(colors.brand).setTitle(t('Data pages')).setDescription(lines.join('\n'))];
}

export function socials(links) {
  const embed = baseEmbed(colors.brand).setTitle(t('Socials'));
  if (!links.length) return [embed.setDescription(t('Nothing yet. Add a link with `/t-o socials add`.'))];
  // a line per name, in the order they were added
  const lines = [...Map.groupBy(links, (link) => link.name)]
    .map(([name, group]) => `**${escapeMarkdown(name)}** · ${group.map((link) => socialLink(link.url)).join(' · ')}`);
  return withLines(embed, lines);
}

export function status(info) {
  const ago = (seconds) => (seconds ? `<t:${seconds}:R>` : t('not yet'));
  let setCheck = ago(info.setCheck);
  if (info.setError) setCheck += t`, last try failed (${escapeMarkdown(info.setError)})`;

  const lines = [info.host ? t`**Started:** ${ago(info.startedAt)} on ${escapeMarkdown(info.host)}` : t`**Started:** ${ago(info.startedAt)}`];
  if (info.deployedAt) lines.push(t`**Latest version deployed:** <t:${info.deployedAt}:R>`);
  if (info.deployMessage) lines.push(t`**Last commit:** ${escapeMarkdown(info.deployMessage)}`);
  lines.push(
    t`**Last set check:** ${setCheck}`,
    t`**Signups and placements updated:** ${ago(info.tournamentCheck)}`,
    t`**Tracking:** ${count(info.players, 'player')} · ${count(info.tournaments, 'tournament')}`,
  );
  if (info.slippi) {
    let slippiCheck = ago(info.slippiCheck);
    if (info.slippiError) slippiCheck += t`, last try failed (${escapeMarkdown(info.slippiError)})`;
    lines.push(t`**Slippi ranks checked:** ${slippiCheck} · ${count(info.slippi, 'player')} on the watchlist`);
  }
  // a missing Bills final is either the switch or ESPN, and this says which
  if (info.billsOn) {
    let billsCheck = ago(info.billsCheck);
    if (info.billsError) billsCheck += t`, last try failed (${escapeMarkdown(info.billsError)})`;
    lines.push(t`**Bills finals checked:** ${billsCheck}`);
  } else {
    lines.push(t('**Bills finals:** off. `/t-o auto-posts bills:True` turns them on'));
  }
  if (info.threadError) lines.push(t`**Threads:** last post went in the channel (${escapeMarkdown(info.threadError)})`);
  if (info.queued) lines.push(t`**Waiting on start.gg:** ${count(info.queued, 'request')}`);
  if (info.startggDownSince) lines.push(t`**start.gg:** not answering since <t:${info.startggDownSince}:R>. Commands that need it say so right away until it's back`);

  // down while start.gg isn't answering, the same as the bot's presence
  return baseEmbed(colors.system).setTitle(info.startggDownSince ? t('Status: Down') : t('Status: Active')).setThumbnail(info.avatar).setDescription(lines.join('\n'));
}

// how long the bot was off, in words
function downFor(seconds) {
  if (seconds < 90 * 60) return t`about ${count(Math.max(1, Math.round(seconds / 60)), 'minute')}`;
  if (seconds < 48 * 60 * 60) return t`about ${count(Math.round(seconds / 3600), 'hour')}`;
  return t`about ${count(Math.round(seconds / 86400), 'day')}`;
}

// what people need to know after an outage: when, that their commands never got through, and what catches up.
// outage is { from, to } in unix seconds, catchUpHours how far back missed set results still post
function outageLines({ from, to }, catchUpHours) {
  return [
    t`**Down:** <t:${from}:f> to <t:${to}:f>, ${downFor(to - from)}`,
    t('Commands sent then got Discord\'s "The application did not respond" and never reached the bot, so send them again.'),
    to - from <= catchUpHours * 60 * 60
      ? t('Set results from while it was down are posting now.')
      : t`Set results from the last ${count(catchUpHours, 'hour')} are posting now, and older ones are skipped.`,
  ];
}

// a new railway deployment going live, with when it deployed and the commit message. no commit id.
// one that came after an outage says so too, instead of a second card
export function deployUpdate(deploy, outage = null, catchUpHours = 3) {
  const lines = [t`**Latest version deployed:** <t:${deploy.at}:R>`];
  if (deploy.message) lines.push(escapeMarkdown(deploy.message));
  if (outage) lines.push('', ...outageLines(outage, catchUpHours));
  return baseEmbed(colors.system).setTitle(t('Bot updated')).setDescription(lines.join('\n'));
}

// the bot starting again after being off long enough that people noticed, with no new version to explain it
export function backOnline(outage, catchUpHours = 3) {
  return baseEmbed(colors.system).setTitle(t('Back online')).setDescription(outageLines(outage, catchUpHours).join('\n'));
}

// a /matchmaking search ping. a mention in a card never pings, so this one is just a name to click
export function matchmaking({ label, color, discordId, avatar, message }) {
  const lines = [t`<@${discordId}> is looking for ${label} games.`];
  if (message) lines.push(`> ${message}`);
  lines.push(t`-# \`/matchmaking role game:${label}\` gets you these pings, or stops them`);
  return baseEmbed(color).setTitle(t`${label} matchmaking`).setThumbnail(avatar).setDescription(lines.join('\n'));
}

export function fun(name, title, { text, screenshot, image }) {
  return baseEmbed(colors[name], `${FOOTER} · ${screenshot.name}`)
    .setTitle(title)
    .setURL(screenshot.page)
    .setDescription(text.slice(0, 4096))
    .setImage(`attachment://${image.name}`);
}

export function funImage(title, image, page, name, source = 'Wikimedia Commons') {
  return baseEmbed(colors.bills, `${FOOTER} · ${name} · ${source}`)
    .setTitle(title)
    .setURL(page)
    .setImage(image);
}

// /samai: the question quoted on top and sam.ai's answer under it, with sam.ai's own picture.
// a picture the question came with goes on the first card as the big image
export function samAi(prompt, answer, imageUrl = null) {
  const card = baseEmbed(colors.samai, `${FOOTER} · sam.ai`).setTitle('sam.ai').setURL(SAM_AI).setThumbnail(`${SAM_AI}/pfp.jpg`);
  const cards = withLines(card, [...(prompt ? [`> ${prompt}`, ''] : []), ...answer.split('\n')]);
  if (imageUrl) cards[0].setImage(imageUrl);
  return cards;
}

// a line about one kind of post, or about several, shown while any of them is on
const showPost = (types, line) => ([types].flat().some((type) => postsOn(type)) ? [line] : []);
const showGroup = (group, ...lines) => commandsOn(group) ? lines : [];
// the short card's run-on lines, with only the commands that are on
const joined = (...pieces) => (pieces.flat().length ? [pieces.flat().join(' · ')] : []);

// the short card /help sends by default. one card, since it fits, with verbose:True for the full list
function shortHelp() {
  const lines = [
    t('**Start here**'),
    t('`/link` tie your Discord to your start.gg profile, nothing gets posted. Leaving `player` out looks you up'),
    // opt-out off: t('`/player-track add` post your placements here · `/player-track posts` your set results and stream alerts too'),
    t('`/player-track add` with your start.gg profile link posts your placements, sets and streams here · `/player-track remove` stop'),
    t('`/get-roles` pings for match calls, next opponents, streams, reg reminders and 1-hour DMs'),
    t('`/help verbose:True` the full list with the details'),
    ...showGroup('stats',
      '',
      t('**Look up stats**'),
      t('`/stats` record and placements · `/recent` latest sets · `/run` current run and next opponent'),
      t('`/h2h opponent:` record and one-line odds · `/predict opponent:` odds and why'),
      t('`/scout opponent:` form and habits · `/progress` last 30 days vs the 30 before'),
      t('`/characters` reported characters · `/doubles` 2v2 record'),
    ),
    ...showGroup('tournaments',
      '',
      t('**Tournaments**'),
      t('`/upcoming` tournaments the crew is in · `/bracket` bracket links · `/stream_link` stream links'),
      t("`/who-registered tournament:` who's here · `/registration-warn tournament: user:` nudge the unregistered"),
    ),
    '',
    t('**TOs**'),
    t('`/t-o auto-posts channel:#channel` pick where bot replies and automatic posts go'),
    // opt-out off: t('`/t-o tournament add tournament:` post every set, stream, call and top 8 from it · `/t-o tournament posts` change what one posts'),
    t('`/t-o tournament add tournament:` post every set, stream, call and top 8 from it · `/t-o auto-posts auto_track:` track them on their own'),
    t('`/t-o role add user:` hand out the TO role · `/t-o role set role:` use an existing role'),
    t('`/t-o feature-select` turn groups of commands on or off, like the fun commands or stat lookups'),
    t('`/t-o saved-list add player:` the saved list · `/t-o saved-list settings` narrow posts to the people on it'),
    t('-# TOs can use `/t-o auto-posts`, track, untrack, change posts and set pings for anyone. Until the server has a TO role, Manage Server counts as one'),
    '',
    t('**More**'),
    ...joined(
      showGroup('slippi', t('`/slippi leaderboard` netplay ranks')),
      showGroup('matchmaking', t('`/matchmaking role game:` get game pings'), t('`/matchmaking search game:` find games')),
      showGroup('ask', t('`/ask-me` the Smash helper: Buffalo stats, matchups, or how to use the bot')),
    ),
    ...joined(showGroup('ask', t('Ping me with a question and I answer the same way, as plain text'))),
    ...joined(showGroup('data', t('`/data` the MNSB and UB Smash data pages')), t('`/t-o auto-posts` what posts here'), t('`/sama-status` uptime and last checks')),
    ...joined(
      showGroup('socials', t('`/socials` saved links')),
      showGroup('stats', t('`/profile` start.gg profiles')),
      showGroup('fun', t('`/view_pfp` my picture')),
      showGroup('samai', t('`/samai` ask sam.ai')),
      showGroup('fun', t('`/64` `/melee` `/brawl` `/sm4sh` `/ult` `/pplus`')),
      showGroup('bills', t('`/go-bills` for fun')),
    ).map((line) => `-# ${line}`),
  ];
  return [baseEmbed(colors.brand).setTitle(t('Sama-tracker')).setDescription(lines.join('\n'))];
}

// two of these, top and bottom: '-# Page 99/99\n' is 15, so a card packed to this still fits both
const PAGE_RESERVED = 32;

export function help(verbose = false) {
  if (!verbose) return shortHelp();
  const sections = [
    [
      t('**General**'),
      t('`/help` this list'),
      t('`/sama-status` uptime, when the latest version was deployed, the last start.gg and Slippi checks, and whether start.gg is down'),
      ...showGroup('stats', t('`/profile` someone\'s start.gg profile. They need `/player-track add` or `/link` with their profile link first. `user:` picks a server member, `player:` a tracked or linked player')),
      ...showGroup('data', t('`/data` links to the MNSB and UB Smash data pages: every tournament\'s attendance, winners, who came to the most nights and characters')),
      ...showGroup('socials', t('`/socials` saved streams and social links')),
      t('`/t-o socials` add or remove those links. TOs only'),
    ],
    [
      t('**TO settings**'),
      t('`/t-o auto-posts` automatic posts for every tournament, auto-track, threads, set result colors, Discord event length, language and the one bot channel. Turning off two or more posts at once asks first'),
      t('`/t-o schedule` day, time and timezone for the weekly recap and Upcoming this week'),
      t('`/t-o channels` route the tournament feed, bot updates, other automatic posts or stat lookups to separate channels, or put them back in one with `same:`'),
      t('`channel:` picks the main channel for bot replies and automatic posts, with its threads. Settings work privately anywhere; matchmaking can use another channel'),
      t('`/t-o feature-select` which groups of commands are on here and whether stat answers are public, `private:True` or always private (`stat_replies:`). Anyone can look, TOs change them'),
      t('-# Leave every option blank to see the current settings. Only TOs can change them'),
    ],
    [
      t('**Tracking players**'),
      t('`/player-track add` track yourself with your start.gg profile link, found by the Discord on your start.gg like `/link`. TOs can add anyone by picking them with `user:` or by start.gg link or ID. Their placements, set results and stream alerts post here, at any tournament'),
      t('`/player-track remove` stop tracking yourself, or anyone if you\'re a TO. Asks first, then Undo puts them back with their settings for a minute'),
      t('`/player-track list` everyone tracked, and the tracked tournaments'),
      // opt-out off: t('`/player-track posts` your set results and stream alerts on or off. TOs can change anyone\'s, or everyone\'s with `player:all`, which asks first. Anyone can look'),
      t('`/t-o cleanup` untrack everyone whose start.gg Discord isn\'t in this server. Asks first. TOs only'),
      t('`/t-o saved-list` the saved list, tracked players a TO picks for a big server. `/t-o saved-list settings` narrows stream alerts, set results, placements, the weekly recap or set result colors to just them. Anyone can look, TOs change it'),
      ...showGroup('tournaments', t('`/upcoming` tracked tournaments, and any other with 3 or more of the crew. `player:` checks one person, live from start.gg when linked but not tracked, and `user:` a server member')),
      ...showGroup('stats', t('`/recent` latest sets')),
      ...showGroup('stats', t('`/run` your run and next opponent in each bracket, soonest first, with the station and scheduled time when the TO sets them. Only you see it, and its head-to-head buttons too')),
      // opt-out off: t('-# New players start with set results and stream alerts off. `player:all` works with posts, upcoming and recent. Leaving `player` out means you'),
      ...showGroup('stats', ...showGroup('tournaments', t('-# `player:all` works with upcoming and recent. Leaving `player` out means you'))),
      t('-# Players with no reported sets in 6 months come off the track list on their own'),
    ],
    [
      t('**TOs**'),
      t('`/t-o role add` give someone the TO role. TOs only'),
      t('`/t-o role set` use an existing server role for TO privileges. Needs Manage Server'),
      t('`/t-o role set-matchmaking game: role:` use an existing role, like a wifi role, for Ultimate or Melee matchmaking pings. Needs Manage Server'),
      t('`/t-o role set-reminders role:` use an existing role for reg reminder pings. Needs Manage Server'),
      t('`/t-o role remove` take the TO role off someone. Refuses to remove the last known TO. TOs only'),
      t('`/t-o role list` who the TOs are'),
      t('-# TOs can control automatic messages, track, untrack, change posts and set pings for anyone, take anyone off the Slippi watchlist, and use `/t-o tournament` and `/t-o cleanup`. Everyone else only changes their own. Until the server has a TO role, Manage Server counts as one'),
    ],
    [
      t('**Your pings**'),
      t('`/get-roles` your pings, or anyone\'s for a TO with `user:` or `player:`. `calls` covers match calls, `next` covers next opponents, `streams` covers stream sets, `registration` covers reg reminders, and `dm_registration` and `dm_start` cover 1-hour DMs. `all` changes all six. `player:all` changes everyone tracked and asks first. Leave them out to see yours'),
      t('-# Only TOs can see or change someone else\'s with `user:` or `player:`, and only `user:` or `player:`, not both. `calls`, `next` and `streams` need whoever it\'s for linked, or tracked with Discord on start.gg, and only ping where that post is on for the tournament. `registration` pings whoever\'s role a TO picked with `/t-o role set-reminders`, or the Reg Reminders role. Registration DMs skip registered players when start.gg has their Discord. DMs only go to current server members, checked right before each goes out'),
    ],
    showGroup('matchmaking',
      t('**Matchmaking**'),
      t('`/matchmaking role` get the Ultimate or Melee Matchmaking role with `game:`, or take it off if you have it. `duration:` keeps it for that many hours, like 2 or 0.5 for 30 minutes, then it comes off on its own'),
      t('`/matchmaking search` ping that role to find games. `message:` says what you want, like your connect code. `thread:True` starts a thread to arrange them, named like `Melee:Sam (10/21)`. Only people with the role can, once every 10 minutes per game'),
      t('`/matchmaking channel` where a game\'s searches post with `game:` and `channel:`, or every game\'s with `game:All games`. TOs only to change it, anyone can look. Left out means wherever the command runs. `clear:True` goes back to that'),
      t('`/t-o role set-matchmaking game: role:` point Ultimate or Melee pings at a role that already exists, like a wifi role. Needs Manage Server'),
      t('-# Anyone can @ the roles without the commands too. The bot makes each matchmaking role the first time someone asks for it, unless a TO already pointed it at an existing role'),
    ),
    [
      t('**Linking yourself**'),
      t('`/link` tie your Discord to your start.gg profile link. Leave out the link and it finds yours by the Discord connected on start.gg'),
      t('`/unlink` undo that, with an Undo button for a minute'),
      t('-# Tracking needs your start.gg profile: `/player-track add` with its link, or `/link` so commands know who you are. Tracking posts someone\'s results here. Linking posts nothing, it just tells commands who you are: a blank player means you, and others can pick you. Tracked players with Discord on start.gg don\'t need it'),
    ],
    showGroup('ask',
      t('**Smash helper**'),
      t('`/ask-me` ask about Buffalo stats, matchups, or how to use the bot. Plain text answer, like "how often did Tea attend" or "how do I beat Snake"'),
      t('-# Mention me for the same helper. Three questions run at once. The bot owner can see the last 50 questions and replies for this server. `/t-o feature-select group:ask` controls both'),
    ),
    showGroup('stats',
      t('**Player stats**'),
      t('`/stats` set record, placements and best upset'),
      t('`/doubles` one player\'s 2v2 record, partners and placements'),
      t('`/h2h` record against someone, with one-line odds'),
      t('`/predict` odds of beating someone in Ultimate, or Melee with `melee:True`, and why. `verbose:True` is the full breakdown, with how much each part counts and bars'),
      t('`/scout` an opponent\'s form, how often they win game 3 and game 5 in Ultimate, toughest opponents and worst matchups. Needs you tracked or linked, with Discord connected on start.gg'),
      t('`/progress` last 30 days vs the 30 before, by game'),
      t('`/characters` reported characters. `game:` Ultimate or Melee, left out it\'s whichever has more'),
      t('-# `verbose:True` shows more, same as the Full report button on short reports other than `/progress` and `/predict`. `melee:True` sticks to Melee and adds Slippi ranks for players on the watchlist, which all-Melee reports show anyway. Melee cards say Melee at the top, other games show nothing there since Ultimate is the default. Melee `/predict`, `/h2h` and `/scout` odds count them when both players are ranked, even with no Melee sets to go on. `/characters game:Melee` adds Slippi ranked picks. Slippi ranked is singles, so `/doubles` leaves it out'),
      t('-# `since:2026-01-01` counts only sets since that date, and `venue:` only offline or online tournaments, on `/stats`, `/h2h`, `/scout` and `/predict`. Full report buttons keep them'),
      t('-# `private:True` on `/stats`, `/h2h`, `/predict`, `/progress`, `/doubles`, `/characters`, `/recent` and `/profile` answers only to you unless a TO set `stat_replies` to public. `/scout` and `/run` always answer privately'),
      t('-# Any player or opponent box also takes a start.gg profile link or ID, for someone nobody tracked or linked. It looks them up without tracking them'),
      t('-# `user:` picks a Discord member for `/stats`, `/progress`, `/characters`, `/doubles`, `/recent` and `/run` instead of `player:`, and for `/h2h`, `/predict` and `/scout` instead of `opponent:`. Use `/player-track add` or `/link` first'),
      t('-# Your commands take start.gg turns one at a time. One sent while another loads says Queued and starts after it, up to 3 waiting. When start.gg is backed up for everyone, new commands ask you to try again in a minute. A public report done over a minute after you asked comes in a new message that pings you'),
      t('-# No typing: long-press someone, then Apps, then **H2H with me** or **Scout them**. `/run`, match calls, next opponents and stream alerts have head-to-head buttons for the set coming up, which run the short report and come off when it ends'),
      t('-# Player lists start with whoever you picked last, and a name matches with any spacing, case or punctuation. A name that matches nobody gets the closest one suggested'),
      t('-# An event named for Melee but tagged on start.gg as Ultimate counts as Melee, and the other way around'),
    ),
    showGroup('slippi',
      t('**Slippi ranked**'),
      t('`/slippi add` add your connect code to the watchlist, or leave it out to find yours on your start.gg. TOs can add anyone\'s, and `user:` says whose it is'),
      t('`/slippi remove` take yourself off the watchlist, or anyone if you\'re a TO, with an Undo button for a minute'),
      t('`/slippi rank` rank, rating, record, characters and past seasons. Takes any connect code, and left out finds the code you added in any server'),
      t('`/slippi leaderboard` everyone on the watchlist, best rank first'),
      t('-# Cards show the rank badge and their most played character. Tracked players get added on their own once their code turns up in a start.gg netplay registration. Ranks come from slippi.gg, which has no public API, so this can break if Slippi changes it'),
    ),
    [
      t('**Tournaments**'),
      // opt-out off: t('`/t-o tournament add` track a tournament. What it posts follows `/t-o auto-posts`, and `registration:` sets reg reminders and 1-hour DMs for it alone. `schedule:` sets custom reminder times, `add_event:on` also makes a Discord event'),
      t('`/t-o tournament add` track a tournament, so every set in it posts, whoever plays. What else it posts follows `/t-o auto-posts`. `add_event:on` also makes a Discord event'),
      t('`/t-o auto-posts auto_track:` tracks tournaments on their own whose name has a word you list, like `MNSB`, and `auto_track_players:` once that many tracked players register, any number up to 20. Never ones with 128+ entrants'),
      t('`/t-o tournament remove` stop tracking one. Asks first, then Undo puts it back for a minute'),
      // opt-out off: t('`/t-o tournament posts` one tracked tournament\'s sets, streams, calls, next opponents, top 8s and registration on or off. `default` follows `/t-o auto-posts` again. `schedule:` changes the reminder times, `schedule:default` goes back to the usual four'),
      ...showGroup('tournaments', t('`/who-registered` who here is registered, by name so nobody gets pinged. `by_event:True` groups it by event')),
      ...showGroup('tournaments', t('`/registration-warn` warn someone who isn\'t registered yet. If they are, it just says so. Once per person per tournament in 12 hours, and 10 a day from anyone but a TO')),
      ...showGroup('tournaments', t('`/bracket` bracket links for tracked tournaments, 30 min before the start to 6 hours after the end')),
      ...showGroup('tournaments', t('`/stream_link` stream links for tournaments that are tracked or have tracked players, live or starting within 30 min')),
      t('`/t-o tournament event` make a Discord event from a start.gg link, without tracking it. Its streams go in the description'),
      t('`/t-o tournament list` every tracked tournament, when and where, its next reminder, and its Discord event and threads, then the ones tracked players entered that aren\'t tracked. Anyone can look'),
      t('-# `/t-o tournament` is TOs only, other than `list`. `tournament:` takes a link or one the bot knows. Discord events follow start.gg\'s time, end time, cover photo, place and streams, checked every 15 minutes, and get cancelled if the tournament is deleted there. Cards and DMs show the venue\'s address when the TO put it on start.gg, linked to a map'),
    ],
    [
      t('**Fun**'),
      ...showGroup('fun', t('`/64` a 64 old head who says 64 did it first')),
      ...showGroup('fun', t('`/melee` a Melee purist with a take')),
      ...showGroup('fun', t('`/brawl` the last person still defending Brawl')),
      ...showGroup('fun', t('`/sm4sh` a love letter to Smash 4')),
      ...showGroup('fun', t('`/ult` an Ultimate player who hates Ultimate')),
      ...showGroup('fun', t('`/pplus` a Project+ player who wants you on netplay')),
      ...showGroup('bills', t('`/go-bills` Live pro-Bills photos and official Bills GIFs. Never sends the same image twice in a row')),
      ...showGroup('samai', t('`/samai` ask sam.ai, Samatron\'s AI, one question, with an optional picture. It doesn\'t remember past ones, so each starts fresh. Answers in Spanish on a Spanish server. `link:True` just gives the site link and ignores any prompt or image')),
      ...showGroup('fun', t('`/view_pfp` my profile picture, full size')),
      ...showPost('bills', t('-# `/t-o auto-posts bills:True` posts Bills final scores here after each game, green for a win and red for a loss')),
    ],
    // two sections, since together they run past one card and a card only starts at a section
    [
      t('**Posted here for tournaments**'),
      ...showPost('sets', t('**Set results.** Every finished set at a tracked tournament, and anywhere else the sets of tracked players, plus a tracked player\'s first DQ in an event. For an hour after, a winner or score the TO fixes gets edited in, and a reset set gets marked. `/t-o auto-posts set_colors` colors them green for a win, red for a loss, gold for crew vs crew and blue when nobody tracked played')),
      ...showPost('streams', t('**Stream alerts.** Sets on stream or up next in the stream queue for 30 seconds, at tracked tournaments and for tracked players anywhere, pinging whoever is playing with `/get-roles streams` on')),
      ...showPost('calls', t('**Match calls.** Called sets with someone who has `/get-roles calls` on, pinging them with You\'re up and the station when start.gg has one, all four in one message for doubles. At a tracked tournament every called set posts, pinged or not. A call the TO takes back gets crossed out, and calling it again pings again. At a netplay event it shows each side\'s Slippi connect code from their registration')),
      ...showPost('next', t('**Next opponents.** A set that hasn\'t started with both players known, once it\'s the soonest either of them has left in the event: called, queued, ready, then waiting, then by round. Every one at a tracked tournament except round 1, and anywhere else the ones with someone who has `/get-roles next` on, pinging them, round 1 included. Shows the station and scheduled time when the TO sets them. If the TO puts someone else in the set within the hour, the card gets crossed out')),
      ...showPost('starting', t('**Tournament starting.** An hour before a tournament with 3+ people to list, with the streams from its start.gg page. At a tracked tournament, `/t-o auto-posts starting_list` picks everyone entered, server members who entered or tracked players only. Past `starting_max` people, 32 by default, it\'s skipped')),
      ...showPost('placements', t('**Crew placements.** Where the crew placed, with the top 8 when every event finishes at a tracked tournament, even if top 8 posts are off. Otherwise 12 hours after it ends. Projected placements get edited once start.gg has them final')),
      ...showPost('top8', t('**Top 8s.** The full top 8 of each event at a tracked tournament, as soon as the bracket is finished')),
      ...showPost('registration', t('**Registration reminders.** Tracked tournaments 7 days, 3 days and a day out, then a last call 6 hours before, pinging the Reg Reminders role. `dm_registration` DMs you 1 hour before registration closes, skipped once you\'re registered, and `dm_start` DMs you 1 hour before the start, both only while you\'re in this server. When registration closes within an hour of the start there\'s one DM, the start one')),
      ...showPost('events', t('**Discord events.** Each upcoming tracked tournament gets a Discord event with start.gg\'s cover photo and streams in the description, once. Off unless `/t-o auto-posts events` turns it on')),
      // opt-out off: t('-# Set results, stream alerts, match calls, next opponents, top 8s and registration reminders follow `/t-o auto-posts` at every tournament, and `/t-o tournament posts` turns them on or off for one. Off means none of those cards from it and no pings. Live ones still going on post when turned back on'),
      ...showPost(['sets', 'streams', 'calls', 'next', 'top8', 'registration'], t('-# Set results, stream alerts, match calls, next opponents, top 8s and registration reminders follow `/t-o auto-posts` at every tournament. Off means none of those cards and no pings. Live ones still going on post when turned back on')),
      ...showPost(['sets', 'streams', 'calls', 'next'], t('-# Tracked tournaments post their set results, stream alerts, match calls and next opponents in a thread. `/t-o auto-posts threads` picks off, one thread per tournament or one per event for everything, and one per event applies to tracked tournaments too. Each thread pins its channel card until the tournament ends. If a thread can\'t be used, they post here')),
    ],
    [
      t('**Posted here automatically**'),
      ...showPost('slippi', t('**Slippi ranks.** Watchlist changes, checked every 10 minutes. Tracked players can be discovered from connect codes entered on start.gg. When a season ends, a wrap-up with the final ranks, biggest climbers and most played characters')),
      ...showPost('bills', t('**Bills finals.** The final score with the other team\'s logo, green for a win and red for a loss, checked daily and every 5 minutes on game day. Off unless `/t-o auto-posts bills` turns it on')),
      ...showPost('recap', t('**Weekly recap.** Tracked players with a non-DQ singles set that week. Sunday 9 pm ET unless `/t-o schedule` changes it')),
      ...showPost('upcoming', t('**Upcoming this week.** The tournaments tracked players registered for, until the next one. Turned on with `upcoming` in `/t-o auto-posts`, scheduled with `/t-o schedule`, Sunday 9 pm ET by default')),
      ...showPost('updates', t('**Bot updates.** Once per new version in every server\'s bot channel, with when it deployed and the commit message. A missed one retries every minute, including after channel setup or a restart. `/t-o auto-posts updates:False` turns them off')),
      t('**Back online.** After the bot was off 10 minutes or more, for how long and that commands sent then need sending again. While start.gg is down, commands say so right away and the bot\'s status shows it'),
    ],
  ];
  // the same page number goes on top and bottom of every card, with room left so none passes 4096
  const cards = withSections(baseEmbed(colors.brand).setTitle(t('Sama-tracker')), sections.filter((section) => section.length > 1), 4096 - PAGE_RESERVED);
  return cards.map((card, i) => {
    const page = t`-# Page ${i + 1}/${cards.length}`;
    return card.setDescription(`${page}\n${card.data.description}\n${page}`);
  });
}
