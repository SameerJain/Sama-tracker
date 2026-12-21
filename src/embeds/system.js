import { escapeMarkdown } from 'discord.js';
import { startggUrl } from '../startgg.js';
import { SAM_AI } from '../samai.js';
import { colors, FOOTER, baseEmbed, withLines, playerLink, count, t } from './shared.js';
import { locationText } from './tournaments.js';

// tracked tournaments that aren't over, soonest first
function stillTracked(tournaments) {
  return Object.values(tournaments).filter((tournament) => tournament.tracked && !tournament.resultsPosted)
    .sort((a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity));
}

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

// /t-o tournament list: each tracked tournament with when and where, how it got tracked, its next reg reminder, and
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
  const lines = all.map((player) => playerLink(player));
  if (!all.length) lines.push(t('Nobody yet. `/player-track add` with your start.gg profile link tracks you.'));
  lines.push('', t('-# Their placements, sets and streams get posted here, at any tournament. Anyone can track or untrack themselves, and TOs can do it for anyone. Players with no reported sets in 6 months come off the list on their own, and `/t-o cleanup` untracks anyone whose start.gg Discord isn\'t in this server. Connect Discord on start.gg for personal lookups without tracking'));
  if (linked) lines.push(t`-# ${count(linked, 'more person', 'more people')} linked, for lookups only`);

  const tracked = stillTracked(tournaments);
  const tournamentLines = tracked.map((tournament) => {
    const when = tournament.startAt ? ` · <t:${tournament.startAt}:d>` : '';
    return `[${escapeMarkdown(tournament.name)}](${startggUrl(tournament.slug)})${when}${trackedNotes(tournament).map((note) => ` · ${note}`).join('')}`;
  });
  if (!tracked.length) tournamentLines.push(t('None yet. A TO can track one with `/t-o tournament add`.'));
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

// /buffalo-data: the series data pages on Vercel. the addresses are written out here because the bot's
// image only has src/, so it can't read them from series/configs.mjs
export function dataPages() {
  const lines = [
    t('**Monday Night SmashBall** · [Data analysis](https://monday-night-smashball.vercel.app)'),
    t('**University at Buffalo Smash** · [History and data analysis](https://ub-smash.vercel.app)'),
    '',
    t('-# Every tournament in each series: attendance over time, biggest crowds, winners, who came to the most nights, Ultimate or Melee, and characters reported on start.gg'),
  ];
  return [baseEmbed(colors.brand).setTitle(t('Buffalo data')).setDescription(lines.join('\n'))];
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
  // only reachable from /master while killed, since handleCommand refuses sama-status otherwise
  if (info.killed) lines.push(t('**Stopped:** the owner killed the bot from the emergency section of `/master`. Nothing runs until it is restarted from there'));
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
  for (const team of ['bills', 'sabres']) {
    const name = team === 'bills' ? 'Bills' : 'Sabres';
    if (info[`${team}On`]) {
      let check = ago(info[`${team}Check`]);
      const error = info[`${team}Error`];
      if (error) check += t`, last try failed (${escapeMarkdown(error)})`;
      lines.push(t`**${name} finals checked:** ${check}`);
    } else {
      lines.push(t`**${name} finals:** off. \`/t-o auto-posts ${team}:True\` turns them on`);
    }
  }
  if (info.threadError) lines.push(t`**Threads:** last post went in the channel (${escapeMarkdown(info.threadError)})`);
  if (info.queued) lines.push(t`**Waiting on start.gg:** ${count(info.queued, 'request')}`);
  if (info.startggDownSince) lines.push(t`**start.gg:** not answering since <t:${info.startggDownSince}:R>. Commands that need it say so right away until it's back`);

  const title = info.killed ? t('Status: Stopped') : info.startggDownSince ? t('Status: Down') : t('Status: Active');
  return baseEmbed(colors.system).setTitle(title).setThumbnail(info.avatar).setDescription(lines.join('\n'));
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

export function funImage(title, image, page, name, source = 'Wikimedia Commons', team = 'bills') {
  return baseEmbed(colors[team], `${FOOTER} · ${name} · ${source}`)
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
