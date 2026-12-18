import * as startgg from '../startgg.js';
import * as embeds from '../embeds/index.js';
import * as espn from '../espn.js';
import * as slippi from '../slippi.js';
import { state, save } from '../store.js';
import { t } from '../i18n.js';
import { listOnly, messageSettings, playersFor, resultColors, savedList, savedPlayers } from '../message-settings.js';
import { weeklyPeriod } from '../reports.js';
import { rememberAccounts } from '../accounts.js';
import { linkedPlayer } from '../commands/shared.js';
import { findRegRole } from '../commands/to.js';
import { cantMakeEvents, ensureDiscordEvent, syncDiscordEvents } from '../discord-events.js';
import {
  CATCH_UP_HOURS, crewOf, eventsOf, mentions, mentionable, regDeadline, regReminderSchedule, secondsNow, sendPinging,
} from '../tracker/shared.js';
import { weeklyRows } from '../tracker/recap.js';
import { keptPromises } from '../commands/history.js';
import { tournamentPosts } from '../tracker/threads.js';
import { h2hRow, rememberButton } from '../tracker/buttons.js';

// the web view's Force buttons: send the last automatic post of a kind again, now, in the channel it
// normally goes to. the kind's switch, schedule and sent markers don't hold it back, and reposting
// doesn't consume them either, except the weekly posts, which mark their week sent like the scheduled
// run would. a kind that never went out here, like one that's always been off, uses the latest set or tournament
// it could have posted. with none of those either, the page shows why and nothing goes out

const nothing = (why) => new Error(`Nothing to post. ${why}`);

async function sendBatches(channel, cards) {
  const batches = embeds.messages(cards);
  for (const batch of batches) await channel.send({ embeds: batch, allowedMentions: { parse: [] } });
  return batches.length;
}

async function setById(id) {
  const sets = await startgg.getSetsById([id]);
  return sets.get(id) ?? sets.get(String(id));
}

// who pinged for a set, from a /notification-settings list
function pingIds(set, discordIds) {
  const ids = [];
  for (const discordId of discordIds) {
    const player = linkedPlayer(discordId);
    if (player?.playerId && set.sides.some((side) => side.playerIds.includes(player.playerId))) ids.push(discordId);
  }
  return [...new Set(ids)];
}

function peopleIn(discordIds) {
  const people = { ...state.players };
  for (const discordId of discordIds) {
    const player = linkedPlayer(discordId);
    if (player?.userId) people[player.userId] = player;
  }
  return people;
}

// the latest finished set any tracked player was in, looking further back only when there's nothing newer
async function lastSet(fits = () => true) {
  const playerIds = Object.values(state.players).map((player) => player.playerId);
  for (const days of playerIds.length ? [7, 90, 365] : []) {
    const sets = await startgg.getSets(playerIds, { since: secondsNow() - days * 86400, perPage: 40 });
    const [set] = sets.filter((each) => each.completedAt && fits(each)).sort((a, b) => b.completedAt - a.completedAt);
    if (set) return set;
  }
  throw nothing('No tracked player has a set like that in the last year.');
}

async function forceSet(channel) {
  const set = await lastSet();
  await tournamentPosts(set, channel).send({ embeds: embeds.withImage([embeds.setResult(set, state.players, resultColors())]) });
  return 1;
}

async function forceStream(channel) {
  const id = state.streamed.at(-1);
  const saved = id != null && await setById(id);
  const set = saved || await lastSet((each) => each.stream);
  const components = h2hRow(set);
  const ids = saved ? pingIds(set, state.streamPings) : [];
  const sent = await sendPinging(tournamentPosts(set, channel), () => true, ids, t('on stream'), embeds.onStream(set, state.players), components);
  rememberButton(sent, set, components);
  return 1;
}

async function forceCall(channel) {
  const watched = state.callPosts.at(-1);
  const id = watched?.setId ?? state.called.at(-1);
  const saved = id != null && await setById(id);
  const set = saved || await lastSet();
  const ids = saved ? (watched?.discordIds?.length ? watched.discordIds : pingIds(set, state.callPings)).filter(mentionable) : [];
  const text = set.station ? t`You're up - Station ${set.station}` : t('You\'re up');
  const components = h2hRow(set);
  const sent = await tournamentPosts(set, channel).send({
    content: ids.length ? `${mentions(ids)} ${text}` : undefined,
    embeds: embeds.withImage([embeds.matchCall(set, peopleIn(ids))]),
    components,
    allowedMentions: { users: ids },
  });
  rememberButton(sent, set, components);
  return 1;
}

async function forceNext(channel) {
  // the cards are only followed for an hour. after that the pairing's key still starts with its set
  const watched = state.nextPosts.at(-1);
  const id = watched?.setId ?? state.nextPosted.at(-1)?.split(':')[0];
  const set = (id && await setById(id)) || await lastSet();
  const ids = (watched?.discordIds ?? []).filter(mentionable);
  const components = h2hRow(set);
  const sent = await sendPinging(tournamentPosts(set, channel), () => true, ids, t('Next opponent'), embeds.nextOpponent(set, peopleIn(ids)), components);
  rememberButton(sent, set, components);
  return 1;
}

async function forceStarting(channel) {
  const tournament = Object.values(state.tournaments)
    .filter((each) => each.rollCallPosted || (each.startAt <= secondsNow() && each.entries?.length))
    .sort((a, b) => b.startAt - a.startAt)[0];
  if (!tournament) throw nothing('No tournament your players entered has started yet.');
  return sendBatches(channel, embeds.rollCall({ ...tournament, entries: tournament.entries ?? [] }, crewOf(tournament), []));
}

// the most recent tournament whose results went out
function finishedTournament() {
  const tournament = Object.values(state.tournaments)
    .filter((each) => each.resultsPosted)
    .sort((a, b) => (b.endAt ?? b.startAt ?? 0) - (a.endAt ?? a.startAt ?? 0))[0];
  if (!tournament) throw nothing('No tournament your players entered has finished yet.');
  return tournament;
}

function finishedEntries(tournament) {
  return (tournament.entries ?? []).filter((entry) => entry.started);
}

async function forcePlacements(channel) {
  const tournament = finishedTournament();
  const entries = finishedEntries(tournament);
  const cards = listOnly('placements')
    ? embeds.results({ ...tournament, entries, notableUpsets: (tournament.notableUpsets ?? []).filter((upset) => playersFor('placements')[upset.winnerUserId]) }, playersFor('placements'))
    : embeds.results({ ...tournament, entries }, crewOf(tournament));
  return sendBatches(channel, cards);
}

async function forceSavedResults(channel) {
  const tournament = finishedTournament();
  const players = savedPlayers();
  if (!Object.keys(players).length) throw nothing('The saved list is empty. Add players to it first.');
  return sendBatches(channel, embeds.savedResults({ ...tournament, entries: finishedEntries(tournament) }, players, savedList().name));
}

async function forceTopEight(channel) {
  const tournament = finishedTournament();
  const scope = [...new Map(eventsOf(tournament).filter((entry) => entry.started && entry.eventId).map((entry) => [entry.eventId, entry])).values()];
  const standings = scope.length ? await startgg.getTopEight(scope.map((entry) => entry.eventId)) : new Map();
  const events = scope.filter((entry) => standings.has(entry.eventId)).map((entry) => ({ ...entry, ...standings.get(entry.eventId) }));
  if (!events.length) throw nothing('start.gg has no standings for the last tournament.');
  return sendBatches(channel, embeds.topEight(tournament, events));
}

// the next registration reminder, without advancing the schedule it counts by
async function forceRegistration(channel) {
  const now = secondsNow();
  // tracked ones first, then any your players entered
  const coming = Object.values(state.tournaments).filter((each) => each.startAt > now)
    .sort((a, b) => !a.tracked - !b.tracked || regDeadline(a) - regDeadline(b));
  let tournament;
  let latest;
  for (const each of coming) {
    const found = await startgg.getRegistration(each.slug);
    if (!found?.isRegistrationOpen || regDeadline(found) <= now) continue;
    tournament = each;
    latest = found;
    break;
  }
  if (!latest) throw nothing('No tournament coming up has registration open.');
  const deadline = regDeadline(latest);
  const lastCall = (tournament.reminder?.next ?? 0) >= regReminderSchedule().length - 1;
  const text = lastCall ? t('last call') : t('registration reminder');
  const card = embeds.regReminder(latest, deadline, lastCall);
  const role = channel?.guild && findRegRole(channel.guild);
  if (role && (state.regPings.length || state.regRole === role.id)) {
    await channel.send({ content: `<@&${role.id}> ${text}`, embeds: embeds.withImage([card]), allowedMentions: { roles: [role.id] } });
  } else if (!role) {
    const participants = await startgg.getParticipants(latest.id);
    rememberAccounts(participants);
    const registered = new Set(participants.map((participant) => participant.discordId));
    await sendPinging(channel, () => true, state.regPings.filter((id) => !registered.has(id)), text, card);
  } else {
    await channel.send({ embeds: embeds.withImage([card]), allowedMentions: { parse: [] } });
  }
  return 1;
}

async function forceEvents(guild) {
  const cant = cantMakeEvents(guild);
  if (cant) throw new Error(cant);
  const now = secondsNow();
  let made = 0;
  const waiting = Object.values(state.tournaments).filter((each) => each.tracked && !state.discordEvents[each.id] && each.startAt > now);
  for (const tournament of waiting) {
    const found = await startgg.getRegistrationById(tournament.id);
    if (!found || !(found.startAt > now)) continue;
    const { error } = await ensureDiscordEvent(found, guild);
    if (error) console.error(`discord event for ${tournament.name ?? tournament.id}: ${error}`);
    else made++;
  }
  await syncDiscordEvents(guild);
  save();
  if (!made) throw nothing('No tracked tournament coming up is missing its Discord event.');
  return made;
}

async function forceSlippi(channel) {
  const abovePending = (rank) => slippi.RANKS.indexOf(rank) > slippi.RANKS.indexOf('Pending');
  // someone at their peak first, since that's what the post is for
  const entry = Object.values(state.slippi)
    .filter((each) => abovePending(each.rank))
    .sort((a, b) => (b.rank === b.peak) - (a.rank === a.peak) || (b.checkedAt ?? 0) - (a.checkedAt ?? 0))[0];
  if (!entry) throw nothing('Nobody on the Slippi watchlist is ranked this season.');
  const before = { ...entry, rank: 'Pending', rating: null };
  await channel.send({ embeds: [embeds.rankChange(entry, before, state.players)], files: [slippi.rankImage(entry.rank)], allowedMentions: { parse: [] } });
  return 1;
}

// the week that ended most recently. weeklyPeriod only answers within a day of the boundary it ends
// at, so walk back to that window
function lastPeriod(schedule, now = secondsNow()) {
  for (let back = 0; back <= 8 * 24; back++) {
    const period = weeklyPeriod(now - back * 3600, schedule);
    if (period) return period;
  }
}

// the boundary after now, the same walk forwards
function nextBoundary(schedule, now = secondsNow()) {
  for (let ahead = 1; ahead <= 8 * 24; ahead++) {
    const period = weeklyPeriod(now + ahead * 3600, schedule);
    if (period && period.until > now) return period.until;
  }
}

const WEEKLY = {
  recap: ['weeklyRecap', () => playersFor('recap'), (rows, period) => embeds.weeklyRecap(rows, period)],
  weekly_results: ['weeklyResults', () => state.players, (rows, period) => embeds.weeklyStandings(rows, period, t('Tracked players'))],
  saved_weekly: ['savedWeekly', savedPlayers, (rows, period) => embeds.weeklyStandings(rows, period, savedList().name || t('Saved list'))],
};

// the weekly posts look up everyone they cover, so forcing one again, or another one of the three, reuses it for a while
const weeklyLookups = keptPromises(10, 20);

async function forceWeekly(type, channel) {
  const [key, playersOf, cards] = WEEKLY[type];
  const period = lastPeriod(messageSettings());
  const players = Object.values(playersOf());
  const ids = players.map((player) => player.userId).sort().join(',');
  const rows = await weeklyLookups(`${period.until} ${ids}`, () => weeklyRows(players, period));
  if (!rows.length) throw nothing('Nobody this covers played a singles set last week.');
  const sent = await sendBatches(channel, cards(rows, period));
  state[key] = { until: period.until, sent, done: true };
  save();
  return sent;
}

async function forceUpcoming(channel) {
  const settings = messageSettings();
  const next = nextBoundary({ recapDay: settings.upcomingDay, recapTime: settings.upcomingTime, timezone: settings.timezone });
  const players = playersFor('upcoming');
  const now = secondsNow();
  const upcoming = [];
  for (const tournament of Object.values(state.tournaments)) {
    if (!(tournament.startAt >= now && tournament.startAt < next)) continue;
    const going = [...new Set((tournament.entries ?? []).map((entry) => entry.userId))].filter((id) => players[id]);
    if (going.length) upcoming.push({ tournament, players: going.map((id) => players[id]) });
  }
  if (!upcoming.length) throw nothing('None of your players are registered for anything this week.');
  upcoming.sort((a, b) => a.tournament.startAt - b.tournament.startAt);
  const sent = await sendBatches(channel, embeds.weeklyUpcoming(upcoming, { next }));
  state.weeklyUpcoming = { until: next - 7 * 86400 };
  save();
  return sent;
}

// the latest final, posted again like the scheduled one, and marked sent so it doesn't go twice
async function forceFinal(team, channel) {
  const { finals } = await espn.getScheduleState(team);
  const game = finals.at(-1);
  if (!game) throw nothing('ESPN has no final score for them this season.');
  let details;
  try {
    details = await espn.getDetails(team, game.id);
  } catch (err) {
    console.error(`${team} details for ${game.id} failed:`, err.message);
  }
  await channel.send({ embeds: embeds.withImage([embeds.gameFinal(team, game, details)]), allowedMentions: { parse: [] } });
  if (!state[`${team}Sent`].includes(game.id)) {
    state[`${team}Sent`].push(game.id);
    save();
  }
  return 1;
}

async function forceUpdate(channel) {
  if (!state.deploy?.id) throw nothing('This version of the bot wasn\'t deployed by Railway.');
  await channel.send({ embeds: embeds.withImage([embeds.deployUpdate(state.deploy, null, CATCH_UP_HOURS)]), allowedMentions: { parse: [] } });
  return 1;
}

export async function forcePost(type, guild, channel) {
  switch (type) {
    case 'sets': return forceSet(channel);
    case 'streams': return forceStream(channel);
    case 'calls': return forceCall(channel);
    case 'next': return forceNext(channel);
    case 'starting': return forceStarting(channel);
    case 'placements': return forcePlacements(channel);
    case 'saved_results': return forceSavedResults(channel);
    case 'top8': return forceTopEight(channel);
    case 'registration': return forceRegistration(channel);
    case 'events': return forceEvents(guild);
    case 'slippi': return forceSlippi(channel);
    case 'recap':
    case 'weekly_results':
    case 'saved_weekly': return forceWeekly(type, channel);
    case 'upcoming': return forceUpcoming(channel);
    case 'bills': return forceFinal('bills', channel);
    case 'sabres': return forceFinal('sabres', channel);
    case 'updates':
    case 'archive_updates': return forceUpdate(channel);
    default: throw new Error(`unknown post ${type}`);
  }
}
