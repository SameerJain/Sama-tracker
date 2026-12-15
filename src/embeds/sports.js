import { escapeMarkdown } from 'discord.js';
import { FOOTER, baseEmbed, colors, t } from './shared.js';
import { locale } from '../i18n.js';

export function gameFinal(team, game, details = null) {
  const hockey = team === 'sabres';
  const name = hockey ? 'Sabres' : 'Bills';
  const { opponent } = game;
  const color = game.won ? colors.win : colors.loss;
  const embed = baseEmbed(color, `${FOOTER} · ESPN`)
    .setTitle(t`${name} final · ${name} ${game.buffaloScore} – ${opponent.displayName} ${game.oppScore}`);
  // the other team's logo. without one the message falls back to the bot's avatar
  if (opponent.logo) embed.setThumbnail(opponent.logo);
  if (game.url) embed.setURL(game.url);
  const lines = [];
  const where = [hockey ? game.finish : game.week, game.venue].filter(Boolean).join(' · ');
  const winner = game.won ? t`${name} win` : t`${escapeMarkdown(opponent.displayName)} win`;
  lines.push(t`**${winner}**${where ? ` · ${escapeMarkdown(where)}` : ''} · <t:${game.date}:D>`);
  const withRecord = (team, record) => (record ? `${team} (${record})` : team);
  lines.push([withRecord(name, game.buffaloRecord), withRecord(opponent.displayName, opponent.record)].map(escapeMarkdown).join(' · '));
  const periods = details?.lines;
  if (periods && Object.values(periods).some((each) => each.length)) {
    const line = (abbr, scores) => scores?.length ? `${abbr} ${scores.join('-')}` : null;
    const parts = [line('BUF', periods.BUF), line(opponent.abbreviation, periods[opponent.abbreviation])].filter(Boolean);
    if (parts.length) lines.push(hockey ? t`**By period:** ${parts.join(' · ')}` : t`**By quarter:** ${parts.join(' · ')}`);
  }
  const ours = details?.stats?.BUF;
  const theirs = details?.stats?.[opponent.abbreviation];
  const stats = hockey ? [[t('Shots'), 'shots'], [t('Hits'), 'hits']] : [[t('Yards'), 'yards'], [t('Turnovers'), 'turnovers']];
  const snapshot = stats.map(([label, key]) => statLine(ours, theirs, label, key)).filter(Boolean);
  if (snapshot.length) lines.push(snapshot.join(' · '));
  if (game.attendance) lines.push(t`-# ${game.attendance.toLocaleString(locale())} at ${escapeMarkdown(game.venue ?? t('the game'))}`);
  return embed.setDescription(lines.join('\n'));
}

function statLine(buffalo, opp, label, key) {
  if (buffalo?.[key] == null && opp?.[key] == null) return null;
  return t`**${label}:** BUF ${buffalo?.[key] ?? '-'} · ${opp?.[key] ?? '-'}`;
}
