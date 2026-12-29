import { FOOTER, baseEmbed, colors, t, thumbnail } from './shared.js';
import { locale } from '../i18n/index.js';
import { escapeMarkdown } from '../format.js';

export function gameFinal(team, game, details = null) {
  const hockey = team === 'sabres';
  const name = hockey ? 'Sabres' : 'Bills';
  const { opponent } = game;
  const embed = baseEmbed(game.won ? colors.win : colors.loss, `${FOOTER} · ESPN`)
    .setTitle(t`${name} final · ${name} ${game.buffaloScore} – ${opponent.displayName} ${game.oppScore}`);
  // the other team's logo. without one the message falls back to the bot's avatar
  thumbnail(embed, opponent.logo);
  if (game.url) embed.setURL(game.url);
  const lines = [];
  const where = [hockey ? game.finish : game.week, game.venue].filter(Boolean).join(' · ');
  const winner = game.won ? t`${name} win` : t`${escapeMarkdown(opponent.displayName)} win`;
  lines.push(t`**${winner}**${where ? ` · ${escapeMarkdown(where)}` : ''} · <t:${game.date}:D>`);
  const withRecord = (side, record) => (record ? `${side} (${record})` : side);
  lines.push([withRecord(name, game.buffaloRecord), withRecord(opponent.displayName, opponent.record)].map(escapeMarkdown).join(' · '));
  const periods = ['BUF', opponent.abbreviation].filter((side) => details?.lines?.[side]?.length)
    .map((side) => `${side} ${details.lines[side].join('-')}`).join(' · ');
  if (periods) lines.push(hockey ? t`**By period:** ${periods}` : t`**By quarter:** ${periods}`);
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
