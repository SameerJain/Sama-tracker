import * as startgg from '../startgg/index.js';
import { state, save } from '../store.js';
import { countPost } from '../master/usage.js';
import { BIG_EVENT_ATTENDEES, hasTooBigEvent, messageEnabled, messageSettings, trackingRoom } from '../message-settings.js';
import { isOptedOut, registrants, serverMembers } from '../accounts.js';
import { cantMakeEvents, ensureDiscordEvent } from '../discord-events.js';
import { DAY, HOUR, secondsNow } from '../time.js';
import { askTogether } from './channels.js';
import { correctPlacements, postResults, verifyTopEight } from './results.js';
import { crewIds, endTime, named, overAt, shouldForgetTournament, trackTournament } from './saved-tournament.js';
import { currentChannel, health } from './shared.js';
import { postRollCall, updateStartingStreams } from './starting.js';
import { unpinFinishedThreads, unpinTournamentThread } from './threads.js';

// tournaments over a day out barely change, so they get looked at less
const FAR_OFF_CHECK_HOURS = 1;
// one whose results went out is kept this long, otherwise it gets re-added and the results post again
const FINISHED_KEPT_DAYS = 7;

// a step that fails gets logged and doesn't hold up the rest of the check
const tryTo = (what, step) => step.catch((err) => console.error(`${what} failed:`, err.message));

// upcoming tracked tournaments that never got a discord event. state.discordEvents keeps one a mod deleted, so it stays
// deleted
export function withoutEvent() {
  return Object.values(state.tournaments)
    .filter((tournament) => tournament.tracked && !state.discordEvents[tournament.id] && tournament.startAt > secondsNow());
}

// true once it's made. false when it's not coming up after all, or discord turned it down
export async function addDiscordEvent(tournament, guild) {
  // the description wants the close time and the events, which the saved tournament doesn't have
  const found = await startgg.getRegistrationById(tournament.id);
  // a TO can stop tracking it while start.gg answers
  if (!tournament.tracked || !found || !(found.startAt > secondsNow())) return false;
  const { error, isNew } = await ensureDiscordEvent(found, guild);
  if (error) console.error(`discord event for ${named(tournament)}: ${error}`);
  if (isNew) countPost('events');
  return !error;
}

// with /t-o auto-posts events on. no due time like the posts, since turning it on is asking for events at the tournaments
// already coming up
export async function makeTournamentEvents(guild = currentChannel()?.guild) {
  const waiting = messageEnabled('events') ? withoutEvent() : [];
  // the switch checks the permission when it's turned on, this catches it being taken away after
  if (!waiting.length || cantMakeEvents(guild)) return;
  for (const tournament of waiting) await tryTo(`discord event for ${named(tournament)}`, addDiscordEvent(tournament, guild));
  save();
}

// a tracked tournament's crew is everyone registered who's tracked, or has the discord on their start.gg in this
// server. the ones who aren't tracked get saved with their tag so the Tournament starting post and placements can name them.
// tracked players it finds go in userIds, in case their own upcoming list missed it. a hidden list, or start.gg or
// discord failing, keeps whoever it had, and so does one that got too big for this server
export async function refreshCrew(tournament, guild = currentChannel()?.guild) {
  if (hasTooBigEvent(tournament)) return;
  try {
    const participants = await registrants(tournament.id);
    if (!participants.length) return;
    const members = await serverMembers(guild, [...new Set(participants.map((participant) => participant.discordId).filter(Boolean))]);
    const crew = {};
    for (const { userId, slug, tag, discordId } of participants) {
      if (!userId) continue;
      if (state.players[userId]) {
        if (!tournament.userIds.some((id) => String(id) === String(userId))) tournament.userIds.push(userId);
      } else if (slug && members.has(discordId) && !isOptedOut(discordId)) {
        crew[userId] = { userId, slug, tag };
      }
    }
    // a TO stopped it while start.gg answered
    if (tournament.tracked) tournament.crew = crew;
  } catch (err) {
    console.error(`finding players at ${named(tournament)} failed:`, err.message);
  }
}

// /t-o auto-posts auto_track and auto_track_players: a tournament the crew entered gets tracked on its own, so a TO doesn't
// have to remember /t-o tournament add every week. its name has one of the words, or enough tracked players registered.
// one with an event of 128 or more, a major or regional, never does, since it would post thousands of sets. one a TO
// stopped tracking stays stopped, and a server at its limit has to stop tracking one first. tracking it from now on, so a
// tournament found partway through doesn't flood its thread
export function autoTrack(tournament, now = secondsNow()) {
  if (tournament.tracked || tournament.archivedAt || tournament.autoSkip || now > endTime(tournament)) return false;
  const { autoTrackNames, autoTrackPlayers } = messageSettings();
  const name = (tournament.name ?? '').toLowerCase();
  const word = autoTrackNames.find((each) => name.includes(each.toLowerCase()));
  // userIds has people who only help run it and ones who dropped out too
  const registered = new Set((tournament.entries ?? []).filter(({ userId }) => state.players[userId]).map(({ userId }) => String(userId))).size;
  const enough = autoTrackPlayers > 0 && registered >= autoTrackPlayers;
  if (!word && !enough) return false;
  const biggest = Math.max(0, ...(tournament.events ?? []).map((event) => event.numEntrants ?? 0));
  if (biggest >= BIG_EVENT_ATTENDEES || !trackingRoom('tournaments')) return false;
  trackTournament(tournament, 'auto', now);
  tournament.tracked.because = word ? { name: word } : { players: registered };
  return true;
}

// with a lot of players across the servers, each one's sign-ups get read less often, up to every half hour, or that alone
// would fill start.gg's line. someone new still gets read on the next check
const PLAYERS_PER_WAIT = 500;
const LONGEST_WAIT = 25 * 60;
const signUpsWait = () => Math.min(LONGEST_WAIT, 5 * 60 * Math.floor((startgg.currentPass()?.everyone.size ?? 0) / PLAYERS_PER_WAIT));

// tournaments tracked players signed up for since the last check
async function findTournaments() {
  const now = secondsNow();
  const wait = signUpsWait();
  const due = () => Object.values(state.players).filter((player) => now - (player.signUpsAt ?? 0) >= wait).map((player) => player.userId);
  const found = await askTogether('signUps', due, async (ids) => new Map(await startgg.getUpcomingTournaments(ids)));
  for (const userId of found.keys()) if (state.players[userId]) state.players[userId].signUpsAt = now;
  for (const [userId, tournaments] of found) {
    for (const found of tournaments) {
      // bad end dates make old tournaments show up as upcoming
      if (secondsNow() > endTime(found)) continue;
      const tournament = state.tournaments[found.id] ??= { ...found, entries: [], userIds: [] };
      // archived on the website, so it stays parked even though a tracked player is in it
      if (tournament.archivedAt || tournament.userIds.includes(userId)) continue;
      tournament.userIds.push(userId);
      // someone new signed up, so it gets looked at now even if it's far off
      tournament.checkedAt = 0;
    }
  }
}

// done with it: its thread card comes down and it's dropped
async function forget(tournament) {
  await unpinTournamentThread(currentChannel(), tournament);
  delete state.tournaments[tournament.id];
}

export async function updateTournaments() {
  await tryTo('finding tournaments', findTournaments());
  await tryTo('making discord events', makeTournamentEvents());
  for (const tournament of Object.values(state.tournaments)) {
    if (tournament.resultsPosted) await updateFinished(tournament);
    else if (shouldForgetTournament(tournament)) await forget(tournament);
    // archived, so nothing posts or refreshes from it
    else if (!tournament.archivedAt && isDue(tournament)) await updateTournament(tournament);
  }
  await tryTo('updating Tournament starting streams', updateStartingStreams());
  await tryTo('unpinning finished tournament threads', unpinFinishedThreads());
  health.tournamentCheck = secondsNow();
  save();
}

// one whose results are out only has corrections left
async function updateFinished(tournament) {
  if (secondsNow() > endTime(tournament) + FINISHED_KEPT_DAYS * DAY) return forget(tournament);
  if (tournament.projected) await tryTo(`correcting placements for ${named(tournament)}`, correctPlacements(tournament));
  if (tournament.top8Failed) await tryTo(`retrying the top 8 for ${named(tournament)}`, verifyTopEight(tournament));
}

// every check, or hourly while it's far off or only waiting on results
function isDue(tournament) {
  // not tracked and nobody tracked is in it, so nothing gets posted about it. it's kept until it's over for Undo and for
  // auto-track, which leaves one a TO stopped alone
  if (!tournament.tracked && !crewIds(tournament).length) return false;
  const now = secondsNow();
  const sinceLast = now - (tournament.checkedAt ?? 0);
  if (tournament.startAt - now > DAY) return sinceLast >= FAR_OFF_CHECK_HOURS * HOUR;
  return now <= overAt(tournament) || sinceLast >= HOUR;
}

async function updateTournament(tournament) {
  try {
    // only the crew who signed up. everyone at every tournament gets slow. nobody signs up once it's over,
    // so the hourly checks for placements after that keep the crew they had
    if (tournament.tracked && secondsNow() <= endTime(tournament)) await refreshCrew(tournament);
    const latest = await startgg.getTournament(tournament.id, crewIds(tournament));
    // deleted or unpublished
    if (!latest) return await forget(tournament);
    Object.assign(tournament, latest, { checkedAt: secondsNow() });
    // looked at again on the next check, now with its crew and every event's sets
    if (autoTrack(tournament)) return;
    await postRollCall(tournament);
  } catch (err) {
    console.error(`updating ${named(tournament)} failed:`, err.message);
  }
  // even if the lookup failed, so a tournament start.gg keeps erroring on still gets results from the last good check
  await tryTo(`posting results for ${named(tournament)}`, postResults(tournament));
}
