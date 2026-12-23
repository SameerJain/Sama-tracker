import { singles } from '../startgg/index.js';
import { addOverview, bestFinish, biggestUpsets, placementLine, recentSetsLine, recordField, resultSections, upsetLine } from './results.js';
import {
  OPPONENTS_SHOWN, baseEmbed, bold, closeLine, colors, count, gameCount, listOf, ordinal, playerCard, section, seedLine, sweepLine, t, winLoss,
  withLines,
} from './shared.js';

const RECENT_EVENTS = 4;
const RECENT_PARTNERS = 3;

const NOTE = '-# 2v2 only, DQs left out. Placements come from the events those sets were in. Seeds go by placement tier, and close sets went to the last game';

// their teammate in a set, by start.gg player id. null if start.gg only has them on the team
function partnerOf(me, playerId) {
  const i = me.playerIds.findIndex((id) => String(id) !== String(playerId));
  if (i === -1) return null;
  return { id: me.playerIds[i] ?? null, tag: me.tags?.[i] ?? null };
}

// everyone they teamed with, the most sets first, then the most events. sets give the record and events
// the finishes, and a TO-added teammate without a player only shows up by tag
function partners(player, played, entered) {
  const byKey = new Map();
  const entry = ({ id, tag }) => {
    const key = id ?? tag;
    if (key === null || key === undefined) return null;
    if (!byKey.has(key)) byKey.set(key, { tag: tag ?? t('Unknown'), wins: 0, losses: 0, events: [], last: 0 });
    const found = byKey.get(key);
    if (tag && found.tag === t('Unknown')) found.tag = tag;
    return found;
  };
  for (const { me, won, set } of played) {
    const each = partnerOf(me, player.playerId);
    const found = each && entry(each);
    if (!found) continue;
    found[won ? 'wins' : 'losses']++;
    found.last = Math.max(found.last, set.completedAt ?? 0);
  }
  for (const finished of entered) {
    for (const each of finished.partners) entry(each)?.events.push(finished);
  }
  // sort is stable and sets are newest first, so ties go to who they teamed with last
  return [...byKey.values()].sort((a, b) => b.wins + b.losses - (a.wins + a.losses) || b.events.length - a.events.length);
}

// Partner · 7-3 (70%) · 3 events. verbose adds their best finish together and when they last teamed
function partnerLine({ tag, wins, losses, events, last }, verbose = false) {
  const parts = [bold(tag)];
  if (wins + losses) parts.push(winLoss(wins, losses));
  if (events.length) parts.push(count(events.length, 'event'));
  if (verbose) {
    const best = bestFinish(events);
    if (best) parts.push(t`best ${ordinal(best.placement)} of ${best.event.numEntrants}`);
    if (last) parts.push(t`last ${`<t:${last}:d>`}`);
  }
  return parts.join(' · ');
}

const withPartners = (list) => listOf(list.map((each) => bold(each.tag ?? t('Unknown'))));

// a placement line, then who they teamed with
const finishLine = (entry) => `${placementLine(entry)}${entry.partners.length ? t` · with ${withPartners(entry.partners)}` : ''}`;

// beat Foo / Bar (seed 2) 2-1 as seed 9 at Tournament with Partner
function doublesUpsetLine(result, player) {
  const partner = partnerOf(result.me, player.playerId);
  return `${upsetLine(result)}${partner?.tag ? t` with ${withPartners([partner])}` : ''}`;
}

// the teams they played, the most sets first. sets are newest first, so ties go to who they played last. the same two
// players are the same team under any team name. no ids, then it goes by the name
function teamsPlayed(played) {
  const teams = new Map();
  for (const { them, won } of played) {
    const key = them.playerIds.length && them.playerIds.every(Boolean) ? them.playerIds.map(String).sort().join('+') : them.name;
    if (!teams.has(key)) teams.set(key, { name: them.name, wins: 0, losses: 0 });
    teams.get(key)[won ? 'wins' : 'losses']++;
  }
  return [...teams.values()].sort((a, b) => b.wins + b.losses - (a.wins + a.losses));
}

const nothingYet = (melee) => (melee ? t('No Melee doubles sets on start.gg yet.') : t('No doubles sets on start.gg yet.'));

// the short report: recent record, partners and placements. events are the ones those sets came from
export function doubles(player, sets, events, { melee = false } = {}) {
  const embed = playerCard(player).setAuthor({ name: melee ? t('Melee doubles stats') : t('Doubles stats') });
  // fromSide finds them on a team the same way, so this works for 2v2 too
  const played = singles(sets, player);
  const entered = events.filter((entry) => !entry.dq);
  if (!played.length && !entered.length) return embed.setDescription(nothingYet(melee));

  const lines = [];
  if (played.length) lines.push(recentSetsLine(played));
  const games = gameCount(played);
  if (games.won + games.lost) lines.push(t`**Games:** ${winLoss(games.won, games.lost)}`);
  const best = bestFinish(entered);
  if (best) lines.push(t`**Best finish:** ${finishLine(best)}`);
  const upset = biggestUpsets(played).win;
  if (upset) lines.push(t`**Biggest upset:** ${doublesUpsetLine(upset, player)}`);

  section(lines, t('Partners'), partners(player, played, entered).slice(0, RECENT_PARTNERS).map((each) => partnerLine(each)));
  section(lines, t('Latest events'), entered.slice(0, RECENT_EVENTS).map(finishLine));

  const from = [];
  if (played.length) from.push(count(played.length, 'doubles set'));
  if (entered.length) from.push(count(entered.length, 'event'));
  lines.push(t`-# From their last ${listOf(from)} on start.gg`);
  return embed.setDescription(lines.join('\n'));
}

// the full report: the numbers on one card, then partners, finishes and the teams they played
export function doublesReport(player, sets, events, { melee = false } = {}) {
  const overview = playerCard(player).setAuthor({ name: melee ? t('Melee full doubles stats') : t('Full doubles stats') });
  const played = singles(sets, player);
  const entered = events.filter((entry) => !entry.dq);
  if (!played.length && !entered.length) return [overview.setDescription(nothingYet(melee))];

  const team = partners(player, played, entered);
  addOverview(overview, events, played, { setWord: 'doubles set', partners: team.length });

  const lines = [closeLine(played), seedLine(played), sweepLine(played)].filter(Boolean);
  section(lines, t('Partners'), team.slice(0, OPPONENTS_SHOWN).map((each) => partnerLine(each, true)));
  resultSections(lines, entered, played, { finishLine, setLine: (result) => doublesUpsetLine(result, player) });
  lines.push(t(NOTE));
  const results = withLines(baseEmbed(colors.brand), lines);

  const teams = teamsPlayed(played);
  const lostTo = teams.filter(({ losses }) => losses).sort((a, b) => b.losses - a.losses || a.wins - b.wins);
  if (teams.length) results.at(-1).addFields(recordField(t('Most played teams'), teams));
  if (lostTo.length) results.at(-1).addFields(recordField(t('Lost to most'), lostTo));
  return [overview, ...results];
}
