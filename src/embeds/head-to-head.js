import { fromSide } from '../startgg/index.js';
import { chancePercent } from './prediction.js';
import {
  STARTGG_FOOTER, GRAND_FINALS, bold, count, filterLine, filtersOn, gameCount, gameName, meetingLine, percent, recordOf, recordsByGame, setLink, streaks, t,
  versusCard, vodLink, winsOf, withLines,
} from './shared.js';
import { escapeMarkdown } from '../format.js';

const SHORT_SETS = 10;

// why there's nothing to show
function neverPlayed(melee, filtered) {
  if (filtered) {
    return melee
      ? t('They haven\'t played each other in Melee singles on start.gg yet matching those filters.')
      : t('They haven\'t played each other in singles on start.gg yet matching those filters.');
  }
  return melee ? t('They haven\'t played each other in Melee singles on start.gg yet.') : t('They haven\'t played each other in singles on start.gg yet.');
}

// sets is newest first. verbose lists every set and adds splits, streaks and when they first played.
// melee means sets is only their melee ones, and otherGames is how many got left out. odds is a
// predict result, shown as one line in both report lengths. verbose never expands it, use /predict for why.
// filters only narrowed the sets, so the card names them on its small line
export function headToHead(a, b, sets, { verbose = false, melee = false, otherGames = 0, odds = null, filters = {} } = {}) {
  const results = sets.map((set) => fromSide(set, a.playerId));
  const wins = winsOf(results);
  const losses = results.length - wins;
  const playedGames = [...new Set(sets.map(({ event }) => gameName(event)))];
  const game = melee ? 'Melee' : playedGames.length === 1 && playedGames[0];
  const between = results.length ? `${wins}-${losses}` : 'vs';
  const embed = versusCard(a, b, `${escapeMarkdown(a.tag)} ${between} ${escapeMarkdown(b.tag)}`, { melee, footer: game ? `${STARTGG_FOOTER} · ${game}` : STARTGG_FOOTER });

  const chance = odds && chancePercent(odds);
  const oddsLine = odds && t`**Predicted:** ${bold(a.tag)} ${chance}% · ${100 - chance}% ${bold(b.tag)} in ${escapeMarkdown(odds.game)}`;
  const leftOut = otherGames ? t`${count(otherGames, 'set')} in other games left out` : null;
  const filtersNote = filterLine(filters);
  if (!results.length) {
    const lines = [neverPlayed(melee, filtersOn(filters)), oddsLine, leftOut && t`-# ${leftOut}, leave out \`melee\` to count them`, filtersNote];
    return [embed.setDescription(lines.filter(Boolean).join('\n'))];
  }

  const lines = [];
  const games = gameCount(results);
  if (games.won + games.lost) lines.push(t`-# Games ${games.won}-${games.lost} (${percent(games.won, games.won + games.lost)} won)`);
  if (wins !== losses) {
    const leader = wins > losses ? a : b;
    lines.push(t`**${escapeMarkdown(leader.tag)} leads ${Math.max(wins, losses)}-${Math.min(wins, losses)}**`);
  }
  if (oddsLine) lines.push(oddsLine);
  if (verbose) lines.push(...rivalry(a, b, results));
  if (lines.length) lines.push('');

  const shown = verbose ? results : results.slice(0, SHORT_SETS);
  lines.push(...shown.map(meetingLine));
  if (shown.length < results.length) lines.push(t`-# ${count(results.length - shown.length, 'older set')} not shown, Full report lists them all`);
  if (leftOut) lines.push(t`-# Melee only, ${leftOut}`);
  if (filtersNote) lines.push(filtersNote);
  return withLines(embed, lines);
}

// /h2h verbose, from a's side like the title
function rivalry(a, b, results) {
  // b goes in bold labels, which can't hold more bold
  const tagA = bold(a.tag);
  const tagB = escapeMarkdown(b.tag);
  const lines = [];
  if (new Set(results.map(({ set }) => gameName(set.event))).size > 1) lines.push(t`**By game:** ${recordsByGame(results)}`);

  // who the bracket expected to win
  const seeded = results.filter(({ me, them }) => me.seed && them.seed && me.seed !== them.seed);
  const above = seeded.filter(({ me, them }) => me.seed < them.seed);
  if (above.length) lines.push(t`**Seeded above ${tagB}:** ${tagA} ${recordOf(above)}`);
  const below = seeded.filter(({ me, them }) => me.seed > them.seed);
  if (below.length) lines.push(t`**Seeded below ${tagB}:** ${tagA} ${recordOf(below)}`);

  const grands = results.filter(({ set }) => GRAND_FINALS.test(set.round ?? ''));
  if (grands.length) lines.push(t`**Grand finals:** ${tagA} ${recordOf(grands)}`);
  const run = streaks(results);
  if (run.now > 1) lines.push(t`**Streak:** ${bold((run.nowWon ? a : b).tag)} has won the last ${run.now}`);

  const first = results.at(-1);
  lines.push(t`**First played:** ${`<t:${first.set.completedAt}:D>`} at ${setLink(first.set)}${vodLink(first.set)}`);
  return lines;
}
