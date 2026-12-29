import { EmbedBuilder } from 'discord.js';
import { startggUrl } from '../startgg/index.js';
import { secondsNow } from '../time.js';
import {
  baseEmbed, bold, colors, linkTo, mapUrl, medal, ordinal, playerLink, split, t, thumbnail, twitchUrl, venueText, withLines,
} from './shared.js';
import { escapeMarkdown, linkText } from '../format.js';

export function tournamentEmbed(color, label, tournament) {
  const embed = baseEmbed(color)
    .setAuthor({ name: label })
    .setTitle(escapeMarkdown(tournament.name))
    .setURL(startggUrl(tournament.slug));
  return thumbnail(embed, tournament.images?.[0]?.url);
}

// discord shows these in everyone's own timezone
const timeText = (seconds) => `<t:${seconds}:F> (<t:${seconds}:R>)`;

// the venue and its street address when the TO put them on start.gg, linked to a map, otherwise the city
export function locationText(tournament) {
  if (tournament.isOnline) return t('Online');
  const place = [tournament.city, tournament.addrState].filter(Boolean).join(', ');
  const venue = venueText(tournament);
  const address = tournament.venueAddress?.trim();
  if (address) return `[${linkText(venue)}](${mapUrl(address)})`;
  if (venue) return [escapeMarkdown(venue), place].filter(Boolean).join(', ');
  return place || t('Location TBA');
}

export function eventTitle(entry) {
  if (!entry.entrants) return entry.event;
  return t`${entry.event} · ${entry.entrants} entrants`;
}

function groupByEvent(tournament, players) {
  const entries = tournament.entries.filter((entry) => players[entry.userId])
    .map((entry) => ({ ...entry, player: players[entry.userId] }));
  return [...Map.groupBy(entries, (entry) => entry.eventSlug).values()];
}

// what a full Tournament starting card keeps free for streams a TO adds after it went out
const STREAMS_ROOM = 400;

// streams are the ones on its start.gg page, [{ name, source }]
// the Tournament starting post, still rollCall in the code. players is whoever /t-o auto-posts starting_list picked
export function rollCall(tournament, players, streams = []) {
  const lines = [t('**The tournament is about to start.**'), t`Starts ${timeText(tournament.startAt)}`, locationText(tournament)];
  if (streams.length) lines.push(streamsLine(streams));
  for (const entries of groupByEvent(tournament, players)) {
    lines.push('', `**${escapeMarkdown(eventTitle(entries[0]))}**`, ...entries.map((entry) => playerLink(entry.player)));
  }
  return withLines(tournamentEmbed(colors.brand, t('Tournament starting'), tournament)
    .setTitle(t`Tournament starting · ${escapeMarkdown(tournament.name)}`), lines, 4096 - STREAMS_ROOM);
}

// start.gg only says which site a stream is on, and twitch is the only one its name makes a link for
function streamText({ name, source }) {
  if (source === 'TWITCH') return `[twitch.tv/${linkText(name)}](${twitchUrl(name)})`;
  const shown = escapeMarkdown(name);
  return source ? `${shown} (${source.charAt(0)}${source.slice(1).toLowerCase()})` : shown;
}

const streamsLine = (streams) => t`**Streams:** ${streams.map(streamText).join(' · ')}`;

// a Tournament starting card as discord has it, with its streams line swapped for start.gg's latest. the line
// goes after the start time and place, the card's first three lines. one too long for the card is left out
export function withStreams(card, streams) {
  const prefix = t`**Streams:** ${''}`;
  const lines = (card.description ?? '').split('\n').filter((line) => !line.startsWith(prefix));
  const line = streams.length ? streamsLine(streams) : '';
  if (line && lines.join('\n').length + line.length < 4096) lines.splice(3, 0, line);
  return EmbedBuilder.from(card).setDescription(lines.join('\n'));
}

// start.gg tag, then their name in the server when it's different. the tag goes in bold when it heads a group
function memberName({ tag, name }, highlight = false) {
  const shown = escapeMarkdown(tag ?? name ?? t('Unknown'));
  const main = highlight ? `**${shown}**` : shown;
  if (!tag || !name || name.toLowerCase() === tag.toLowerCase()) return main;
  return `${main} (${escapeMarkdown(name)})`;
}

// /who-registered. members are the participants who are in this server, entries say what they're in.
// names, not mentions, so nobody looks called out
export function registered(tournament, members, { byEvent = false } = {}) {
  const lines = [t`**Time:** ${timeText(tournament.startAt)}`, t`**Location:** ${locationText(tournament)}`];
  const entries = tournament.entries ?? [];
  const sorted = members.toSorted((a, b) => (a.tag ?? '').localeCompare(b.tag ?? ''));
  if (!members.length) lines.push('', t('Nobody from this server yet.'));
  else lines.push(...(byEvent ? registeredByEvent(entries, sorted) : registeredByMember(entries, sorted)));
  return withLines(tournamentEmbed(colors.brand, t`Registered from this server · ${members.length}`, tournament), lines);
}

function registeredByMember(entries, members) {
  const events = Map.groupBy(entries, (entry) => entry.userId);
  return members.flatMap((member) => {
    const entered = events.get(member.userId)?.map((entry) => `- ${escapeMarkdown(entry.event)}`) ?? [];
    // one string per person so a card that runs long never splits someone from their events
    return ['', [memberName(member, true), ...entered].join('\n')];
  });
}

// the events with the most people from the server first. a person per line, since one event can be
// most of the server and too long for a single description
function registeredByEvent(entries, members) {
  const lines = [];
  const groups = [...Map.groupBy(entries, (entry) => entry.eventSlug).values()].sort((a, b) => b.length - a.length);
  for (const group of groups) {
    const userIds = new Set(group.map((entry) => entry.userId));
    const people = members.filter((member) => userIds.has(member.userId));
    const { event, entrants } = group[0];
    const name = escapeMarkdown(event);
    lines.push('', entrants ? t`**${name}** · ${people.length} of ${entrants} entrants` : t`**${name}** · ${people.length}`);
    lines.push(...people.map((member) => `- ${memberName(member)}`));
  }
  // registered without entering anything
  const entered = new Set(entries.map((entry) => entry.userId));
  const none = members.filter((member) => !entered.has(member.userId));
  if (none.length) lines.push('', t('**Not in an event**'), ...none.map((member) => `- ${memberName(member)}`));
  return lines;
}

const byPlacement = (a, b) => (a.placement ?? Infinity) - (b.placement ?? Infinity);

// a projected place is the worst they can finish, so it gets no medal
function placed({ placement, final }, name, done) {
  if (!done && !final) return t`${ordinal(placement)} ${name} (projected)`;
  return `${medal(placement)}${ordinal(placement)} ${name}`;
}

function placementText(entry) {
  const name = `${playerLink(entry.player)}${entry.dq ? ` ${t('(DQ)')}` : ''}`;
  return entry.placement ? placed(entry, name, entry.done) : `${name} ${t('(not reported)')}`;
}

// one saved-list post across all brackets, even when regular placements are off
export function savedResults(tournament, players, name) {
  const lines = [];
  for (const entries of groupByEvent(tournament, players)) {
    if (lines.length) lines.push('');
    lines.push(`**${escapeMarkdown(eventTitle(entries[0]))}**`, ...entries.sort(byPlacement).map(placementText));
  }
  if (!lines.length) return [];
  const label = t`Standings · ${name || t('Saved list')}`;
  return withLines(tournamentEmbed(colors.results, label, tournament), lines);
}

// one embed per event, best placement first. notable upset wins saved while sets posted go under the placements
export function results(tournament, players) {
  return groupByEvent(tournament, players).flatMap((entries) => {
    entries.sort(byPlacement);
    const lines = entries.map(placementText);
    const upsets = (tournament.notableUpsets ?? []).filter((upset) => upset.eventSlug === entries[0].eventSlug)
      .sort((a, b) => b.factor - a.factor).slice(0, 3).map((upset) => upsetText(upset, players));
    if (upsets.length) lines.push('', ...upsets);
    return withLines(tournamentEmbed(colors.results, t`Results · ${eventTitle(entries[0])}`, tournament)
      .setTitle(t`Tracked players' results from ${escapeMarkdown(tournament.name)}`), lines);
  });
}

// a tracked player's notable upset win. the loser links too when they're also tracked
function upsetText(upset, players) {
  const nameOf = (userId, name) => (players[userId] ? playerLink(players[userId]) : bold(name));
  const winner = nameOf(upset.winnerUserId, upset.winnerName);
  const loser = nameOf(upset.loserUserId, upset.loserName);
  const score = upset.winnerScore == null || upset.loserScore == null ? '' : ` ${upset.winnerScore}-${upset.loserScore}`;
  const round = upset.round ? ` · ${linkTo({ name: upset.round, slug: `${upset.eventSlug}/set/${upset.setId}` })}` : '';
  return t`**Notable upset:** ${winner} beat ${loser} (seed ${upset.loserSeed})${score} as seed ${upset.winnerSeed}${round}`;
}

// the event's own top 8, everyone in it whether they're tracked or not. one card per event
export function topEight(tournament, events) {
  return events.map((event) => {
    const lines = event.standings.map((standing) => placed(standing, escapeMarkdown(standing.name), event.done));
    if (!lines.length) lines.push(t('No placements reported on start.gg.'));
    else if (!event.done) lines.push(t('-# The bracket wasn\'t finished on start.gg, so unfinished placements are projected'));
    return tournamentEmbed(colors.results, t`Top 8 · ${eventTitle(event)}`, tournament)
      .setTitle(t`Top 8 from ${escapeMarkdown(tournament.name)}`)
      .setURL(startggUrl(`${event.eventSlug}/standings`))
      .setDescription(lines.join('\n'));
  });
}

// a tournament's links under when it starts, for /bracket-path and /stream_link
function linkCard(tournament, links) {
  const started = tournament.startAt <= secondsNow();
  const card = tournamentEmbed(started ? colors.live : colors.brand, started ? t('Live') : t('Starting soon'), tournament);
  return withLines(card, [t`${started ? t('Started') : t('Starts')} <t:${tournament.startAt}:R>`, '', ...links]);
}

// a link to each event's bracket. a tracked tournament gets its events at the first tournament check
export function bracket(tournament) {
  return linkCard(tournament, (tournament.events ?? []).map(({ name, slug }) => linkTo({ name, slug: `${slug}/brackets` })));
}

export function streamLinks(tournament, streams) {
  return linkCard(tournament, streams.map(streamText));
}

// a card per tournament so each one gets its own image. minimum is how many of the crew
// a tournament needs to list, for the empty answer
export function upcoming(tournaments, players, who, { minimum = 0 } = {}) {
  if (!tournaments.length) {
    return [baseEmbed(colors.brand).setTitle(t`Upcoming · ${who === 'everyone' ? t('everyone') : escapeMarkdown(who)}`).setDescription(nothingUpcoming(who, minimum))];
  }
  const now = secondsNow();
  const more = tournaments.length > 10 ? t` · next 10 of ${tournaments.length}` : '';
  return tournaments.slice(0, 10).map((tournament) => {
    const live = tournament.startAt <= now;
    return upcomingCard(tournament, players, t`${live ? t('Live') : t('Upcoming')} · ${who === 'everyone' ? t('everyone') : who}${more}`, live ? colors.live : colors.brand);
  });
}

function nothingUpcoming(who, minimum) {
  if (who === 'everyone') {
    return minimum > 1
      ? t`No upcoming tournament has ${minimum} or more tracked players registered yet.`
      : t('Nobody is registered for anything yet.');
  }
  const name = escapeMarkdown(who);
  return minimum > 1
    ? t`${name} has no upcoming tournament with ${minimum} or more tracked players registered yet.`
    : t`${name} isn't registered for anything yet.`;
}

function upcomingCard(tournament, players, label, color) {
  const entriesByUser = Map.groupBy(tournament.entries, (entry) => entry.userId);
  const lines = [
    t`**Time:** ${timeText(tournament.startAt)}`,
    t`**Location:** ${locationText(tournament)}`,
    // what will post from it, which is the difference people miss: a tracked tournament posts every set
    tournament.tracked ? t('**Posts:** every set, it\'s tracked') : t('**Posts:** only tracked players\' sets, it isn\'t tracked'),
    // a tracked tournament shows before anyone from the crew signs up
    entriesByUser.size ? t('**Players:**') : t('No tracked players have registered yet.'),
  ];
  for (const [userId, entries] of entriesByUser) {
    lines.push(`${playerLink(players[userId])}: ${entries.map((entry) => escapeMarkdown(entry.event)).join(', ')}`);
  }

  // a card per tournament, so a big one gets cut off instead of carrying on
  const [shown, ...rest] = split(lines, 4000);
  const hidden = rest.flat().length;
  if (hidden) shown.push(t`-# and ${hidden} more`);
  return tournamentEmbed(color, label, tournament).setDescription(shown.join('\n'));
}
