import { fromSide, startggUrl } from '../startgg/index.js';
import { secondsNow } from '../time.js';
import { baseEmbed, colors, count, medal, ordinal, scoreText, setUrl, shortRecord, t, thumbnail, vodLink, winLetter, withLines } from './shared.js';
import { startText, stationText } from './sets.js';
import { eventTitle, tournamentEmbed } from './tournaments.js';
import { escapeMarkdown, linkText } from '../format.js';

// start.gg set states that are still to be played, the one that needs them soonest first:
// in progress, called, queued, ready, then waiting
const UP_NEXT = [2, 6, 7, 4, 1];

const NEXT_TEXT = { 2: 'playing vs', 6: 'called vs', 7: 'queued vs', 4: 'ready vs', 1: 'next vs' };

const roundText = (set) => (set.round ? ` · [${linkText(set.round)}](${setUrl(set)})` : '');

// where a run in one event stands. rank sorts the events by how soon they need them
function runStatus(player, { entry, sets }) {
  const mySide = (set) => fromSide(set, player.playerId);
  const played = sets.filter((set) => set.state === 3 && set.winnerId)
    .sort((a, b) => a.completedAt - b.completedAt).map(mySide).filter(Boolean);
  const finished = entry.done || entry.final || entry.dq;
  const pending = finished ? [] : sets.filter((set) => UP_NEXT.includes(set.state))
    .sort((a, b) => UP_NEXT.indexOf(a.state) - UP_NEXT.indexOf(b.state));
  const next = pending.map(mySide).find(Boolean);
  let rank = UP_NEXT.length;
  if (next) rank = UP_NEXT.indexOf(next.set.state);
  else if (!entry.started) rank += 1;
  else if (finished) rank += 2;
  return { entry, played, finished, next, rank };
}

const runStatuses = (player, runs) => runs.map((each) => runStatus(player, each)).sort((a, b) => a.rank - b.rank);

// called vs **Foo** · Winners Round 2 · **Station 4**
function nextText({ set, them }, now) {
  const time = set.state === 2 ? '' : startText(set, now);
  return `${t(NEXT_TEXT[set.state])} **${escapeMarkdown(them.name)}**${roundText(set)}${stationText(set)}${time}`;
}

function statusText({ entry, finished }) {
  if (entry.dq) return t('Disqualified');
  if (finished && !entry.placement) return t('Finished, placement pending');
  if (finished) return t`Finished ${medal(entry.placement)}${ordinal(entry.placement)}${entry.entrants ? t` of ${entry.entrants}` : ''}`;
  if (!entry.started) return t('Hasn\'t started yet');
  return t('Still in the bracket');
}

// the overview says what's next for the ones still going
function overviewText(status, now) {
  if (status.finished || !status.entry.started) return statusText(status).replace(/^./, (letter) => letter.toLowerCase());
  return status.next ? nextText(status.next, now) : t('waiting for the next opponent');
}

// one event's sets so far and what's next. completed sets link their VOD when the TO added one
function runLines(status, now) {
  const lines = [statusText(status), ''];
  for (const { set, me, them, won } of status.played) {
    lines.push(t`**${winLetter(won)}** ${scoreText(me, them)} vs **${escapeMarkdown(them.name)}**${roundText(set)}${vodLink(set)}`);
  }
  if (!status.played.length && status.entry.started) lines.push(t('No completed sets reported yet.'));
  if (status.finished || !status.entry.started) return lines;
  lines.push('', status.next ? t`**Next:** ${nextText(status.next, now)}` : t('Next opponent has not been assigned yet.'));
  return lines;
}

// runs is { entry, sets } for each event they're in at the tournament. someone in several brackets goes back
// and forth between them, so those get a card up top with the one that needs them soonest first
export function run(player, tournament, runs, now = secondsNow()) {
  const statuses = runStatuses(player, runs);
  if (statuses.length === 1) {
    const [status] = statuses;
    const lines = [`**${escapeMarkdown(eventTitle(status.entry))}**`, ...runLines(status, now)];
    return withLines(tournamentEmbed(colors.live, t`${player.tag}'s run`, tournament), lines);
  }

  const overview = statuses.map((status) => {
    const record = status.played.length ? ` (${shortRecord(status.played)})` : '';
    return `**${escapeMarkdown(status.entry.event)}**${record} · ${overviewText(status, now)}`;
  });
  overview.push(t('-# The one that needs you soonest is first'));
  const cards = withLines(tournamentEmbed(colors.live, t`${player.tag}'s run · ${count(statuses.length, 'bracket')}`, tournament), overview);
  for (const status of statuses.filter(({ entry }) => entry.started)) {
    const card = baseEmbed(colors.live).setTitle(escapeMarkdown(eventTitle(status.entry))).setURL(startggUrl(status.entry.eventSlug));
    cards.push(...withLines(thumbnail(card, tournament.images?.[0]?.url), runLines(status, now)));
  }
  return cards;
}

// who they play next in each bracket, soonest first, for /run's head-to-head buttons. singles only
export function nextOpponents(player, runs) {
  return runStatuses(player, runs).map((status) => status.next)
    .filter((next) => next && next.set.sides.every((side) => side.playerIds.length === 1));
}
