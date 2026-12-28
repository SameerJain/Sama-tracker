import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { t } from '../i18n/index.js';
import { save } from '../store.js';
import { listOnly, messageEnabled, playersFor, savedList, savedPlayers } from '../message-settings.js';
import { DAY, HOUR, secondsNow } from '../time.js';
import { editPost, post, postRefs, sendQuietly } from './posts.js';
import { crewIds, crewOf, endTime, eventIds, eventsOf, named, overAt, posting } from './saved-tournament.js';
import { currentChannel } from './shared.js';

// placements and top 8s, once a tournament is over. ones that go out before everything's reported get marked projected
// and edited later

// results wait this long after the end since TOs often report top 4 late, then go out
// with whatever exists. unfinished placements are marked as projected
const RESULTS_WAIT_HOURS = 12;
// start.gg can leave an event active after every standing is final. give the TO an hour to correct it,
// then treat it as finished anyway
const FULLY_REPORTED_WAIT_HOURS = 1;
// a top 8 start.gg keeps erroring on holds the placements back this long, then they go without it
const TOP8_RETRY_HOURS = 12;
// placements that went out projected get edited once they're final, for this long after
const PROJECTED_KEPT_DAYS = 3;

// events that never started have nothing to wait for or show
export const startedEntries = (tournament) => tournament.entries.filter((entry) => entry.started);

// the placement cards. narrowed by /t-o saved-list, only the people on it and their upsets, so the rest of the crew is left out
export function placementCards(tournament, entries) {
  if (!listOnly('placements')) return embeds.results({ ...tournament, entries }, crewOf(tournament));
  const players = playersFor('placements');
  const notableUpsets = (tournament.notableUpsets ?? []).filter((upset) => players[upset.winnerUserId]);
  return embeds.results({ ...tournament, entries, notableUpsets }, players);
}

export function savedCards(tournament, entries) {
  return embeds.savedResults({ ...tournament, entries }, savedPlayers(), savedList().name);
}

// Keep the first send across retries if the other post fails.
async function postPlacements(tournament, dueAt, postChannel) {
  const entries = startedEntries(tournament);
  if (messageEnabled('saved_results', dueAt) && !tournament.savedResultRefs) {
    tournament.savedResultRefs = postRefs(await post(savedCards(tournament, entries), 'saved_results', tournament, dueAt, postChannel));
    save();
  }
  const results = messageEnabled('placements', dueAt)
    ? await post(placementCards(tournament, entries), 'placements', tournament, dueAt, postChannel) : [];
  const saved = tournament.savedResultRefs ?? [];
  delete tournament.savedResultRefs;
  tournament.resultsPosted = true;
  return entries.every(placed) ? { results: [], saved: [] } : { results: postRefs(results), saved };
}

// a top 8 discord fails on gets marked for verifyTopEight to retry hourly. returns what to edit later, which is nothing
// when every event was final
async function sendTopEight(tournament, events, dueAt, postChannel) {
  try {
    const sent = await post(embeds.topEight(tournament, events), 'top8', tournament, dueAt, postChannel);
    tournament.top8Posted = true;
    return events.every((event) => event.done) ? [] : postRefs(sent);
  } catch (err) {
    console.error(`posting the top 8 for ${named(tournament)} failed:`, err.message);
    tournament.top8Failed = true;
    tournament.top8FailedAt ??= secondsNow();
    return [];
  }
}

// what went out projected gets edited once start.gg has it final, see correctPlacements. a top 8 with nothing reported yet
// is kept with nothing to edit, so the final still goes out
function keepProjected(tournament, projected) {
  const { results, saved, top8 } = projected;
  if (results.length || saved.length || top8.length || !tournament.top8Posted) tournament.projected = { at: secondsNow(), ...projected };
  // here and not between the posts, since a crash there would lose the top 8
  save();
}

// tracked tournaments post results and the top 8 together as soon as every event is finished. any other one, or one that's
// never fully reported, posts what there is 12 hours after the end
export async function postResults(tournament, postChannel = currentChannel()) {
  const now = secondsNow();
  if (tournament.resultsPosted || now < tournament.startAt) return;
  const scope = eventsOf(tournament);
  // tracking it or a TO reopening an event can bring in one that's still going
  if (scope.length && scope.every((entry) => entry.done)) tournament.doneAt ??= now;
  else if (scope.length) delete tournament.doneAt;
  if (tournament.tracked && await postFinishedResults(tournament, postChannel, now)) return;

  const dueAt = overAt(tournament) + RESULTS_WAIT_HOURS * HOUR;
  if (now < dueAt) return;
  const withTopEight = !tournament.top8Posted && tournament.tracked && messageEnabled('top8', dueAt);
  // fetched before anything posts, so a start.gg error retries both next hour instead of repeating placements
  let events = [];
  if (withTopEight) {
    try {
      events = await topEightEvents(scope);
    } catch (err) {
      if (now < dueAt + TOP8_RETRY_HOURS * HOUR) throw err;
      console.error(`top 8 for ${named(tournament)} failed, posting placements without it:`, err.message);
    }
  }
  const placements = await postPlacements(tournament, dueAt, postChannel);
  const top8 = events.length ? await sendTopEight(tournament, events, dueAt, postChannel) : [];
  // switched off, or not tracked, counts as posted, so the fail-safe doesn't replay it
  if (!withTopEight) tournament.top8Posted = true;
  keepProjected(tournament, { ...placements, top8 });
}

// true once they went out. the results timing doesn't depend on whether top 8 posts are switched on
async function postFinishedResults(tournament, postChannel, now) {
  const scope = eventsOf(tournament);
  const started = scope.filter((entry) => entry.started);
  // one that hasn't started might still run, like doubles after singles, so it waits for those until the end time
  if (!started.length || (started.length < scope.length && now <= endTime(tournament))) return false;
  const withTopEight = messageEnabled('top8', now);
  let events = [];
  if (!started.every((entry) => entry.done)) {
    events = await fullyReported(tournament, started, now);
    if (!events) return false;
  } else if (withTopEight) {
    try {
      events = await finishedTopEight(started);
    } catch (err) {
      console.error(`early top 8 for ${named(tournament)} failed:`, err.message);
    }
    if (!events?.length) return false;
  }

  // a TO stopped it while start.gg answered
  if (!tournament.tracked) return false;
  const placements = await postPlacements(tournament, now, postChannel);
  // switched off counts as posted, so turning it back on doesn't replay it
  if (withTopEight) await sendTopEight(tournament, events, now, postChannel);
  else tournament.top8Posted = true;
  keepProjected(tournament, { ...placements, top8: [] });
  return true;
}

// the top 8s of a tournament start.gg still has going, once every standing in them has been final for an hour. null until then
async function fullyReported(tournament, started, now) {
  // the 12-hour fallback must not depend on one more successful start.gg lookup
  if (now - overAt(tournament) >= RESULTS_WAIT_HOURS * HOUR) return null;
  const events = await topEightEvents(started);
  const allFinal = events.length && events.length === eventIds(started).length
    && events.every(({ standings }) => standings.length && standings.every((standing) => standing.final));
  if (!allFinal) {
    delete tournament.fullyReportedAt;
    return null;
  }
  tournament.fullyReportedAt ??= Math.min(now, tournament.checkedAt ?? now);
  if (now < tournament.fullyReportedAt + FULLY_REPORTED_WAIT_HOURS * HOUR) return null;
  tournament.doneAt ??= tournament.fullyReportedAt;
  return events;
}

// every event that started with its whole top 8 and not just the crew. ones start.gg has no standings for are left out
export async function topEightEvents(entries) {
  const byEvent = new Map(entries.filter((entry) => entry.started && entry.eventId).map((entry) => [entry.eventId, entry]));
  if (!byEvent.size) return [];
  const standings = await startgg.getTopEight([...byEvent.keys()]);
  return [...byEvent.values()].filter((entry) => standings.has(entry.eventId)).map((entry) => ({ ...entry, ...standings.get(entry.eventId) }));
}

// the same once all of them are finished. null while the bracket is still running
async function finishedTopEight(entries) {
  const events = await topEightEvents(entries);
  const expected = eventIds(entries.filter((entry) => entry.started)).length;
  return events.length && events.length === expected && events.every((event) => event.done) ? events : null;
}

function stopRetrying(tournament) {
  delete tournament.top8Failed;
  delete tournament.top8FailedAt;
  delete tournament.top8CheckedAt;
}

// fail-safe: a top 8 that failed to send gets retried hourly for 3 days, then gives up
export async function verifyTopEight(tournament, postChannel = currentChannel(), now = secondsNow()) {
  if (tournament.top8Posted || !tournament.top8Failed || now - (tournament.top8CheckedAt ?? 0) < HOUR) return;
  tournament.top8CheckedAt = now;
  if (now > (tournament.top8FailedAt ?? now) + PROJECTED_KEPT_DAYS * DAY) return stopRetrying(tournament);
  if (await postFinalTopEight(tournament, now, postChannel)) stopRetrying(tournament);
}

// true once it went out. switched off waits for it to come back on instead of replaying later
async function postFinalTopEight(tournament, now, postChannel) {
  if (!posting(tournament, 'top8')) return false;
  const events = await finishedTopEight(eventsOf(tournament));
  if (!events) return false;
  await post(embeds.topEight(tournament, events), 'top8', tournament, now, postChannel);
  tournament.top8Posted = true;
  save();
  return true;
}

// a placement that won't change: the event's over, or they're out of it
const placed = (entry) => Boolean(entry.placement && (entry.done || entry.final));

// placements that went out projected because the TO stopped reporting get edited once start.gg has every
// one final, looked at hourly for 3 days. the top 8 the same, once its events are finished. a top 8
// with nothing reported at 12 hours goes out as a new message instead, since there's nothing to edit
export async function correctPlacements(tournament, postChannel = currentChannel()) {
  const { projected } = tournament;
  const now = secondsNow();
  if (now > projected.at + PROJECTED_KEPT_DAYS * DAY) {
    delete tournament.projected;
    return;
  }
  if (now - (projected.checkedAt ?? projected.at) < HOUR) return;
  projected.checkedAt = now;

  if (projected.results.length || projected.saved?.length) {
    const latest = await startgg.getTournament(tournament.id, crewIds(tournament));
    const entries = latest?.entries.filter((entry) => entry.started) ?? [];
    if (entries.length && entries.every(placed)) {
      tournament.entries = latest.entries;
      for (const [key, type, cards] of [['results', 'placements', placementCards], ['saved', 'saved_results', savedCards]]) {
        if (!projected[key]?.length) continue;
        await editPosts(postChannel, projected[key], cards(tournament, entries), type, t('Final placements, the ones above were projected'));
        projected[key] = [];
      }
    }
  }
  if (projected.top8.length) {
    const events = await topEightEvents(eventsOf(tournament));
    if (events.length && events.every((event) => event.done)) {
      await editPosts(postChannel, projected.top8, embeds.topEight(tournament, events), 'top8', t('Final top 8, the one above was projected'));
      projected.top8 = [];
    }
  } else if (!tournament.top8Posted) {
    await postFinalTopEight(tournament, now, postChannel);
  }
  if (!projected.results.length && !projected.saved?.length && !projected.top8.length && tournament.top8Posted) delete tournament.projected;
}

// the final version goes over the projected one. one that no longer splits into the same number of
// messages can't, so it goes out on its own under a line saying what it is
async function editPosts(postChannel, refs, cards, type, label) {
  const batches = embeds.messages(cards);
  if (batches.length === refs.length) {
    for (const [i, ref] of refs.entries()) await editPost(postChannel, ref, { embeds: batches[i] });
    return;
  }
  for (const [i, batch] of batches.entries()) {
    if (messageEnabled(type)) await sendQuietly(postChannel, { content: i ? undefined : label, embeds: batch });
  }
}
