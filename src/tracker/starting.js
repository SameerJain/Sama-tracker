import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { hasTooBigEvent, messageEnabled, messageSettings } from '../message-settings.js';
import { HOUR, secondsNow } from '../time.js';
import { editPost, post, postRefs } from './posts.js';
import { crewOf, named, runsUntil } from './saved-tournament.js';
import { currentChannel } from './shared.js';

// the Tournament starting post. the code still calls it the roll call, which is what it used to be called

const ROLL_CALL_HOURS_BEFORE = 1;
export const ROLL_CALL_MIN_PLAYERS = 3;

// who a Tournament starting post lists, by /t-o auto-posts starting_list: the people it names, and their entries for
// grouping them by event. everyone and members only widen it at a tracked tournament, since that's where the bot
// reads who's registered. everyone reads the entrant list again, and a bigger list than max is { over } before it
// asks start.gg for each of their events. a hidden entrant list, or one too big for this server, leaves the server
// members it already knows
async function startingList(tournament, { startingList: mode, startingMax: max }) {
  if (!tournament.tracked || mode === 'tracked') return { players: state.players, entries: tournament.entries };
  if (mode === 'everyone' && tournament.id && !hasTooBigEvent(tournament)) {
    const participants = (await startgg.getParticipants(tournament.id)).filter((participant) => participant.userId && participant.slug);
    if (participants.length > max) return { over: participants.length };
    if (participants.length) {
      const players = Object.fromEntries(participants.map(({ userId, slug, tag }) => [userId, state.players[userId] ?? { userId, slug, tag }]));
      const latest = await startgg.getTournament(tournament.id, Object.keys(players));
      if (latest) return { players, entries: latest.entries };
    }
  }
  return { players: crewOf(tournament), entries: tournament.entries };
}

// the streams on its start.gg page, since this is when people start looking for them. failing leaves them out
async function streamsAt(tournament) {
  if (!tournament.id) return [];
  try {
    return (await startgg.getTournamentStreams([tournament.id])).get(String(tournament.id)) ?? [];
  } catch (err) {
    console.error(`streams for ${named(tournament)}'s Tournament starting post failed:`, err.message);
    return [];
  }
}

// goes out an hour before a tournament with at least 3 people to list. more people than /t-o auto-posts starting_max
// skips it, checked again each time until the start in case some drop out or a TO raises the limit
export async function postRollCall(tournament, postChannel = currentChannel()) {
  if (tournament.rollCallPosted) return;

  const dueAt = tournament.startAt - ROLL_CALL_HOURS_BEFORE * HOUR;
  if (secondsNow() >= tournament.startAt || secondsNow() < dueAt) return;

  const on = messageEnabled('starting', dueAt);
  const settings = messageSettings();
  // off still marks it, so turning it on later doesn't post one that came due while it was off
  const list = on ? await startingList(tournament, settings) : { players: crewOf(tournament), entries: tournament.entries };
  // people, not entries. a late sign-up can still trigger it
  const people = list.over ?? new Set(list.entries.filter((entry) => list.players[entry.userId]).map((entry) => entry.userId)).size;
  if (people < ROLL_CALL_MIN_PLAYERS) return;
  if (people > settings.startingMax) {
    console.log(`skipping the Tournament starting post for ${named(tournament)}: ${people} people is over the ${settings.startingMax} limit`);
    return;
  }

  if (on) {
    const streams = await streamsAt(tournament);
    const sent = await post(embeds.rollCall({ ...tournament, entries: list.entries }, list.players, streams), 'starting', tournament, dueAt, postChannel);
    // the streams line is on the first message, kept up by updateStartingStreams
    const [ref] = postRefs(sent);
    if (ref && tournament.id) tournament.startingPost = { ref, streams };
  }
  tournament.rollCallPosted = true;
  // saved per tournament so a crash can't post it again
  save();
}

// a stream a TO adds, swaps or takes off start.gg after the Tournament starting post went out gets edited into
// it, until the tournament's over. one start.gg request for all of them. a deleted post stops being kept up
export async function updateStartingStreams(postChannel = currentChannel()) {
  const now = secondsNow();
  const due = Object.values(state.tournaments)
    .filter((tournament) => tournament.startingPost && !tournament.archivedAt && !tournament.resultsPosted && now <= runsUntil(tournament));
  if (!due.length) return;
  const latest = await startgg.getTournamentStreams(due.map((tournament) => tournament.id));
  for (const tournament of due) {
    const streams = latest.get(String(tournament.id)) ?? [];
    const saved = tournament.startingPost;
    if (JSON.stringify(streams) === JSON.stringify(saved.streams)) continue;
    try {
      const edited = await editPost(postChannel, saved.ref, (message) => ({ embeds: [embeds.withStreams(message.embeds[0], streams), ...message.embeds.slice(1)] }));
      if (edited) saved.streams = streams;
      else delete tournament.startingPost;
    } catch (err) {
      console.error(`updating the streams for ${named(tournament)} failed:`, err.message);
    }
    save();
  }
}

