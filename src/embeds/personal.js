import { singles } from '../startgg/index.js';
import { bestFinish, biggestUpsets, opponentsOf, placementLine, topEights, typicalFinish } from './results.js';
import { DAY, secondsNow } from '../time.js';
import {
  baseEmbed, bold, colors, count, filterLine, linkTo, listOf, ordinal, playerCard, playerLink, recordOf, scoreText, section, seedLine,
  setLink, streaks, t, thumbnail, winLetter, winLoss, withLines,
} from './shared.js';
import { escapeMarkdown } from '../format.js';

// cards about one person: /my-stats, /rivals, /milestones, /compare and /wrapped
const RIVALS_SHOWN = 10;
const CLOSEST_SHOWN = 5;
// two sets that went 1-1 aren't a rivalry
const RIVAL_SETS = 5;
const MILESTONE_WINS = [100, 250, 500, 1000, 2000];

const entries = (events) => events.filter(({ dq }) => !dq);
// nobody to beat isn't a win
const bracketWins = (entered) => entered.filter(({ event, placement }) => placement === 1 && event.numEntrants !== 1);
const winOver = ({ set, me, them }) => t`beat ${bold(them.name)} ${scoreText(me, them)} at ${setLink(set)} · <t:${set.completedAt}:d>`;
const opponentLine = ({ name, wins, losses }) => `${bold(name)} ${winLoss(wins, losses)}`;
const rate = ({ wins, losses }) => wins / (wins + losses);

// events and sets are only the last 90 days
export function myStats(player, events, sets, upcoming, players) {
  const played = singles(sets, player);
  const entered = entries(events);
  const lines = [];
  if (played.length) {
    const streak = streaks(played);
    section(lines, t('Last 90 days'), [
      t`**Sets:** ${recordOf(played)}`,
      t`**Events:** ${entered.length}`,
      t`**Streak:** ${winLetter(streak.nowWon)}${streak.now}`,
    ]);
  }
  section(lines, t('Latest results'), entered.slice(0, 5).map(placementLine));
  section(lines, t('Played most'), opponentsOf(played, players).slice(0, 5).map(opponentLine));
  section(lines, t('Coming up'), upcoming.slice(0, 3).map((tournament) => `${linkTo(tournament)} · <t:${tournament.startAt}:F>`));
  if (!lines.length) lines.push(t('Nothing on start.gg in the last 90 days, and nothing coming up. `/rivals` and `/milestones` go all the way back.'));
  return withLines(playerCard(player), lines);
}

export function rivals(player, sets, players) {
  const all = opponentsOf(singles(sets, player), players);
  const regulars = all.filter(({ wins, losses }) => wins + losses >= RIVAL_SETS);
  const closest = regulars.toSorted((a, b) => Math.abs(rate(a) - 0.5) - Math.abs(rate(b) - 0.5)).slice(0, CLOSEST_SHOWN);
  const toughest = regulars.filter((each) => rate(each) < 0.5).sort((a, b) => rate(a) - rate(b)).slice(0, CLOSEST_SHOWN);
  const lines = [];
  section(lines, t('Played most'), all.slice(0, RIVALS_SHOWN).map(opponentLine));
  section(lines, t('Closest matchups'), closest.map(opponentLine));
  section(lines, t('Toughest matchups'), toughest.map(opponentLine));
  if (!lines.length) lines.push(t('No finished singles sets on start.gg yet.'));
  else if (regulars.length) lines.push('', t`-# Closest and toughest take at least ${count(RIVAL_SETS, 'set')} together`);
  return withLines(playerCard(player, t`${escapeMarkdown(player.tag)}'s rivals`), lines);
}

export function milestones(player, events, sets) {
  // both come newest first
  const wins = singles(sets, player).filter(({ won }) => won).reverse();
  const entered = entries(events).toReversed();
  const best = bestFinish(entered);
  const firsts = [
    [t('First event'), entered[0] && placementLine(entered[0])],
    [t('First set win'), wins[0] && winOver(wins[0])],
    [t('First top 8'), topEights(entered)[0] && placementLine(topEights(entered)[0])],
    [t('First bracket win'), bracketWins(entered).slice(0, 1).map(placementLine)[0]],
    [t('Best finish'), best && placementLine(best)],
    ...MILESTONE_WINS.map((n) => [t`${ordinal(n)} set win`, wins[n - 1] && winOver(wins[n - 1])]),
  ];
  const lines = firsts.filter(([, text]) => text).map(([label, text]) => `**${label}:** ${text}`);
  const next = MILESTONE_WINS.find((n) => n > wins.length);
  if (!lines.length) lines.push(t('Nothing on start.gg yet.'));
  else if (next) lines.push('', t`-# ${count(next - wins.length, 'more set win')} to ${next}`);
  return withLines(playerCard(player, t`${escapeMarkdown(player.tag)}'s milestones`), lines);
}

// one side of /compare. each line is there for both or neither, so they line up
function side(events, played, now) {
  const entered = entries(events);
  const recent = played.filter(({ set }) => set.completedAt >= now - 90 * DAY);
  const none = t('none');
  return [
    t`**Sets:** ${played.length ? recordOf(played) : none}`,
    t`**Last 90 days:** ${recent.length ? recordOf(recent) : none}`,
    t`**Events:** ${entered.length}`,
    t`**1st places:** ${bracketWins(entered).length}`,
    t`**Top 8s:** ${topEights(entered).length}`,
    t`**Typical finish:** ${typicalFinish(entered) ?? none}`,
    t`**Longest win streak:** ${streaks(played).best}`,
    seedLine(played),
  ].filter(Boolean).join('\n');
}

export function compare([a, b], events, sets, { players, filters, now }) {
  const played = [singles(sets[0], a), singles(sets[1], b)];
  const embed = baseEmbed(colors.clash).setTitle(t`${escapeMarkdown(a.tag)} and ${escapeMarkdown(b.tag)}`)
    .addFields([a, b].map((player, i) => ({ name: escapeMarkdown(player.tag), value: side(events[i], played[i], now), inline: true })));
  thumbnail(embed, a.image ?? b.image);
  const [theirs, others] = played.map((list) => new Map(opponentsOf(list, players).map((each) => [each.id, each])));
  const shared = [...theirs.keys()].filter((id) => others.has(id));
  const total = (records, key) => shared.reduce((sum, id) => sum + records.get(id)[key], 0);
  const against = (tag, records) => `${bold(tag)} ${winLoss(total(records, 'wins'), total(records, 'losses'))}`;
  if (shared.length) {
    embed.addFields({
      name: t`Against the ${count(shared.length, 'opponent')} they share`,
      value: `${against(a.tag, theirs)}\n${against(b.tag, others)}`,
    });
  }
  embed.setDescription([`${playerLink(a)} · ${playerLink(b)}`, filterLine(filters)].filter(Boolean).join('\n'));
  return [embed];
}

// what: 2026, or December 2026. ongoing while it isn't over yet, so more can still count
export function wrapped(player, events, sets, { what, players, ongoing = false }) {
  const played = singles(sets, player);
  const entered = entries(events);
  const embed = playerCard(player, t`${escapeMarkdown(player.tag)}'s ${what} Wrapped`);
  if (!played.length && !entered.length) return [embed.setDescription(t('Nothing finished on start.gg in that time.'))];
  const opponents = opponentsOf(played, players);
  const most = opponents[0];
  const demon = opponents.toSorted((a, b) => b.losses - a.losses)[0];
  const upset = biggestUpsets(played).win;
  const best = bestFinish(entered);
  const wins = bracketWins(entered).length;
  // start.gg only names an event's tournament, so its link comes off the event's
  const tournaments = new Set(entered.map(({ event }) => event.slug.split('/event/')[0])).size;
  const lines = [
    t`**Tournaments:** ${tournaments}`,
    best && t`**Best finish:** ${placementLine(best)}`,
    wins && t`**Brackets won:** ${wins}`,
    played.length && t`**Sets:** ${recordOf(played)}`,
    streaks(played).best > 1 && t`**Longest win streak:** ${streaks(played).best}`,
    most && t`**Played most:** ${bold(most.name)}, ${count(most.wins + most.losses, 'set')}`,
    demon?.losses > 1 && t`**Bracket demon:** ${bold(demon.name)}, who won ${demon.losses} of ${demon.wins + demon.losses}`,
    upset && t`**Biggest upset:** ${winOver(upset)}`,
  ];
  const games = [...new Set(played.map(({ set }) => set.event.videogame?.displayName).filter(Boolean))];
  if (games.length > 1) lines.push(`-# ${listOf(games)}`);
  if (ongoing) lines.push(t`-# Up to date as of <t:${secondsNow()}:t>. Run it again to add newer results.`);
  return withLines(embed, lines.filter(Boolean));
}
