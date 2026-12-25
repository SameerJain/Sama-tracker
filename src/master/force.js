import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import * as espn from '../fun/espn.js';
import * as slippi from '../slippi/index.js';
import { state, save } from '../store.js';
import { messageSettings, savedPlayers } from '../message-settings.js';
import { weeklyPeriod } from '../stats/reports.js';
import { cantMakeEvents, syncDiscordEvents } from '../discord-events.js';
import { keptPromises } from '../commands/lookup-cache.js';
import { DAY, secondsNow } from '../time.js';
import { matchCall } from '../tracker/calls.js';
import { nextOpponent } from '../tracker/next.js';
import { linkedTo, pingIds, playingIn, sendAlert } from '../tracker/pings.js';
import { WEEKLY_POSTS, comingUp, upcomingSchedule, weeklyRows } from '../tracker/recap.js';
import { regReminderSchedule, sendRegReminder } from '../tracker/reminders.js';
import { placementCards, savedCards, startedEntries, topEightEvents } from '../tracker/results.js';
import { crewOf, eventsOf, regDeadline } from '../tracker/saved-tournament.js';
import { sendCard, sendCards, sendQuietly } from '../tracker/posts.js';
import { sendResult } from '../tracker/sets.js';
import { CATCH_UP_HOURS } from '../tracker/shared.js';
import { above } from '../tracker/slippi.js';
import { finalCard } from '../tracker/sports.js';
import { streamAlert } from '../tracker/streams.js';
import { addDiscordEvent, withoutEvent } from '../tracker/tournaments.js';

// the web view's Force buttons: send the last automatic post of a kind again, now, in the channel it
// normally goes to. the kind's switch, schedule and sent markers don't hold it back, and reposting
// doesn't consume them either, except the weekly posts, which mark their week sent like the scheduled
// run would. a kind that never went out here, like one that's always been off, uses the latest set or tournament
// it could have posted. with none of those either, the page shows why and nothing goes out

// the only errors here that are written for whoever pressed the button
export class CantPost extends Error {}
const nothing = (why) => new CantPost(`Nothing to post. ${why}`);

// the latest finished set any tracked player was in, looking further back only when there's nothing newer
async function lastSet(fits = () => true) {
  const playerIds = Object.values(state.players).map((player) => player.playerId);
  for (const days of playerIds.length ? [7, 90, 365] : []) {
    const sets = await startgg.getSets(playerIds, { since: secondsNow() - days * DAY, perPage: 40 });
    const [set] = sets.filter((each) => each.completedAt && fits(each)).sort((a, b) => b.completedAt - a.completedAt);
    if (set) return set;
  }
  throw nothing('No tracked player has a set like that in the last year.');
}

// an alert about the last set it went out for, pinging the same people. any other set pings nobody
async function sendAgain(channel, setId, { alert, pinged, fits }) {
  const saved = setId && (await startgg.getSetsById([setId])).get(setId);
  const set = saved || await lastSet(fits);
  const ids = saved ? pinged(set) : [];
  await sendAlert(channel, set, ids, alert(set, linkedTo(ids)));
}

const inSet = (set, discordIds) => pingIds(playingIn(set, linkedTo(discordIds)));

function forceStream(channel) {
  return sendAgain(channel, state.streamed.at(-1), {
    alert: streamAlert, pinged: (set) => inSet(set, state.streamPings), fits: (set) => set.stream,
  });
}

function forceCall(channel) {
  const watched = state.callPosts.at(-1);
  return sendAgain(channel, watched?.setId ?? state.called.at(-1), {
    alert: matchCall, pinged: (set) => (watched?.discordIds.length ? watched.discordIds : inSet(set, state.callPings)),
  });
}

function forceNext(channel) {
  // the cards are only followed for an hour. after that the pairing's key still starts with its set
  const watched = state.nextPosts.at(-1);
  return sendAgain(channel, watched?.setId ?? state.nextPosted.at(-1)?.split(':')[0], {
    alert: nextOpponent, pinged: () => watched?.discordIds ?? [],
  });
}

// the saved tournament that sorts last by at, leaving out ones parked on the website
const latest = (fits, at) => Object.values(state.tournaments).filter((each) => !each.archivedAt && fits(each)).sort((a, b) => at(b) - at(a))[0];

function forceStarting(channel) {
  const started = (each) => each.rollCallPosted || (each.startAt <= secondsNow() && each.entries?.length);
  const tournament = latest(started, (each) => each.startAt);
  if (!tournament) throw nothing('No tournament your players entered has started yet.');
  return sendCards(channel, embeds.rollCall(tournament, crewOf(tournament), []));
}

// the most recent tournament whose results went out
function finishedTournament() {
  const tournament = latest((each) => each.resultsPosted, (each) => each.endAt ?? each.startAt ?? 0);
  if (!tournament) throw nothing('No tournament your players entered has finished yet.');
  return tournament;
}

function forcePlacements(channel) {
  const tournament = finishedTournament();
  return sendCards(channel, placementCards(tournament, startedEntries(tournament)));
}

function forceSavedResults(channel) {
  const tournament = finishedTournament();
  if (!Object.keys(savedPlayers()).length) throw nothing('The saved list is empty. Add players to it first.');
  return sendCards(channel, savedCards(tournament, startedEntries(tournament)));
}

async function forceTopEight(channel) {
  const tournament = finishedTournament();
  const events = await topEightEvents(eventsOf(tournament));
  if (!events.length) throw nothing('start.gg has no standings for the last tournament.');
  return sendCards(channel, embeds.topEight(tournament, events));
}

// the next registration reminder, without advancing the schedule it counts by. tracked tournaments first, then any
// your players entered
async function forceRegistration(channel) {
  const now = secondsNow();
  const coming = Object.values(state.tournaments).filter((each) => !each.archivedAt && each.startAt > now)
    .sort((a, b) => !a.tracked - !b.tracked || regDeadline(a) - regDeadline(b));
  for (const { slug, reminder } of coming) {
    const registration = await startgg.getRegistration(slug);
    if (!registration?.isRegistrationOpen || regDeadline(registration) <= now) continue;
    const lastCall = (reminder?.next ?? 0) >= regReminderSchedule().length - 1;
    return sendRegReminder(channel, registration, lastCall, () => true);
  }
  throw nothing('No tournament coming up has registration open.');
}

async function forceEvents(channel, guild) {
  const cant = cantMakeEvents(guild);
  if (cant) throw new CantPost(cant);
  const made = [];
  for (const tournament of withoutEvent()) if (await addDiscordEvent(tournament, guild)) made.push(tournament);
  await syncDiscordEvents(guild);
  save();
  if (!made.length) throw nothing('No tracked tournament coming up is missing its Discord event.');
  return made;
}

function forceSlippi(channel) {
  // someone at their peak first, since that's what the post is for
  const [entry] = Object.values(state.slippi).filter((each) => above(each.rank, 'Pending'))
    .sort((a, b) => (b.rank === b.peak) - (a.rank === a.peak) || (b.checkedAt ?? 0) - (a.checkedAt ?? 0));
  if (!entry) throw nothing('Nobody on the Slippi watchlist is ranked this season.');
  const card = embeds.rankChange(entry, { ...entry, rank: 'Pending', rating: null }, state.players);
  return sendQuietly(channel, { embeds: [card], files: [slippi.rankImage(entry.rank)] });
}

// the week that ended most recently. weeklyPeriod only answers within a day of its end, so this goes back a day at a time
function lastPeriod(schedule) {
  for (let now = secondsNow(); ; now -= DAY) {
    const period = weeklyPeriod(now, schedule);
    if (period) return period;
  }
}

// the weekly posts look up everyone they cover, so forcing one again, or another one of the three, reuses it for a while
const weeklyLookups = keptPromises(10, 20);

async function forceWeekly(type, channel) {
  const { key, players, cards } = WEEKLY_POSTS[type];
  const period = lastPeriod(messageSettings());
  const covered = Object.values(players());
  const ids = covered.map((player) => player.userId).sort().join(',');
  const rows = await weeklyLookups(`${period.until} ${ids}`, () => weeklyRows(covered, period));
  if (!rows.length) throw nothing('Nobody this covers played a singles set last week.');
  const sent = await sendCards(channel, cards(rows, period));
  state[key] = { until: period.until, sent: sent.length, done: true };
  save();
  return sent;
}

async function forceUpcoming(channel) {
  const period = lastPeriod(upcomingSchedule());
  const upcoming = comingUp(secondsNow(), period.next);
  if (!upcoming.length) throw nothing('None of your players are registered for anything this week.');
  const sent = await sendCards(channel, embeds.weeklyUpcoming(upcoming, period));
  state.weeklyUpcoming = { until: period.until };
  save();
  return sent;
}

// the latest final, marked sent so the scheduled one doesn't post it too
async function forceFinal(team, channel) {
  const { finals } = await espn.getScheduleState(team);
  const game = finals.at(-1);
  if (!game) throw nothing('ESPN has no final score for them this season.');
  await sendCard(channel, await finalCard(team, game));
  const sent = state[`${team}Sent`];
  if (!sent.includes(game.id)) sent.push(game.id);
  save();
}

function forceUpdate(channel) {
  if (!state.deploy?.id) throw nothing('This version of the bot wasn\'t deployed by Railway.');
  return sendCard(channel, embeds.deployUpdate(state.deploy, null, CATCH_UP_HOURS));
}

// by /t-o auto-posts switch. each gets the channel and the server
const POSTS = {
  sets: async (channel) => sendResult(channel, await lastSet()),
  streams: forceStream,
  calls: forceCall,
  next: forceNext,
  starting: forceStarting,
  placements: forcePlacements,
  saved_results: forceSavedResults,
  top8: forceTopEight,
  registration: forceRegistration,
  events: forceEvents,
  slippi: forceSlippi,
  recap: (channel) => forceWeekly('recap', channel),
  weekly_results: (channel) => forceWeekly('weekly_results', channel),
  saved_weekly: (channel) => forceWeekly('saved_weekly', channel),
  upcoming: forceUpcoming,
  bills: (channel) => forceFinal('bills', channel),
  sabres: (channel) => forceFinal('sabres', channel),
  updates: forceUpdate,
  archive_updates: forceUpdate,
};

// how many messages or events it made
export async function forcePost(type, guild, channel) {
  if (!Object.hasOwn(POSTS, type)) throw new CantPost(`unknown post ${type}`);
  const sent = await POSTS[type](channel, guild);
  return Array.isArray(sent) ? sent.length : 1;
}
