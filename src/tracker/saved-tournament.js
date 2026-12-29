import { state } from '../store.js';
import { isTooBig, messageEnabled } from '../message-settings.js';
import { DAY, HOUR, secondsNow } from '../time.js';

// what a tournament in state.tournaments is up to: whether it's tracked, who's in it and when it's over

// some TOs set the end date years out by mistake
const MAX_TOURNAMENT_DAYS = 7;
// untracked tournaments a month past their end are forgotten, so the map can't grow forever
const TOURNAMENT_FORGOTTEN_DAYS = 30;
// locals run late, so a tournament still counts as live this long after its end time
const RUNS_LATE_HOURS = 6;

// a tournament in the logs. one saved before its name came back has only the id
export const named = (tournament) => tournament.name ?? tournament.id;

export function posting(tournament, kind) {
  return Boolean(tournament?.tracked) && messageEnabled(kind);
}

// the saved tournament a set is from. sets don't come with the tournament id, so it goes by slug. a TO can give an
// old one's link to the next one, so the tracked one wins
export function tournamentOf(set) {
  const saved = Object.values(state.tournaments).filter(({ slug }) => slug === set.event?.tournament?.slug);
  return saved.find(({ tracked }) => tracked) ?? saved[0];
}

export function trackedFor(set) {
  const tournament = tournamentOf(set);
  return tournament?.tracked && tournament;
}

// who the cards at a tournament can name: its crew from the server, then tracked players
export function crewOf(tournament) {
  return { ...tournament.crew, ...state.players };
}

// the user ids a tournament check asks start.gg about: tracked players who signed up, then the rest of the crew
export function crewIds(tournament) {
  const ids = new Map();
  for (const id of tournament.userIds ?? []) if (state.players[id]) ids.set(String(id), id);
  for (const member of Object.values(tournament.crew ?? {})) ids.set(String(member.userId), member.userId);
  return [...ids.values()];
}

// tracked tournaments going on now with this switch on. sets keep getting looked at for one check after every
// event finished, since the tournament check can notice that, and post the results, before the set check sees the last set
export function trackedLive(kind, now = secondsNow()) {
  return Object.values(state.tournaments).filter((tournament) => {
    const { doneAt, lastCheck, resultsPosted } = tournament;
    if (!posting(tournament, kind) || !isLive(tournament, now) || (doneAt && lastCheck >= doneAt)) return false;
    return !resultsPosted || (kind === 'sets' && lastCheck < doneAt);
  });
}

export function endTime(tournament) {
  return Math.min(tournament.endAt ?? tournament.startAt, tournament.startAt + MAX_TOURNAMENT_DAYS * DAY);
}

// when even a late one is surely done
export const runsUntil = (tournament) => endTime(tournament) + RUNS_LATE_HOURS * HOUR;
export const isLive = (tournament, now = secondsNow()) => tournament.startAt <= now && now <= runsUntil(tournament);

// a finished bracket counts as over even if the TO set the end date way out
export function overAt(tournament) {
  return Math.min(endTime(tournament), tournament.doneAt ?? Infinity);
}

// lots of weeklies leave registration open after the start, but you still have to sign up before it
export function regDeadline(tournament) {
  return Math.min(tournament.registrationClosesAt ?? tournament.startAt, tournament.startAt);
}

// the events a tournament's top 8 and finish go by, shaped like entries: every event of a tracked one once
// start.gg's list is saved, otherwise the ones the crew entered
export function eventsOf(tournament) {
  if (!tournament.tracked || !tournament.events?.length) return tournament.entries ?? [];
  return tournament.events.map((event) => ({
    eventId: event.id,
    event: event.name,
    eventSlug: event.slug,
    entrants: event.numEntrants,
    done: event.state === 'COMPLETED',
    started: event.state !== 'CREATED',
  }));
}

// the ones each check reads whole. one that got too big for this server since it was tracked is left to its tracked
// players' own sets
export const eventsToRead = (tournament) => eventsOf(tournament).filter(({ entrants }) => !isTooBig(entrants));

// entries can share an event, and ones saved before event ids existed have none
export const eventIds = (entries) => [...new Set(entries.map((entry) => entry.eventId).filter(Boolean))];

// one nobody's in goes as soon as it's over, or tracking someone who was there would post its old placements. an archived one
// waits for Restore
export function shouldForgetTournament(tournament, now = secondsNow()) {
  if (tournament.tracked || tournament.resultsPosted) return false;
  if (!tournament.archivedAt && !crewIds(tournament).length && now > runsUntil(tournament)) return true;
  return now > endTime(tournament) + TOURNAMENT_FORGOTTEN_DAYS * DAY;
}

// Start at tracking time so a tournament added mid-bracket doesn't replay old sets.
export function trackTournament(tournament, by, now = secondsNow()) {
  // tracking one again un-parks it, so it never sits tracked and archived at once
  delete tournament.archivedAt;
  tournament.tracked = { by, at: now };
  tournament.reminder ??= {};
  tournament.lastCheck = now;
  // looked at on the next check even when it's far off, for its events and crew
  tournament.checkedAt = 0;
  return tournament;
}
