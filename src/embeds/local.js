import { baseEmbed, colors, linkTo, section, t, withLines } from './shared.js';
import { escapeMarkdown } from '../format.js';

// cards from the Buffalo brackets saved with the bot, and /today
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
