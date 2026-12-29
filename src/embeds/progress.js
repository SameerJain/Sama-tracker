import { characterUsage } from '../stats/characters.js';
import { againstSeed, averageFinish, bestFinish, biggestUpsets, placementLine, sized, upsetLine } from './results.js';
import { DAY } from '../time.js';
import {
  STARTGG_FOOTER, LEANS_SHOWN, baseEmbed, bold, closeLine, colors, count, gameCount, playerCard, section, seedLine, shortRecord,
  sparkline, streaks, sweepLine, t, thumbnail, topText, winLetter, winLoss, withLines,
} from './shared.js';
import { escapeMarkdown } from '../format.js';

// verbose, opponents played in both periods
const REMATCHES_SHOWN = 5;

const inGame = (period, game) => period.summary.games.find((entry) => entry.game === game);
const dates = ({ since, until }) => t`${`<t:${since}:d>`} to ${`<t:${until}:d>`}`;

// a card per game, the last 30 days over the 30 before. periods are newest first, each { since, until, summary }.
// verbose goes further into both and lists every period as a trend. characterSets is null if it couldn't be fetched.
// melee means the sets, events and characters were filtered before they got here
export function progress(player, periods, { verbose = false, characterSets = null, melee = false } = {}) {
  const days = Math.round((periods[0].until - periods[0].since) / DAY);
  const title = melee ? t`${escapeMarkdown(player.tag)}'s Melee progress` : t`${escapeMarkdown(player.tag)}'s progress`;
  const games = [...new Set(periods.flatMap((period) => period.summary.games.map(({ game }) => game)))];
  if (!games.length) {
    const nothing = melee
      ? t`No Melee singles results in the last ${days * periods.length} days.`
      : t`No singles results in the last ${days * periods.length} days.`;
    return [thumbnail(baseEmbed(colors.brand).setTitle(title).setDescription(nothing), player.image)];
  }
  return games.flatMap((game) => {
    const lines = gameLines(periods, game, { days, verbose, characterSets });
    return withLines(playerCard(player, title, `${STARTGG_FOOTER} · ${game}`), lines);
  });
}

function gameLines(periods, game, { days, verbose, characterSets }) {
  const [current, previous] = periods;
  const recent = inGame(current, game);
  const before = inGame(previous, game);
  const characters = ({ since, until }) => verbose && characterSets
    && characterLine(characterSets.filter((set) => set.videogame.displayName === game && set.completedAt >= since && set.completedAt < until));
  const lines = [
    t`### Last ${days} days`, `-# ${dates(current)}`, ...periodLines(recent, verbose, characters(current)),
    t`### Previous ${days} days`, `-# ${dates(previous)}`, ...periodLines(before, verbose, characters(previous)),
  ];
  section(lines, t('What changed'), changeLines(recent, before, verbose));
  if (!verbose) {
    lines.push(t`-# Singles only, DQs left out. Events count toward the ${days} days they started in. Seeds go by placement tier, and close sets went to the last game`);
    return lines;
  }
  section(lines, t`Every ${days} days, newest first`, periods.map((period) => `${dates(period)} · ${trendText(inGame(period, game))}`));
  // oldest first so the graph reads left to right, · where a period had no sets
  const trend = periods.toReversed().map((period) => setRate(inGame(period, game)));
  if (trend.some((rate) => rate != null)) lines.push(t`**Trend, oldest → newest:** ${sparkline(trend)} win rate`);
  lines.push(t`-# Singles only, DQs left out. Events count toward the ${days} days they started in. Seeds go by placement tier, close sets are ones that went to the last game, and characters only show up if the TO reported them`);
  return lines;
}

// one game in one period. verbose adds best/worst streaks, sweeps, upsets and characters
function periodLines(data, verbose, characters) {
  if (!data) return [t('No sets or finished events.')];
  const { played, events } = data;
  const lines = [t`**Sets:** ${winLoss(data.wins, data.losses)}`];
  const games = gameCount(played);
  if (games.won + games.lost) lines.push(t`**Games:** ${winLoss(games.won, games.lost)}`);
  lines.push(streakLine(played, verbose), closeLine(played), verbose && sweepLine(played), seedLine(played), ...placementLines(events));
  const { seeded, better, worse } = againstSeed(events);
  lines.push(seeded
    ? t`**Vs seed:** ${better} better · ${seeded - better - worse} on seed · ${worse} worse`
    : t('**Vs seed:** no seeded finishes reported'));
  if (verbose) {
    const { win, loss } = biggestUpsets(played);
    lines.push(win && t`**Best win:** ${upsetLine(win)}`, loss && t`**Worst loss:** ${upsetLine(loss)}`, characters);
  }
  return lines.filter(Boolean);
}

function streakLine(played, verbose) {
  const streak = streaks(played);
  if (streak.now < 2 && !(verbose && (streak.best > 1 || streak.worst > 1))) return null;
  const ending = t`**Period-ending streak:** ${winLetter(streak.nowWon)}${streak.now}`;
  return verbose ? t`${ending} · best ${t('W')}${streak.best} · worst ${t('L')}${streak.worst}` : ending;
}

function placementLines(events) {
  if (!events.length) return [t('**Placements:** no finished events')];
  const withSize = sized(events).length;
  if (!withSize) return [t`**Placements:** ${count(events.length, 'event')}, no bracket sizes reported`];
  const average = t`**Placements:** ${count(events.length, 'event')} · average ${topText(averageFinish(events))}`;
  return [
    withSize < events.length ? t`${average} (${withSize} with bracket size)` : average,
    t`**Best:** ${placementLine(bestFinish(events))}`,
  ];
}

// share of sets or games won, null with nothing played
const setRate = (data) => (data?.wins + data?.losses ? data.wins / (data.wins + data.losses) : null);

function gameRate(data) {
  const { won, lost } = gameCount(data?.played ?? []);
  return won + lost ? won / (won + lost) : null;
}

// Win rate: up 4.0 points. null unless both rates exist
function pointsLine(label, now, before, samples) {
  if (now === null || before === null) return null;
  const points = 100 * (now - before);
  const size = Math.abs(points).toFixed(1);
  return points >= 0 ? t`**${label}:** up ${size} points (${samples.join(' → ')})` : t`**${label}:** down ${size} points (${samples.join(' → ')})`;
}

// the last period against the one before. verbose also compares rematches
function changeLines(recent, before, verbose) {
  const [then, now] = [before, recent].map((data) => ({ played: data?.played ?? [], events: sized(data?.events ?? []) }));
  const samples = (countOf) => [then, now].map(countOf);
  const games = ({ played }) => {
    const { won, lost } = gameCount(played);
    return count(won + lost, 'game');
  };
  const lines = [
    pointsLine(t('Win rate'), setRate(recent), setRate(before), samples(({ played }) => count(played.length, 'set'))),
    pointsLine(t('Games won'), gameRate(recent), gameRate(before), samples(games)),
  ];
  if (then.events.length && now.events.length) {
    const [from, to] = samples(({ events }) => topText(averageFinish(events)));
    lines.push(t`**Average finish:** ${from} → ${to} (${samples(({ events }) => count(events.length, 'event')).join(' → ')})`);
  }
  if (verbose) lines.push(rematchLine(now.played, then.played));
  return lines.filter(Boolean);
}

// opponents from both periods and how each went, the most sets first
function rematchLine(recent, before) {
  const byOpponent = (played) => Map.groupBy(played, ({ them }) => them.playerIds[0] ?? them.name);
  const now = byOpponent(recent);
  const then = byOpponent(before);
  const sets = ([id, list]) => list.length + then.get(id).length;
  const both = [...now].filter(([id]) => then.has(id))
    .sort((x, y) => sets(y) - sets(x))
    .slice(0, REMATCHES_SHOWN)
    .map(([id, list]) => `${bold(list[0].them.name)} ${shortRecord(then.get(id))} → ${shortRecord(list)}`);
  return both.length ? t`**Rematches, before → now:** ${both.join(' · ')}` : null;
}

// one period of the verbose trend
function trendText(data) {
  if (!data) return t('no sets or events');
  const parts = [];
  if (data.played.length) parts.push(t`sets ${winLoss(data.wins, data.losses)}`);
  const events = count(data.events.length, 'event');
  const average = averageFinish(data.events);
  if (data.events.length) parts.push(average === null ? events : t`${events}, average ${topText(average)}`);
  return parts.join(' · ');
}

// their game record on each character they reported
function characterLine(sets) {
  const usage = characterUsage(sets);
  if (!usage.reported) return null;
  const shown = usage.characters.slice(0, LEANS_SHOWN).map(({ name, wins, games }) => `${escapeMarkdown(name)} ${winLoss(wins, games - wins)}`);
  return t`**Game record by character:** ${shown.join(' · ')}`;
}
