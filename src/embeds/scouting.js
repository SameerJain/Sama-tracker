import { ULTIMATE, singles } from '../startgg/index.js';
import { characterUsage, characterUsageByGame, leans } from '../stats/characters.js';
import { chancePercent, commonOpponentLines } from './prediction.js';
import { opponentsOf } from './results.js';
import { lifetimeStats } from './stats.js';
import {
  CHARACTERS_SHOWN, STARTGG_FOOTER, GAMES_SHOWN, GRAND_FINALS, LEANS_SHOWN, baseEmbed, bold, characterRank, closeLine, colors,
  count, filterLine, gameName, meetingLine, playerCard, recordOf, recordsByGame, scoreText, section, seedLine, setLink,
  sweepLine, t, versusCard, vodLink, winLetter, winLoss, winsOf, withLines,
} from './shared.js';
import { DAY, secondsNow } from '../time.js';
import { escapeMarkdown } from '../format.js';

// how many sets the form line goes by
const FORM_SETS = 20;
const LATEST_SETS = 5;
const TOUGHEST_SHOWN = 3;

// the longer lists in the verbose report
const VERBOSE_LATEST_SETS = 8;
const VERBOSE_TOUGHEST = 8;
const CHARACTER_GAMES = 3;
const MEETINGS_SHOWN = 10;
const MAINS_SHOWN = 3;

const byGame = (played) => [...Map.groupBy(played, ({ set }) => gameName(set.event))].slice(0, GAMES_SHOWN);
const characterRecord = ({ name, wins, games }) => `${escapeMarkdown(name)} ${winLoss(wins, games - wins)}`;

// their record over their last 20 sets in each game, the game they played last first.
// verbose adds the last 90 days, which says more for someone who doesn't play much
function formLines(played, verbose = false) {
  const since = secondsNow() - 90 * DAY;
  return byGame(played).map(([game, list]) => {
    const recent = list.slice(0, FORM_SETS);
    const line = t`**${escapeMarkdown(game)}:** ${recordOf(recent)} · last ${count(recent.length, 'set')}`;
    if (!verbose) return line;
    const lately = list.filter(({ set }) => set.completedAt >= since);
    return t`${line} · ${lately.length ? recordOf(lately) : t('none')} in the last 90 days`;
  });
}

// how they do in sets that came down to the last game, by final score. a best-of-3 can only end 2-1 that way and a
// best-of-5 only 3-2, so a best-of-5's game 3 never counts as a game 3. whoever won the set won that game. DQs never
// get here, and a set with no score doesn't count
function decidingRate(played, most, least) {
  const sets = played.filter(({ me, them }) => (me.score === most && them.score === least) || (me.score === least && them.score === most));
  if (!sets.length) return null;
  const won = winsOf(sets);
  return { won, total: sets.length, rate: Math.round((won / sets.length) * 100) };
}

function decidingLines(played) {
  const lines = [];
  for (const [game, list] of byGame(played)) {
    const threes = decidingRate(list, 2, 1);
    const fives = decidingRate(list, 3, 2);
    const parts = [];
    if (threes) parts.push(t`game 3s ${threes.rate}% (${threes.won} of ${threes.total})`);
    if (fives) parts.push(t`game 5s ${fives.rate}% (${fives.won} of ${fives.total})`);
    if (parts.length) lines.push(`**${escapeMarkdown(game)}:** ${parts.join(' · ')}`);
  }
  if (lines.length) lines.push(t('-# Game 3s count best-of-3 sets that went to game 3, and game 5s best-of-5 sets that went to game 5'));
  return lines;
}

// W 2-1 vs Foo · Tournament · VOD · date, with the round for verbose and the VOD when the TO added one
function latestSetLine({ set, me, them, won }, verbose = false) {
  const round = verbose && set.round ? ` · ${set.round}` : '';
  const where = `${setLink(set)}${vodLink(set)}`;
  return `**${winLetter(won)}** ${scoreText(me, them)} vs ${bold(them.name)}${round} · ${where} · <t:${set.completedAt}:d>`;
}

// sets between the two from player's side, newest first. both histories since either can get cut off
function meetingsOf(player, opponent, mine, theirs) {
  const sets = [...new Map([...mine, ...theirs].map((set) => [set.id, set])).values()];
  return singles(sets, player)
    .filter(({ them }) => them.playerIds.includes(opponent.playerId))
    .sort((x, y) => y.set.completedAt - x.set.completedAt);
}

// who they've lost to most, the worst win rate first among those level. player is whoever is asking, who
// shows up in their own head-to-head instead
function toughestOpponents(played, player) {
  const rate = ({ wins, losses }) => wins / (wins + losses);
  return opponentsOf(played.filter(({ them }) => them.playerIds[0] !== player.playerId), {})
    .filter(({ losses }) => losses)
    .sort((a, b) => b.losses - a.losses || rate(a) - rate(b));
}

const toughLine = ({ name, wins, losses }) => `${bold(name)} ${winLoss(wins, losses)}`;

// the characters they lose to most in a game, though what the TO reported can be out of date
const worstMatchups = (usage) => leans(usage.against).bad.slice(0, LEANS_SHOWN).map(characterRecord).join(' · ');

// melee means every list holds only Melee, filtered before it got here. filters only narrowed them,
// so the card names those on its small line
export function scout(player, opponent, mine, theirs, characterSets, { melee = false, filters = {} } = {}) {
  const played = singles(theirs, opponent);
  const meetings = meetingsOf(player, opponent, mine, theirs);
  const lines = [];
  section(lines, t('Recent form'), played.length ? formLines(played) : [melee ? t('No recent Melee singles sets.') : t('No recent singles sets.')]);
  // the short report keeps it to Ultimate, verbose shows every game
  section(lines, t('Deciding games'), decidingLines(played.filter(({ set }) => set.event.videogame?.id === ULTIMATE)));
  section(lines, t('Latest sets'), played.slice(0, LATEST_SETS).map((result) => latestSetLine(result)));
  addCharacters(lines, characterSets, melee);
  const toughest = toughestOpponents(played, player).slice(0, TOUGHEST_SHOWN);
  section(lines, t('Toughest opponents'), toughest.length ? [toughest.map(toughLine).join(' · ')] : []);
  section(lines, t('Worst matchups'), characterUsageByGame(characterSets).slice(0, GAMES_SHOWN)
    .map(({ game, usage }) => [game, worstMatchups(usage)])
    .filter(([, worst]) => worst)
    .map(([game, worst]) => t`**${escapeMarkdown(game.displayName)}:** ${worst}`));
  const headToHead = byGame(meetings).map(([game, list]) => t`**${escapeMarkdown(game)}:** ${recordOf(list)}`);
  if (!headToHead.length) {
    headToHead.push(melee
      ? t('You haven\'t played each other in Melee singles, as far back as this checks.')
      : t('You haven\'t played each other in singles, as far back as this checks.'));
  }
  section(lines, t`You vs ${escapeMarkdown(opponent.tag)}`, headToHead);
  lines.push(melee
    ? t('-# Melee only. From up to 600 singles sets each, and 400 for characters. Characters only show up if the TO reported them, and that can be out of date')
    : t('-# From up to 600 singles sets each, and 400 for characters. Characters only show up if the TO reported them, and that can be out of date'));
  const line = filterLine(filters);
  if (line) lines.push(line);
  const title = melee ? t`Melee scouting ${escapeMarkdown(opponent.tag)}` : t`Scouting ${escapeMarkdown(opponent.tag)}`;
  return withLines(playerCard(opponent, title, melee ? `${STARTGG_FOOTER} · Melee` : STARTGG_FOOTER), lines);
}

function addCharacters(lines, characterSets, melee) {
  const games = characterUsageByGame(characterSets).slice(0, GAMES_SHOWN).filter(({ usage }) => usage.reported).map(({ game, usage }) => {
    const mains = usage.characters.slice(0, LEANS_SHOWN).map(({ name, games: played }) => `${escapeMarkdown(name)} (${count(played, 'game')})`);
    return t`**${escapeMarkdown(game.displayName)}:** ${mains.join(', ')}`;
  });
  if (!games.length) {
    games.push(melee ? t('No Melee characters reported in their recent sets.') : t('No characters reported in their recent sets.'));
  }
  section(lines, t('Reported characters'), games);
}

// /scout verbose. their lifetime cards, then how they play, their characters and stages, and how you match up.
// odds is from predict and null when you've never played the same game, or Melee. players is everyone tracked.
// melee means every list holds only Melee, filtered before it got here, and filters only narrowed them
export function scoutReport(player, opponent, { mine, theirs, characterSets, events, odds, players, melee = false, filters = {} }) {
  const cards = lifetimeStats(opponent, events, theirs, players, { label: t('Scouting'), melee, filters });
  const played = singles(theirs, opponent);
  const meetings = meetingsOf(player, opponent, mine, theirs);
  // the game you'd play them in, or their most played if you don't share one
  const [mostPlayed] = [...Map.groupBy(played, ({ set }) => gameName(set.event))].sort(([, x], [, y]) => y.length - x.length);
  const focus = odds?.game ?? mostPlayed?.[0];
  if (played.length) cards.push(...tendencies(played, focus), ...charactersAndStages(characterSets, focus));
  cards.push(...matchup(player, opponent, { meetings, odds, melee, mine, played, focus, characterSets, filters }));
  return cards;
}

// form in every game and how they play the one that matters
function tendencies(played, focus) {
  const lines = [];
  section(lines, t('Recent form'), formLines(played, true));
  section(lines, t('Deciding games'), decidingLines(played));
  section(lines, t`Habits in ${escapeMarkdown(focus)}`, habitLines(played.filter(({ set }) => gameName(set.event) === focus)));
  section(lines, t('Latest sets'), played.slice(0, VERBOSE_LATEST_SETS).map((result) => latestSetLine(result, true)));
  return withLines(baseEmbed(colors.brand).setTitle(t('Form and tendencies')), lines);
}

// close sets, seeds, which side of the bracket and how often sets are one-sided
function habitLines(played) {
  const sides = [[t('winners side'), /winners/i], [t('losers side'), /losers/i], [t('grand finals'), GRAND_FINALS]]
    .map(([name, pattern]) => [name, played.filter(({ set }) => pattern.test(set.round ?? ''))])
    .filter(([, list]) => list.length)
    .map(([name, list]) => `${name} ${recordOf(list)}`);
  return [closeLine(played), seedLine(played), sides.length && t`**Bracket:** ${sides.join(' · ')}`, sweepLine(played)].filter(Boolean);
}

// each game's characters with the matchups and stages they win and lose. focus game first
function charactersAndStages(characterSets, focus) {
  const embed = baseEmbed(colors.brand).setTitle(t('Characters and stages'));
  const games = characterUsageByGame(characterSets).filter(({ usage }) => usage.reported)
    .sort((a, b) => (b.game.displayName === focus) - (a.game.displayName === focus) || b.usage.games - a.usage.games);
  if (!games.length) {
    return [embed.setDescription(t`No characters reported in their last ${count(characterSets.length, 'singles set')}. Lots of tournaments don't bother.`)];
  }

  const lines = [];
  for (const { game, usage } of games.slice(0, CHARACTER_GAMES)) {
    const more = usage.characters.length - CHARACTERS_SHOWN;
    section(lines, escapeMarkdown(game.displayName), [
      ...usage.characters.slice(0, CHARACTERS_SHOWN).map((character, i) => t`${characterRank(usage, character, i)} · last ${`<t:${character.last}:R>`}`),
      more > 0 && t`-# and ${more} more`,
      ...leanLines(usage.against, t('Struggles against'), t('Strong against')),
      ...mainTroubleLines(usage),
      ...leanLines(usage.stages, t('Worst stages'), t('Best stages')),
      t`-# Reported in ${usage.reported} of their last ${count(usage.scanned, `${game.displayName} set`)} · TO reporting can be out of date`,
    ].filter(Boolean));
  }
  return withLines(embed, lines);
}

// each of their most played characters against the one it loses to most, the character vs character to pick
function mainTroubleLines(usage) {
  const lines = [];
  for (const { name, matchups } of usage.characters.slice(0, MAINS_SHOWN)) {
    const [worst] = leans([...matchups.values()]).bad;
    if (worst) lines.push(t`**${escapeMarkdown(name)} struggles most vs:** ${characterRecord(worst)}`);
  }
  return lines;
}

// the ones they lose most then win most, with enough games to go on. losing first since that's what to pick
function leanLines(records, badLabel, goodLabel) {
  const { good, bad } = leans(records);
  const list = (each) => each.slice(0, LEANS_SHOWN).map(characterRecord).join(' · ');
  return [bad.length && t`**${badLabel}:** ${list(bad)}`, good.length && t`**${goodLabel}:** ${list(good)}`].filter(Boolean);
}

// the caller against them, in the game that matters
function matchup(player, opponent, { meetings, odds, melee, mine, played, focus, characterSets, filters }) {
  const tagA = bold(player.tag);
  const tagB = bold(opponent.tag);
  const lines = [];
  if (odds) {
    const chance = chancePercent(odds);
    lines.push(t`**Odds:** ${tagA} ${chance}% · ${100 - chance}% ${tagB} in ${escapeMarkdown(odds.game)}`);
  }
  if (meetings.length) {
    lines.push(t`**Head-to-head:** ${recordsByGame(meetings)}`);
    lines.push(...meetings.slice(0, MEETINGS_SHOWN).map(meetingLine));
    if (meetings.length > MEETINGS_SHOWN) lines.push(t`-# and ${count(meetings.length - MEETINGS_SHOWN, 'older set')}`);
  } else {
    lines.push(melee
      ? t('**Head-to-head:** you haven\'t played each other in Melee singles, as far back as this checks')
      : t('**Head-to-head:** you haven\'t played each other in singles, as far back as this checks'));
  }
  if (played.length) addTroubles(lines, player, { mine, played, focus, characterSets });
  if (odds?.common.total) {
    section(lines, t`Common opponents · ${odds.common.total} in ${escapeMarkdown(odds.game)}`, commonOpponentLines(odds, tagA, tagB));
  }
  lines.push(matchupNote(melee, odds));
  const line = filterLine(filters);
  if (line) lines.push(line);
  return withLines(versusCard(player, opponent, `${escapeMarkdown(player.tag)} vs ${escapeMarkdown(opponent.tag)}`, { melee }), lines);
}

// their toughest opponents with your record against each, and the characters they struggle with
function addTroubles(lines, player, { mine, played, focus, characterSets }) {
  const inFocus = played.filter(({ set }) => gameName(set.event) === focus);
  const yours = new Map(opponentsOf(singles(mine, player), {}).map((each) => [each.id, each]));
  const toughest = toughestOpponents(inFocus.length ? inFocus : played, player).slice(0, VERBOSE_TOUGHEST).map((record) => {
    const your = yours.get(record.id);
    return `${toughLine(record)}${your ? t` · you're ${your.wins}-${your.losses} vs them` : ''}`;
  });
  section(lines, t`Toughest opponents in ${escapeMarkdown(focus)}`, toughest);
  const worst = worstMatchups(characterUsage(characterSets.filter((set) => set.videogame?.displayName === focus)));
  if (worst) section(lines, t`Worst matchups in ${escapeMarkdown(focus)}`, [worst]);
}

function matchupNote(melee, odds) {
  if (melee) return t('-# Melee only. From up to 1200 of their singles sets, 800 for characters and stages, every event they placed in and up to 600 of yours. Odds work like /predict, and characters and stages only show up if the TO reported them, and that can be out of date');
  if (odds) return t('-# From up to 1200 of their singles sets, 800 for characters and stages, every event they placed in and up to 600 of yours. Odds work like /predict, and characters and stages only show up if the TO reported them, and that can be out of date');
  return t('-# From up to 1200 of their singles sets, 800 for characters and stages, every event they placed in and up to 600 of yours. Characters and stages only show up if the TO reported them, and that can be out of date');
}
