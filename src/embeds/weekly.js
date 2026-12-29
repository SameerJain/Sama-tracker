import { bestFinish, byFinish, placementLine, sized, upsetLine } from './results.js';
import {
  MAJOR_UPSET, baseEmbed, colors, count, linkTo, playerLink, t, thumbnail, upsetFactor, winLoss, winsOf, withLines,
} from './shared.js';
import { escapeMarkdown } from '../format.js';

export function weeklyStandings(rows, { since, until }, name) {
  const records = rows.map(({ player, summary }) => {
    const wins = winsOf(summary.played);
    return { player, wins, losses: summary.played.length - wins, best: bestFinish(summary.finishes) };
  });
  records.sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.player.tag.localeCompare(b.player.tag));
  const lines = [t`${`<t:${since}:d>`} to ${`<t:${until}:d>`}`, ''];
  for (const { player, wins, losses, best } of records) {
    lines.push(`${playerLink(player)} · **${winLoss(wins, losses)}**${best ? ` · ${placementLine(best)}` : ''}`);
  }
  const card = baseEmbed(colors.results).setTitle(t`Weekly standings · ${escapeMarkdown(name)}`);
  return withLines(thumbnail(card, records[0].player.image), lines);
}

// only notable wins show, the same major upsets as set result cards, tracked vs tracked included
export function weeklyRecap(crew, { since, until }) {
  const lines = [t`${`<t:${since}:d>`} to ${`<t:${until}:d>`} · ${count(crew.length, 'active player')}`];
  const [upset] = crew.flatMap(({ player, summary }) => summary.played.filter(({ won }) => won).map((result) => ({ ...result, player })))
    .filter(({ me, them }) => upsetFactor(me, them) >= MAJOR_UPSET)
    .sort((a, b) => upsetFactor(b.me, b.them) - upsetFactor(a.me, a.them));
  if (upset) lines.push('', t`**Notable upset:** ${playerLink(upset.player)} ${upsetLine(upset)}`);
  const [best] = crew.flatMap(({ player, summary }) => sized(summary.finishes).map((entry) => ({ ...entry, player }))).sort(byFinish);
  if (best) lines.push(t`**Best finish:** ${playerLink(best.player)} · ${placementLine(best)}`);
  for (const { player, summary } of crew) {
    lines.push('', `**${escapeMarkdown(player.tag)}**`);
    for (const { game, wins, losses } of summary.games) lines.push(`${escapeMarkdown(game)}: ${winLoss(wins, losses)}`);
    lines.push(...summary.finishes.map(placementLine));
    if (!summary.finishes.length) lines.push(t('No final placements reported for this week\'s events yet.'));
  }
  lines.push('', t('-# Singles only, and only people who played a set that wasn\'t a DQ'));
  return withLines(baseEmbed(colors.results).setTitle(t('Weekly recap for tracked players')), lines);
}

// upcoming is [{ tournament, players }]: tournaments starting before the next one of these, soonest first,
// with the tracked players registered for each
export function weeklyUpcoming(upcoming, { next }) {
  const lines = [t`Until ${`<t:${next}:d>`} · ${count(upcoming.length, 'tournament')}`, ''];
  for (const { tournament, players } of upcoming) {
    const link = linkTo(tournament);
    lines.push(`${link} · <t:${tournament.startAt}:f> · ${players.map((player) => escapeMarkdown(player.tag)).join(', ')}`);
  }
  lines.push('', t('-# Tracked players registered on start.gg'));
  return withLines(baseEmbed(colors.brand).setTitle(t('Upcoming this week')), lines);
}
