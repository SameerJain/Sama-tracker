import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { MAJOR_UPSET, scoreText, upsetFactor } from '../format.js';
import { state, save } from '../store.js';
import { countPost } from '../master/usage.js';
import { messageEnabled, resultColors, setCounts } from '../message-settings.js';
import { HOUR, secondsNow } from '../time.js';
import { playingIn } from './pings.js';
import { editPost, setIds, stillWatched, stopWatching, watchPost } from './posts.js';
import { eventIds, eventsToRead, named, tournamentOf, trackedLive } from './saved-tournament.js';
import { CATCH_UP_HOURS, currentChannel, health } from './shared.js';
import { tournamentPosts } from './threads.js';

// TOs report the wrong winner or score and fix it, or reset the set, so set results get looked at again this long
const RESULT_WATCH_MINUTES = 60;
// for sets reported during the last check
const OVERLAP_SECONDS = 120;
// rare and small, so a short cap keeps old state files small
const UPSETS_KEPT = 10;

// singles only, DQs left out, the same major upsets as set result cards. the winner has to be tracked,
// the loser can be anyone tracked or not, so tracked vs tracked still shows as the winner's upset
function recordNotableUpset(set) {
  if (set.sides.some((side) => side.playerIds.length !== 1)) return;
  const winner = set.sides.find((side) => side.id === set.winnerId);
  const loser = set.sides.find((side) => side !== winner);
  if (!winner || scoreText(winner, loser) === 'DQ') return;
  const factor = upsetFactor(winner, loser);
  const tracked = (side) => Object.values(state.players).find((player) => side.playerIds.includes(player.playerId));
  if (factor < MAJOR_UPSET || !tracked(winner)) return;
  const tournament = tournamentOf(set);
  if (!tournament || tournament.archivedAt) return;
  const upsets = tournament.notableUpsets ?? [];
  if (upsets.some((upset) => upset.setId === set.id)) return;
  const upset = {
    setId: set.id,
    winnerUserId: tracked(winner).userId,
    winnerName: winner.name,
    winnerSeed: winner.seed,
    winnerScore: winner.score,
    loserUserId: tracked(loser)?.userId ?? null,
    loserName: loser.name,
    loserSeed: loser.seed,
    loserScore: loser.score,
    eventSlug: set.event.slug,
    round: set.round,
    factor,
  };
  tournament.notableUpsets = [...upsets, upset].sort((a, b) => b.factor - a.factor).slice(0, UPSETS_KEPT);
}

// sets finished since the last check, oldest first: tracked players' anywhere, and every one at a tracked tournament.
// each comes as { set, from }, from being where its check window started. tournaments are the ones it got an answer about
async function finishedSets(players, checkedAt) {
  const windowFrom = (lastCheck) => Math.max(lastCheck, checkedAt - CATCH_UP_HOURS * HOUR);
  const found = new Map();
  // one request for everyone, so go from the oldest lastCheck
  const from = windowFrom(Math.min(checkedAt, ...players.map((player) => player.lastCheck)));
  for (const set of await startgg.getSets(players.map((player) => player.playerId), { since: from - OVERLAP_SECONDS })) {
    found.set(set.id, { set, from });
  }
  const tournaments = [];
  for (const tournament of trackedLive('sets', checkedAt)) {
    const theirs = windowFrom(tournament.lastCheck ?? checkedAt);
    try {
      for (const set of await startgg.getEventSets(eventIds(eventsToRead(tournament)), theirs - OVERLAP_SECONDS)) {
        found.set(set.id, { set, from: Math.min(found.get(set.id)?.from ?? Infinity, theirs) });
      }
      tournaments.push(tournament);
    } catch (err) {
      console.error(`checking sets at ${named(tournament)} failed:`, err.message);
    }
  }
  return { sets: [...found.values()].sort((a, b) => a.set.completedAt - b.set.completedAt), tournaments };
}

// no head to head button, the set's over
export function sendResult(postChannel, set) {
  const card = embeds.setResult(set, state.players, resultColors());
  return tournamentPosts(set, postChannel).send({ embeds: embeds.withImage([card]) });
}

// posts one finished set and counts it as posted, unless that already happened or it shouldn't.
// false when discord turned it down, so it goes again
async function postSet(postChannel, { set, from }, players) {
  if (state.posted.includes(set.id)) return true;
  // editing an old set brings it back
  if (set.completedAt < from - HOUR) return true;
  // one DQ takes them out of the rest of the bracket, so only post the first. DQ wins never get posted,
  // and neither do no-shows at a tracked tournament unless they're tracked
  const dqed = set.sides.find((side) => side.score === -1);
  if (dqed && (!players.some((player) => dqed.playerIds.includes(player.playerId)) || state.dqs.includes(dqed.id))) return true;

  // narrowed by /t-o saved-list, a set with nobody from the list in it still counts as posted, so it isn't looked at again
  if (setCounts('sets', set) && messageEnabled('sets', set.completedAt)) {
    try {
      const sent = await sendResult(postChannel, set);
      countPost('sets');
      watchPost('resultPosts', sent, set, { at: secondsNow(), outcome: startgg.outcomeOf(set), reset: false });
    } catch (err) {
      console.error(`posting set ${set.id} failed:`, err.message);
      return false;
    }
  }
  state.posted.push(set.id);
  if (dqed) state.dqs.push(dqed.id);
  // saved per set so a crash after the post doesn't post it again on restart
  save();
  return true;
}

export async function postNewSets(postChannel = currentChannel()) {
  const players = Object.values(state.players);
  // across servers an answer can be as old as the pass, and one that took minutes would skip what finished since
  const checkedAt = startgg.currentPass()?.startedAt ?? secondsNow();
  // start.gg only hands back sets updated since the last check, so a set that didn't go out holds that back to
  // when it finished, or it would never come back. CATCH_UP_HOURS still ends it for one discord keeps refusing
  let retryFrom = checkedAt;
  try {
    const { sets, tournaments } = await finishedSets(players, checkedAt);
    for (const each of sets) {
      // for /recent all. edits bring back old sets, so it only goes forward
      for (const player of playingIn(each.set, players)) player.lastSetAt = Math.max(player.lastSetAt ?? 0, each.set.completedAt);
      recordNotableUpset(each.set);
      if (!await postSet(postChannel, each, players)) retryFrom = Math.min(retryFrom, each.set.completedAt);
    }
    // only on success so a failed check gets covered next time
    for (const checked of [...players, ...tournaments]) checked.lastCheck = retryFrom;
    health.setCheck = checkedAt;
    health.setError = null;
  } catch (err) {
    console.error('checking sets failed:', err.message);
    health.setError = err.message;
  }

  state.posted = state.posted.slice(-1000);
  state.dqs = state.dqs.slice(-200);
  save();
}

// set results from the last hour whose winner or score the TO changed get the corrected card, and ones the TO
// reset or deleted get marked. one small request covers all of them, and only a changed set is asked for in full
export async function fixCorrectedResults(postChannel = currentChannel()) {
  const watching = stillWatched('resultPosts', RESULT_WATCH_MINUTES);
  if (!watching.length) return;
  try {
    const outcomes = await startgg.getSetOutcomes(setIds(watching));
    // a reset set reported again with the same result still needs its card put back
    const changed = watching.filter((each) => {
      const latest = outcomes.get(each.setId);
      return latest?.state === 3 && (each.reset || latest.outcome !== each.outcome);
    });
    const sets = changed.length ? await startgg.getSetsById(setIds(changed)) : new Map();
    for (const each of watching) {
      // on its own, so one discord won't let the bot edit doesn't hold up the rest
      try {
        let kept = true;
        if (changed.includes(each)) {
          const set = sets.get(each.setId);
          // reset again between the two requests, the next check sorts it out
          if (set?.state !== 3) continue;
          const card = embeds.correctedResult(set, state.players, resultColors());
          kept = await editPost(postChannel, each, { embeds: embeds.withImage([card]) });
          Object.assign(each, { outcome: startgg.outcomeOf(set), reset: false });
        } else if (outcomes.get(each.setId)?.state !== 3 && !each.reset) {
          // start.gg doesn't have the result anymore, so the card stays as it was with the result marked
          kept = await editPost(postChannel, each, (message) => ({ embeds: message.embeds.slice(0, 1).map(embeds.resetResult) }));
          each.reset = true;
        }
        if (!kept) stopWatching('resultPosts', each);
      } catch (err) {
        console.error(`fixing the result of set ${each.setId} failed:`, err.message);
      }
    }
  } catch (err) {
    console.error('checking posted set results for fixes failed:', err.message);
  }
  save();
}
