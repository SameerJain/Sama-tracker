import { singles } from '../startgg/index.js';
import {
  addOverview, biggestUpsets, breakdown, breakdownLine, finish, opponentsOf, placementLine, recentSetsLine, recordField, resultSections, sized, upsetLine,
} from './results.js';
import { baseEmbed, colors, count, filterLine, filtersOn, listOf, playerCard, section, split, t } from './shared.js';

const RECENT_EVENTS = 4;

// nothing to show, which a filtered report says it only looked at some of
function nothingYet(melee, filters) {
  if (filtersOn(filters)) return melee ? t('No Melee sets or events on start.gg yet matching those filters.') : t('Nothing on start.gg yet matching those filters.');
  return melee ? t('No Melee sets or events on start.gg yet.') : t('Nothing on start.gg yet.');
}

export function stats(player, standings, sets, { melee = false, filters = {} } = {}) {
  const embed = playerCard(player).setAuthor({ name: melee ? t('Melee stats') : t('Stats') });
  const played = singles(sets, player);
  if (!played.length && !standings.length) return embed.setDescription(nothingYet(melee, filters));

  const lines = [];
  if (played.length) lines.push(recentSetsLine(played));
  // ties go to the latest one here, where bestFinish goes by the bigger bracket
  const best = sized(standings).sort((x, y) => finish(x) - finish(y))[0];
  if (best) lines.push(t`**Best finish:** ${placementLine(best)}`);
  const upset = biggestUpsets(played).win;
  if (upset) lines.push(t`**Biggest upset:** ${upsetLine(upset)}`);
  section(lines, t('Latest events'), standings.slice(0, RECENT_EVENTS).map(placementLine));

  const from = [];
  if (played.length) from.push(count(played.length, 'singles set'));
  if (standings.length) from.push(count(standings.length, 'event'));
  lines.push(t`-# From their last ${listOf(from)} on start.gg`);
  const line = filterLine(filters);
  if (line) lines.push(line);
  return embed.setDescription(lines.join('\n'));
}

// Melee lifetime stats, or in spanish whatever order the label goes in, capitalized
const upperFirst = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;

// two cards: the lifetime numbers, then the results behind them. /scout verbose labels them its own way.
// filters only narrow what got counted, so the lifetime wording stays
export function lifetimeStats(player, events, sets, players, { label = t('Lifetime stats'), melee = false, filters = {} } = {}) {
  const name = melee ? upperFirst(t`Melee ${`${label[0].toLowerCase()}${label.slice(1)}`}`) : label;
  const overview = playerCard(player).setAuthor({ name });
  const entered = events.filter(({ dq }) => !dq);
  const played = singles(sets, player);
  if (!entered.length && !played.length) return [overview.setDescription(nothingYet(melee, filters))];

  addOverview(overview, events, played, { setWord: 'singles set', note: filterLine(filters) });
  const yearOf = (seconds) => new Date(seconds * 1000).getUTCFullYear();
  const byYear = breakdown(entered, played, (event) => yearOf(event.startAt), (set) => yearOf(set.completedAt))
    .sort((a, b) => b.key - a.key);
  if (byYear.length > 1) overview.addFields({ name: t('By year'), value: byYear.map(breakdownLine).join('\n') });

  const lines = [];
  resultSections(lines, entered, played);
  const results = baseEmbed(colors.brand);
  // way past what fits only with a lot of long tournament names
  if (lines.length) results.setDescription(split(lines)[0].join('\n'));
  const mostPlayed = opponentsOf(played, players);
  const crew = mostPlayed.filter((each) => each.crew);
  if (mostPlayed.length) results.addFields(recordField(t('Most played'), mostPlayed));
  if (crew.length) results.addFields(recordField(t('Vs tracked players'), crew));
  return [overview, results];
}
