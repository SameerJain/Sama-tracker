import { MessageType, PermissionFlagsBits, RESTJSONErrorCodes, ThreadAutoArchiveDuration } from 'discord.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { messageSettings } from '../message-settings.js';
import { DAY, secondsNow } from '../time.js';
import { sendCard } from './posts.js';
import { runsUntil, tournamentOf } from './saved-tournament.js';
import { THREAD_PERMISSIONS, currentChannel, health } from './shared.js';

// longer than any tournament runs, then the thread is forgotten
const THREAD_KEPT_DAYS = 14;
const isOld = (thread, now = secondsNow()) => thread.at <= now - THREAD_KEPT_DAYS * DAY;
const hasPin = (thread) => thread.pinned && thread.messageId;

// the thread permissions the bot is missing in the channel, or null when it can't have threads at all,
// like a voice channel's chat
export function missingThreadPermissions(postChannel = currentChannel()) {
  if (!postChannel?.threads || postChannel.isThread?.()) return null;
  const has = postChannel.permissionsFor(postChannel.client.user);
  return Object.keys(THREAD_PERMISSIONS).filter((name) => !has?.has(PermissionFlagsBits[name])).map((name) => THREAD_PERMISSIONS[name]);
}

// off, tournament or event: where a set's posts go
function threadMode(set) {
  const { threads } = messageSettings();
  const tournament = tournamentOf(set);
  // parked on the website, so a player's own post there lands in the channel, not a new thread
  if (tournament?.archivedAt && !tournament.tracked) return 'off';
  // a tracked tournament posts every set, so it gets its own thread even with threads off
  return threads === 'off' && tournament?.tracked ? 'tournament' : threads;
}

// stands in for the channel when posting a set. with /t-o auto-posts threads on it sends to the tournament's
// or the event's thread, and to the channel when the thread can't be used, so a permission change never loses a post
export function tournamentPosts(set, postChannel) {
  const send = async (message) => {
    // embeds never ping, but a start.gg name in content would, so default mentions off
    message.allowedMentions ??= { parse: [] };
    const mode = threadMode(set);
    if (mode === 'off') return postChannel.send(message);
    try {
      const sent = await (await tournamentThread(set.event, mode === 'event', postChannel)).send(message);
      health.threadError = null;
      return sent;
    } catch (err) {
      console.error(`posting in the thread for ${set.event.tournament.name} failed, posting in the channel:`, err.message);
      health.threadError = err.message;
      return postChannel.send(message);
    }
  };
  return { send };
}

// pinning the starter needs manage messages, but threads work without it so a failed pin just logs
async function pinThreadCard(card, tournament, postChannel) {
  try {
    await card.pin();
  } catch (err) {
    console.error(`pinning the thread starter for ${tournament.name} failed:`, err.message);
    return false;
  }
  await deletePinNotice(card, tournament, postChannel);
  return true;
}

// discord posts "Samatracker pinned a message to this channel" under every pin, one per thread, so the bot
// deletes its own notice right away. the pin stays. one it can't find or delete just logs
async function deletePinNotice(card, tournament, postChannel) {
  try {
    const after = await postChannel.messages.fetch({ after: card.id, limit: 10 });
    const notice = after.find((message) => message.type === MessageType.ChannelPinnedMessage
      && message.reference?.messageId === card.id && message.author?.id === postChannel.client.user.id);
    await notice?.delete();
  } catch (err) {
    console.error(`deleting the pin notice for ${tournament.name} failed:`, err.message);
  }
}

// the starter lives in the channel, so unpinning goes through its saved channel and message ids. true when there's
// nothing left to unpin, false to try again next check. what is which one, for the logs
async function unpin(postChannel, thread, what) {
  try {
    const { messages } = await postChannel.client.channels.fetch(thread.channelId ?? postChannel.id);
    await messages.unpin(thread.messageId);
  } catch (err) {
    if (![RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownChannel].includes(err.code)) {
      console.error(`unpinning ${what} failed:`, err.message);
      return false;
    }
  }
  return true;
}

// the first post for a tournament, or for an event when byEvent, puts a card with its name in the channel and
// starts the thread on it. saved by slug, since sets don't come with the tournament id, so a restart keeps using
// the same one. event slugs start with their tournament's, so both kinds share state.threads without clashing.
// each thread pins its card so it stays easy to find, and unpinFinishedThreads takes it off once over
async function tournamentThread(event, byEvent, postChannel) {
  const { tournament } = event;
  const slug = byEvent ? event.slug : tournament.slug;
  const saved = state.threads[slug];
  if (saved) {
    // an archived thread opens back up when something's sent in it. a deleted one gets replaced
    const thread = await postChannel.threads.fetch(saved.id).catch((err) => {
      if (err.code === RESTJSONErrorCodes.UnknownChannel) return null;
      throw err;
    });
    if (thread) return thread;
    // its card stays in the channel, so a pinned one comes off before the replacement goes up
    if (hasPin(saved)) await unpin(postChannel, saved, `the old thread starter for ${tournament.name}`);
  }

  // checked before the card goes out, or every set would leave another card with no thread on it
  const missing = missingThreadPermissions(postChannel);
  // in english, since it's logged, and /sama-status shows it like the other errors it quotes
  if (!missing) throw new Error('threads can\'t be started in this channel');
  if (missing.length) throw new Error(`missing ${missing.join(' and ')}`);

  const card = await sendCard(postChannel, byEvent ? embeds.eventThread(event) : embeds.tournamentThread(tournament));
  const thread = await card.startThread({ name: threadName(event, byEvent), autoArchiveDuration: ThreadAutoArchiveDuration.OneDay });
  // forgetting an old thread takes its pin off too, so pins don't outlast the 14 days
  for (const [oldSlug, old] of Object.entries(state.threads)) {
    if (!isOld(old)) continue;
    if (hasPin(old)) await unpin(postChannel, old, 'an old thread starter');
    delete state.threads[oldSlug];
  }
  state.threads[slug] = {
    id: thread.id,
    at: secondsNow(),
    channelId: card.channelId ?? postChannel.id,
    messageId: card.id,
    pinned: await pinThreadCard(card, tournament, postChannel),
  };
  save();
  return thread;
}

// pinned tournament and event starters whose tournament is over get unpinned, all of a tournament's at once. over
// means past the end plus time for locals running late, or placements already posted for a TO with a far-out end
// date. an event's card used to come off when that event finished, so with one thread per event the pin moved
// from event to event, and only the one still going stayed pinned
export async function unpinFinishedThreads(postChannel = currentChannel()) {
  if (!postChannel?.client) return;
  const now = secondsNow();
  for (const [slug, thread] of Object.entries(state.threads)) {
    if (!hasPin(thread)) continue;
    if (isOld(thread, now)) {
      if (await unpin(postChannel, thread, 'an old thread starter')) delete state.threads[slug];
      continue;
    }
    const tournament = Object.values(state.tournaments).find((each) => isThreadOf(each, slug));
    // not tracked yet, or already pruned. deletions unpin on the way out, so this waits
    if (!tournament || (!tournament.resultsPosted && now <= runsUntil(tournament))) continue;
    if (await unpin(postChannel, thread, `the thread starter for ${tournament.name}`)) thread.pinned = false;
  }
  save();
}

// a tournament going away takes its pins off first, so deleted and unpublished ones don't stay pinned.
// that covers its event threads too, since unpinFinishedThreads skips tournaments that are gone
export async function unpinTournamentThread(postChannel, tournament) {
  if (!postChannel?.client) return;
  for (const [slug, thread] of Object.entries(state.threads)) {
    if (!isThreadOf(tournament, slug) || !hasPin(thread)) continue;
    if (await unpin(postChannel, thread, `the thread starter for ${tournament.name}`)) thread.pinned = false;
  }
}

// a tournament's thread goes by its slug, and an event's by its own, which starts with the tournament's
const isThreadOf = (tournament, slug) => slug === tournament.slug || slug.startsWith(`${tournament.slug}/event/`);

// discord caps thread names at 100. a long tournament name gets cut before the event's, which tells the threads apart
function threadName(event, byEvent) {
  const { name } = event.tournament;
  if (!byEvent) return name.slice(0, 100);
  const suffix = ` · ${event.name}`.slice(0, 100);
  return `${name.slice(0, 100 - suffix.length)}${suffix}`;
}
