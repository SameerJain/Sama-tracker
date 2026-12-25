import { escapeMarkdown } from 'discord.js';
import { baseEmbed, colors, count, linkTo, playerLink, t, thumbnail, withLines } from './shared.js';
import { locationText } from './tournaments.js';
import { messageSettings } from '../message-settings.js';

// who and what the bot follows, for /player-track list, /t-o tournament list and /t-o role list

const byStart = (a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity);
const noneTracked = () => (messageSettings().webOnly
  ? t('None yet. A TO can track one on the bot\'s website.')
  : t('None yet. A TO can track one with `/t-o tournament add`.'));
const startDate = ({ startAt }) => (startAt ? ` · <t:${startAt}:d>` : '');

// tracked tournaments that aren't over, soonest first
const stillTracked = (tournaments) => Object.values(tournaments)
  .filter((tournament) => tournament.tracked && !tournament.resultsPosted).sort(byStart);

// tournaments tracked players entered that nobody tracks and that aren't over, soonest first. only those
// players' sets and streams post from them, which is what people don't expect
const untracked = (tournaments, now) => Object.values(tournaments)
  .filter(({ tracked, archivedAt, resultsPosted, userIds }) => !tracked && !archivedAt && !resultsPosted && userIds?.length)
  .filter(({ startAt, endAt }) => now <= (endAt ?? startAt ?? 0))
  .sort(byStart);

// how a tracked tournament got tracked, when auto-track did it, so a TO can tell why one they never added posts
function trackedNotes({ tracked: { by, because } }) {
  if (by !== 'auto') return [];
  if (because?.name) return [t`tracked on its own, its name has ${escapeMarkdown(because.name)}`];
  return [t`tracked on its own, ${count(because?.players ?? 0, 'tracked player')} registered`];
}

function whenText({ startAt, endAt }, now) {
  if (!startAt) return t('No start time yet');
  if (startAt <= now && now < (endAt ?? Infinity)) return t`Going on now, started <t:${startAt}:R>`;
  return `<t:${startAt}:f> · <t:${startAt}:R>`;
}

// /t-o tournament list: each tracked tournament with when and where, how it got tracked, its next reg reminder, and
// its Discord event and threads once it has them. /player-track list has the one-line version under the players.
// reminders are next reminder times by tournament id, events are state.discordEvents and threads state.threads
export function tournamentList(tournaments, { now, reminders = {}, events = {}, threads = {}, guildId = null, players = {} } = {}) {
  const tracked = stillTracked(tournaments);
  const lines = tracked.flatMap((tournament) => {
    const { id, slug } = tournament;
    const notes = [whenText(tournament, now), locationText(tournament), ...trackedNotes(tournament)];
    if (reminders[id]) notes.push(t`next reminder <t:${reminders[id]}:R>`);
    const event = events[id];
    if (guildId && event?.eventId && !event.gone) notes.push(`[${t('Discord event')}](https://discord.com/events/${guildId}/${event.eventId})`);
    // its own thread, or one per event, whose slugs start with the tournament's
    const own = Object.entries(threads).filter(([key, thread]) => thread?.id && (key === slug || key.startsWith(`${slug}/`)));
    notes.push(...own.map(([, thread]) => `<#${thread.id}>`));
    return [`**${linkTo(tournament)}**`, notes.join(' · '), ''];
  });
  if (!tracked.length) lines.push(noneTracked(), '');
  lines.push(t('-# Every set from these posts, whoever plays, along with whatever other posts are on'));

  const others = untracked(tournaments, now).map((tournament) => {
    const who = tournament.userIds.map((id) => players[id]?.tag).filter(Boolean).map(escapeMarkdown);
    return `${linkTo(tournament)}${startDate(tournament)}${who.length ? ` · ${who.join(', ')}` : ''}`;
  });
  if (others.length) {
    const how = messageSettings().webOnly
      ? t('-# Only tracked players\' sets post from these. A TO can track one on the bot\'s website to post every set')
      : t('-# Only tracked players\' sets post from these. `/t-o tournament add` one to post every set');
    lines.push('', t('**Not tracked**'), how, ...others);
  }
  const image = tracked.find((tournament) => tournament.images?.[0]?.url)?.images[0].url;
  return withLines(thumbnail(baseEmbed(colors.brand).setTitle(t`Tracked tournaments · ${tracked.length}`), image), lines);
}

// tracked players, then tracked tournaments that aren't over. linked is how many people linked their own start.gg without being tracked
export function trackedList(players, linked = 0, tournaments = {}) {
  const all = Object.values(players).sort((a, b) => a.tag.localeCompare(b.tag));
  const lines = all.map((player) => playerLink(player));
  if (!all.length) lines.push(t('Nobody yet. `/player-track add` with your start.gg profile link tracks you.'));
  lines.push('', t('-# Their placements, sets and streams get posted here, at any tournament. Anyone can track or untrack themselves, and TOs can do it for anyone. Players with no reported sets in 6 months come off the list on their own, and TOs can untrack anyone whose start.gg Discord isn\'t in this server. Connect Discord on start.gg for personal lookups without tracking'));
  if (linked) lines.push(t`-# ${count(linked, 'more person', 'more people')} linked, for lookups only`);

  const tracked = stillTracked(tournaments);
  const tournamentLines = tracked.map((tournament) => {
    const notes = trackedNotes(tournament).map((note) => ` · ${note}`).join('');
    return `${linkTo(tournament)}${startDate(tournament)}${notes}`;
  });
  if (!tracked.length) tournamentLines.push(noneTracked());
  tournamentLines.push('', t('-# Every set from these posts, whoever plays. Anywhere else only tracked players\' sets do. `/t-o tournament list` has more on each'));
  return [
    ...withLines(baseEmbed(colors.brand).setTitle(t`Tracking ${all.length}`), lines),
    ...withLines(baseEmbed(colors.brand).setTitle(t`Tracked tournaments · ${tracked.length}`), tournamentLines),
  ];
}

// /t-o role list. tos are discord ids, shown as mentions, which never ping from a card. role is the role's name in
// the server, null when it hasn't been made yet
export function toList(tos, role, managed = !role) {
  let lines = tos.map((id) => `<@${id}>`);
  if (!role) lines = [t('There\'s no TO role yet, so anyone with Manage Server counts as a TO. `/t-o role add` makes the role, or `/t-o role set` uses one already in the server.')];
  else if (!tos.length) lines = [t('Nobody the bot has seen yet.')];
  lines.push('', t('-# TOs can control automatic messages, track, untrack, change posts and set pings for anyone, take anyone off the Slippi watchlist, and use `/t-o tournament` and `/t-o cleanup`.'));
  lines.push(managed
    ? t('-# TOs add and remove each other with `/t-o role add` and `/t-o role remove`')
    : t('-# This is the server\'s own role, so add and remove people in Discord server settings'));
  if (role) lines.push(t`-# Someone handed the ${escapeMarkdown(role)} role in server settings shows up here once they use a command`);
  return baseEmbed(colors.brand).setTitle(t`TOs · ${tos.length}`).setDescription(lines.join('\n'));
}
