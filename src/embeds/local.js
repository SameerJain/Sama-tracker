import { escapeMarkdown } from 'discord.js';
import { BOARDS, RATE_SETS } from '../buffalo/boards.js';
import { startggUrl } from '../startgg/index.js';
import { baseEmbed, bold, colors, count, linkTo, medal, ordinal, percent, playerLink, section, t, winLoss, withLines } from './shared.js';

// cards from the Buffalo brackets saved with the bot, and /today
const date = (at) => `<t:${at}:d>`;

const BOARD_TEXT = {
  wins: ({ wins, losses }) => winLoss(wins, losses),
  rate: ({ wins, losses }) => `${percent(wins, wins + losses)} · ${wins}-${losses}`,
  nights: ({ nights }) => count(nights.size, 'tournament'),
  titles: ({ titles }) => count(titles, 'bracket'),
  top8s: ({ top8s }) => count(top8s, 'top 8'),
};

export function leaderboard({ top, own, brackets }, { by, game, period }) {
  const embed = baseEmbed(colors.brand).setAuthor({ name: t`Buffalo ${game} · ${period}` }).setTitle(t(BOARDS[by].label));
  if (!top.length) return [embed.setDescription(t('No saved Buffalo brackets have that yet. Try a longer period.'))];
  const line = (row) => {
    const name = row.slug ? playerLink(row) : escapeMarkdown(row.tag);
    return `${medal(row.rank)}**${ordinal(row.rank)}** · ${name} · ${BOARD_TEXT[by](row)}`;
  };
  const lines = top.map(line);
  if (own) lines.push('', t`You: ${line(own)}`);
  const [first, last] = [brackets[0], brackets.at(-1)].map(({ tournament }) => date(tournament.startAt));
  const from = t`From ${count(brackets.length, 'saved singles bracket')}, ${first} to ${last}`;
  lines.push('', `-# ${by === 'rate' ? t`${from}. Takes ${count(RATE_SETS, 'set')} to be on it` : from}`);
  return withLines(embed, lines);
}

export function upsets(list, { game, period, tournament }) {
  const embed = baseEmbed(colors.brand).setAuthor({ name: tournament ? t`Biggest ${game} upsets` : t`Biggest Buffalo ${game} upsets` })
    .setTitle(tournament ? escapeMarkdown(tournament.name) : period);
  if (tournament) embed.setURL(startggUrl(tournament.slug));
  if (!list.length) return [embed.setDescription(t('No big upsets saved there. Both players need 10 earlier sets for the bot to say who was favored.'))];
  const lines = list.map(({ set, winner, loser, chance, tournament: at }, i) => {
    const score = set.wScore === null ? '' : ` ${set.wScore}-${set.lScore}`;
    const line = `${i + 1}\\. ${t`${bold(winner.tag)} beat ${bold(loser.tag)}${score}`} · ${percent(chance, 1)}`;
    return tournament ? line : `${line} · ${linkTo(at)} · ${date(at.startAt)}`;
  });
  return withLines(embed, [...lines, '', t('-# The percentage is the winner\'s chance going in, worked out from every Buffalo set before it, not from seeds')]);
}

export const randomStat = (fact) => [baseEmbed(colors.brand).setTitle(t('Buffalo Smash history')).setDescription(fact)];

// today, closing and week are tournaments, soonest first. one shows once, under the first that fits
export function today({ today: now, closing, week }) {
  const embed = baseEmbed(colors.brand).setTitle(t('Smash around Buffalo'));
  const where = ({ isOnline, venueName, city }) => (isOnline ? t('Online') : escapeMarkdown(venueName || city || t('Location TBA')));
  const line = (tournament, when) => `${linkTo(tournament)} · ${when} · ${where(tournament)}`;
  const lines = [];
  section(lines, t('Today'), now.map((one) => line(one, `<t:${one.startAt}:t>`)));
  section(lines, t('Registration closing soon'), closing.map((one) => line(one, t`closes <t:${one.registrationClosesAt}:R>`)));
  section(lines, t('Next 7 days'), week.map((one) => line(one, `<t:${one.startAt}:F>`)));
  if (!lines.length) lines.push(t('Nothing on start.gg within 60 miles for the next 7 days.'));
  return withLines(embed, lines);
}
