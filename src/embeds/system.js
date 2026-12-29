import { SAM_AI } from '../ai/samai.js';
import { DAY, HOUR } from '../time.js';
import { FOOTER, baseEmbed, colors, count, t, withImage, withLines } from './shared.js';
import { messageSettings, withSetup } from '../message-settings.js';
import { escapeMarkdown } from '../format.js';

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

// /buffalo-data: the data pages on Vercel, which are built in a repo of their own
export function dataPages() {
  const lines = [
    t('**Monday Night SmashBall** · [Data analysis](https://monday-night-smashball.vercel.app)'),
    t('**University at Buffalo Smash** · [History and data analysis](https://ub-smash.vercel.app)'),
    '',
    t('-# Every tournament in each series: attendance over time, biggest crowds, winners, who came to the most events, Ultimate or Melee, and characters reported on start.gg'),
  ];
  return [baseEmbed(colors.brand, FOOTER).setTitle(t('Buffalo data')).setDescription(lines.join('\n'))];
}

// what a server gets once, when it adds the bot. setupPage is its page on the website, or null without one to open
export function welcome(setupPage) {
  const start = setupPage
    ? t`Everything is off to start with. Someone with Manage Server can pick a channel and what posts there: ${setupPage}`
    : t('Everything is off to start with. Someone with Manage Server can pick a channel with `/t-o auto-posts channel:`, then what posts there.');
  return withImage([baseEmbed(colors.brand, FOOTER).setTitle(t('Sama-tracker')).setDescription([
    t('Thanks for adding me. I follow Smash players and tournaments on start.gg, post how they do and answer commands with stats.'),
    start,
    t('-# `/help` lists the commands'),
  ].join('\n\n'))]);
}

export function socials(links) {
  const embed = baseEmbed(colors.brand, FOOTER).setTitle(t('Socials'));
  if (!links.length) {
    return [embed.setDescription(messageSettings().webOnly
      ? t('Nothing yet. A TO can add a link on the bot\'s website.')
      : t('Nothing yet. Add a link with `/t-o socials add`.'))];
  }
  // a line per name, in the order they were added
  const lines = [...Map.groupBy(links, (link) => link.name)]
    .map(([name, group]) => `**${escapeMarkdown(name)}** · ${group.map((link) => socialLink(link.url)).join(' · ')}`);
  return withLines(embed, lines);
}

const ago = (seconds) => (seconds ? `<t:${seconds}:R>` : t('not yet'));

// when a check last worked, and why the last try didn't
const checked = (at, error) => (error ? `${ago(at)}${t`, last try failed (${escapeMarkdown(error)})`}` : ago(at));

function finalsLine(team, name, info) {
  if (info[`${team}On`]) return t`**${name} finals checked:** ${checked(info[`${team}Check`], info[`${team}Error`])}`;
  return withSetup(t`**${name} finals:** off.`, t`\`/t-o auto-posts ${team}:True\` turns them on`);
}

function statusTitle(info) {
  if (info.killed) return t('Status: Stopped');
  return info.startggDownSince ? t('Status: Down') : t('Status: Active');
}

export function status(info) {
  const lines = [info.host ? t`**Started:** ${ago(info.startedAt)} on ${escapeMarkdown(info.host)}` : t`**Started:** ${ago(info.startedAt)}`];
  // only reachable from the website while killed, since handleCommand refuses sama-status otherwise
  if (info.killed) lines.push(t('**Stopped:** the owner killed the bot from the emergency section of the bot\'s website. Nothing runs until it is restarted from there'));
  if (info.deployedAt) lines.push(t`**Latest version deployed:** <t:${info.deployedAt}:R>`);
  if (info.deployMessage) lines.push(t`**Last commit:** ${escapeMarkdown(info.deployMessage)}`);
  lines.push(
    t`**Last set check:** ${checked(info.setCheck, info.setError)}`,
    t`**Signups and placements updated:** ${ago(info.tournamentCheck)}`,
    t`**Tracking:** ${count(info.players, 'player')} · ${count(info.tournaments, 'tournament')}`,
  );
  if (info.slippi) {
    lines.push(t`**Slippi ranks checked:** ${checked(info.slippiCheck, info.slippiError)} · ${count(info.slippi, 'player')} on the watchlist`);
  }
  lines.push(finalsLine('bills', 'Bills', info), finalsLine('sabres', 'Sabres', info));
  if (info.threadError) lines.push(t`**Threads:** last post went in the channel (${escapeMarkdown(info.threadError)})`);
  if (info.queued) lines.push(t`**Waiting on start.gg:** ${count(info.queued, 'request')}`);
  if (info.startggDownSince) lines.push(t`**start.gg:** not answering since <t:${info.startggDownSince}:R>. Commands that need it say so right away until it's back`);
  return baseEmbed(colors.system, FOOTER).setTitle(statusTitle(info)).setThumbnail(info.avatar).setDescription(lines.join('\n'));
}

// how long the bot was off, in words
function downFor(seconds) {
  if (seconds < 90 * 60) return t`about ${count(Math.max(1, Math.round(seconds / 60)), 'minute')}`;
  if (seconds < 48 * HOUR) return t`about ${count(Math.round(seconds / HOUR), 'hour')}`;
  return t`about ${count(Math.round(seconds / DAY), 'day')}`;
}

// what people need to know after an outage: when, that their commands never got through, and what catches up.
// outage is { from, to } in unix seconds, catchUpHours how far back missed set results still post
function outageLines({ from, to }, catchUpHours) {
  return [
    t`**Down:** <t:${from}:f> to <t:${to}:f>, ${downFor(to - from)}`,
    t('Commands sent then got Discord\'s "The application did not respond" and never reached the bot, so send them again.'),
    to - from <= catchUpHours * HOUR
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
  return baseEmbed(colors.system, FOOTER).setTitle(t('Bot updated')).setDescription(lines.join('\n'));
}

// what the bot's owner wrote for every server, in their own words
export const announcement = (text) => baseEmbed(colors.system, FOOTER).setTitle(t('Message from the bot\'s owner')).setDescription(text);

// the bot starting again after being off long enough that people noticed, with no new version to explain it
export function backOnline(outage, catchUpHours = 3) {
  return baseEmbed(colors.system, FOOTER).setTitle(t('Back online')).setDescription(outageLines(outage, catchUpHours).join('\n'));
}

// a /matchmaking search ping. a mention in a card never pings, so this one is just a name to click
export function matchmaking({ label, color, discordId, avatar, message }) {
  const lines = [t`<@${discordId}> is looking for ${label} games.`];
  if (message) lines.push(`> ${message}`);
  lines.push(t`-# \`/matchmaking role game:${label}\` gets you these pings, or stops them`);
  return baseEmbed(color, FOOTER).setTitle(t`${label} matchmaking`).setThumbnail(avatar).setDescription(lines.join('\n'));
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
