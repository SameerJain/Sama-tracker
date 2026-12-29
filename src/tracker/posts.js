import { RESTJSONErrorCodes } from 'discord.js';
import * as embeds from '../embeds/index.js';
import { countPost } from '../master/usage.js';
import { messageEnabled } from '../message-settings.js';
import { state, save } from '../store.js';
import { secondsNow } from '../time.js';
import { currentChannel } from './shared.js';

// how automatic posts go out. everything they say can come from start.gg, so each one says who it can ping

// discord allows 100 mentions a message, and 2000 chars fits about 80
const MENTIONS_PER_MESSAGE = 80;

// roll calls, placements and the rest name people but never ping them
export const sendQuietly = (postChannel, message) => postChannel.send({ ...message, allowedMentions: { parse: [] } });
export const sendCard = (postChannel, card) => sendQuietly(postChannel, { embeds: embeds.withImage([card]) });

// posts that failed after their first message, by channel and then by what they're about, with what went out.
// shortcut: a restart forgets these and starts the post over, save them if that turns out to happen
const unfinished = new WeakMap();

// fewest messages that fit discord's limits, each only while stillOn says so. returns the ones that went out. with an about,
// trying one again after it failed partway carries on from there, unless what already went out would say something else now
export async function sendCards(postChannel, cards, { stillOn = () => true, about = null } = {}) {
  const batches = embeds.messages(cards);
  const before = unfinished.get(postChannel)?.get(about);
  unfinished.get(postChannel)?.delete(about);
  const went = before?.said.every((said, i) => said === JSON.stringify(batches[i])) ? before : { said: [], sent: [] };
  try {
    for (const batch of batches.slice(went.said.length)) {
      if (stillOn()) went.sent.push(await sendQuietly(postChannel, { embeds: batch }));
      went.said.push(JSON.stringify(batch));
    }
  } catch (err) {
    if (about && went.sent.length) {
      if (!unfinished.has(postChannel)) unfinished.set(postChannel, new Map());
      unfinished.get(postChannel).set(about, went);
    }
    throw err;
  }
  return went.sent;
}

// the switch gets checked before each message in case it's turned off partway. the kill switch fails it instead, so it isn't
// marked as posted and goes out once the bot starts again
export async function post(cards, type, tournament, dueAt, postChannel = currentChannel()) {
  const stillOn = () => {
    if (state.emergency?.killed) throw new Error('the bot is stopped');
    return messageEnabled(type, dueAt);
  };
  stillOn();
  const sent = await sendCards(postChannel, cards, { stillOn, about: tournament.id && `${type}:${tournament.id}` });
  if (sent.length) countPost(type);
  return sent;
}

// ids only ever form a mention. anything with mention syntax in it stays out instead of going in as text
export const mentionable = (id) => Boolean(id) && /^[\w-]+$/.test(String(id));
export const mentions = (discordIds) => discordIds.filter(mentionable).map((id) => `<@${id}>`).join(' ');

// the card and its buttons go with the first batch of pings, or alone if there's nobody to ping. the rest
// stop if stillOn says the switch was turned off partway through. returns the message with the card
export async function sendPinging(postChannel, ids, text, card, { components = [], stillOn = () => true } = {}) {
  let first;
  for (let i = 0; i === 0 || (i < ids.length && stillOn()); i += MENTIONS_PER_MESSAGE) {
    // ping lists come from discord, but the filter stays here so no caller can pass mention syntax through
    const users = ids.slice(i, i + MENTIONS_PER_MESSAGE).filter(mentionable);
    const sent = await postChannel.send({
      content: users.length ? `${mentions(users)} ${text}` : undefined,
      embeds: i === 0 ? embeds.withImage([card]) : [],
      components: i === 0 ? components : [],
      allowedMentions: { users },
    });
    first ??= sent;
  }
  return first;
}

// posts that can turn out wrong, saved in state by channel and message id so a later check can edit them. a message
// object can't outlast a restart

const WATCHED_KEPT = 200;

export const postRefs = (messages) => messages.filter((message) => message?.id)
  .map((message) => ({ channelId: message.channelId, messageId: message.id }));

// saves a post about a set in one of state's lists. start.gg's preview sets have ids like preview_1_2 that can't
// be looked up, so there's nothing to watch on those
export function watchPost(list, message, set, details) {
  if (!message?.id || !/^\d+$/.test(set.id)) return;
  state[list] = [...state[list], { setId: set.id, ...postRefs([message])[0], ...details }].slice(-WATCHED_KEPT);
}

// a list's posts from the last so many minutes. older ones are forgotten
export function stillWatched(list, minutes) {
  const now = secondsNow();
  const recent = state[list].filter((each) => (each.at ?? each.calledAt) > now - minutes * 60);
  if (recent.length !== state[list].length) {
    state[list] = recent;
    save();
  }
  return recent;
}

export function stopWatching(list, post) {
  state[list] = state[list].filter((each) => each !== post);
}

// the sets a list's posts are about, each once
export const setIds = (posts) => [...new Set(posts.map((each) => each.setId))];

// edits a saved post, payload or a function that makes it from the message as discord has it now.
// false when someone deleted the post or its thread, which is fine
export async function editPost(postChannel, { channelId, messageId }, payload) {
  try {
    const { messages } = await postChannel.client.channels.fetch(channelId);
    await messages.edit(messageId, typeof payload === 'function' ? payload(await messages.fetch(messageId)) : payload);
    return true;
  } catch (err) {
    if ([RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownChannel].includes(err.code)) return false;
    throw err;
  }
}

// strikes through a ping that turned out wrong and says why. an edit never pings, the mentions just stay so they can
// see it was theirs
export function crossOut(postChannel, post, why, changes = {}) {
  const { discordIds, text } = post;
  const content = discordIds.length ? `${mentions(discordIds)} ~~${text}~~ ${why}` : why;
  return editPost(postChannel, post, { content, ...changes, allowedMentions: { parse: [] } });
}
