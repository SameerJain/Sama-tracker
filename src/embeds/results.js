import {
  GAMES_SHOWN, OPPONENTS_SHOWN, bold, count, gameCount, gameName, linkTo, listOf, medal, ordinal, percent, recordOf, scoreText, section,
  setLink, split, step, streaks, t, topText, upsetFactor, vodLink, winLetter, winLoss,
} from './shared.js';
import { escapeMarkdown } from '../format.js';

// what someone's sets and placements add up to, for every report about a player. played is their sets the way singles()
// gives them, and entered their events without the DQs. both come newest first

const EVENTS_SHOWN = 5;
const UPSETS_SHOWN = 3;

// 3rd of 20 (seed 2) · Ultimate Singles · Tournament · date
export function placementLine({ placement, seed, dq, event }) {
  let text = `${medal(placement)}**${ordinal(placement)}**`;
  if (event.numEntrants) text += t` of ${event.numEntrants}`;
  const notes = [seed && t`seed ${seed}`, dq && 'DQ'].filter(Boolean);
  if (notes.length) text += ` (${notes.join(', ')})`;
  const link = linkTo({ name: event.tournament.name, slug: event.slug });
  return `${text} · ${escapeMarkdown(event.name)} · ${link} · <t:${event.startAt}:d>`;
}

// some events never say how many entered
export const sized = (entered) => entered.filter(({ event }) => event.numEntrants);

// relative to bracket size, so 4th of 84 beats 3rd of 20
export const finish = ({ placement, event }) => placement / event.numEntrants;
export const byFinish = (x, y) => finish(x) - finish(y) || y.event.numEntrants - x.event.numEntrants;
export const bestFinish = (entered) => sized(entered).sort(byFinish)[0];

// the mean of their finishes, null with no bracket sizes to go on
export function averageFinish(entered) {
  const finishes = sized(entered).map(finish);
  return finishes.length ? finishes.reduce((total, each) => total + each, 0) / finishes.length : null;
}

// the middle of their finishes as top 12%, null with no bracket sizes to go on
export function typicalFinish(entered) {
  const finishes = sized(entered).map(finish).sort((a, b) => a - b);
  return finishes.length ? topText(finishes[Math.floor(finishes.length / 2)]) : null;
}

// top 8 of an 8 person bracket doesn't count
export const topEights = (entered) => sized(entered).filter(({ placement, event }) => event.numEntrants > 8 && placement <= 8);

// how many finishes beat their seed and how many fell short of it, by placement tier
export function againstSeed(entered) {
  const seeded = entered.filter(({ seed }) => seed);
  return {
    seeded: seeded.length,
    better: seeded.filter(({ placement, seed }) => step(placement) < step(seed)).length,
    worse: seeded.filter(({ placement, seed }) => step(placement) > step(seed)).length,
  };
}

// Ultimate 12-4 (75%) · Melee 3-1 (75%)
export function recentSetsLine(played) {
  const records = [...Map.groupBy(played, ({ set }) => gameName(set.event))].map(([game, results]) => `${game} ${recordOf(results)}`);
  return t`**Recent sets:** ${records.join(' · ')}`;
}

// beat Foo (seed 2) 3-1 as seed 9 at Tournament, with the VOD when the TO added one
export function upsetLine({ set, me, them, won }) {
  const score = scoreText(me, them) === 'vs' ? '' : ` ${scoreText(me, them)}`;
  const where = `${setLink(set)}${vodLink(set)}`;
  return won
    ? t`beat ${bold(them.name)} (seed ${them.seed})${score} as seed ${me.seed} at ${where}`
    : t`lost to ${bold(them.name)} (seed ${them.seed})${score} as seed ${me.seed} at ${where}`;
}

// how big an upset the set was, whichever way it went
const upsetSize = ({ won, me, them }) => (won ? upsetFactor(me, them) : upsetFactor(them, me));

// the upsets they won and the ones they lost to, biggest first. ties go to the newest
function upsetsOf(played) {
  const upsets = played.filter((result) => upsetSize(result) > 0).sort((x, y) => upsetSize(y) - upsetSize(x));
  return { wins: upsets.filter(({ won }) => won), losses: upsets.filter(({ won }) => !won) };
}

export function biggestUpsets(played) {
  const { wins, losses } = upsetsOf(played);
  return { win: wins[0], loss: losses[0] };
}

// the finishes and upsets behind the numbers. doubles has its own lines, which name the partner
export function resultSections(lines, entered, played, { finishLine = placementLine, setLine = upsetLine } = {}) {
  // one per event, a bracket reset in grands is the same upset twice
  const top = (upsets) => upsets
    .filter((result, i) => upsets.findIndex((other) => other.set.event.slug === result.set.event.slug) === i)
    .slice(0, UPSETS_SHOWN)
    .map((result) => `${setLine(result)} · <t:${result.set.completedAt}:d>`);
  const { wins, losses } = upsetsOf(played);
  section(lines, t('Best finishes'), sized(entered).sort(byFinish).slice(0, EVENTS_SHOWN).map((entry) => finishLine(entry)));
  section(lines, t('Latest events'), entered.slice(0, EVENTS_SHOWN).map((entry) => finishLine(entry)));
  section(lines, t('Biggest wins'), top(wins));
  section(lines, t('Toughest losses'), top(losses));
}

// events entered and set record, grouped by game or year
export function breakdown(entered, played, eventKey, setKey) {
  const groups = new Map();
  const group = (key) => {
    if (!groups.has(key)) groups.set(key, { key, events: [], wins: 0, losses: 0 });
    return groups.get(key);
  };
  for (const entry of entered) group(eventKey(entry.event)).events.push(entry);
  for (const { set, won } of played) group(setKey(set))[won ? 'wins' : 'losses']++;
  return [...groups.values()];
}

// Ultimate · 180 events · won 3 · sets 420-300 (58%)
export function breakdownLine({ key, events, wins, losses }) {
  const parts = [`**${escapeMarkdown(String(key))}**`];
  if (events.length) parts.push(count(events.length, 'event'));
  const firsts = events.filter(({ placement }) => placement === 1).length;
  const best = bestFinish(events);
  if (firsts) parts.push(t`won ${firsts}`);
  else if (best) parts.push(t`best ${ordinal(best.placement)} of ${best.event.numEntrants}`);
  if (wins + losses) parts.push(t`sets ${winLoss(wins, losses)}`);
  return parts.join(' · ');
}

// the numbers card of a whole history. setWord is what one of their sets is called, partners how many people they
// teamed with, and note a small line for the filters it ran with
export function addOverview(embed, events, played, { setWord, partners = 0, note = '' }) {
  const entered = events.filter(({ dq }) => !dq);
  const from = [];
  if (played.length) from.push(t`${count(played.length, setWord)} since ${`<t:${played.at(-1).set.completedAt}:D>`}`);
  if (entered.length) from.push(t`${count(entered.length, 'event')} since ${`<t:${entered.at(-1).event.startAt}:D>`}`);
  const dqs = events.length - entered.length;
  const source = dqs ? t`-# From ${listOf(from)} on start.gg, ${count(dqs, 'DQ')} left out` : t`-# From ${listOf(from)} on start.gg`;
  const latest = Math.max(played[0]?.set.completedAt ?? 0, entered[0]?.event.startAt ?? 0);
  embed.setDescription([t`Last played ${`<t:${latest}:R>`}`, source, note].filter(Boolean).join('\n'));

  const stat = (name, value) => embed.addFields({ name, value: String(value), inline: true });
  if (entered.length) stat(t('Events'), entered.length);
  if (played.length) stat(t('Sets'), recordOf(played));
  const games = gameCount(played);
  if (games.won + games.lost) stat(t('Games'), winLoss(games.won, games.lost));
  if (partners) stat(t('Partners'), partners);
  if (entered.length) {
    stat(t('1st places'), entered.filter(({ placement }) => placement === 1).length);
    stat(t('Top 3s'), entered.filter(({ placement }) => placement <= 3).length);
    stat(t('Top 8s'), topEights(entered).length);
  }
  const typical = typicalFinish(entered);
  if (typical) stat(t('Typical finish'), typical);
  const { seeded, better, worse } = againstSeed(entered);
  if (seeded) stat(t('Finish vs seed'), t`better ${percent(better, seeded)} · worse ${percent(worse, seeded)}`);
  if (played.length) {
    const streak = streaks(played);
    stat(t('Win streak'), t`best ${t('W')}${streak.best}, now ${winLetter(streak.nowWon)}${streak.now}`);
  }

  const byGame = breakdown(entered, played, gameName, (set) => gameName(set.event))
    .sort((a, b) => b.events.length - a.events.length || b.wins + b.losses - (a.wins + a.losses));
  if (byGame.length > 1) embed.addFields({ name: t('By game'), value: byGame.slice(0, GAMES_SHOWN).map(breakdownLine).join('\n') });
}

// everyone they've played with the record against each, most played first. crew is who's tracked
export function opponentsOf(played, players) {
  const tracked = new Map(Object.values(players).map((each) => [each.playerId, each]));
  const opponents = new Map();
  for (const { them, won } of played) {
    // no start.gg account means no id, so those go by name
    const id = them.playerIds[0] ?? them.name;
    if (!opponents.has(id)) opponents.set(id, { id, name: tracked.get(id)?.tag ?? them.name, crew: tracked.has(id), wins: 0, losses: 0 });
    opponents.get(id)[won ? 'wins' : 'losses']++;
  }
  // sort is stable and sets are newest first, so ties go to who they played last
  return [...opponents.values()].sort((a, b) => b.wins + b.losses - (a.wins + a.losses));
}

// Foo 3-1, a line each. a field holds 1024 characters, and custom team names can be long
export function recordField(name, records) {
  const lines = records.slice(0, OPPONENTS_SHOWN).map((each) => `${bold(each.name)} ${each.wins}-${each.losses}`);
  return { name, value: split(lines, 1024)[0].join('\n'), inline: true };
}
