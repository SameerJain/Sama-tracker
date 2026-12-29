import { EmbedBuilder } from 'discord.js';
import { startggUrl } from '../startgg/index.js';
import { readCode } from '../slippi/shared.js';
import { secondsNow } from '../time.js';
import {
  STARTGG_FOOTER, MAJOR_UPSET, baseEmbed, colors, linkSafe, linkTo, scoreText, setUrl, t, thumbnail, twitchUrl, upsetFactor,
} from './shared.js';
import { tournamentEmbed } from './tournaments.js';
import { escapeMarkdown, linkText } from '../format.js';

// the cards that post while a tournament runs: match calls, next opponents, stream alerts and set results,
// and the ones that head their threads

const findTracked = (side, players) => Object.values(players).find((player) => side.playerIds.includes(player.playerId));

// me is the tracked side, whose player's picture goes on the card. with nobody tracked it's the second side
function trackedFirst({ sides: [a, b] }, players) {
  const trackedA = findTracked(a, players);
  return trackedA ? { me: a, them: b, player: trackedA } : { me: b, them: a, player: findTracked(b, players) };
}

function setEmbed(set, color, player, { author = true } = {}) {
  const { round, event } = set;
  const { tournament } = event;
  const game = event.videogame?.displayName;
  const embed = baseEmbed(color, game ? `${STARTGG_FOOTER} · ${game}` : undefined)
    .setDescription(`${round ? `**${round}** · ` : ''}${escapeMarkdown(event.name)}\n${linkTo(tournament)}`);
  if (player && author) embed.setAuthor({ name: player.tag, iconURL: player.image, url: startggUrl(player.slug) });
  // the player's picture big when the tournament has none
  return thumbnail(embed, tournament.images?.[0]?.url ?? player?.image);
}

// heads a /t-o auto-posts threads thread in the channel. tournament is the one sets carry under event
export function tournamentThread(tournament) {
  return tournamentEmbed(colors.thread, t('Tournament thread'), tournament)
    .setDescription(t('Set results, stream alerts, match calls and next opponents from this tournament go in the thread.'));
}

// heads one event's thread with /t-o auto-posts threads set to one per event
export function eventThread(event) {
  const game = event.videogame ? ` · ${event.videogame.displayName}` : '';
  const goesHere = t('Set results, stream alerts, match calls and next opponents from this event go in the thread.');
  return tournamentEmbed(colors.thread, t('Event thread'), event.tournament)
    .setDescription(`**${escapeMarkdown(event.name)}**${game}\n${goesHere}`);
}

export function onStream(set, players) {
  const { me, them, player } = trackedFirst(set, players);
  const { streamName: name, streamSource: source } = set.stream ?? {};
  const twitch = name && source === 'TWITCH' ? twitchUrl(name) : null;
  const card = setEmbed(set, colors.stream, player, { author: false })
    .setTitle(t`Stream alert · ${escapeMarkdown(me.name)} vs ${escapeMarkdown(them.name)}`)
    .setURL(twitch ?? setUrl(set));
  if (name) card.addFields({ name: t('Watch'), value: twitch ? `[twitch.tv/${linkText(name)}](${twitch})` : escapeMarkdown(name) });
  return card;
}

// the station when the TO set one, for match calls, next opponent cards and /run
export const stationText = (set) => (set.station ? t` · **${t('Station')} ${set.station}**` : '');

// start.gg fills startAt from the round's schedule when the set has none, so a time already gone by is the
// pool's start and gets left out. discord shows it in each viewer's own timezone
export const startText = (set, now) => (set.startAt > now ? ` · <t:${set.startAt}:t>` : '');

// tacked onto the round and event line of a set card
function onFirstLine(card, extra) {
  const [first, ...rest] = card.data.description.split('\n');
  return card.setDescription([`${first}${extra}`, ...rest].join('\n'));
}

// a called set for someone with match call pings on. both sides can be tracked, still one card.
// doubles shows the team names the way start.gg reports them
export function matchCall(set, players) {
  const { me, them, player } = trackedFirst(set, players);
  const card = setEmbed(set, colors.live, player)
    .setTitle(t`Match call · ${escapeMarkdown(me.name)} vs ${escapeMarkdown(them.name)}`)
    .setURL(setUrl(set));
  onFirstLine(card, stationText(set));
  const codes = connectCodes(me, them);
  return codes ? card.setDescription(`${card.data.description}\n${t`**Connect codes:** ${codes}`}`) : card;
}

// the slippi connect codes from each side's netplay registration, so they can add each other without opening
// start.gg. typed by hand, so only ones that read as codes
function connectCodes(...sides) {
  return sides
    .map((side) => [side, (side.codes ?? []).map(readCode).filter(Boolean)])
    .filter(([, codes]) => codes.length)
    .map(([side, codes]) => `${escapeMarkdown(side.name)} ${codes.map((code) => `\`${code}\``).join(' ')}`)
    .join(' · ');
}

// a set with both players known that hasn't started, for /notification-settings next and tracked tournaments.
// with nobody tracked in it the sides stay in start.gg's order
export function nextOpponent(set, players, now = secondsNow()) {
  const { me, them, player } = trackedFirst(set, players);
  const [first, second] = player ? [me, them] : set.sides;
  const card = setEmbed(set, colors.live, player)
    .setTitle(t`Next opponent · ${escapeMarkdown(first.name)} vs ${escapeMarkdown(second.name)}`)
    .setURL(setUrl(set));
  return onFirstLine(card, `${stationText(set)}${startText(set, now)}`);
}

// the winner goes on the left with the W and the loser on the right with the L, whoever is tracked.
// colorPlayers are whose wins and losses the colors go by, the saved list when /t-o saved-list narrows colors to it
export function setResult(set, players, { setColors = false, colorPlayers = players } = {}) {
  const [a, b] = set.sides;
  const [winner, loser] = b.id === set.winnerId ? [b, a] : [a, b];
  const color = setColors ? resultColor(findTracked(winner, colorPlayers), findTracked(loser, colorPlayers)) : colors.setDefault;
  // no author, the title already names both sides. the thumbnail still falls back to the tracked player's picture
  const embed = setEmbed(set, color, findTracked(winner, players) ?? findTracked(loser, players), { author: false })
    .setTitle(t`Set result · ${t('W')} · ${escapeMarkdown(winner.name)} ${scoreText(winner, loser)} ${escapeMarkdown(loser.name)} · ${t('L')}`)
    .setURL(setUrl(set))
    .setTimestamp(set.completedAt * 1000);
  // DQ wins aren't upsets
  if (scoreText(winner, loser) !== 'DQ' && upsetFactor(winner, loser) >= MAJOR_UPSET) {
    embed.setDescription(`${t`**Major upset** · seed ${winner.seed} beat seed ${loser.seed}`}\n${embed.data.description}`);
  }

  const characters = [winner, loser].filter((side) => side.characters.length)
    .map((side) => `${escapeMarkdown(side.name)}: ${side.characters.map(escapeMarkdown).join(', ')}`);
  if (characters.length) embed.addFields({ name: t('Characters'), value: characters.join('\n') });
  if (set.vod) embed.addFields({ name: t('VOD'), value: `[${t('Watch the VOD')}](${linkSafe(set.vod)})` });
  return embed;
}

// green when someone tracked won, red when they lost, gold when two tracked players met,
// blue when nobody tracked played
function resultColor(winner, loser) {
  if (winner && loser) return colors.clash;
  if (winner) return colors.win;
  return loser ? colors.loss : colors.setDefault;
}

// a set result card edited in after the TO changed the winner or score, or reported a reset set again
export function correctedResult(set, players, options) {
  const embed = setResult(set, players, options);
  return embed.setDescription(`${t('**Corrected by TO**')}\n${embed.data.description}`);
}

// a set result card the TO reset or deleted after it went out. posted is the card as discord has it, kept
// as it was with the result marked, since start.gg no longer has the result to build it from
export function resetResult(posted) {
  const embed = EmbedBuilder.from(posted).setColor(colors.reset);
  const prefix = t('Reset by TO');
  if (posted.title && !posted.title.startsWith(prefix)) embed.setTitle(`${prefix} · ${posted.title}`.slice(0, 256));
  const note = t('-# The TO reset this set on start.gg. This card changes if it\'s reported again within an hour of the first result');
  return embed.setDescription(`${posted.description ?? ''}\n${note}`.trim());
}
