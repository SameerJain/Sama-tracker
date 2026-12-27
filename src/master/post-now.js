import { postsChannelId } from '../store.js';
import * as startgg from '../startgg/index.js';
import { MESSAGE_TYPES, activePause, offEverywhere } from '../message-settings.js';
import { areaChannel, checkDmReminders, checkRegReminders, checkTournaments } from '../tracker/index.js';
import { CantPost, forcePost } from './force.js';

// the page's Post now button and its background checks

const TOURNAMENT_POSTS = ['sets', 'streams', 'calls', 'next', 'starting', 'placements', 'top8', 'saved_results'];
const UPDATE_POSTS = ['updates', 'archive_updates'];

function areaOf(type) {
  if (UPDATE_POSTS.includes(type)) return 'updates';
  return TOURNAMENT_POSTS.includes(type) ? 'tournaments' : 'posts';
}

// the ones being made now, so the page can say how far along one is and pressing it again doesn't post twice
const posting = new Map();
const keyOf = (type, guildId) => `${guildId} ${type}`;

export function postProgress({ type }, guildId) {
  return { ok: true, ...posting.get(keyOf(type, guildId))?.progress() };
}

export async function postNow({ type }, guildId, guild) {
  if (!Object.hasOwn(MESSAGE_TYPES, type)) return { error: `unknown post ${type}` };
  if (offEverywhere('posts', type)) return { error: `${MESSAGE_TYPES[type]} is switched off everywhere for now, by the bot's owner.` };
  if (activePause()) return { error: 'This server is paused, so nothing posts there. Resume it first.' };
  if (!guild) return { error: 'Wait for the bot to connect to this server.' };
  let channel = null;
  // a discord event isn't a message, so it needs no channel
  if (type !== 'events') {
    const main = guild.channels.cache.get(postsChannelId());
    if (!main?.send) return { error: 'This server hasn\'t picked a bot channel yet. Pick one under Posts and channels first.' };
    channel = await areaChannel(areaOf(type), main);
  }
  const key = keyOf(type, guildId);
  if (!posting.has(key)) {
    // asks start.gg the way a command does, since someone's waiting, instead of behind every background check
    startgg.asCommand(() => {
      posting.set(key, { progress: startgg.commandProgress(), job: forcePost(type, guild, channel) });
    }, undefined, guild.id);
  }
  try {
    return { ok: true, type, sent: await posting.get(key).job };
  } catch (err) {
    if (err instanceof CantPost) return { error: err.message };
    throw err;
  } finally {
    posting.delete(key);
  }
}

const CHECKS = {
  tournaments: [checkTournaments, 'Checked the tournaments.'],
  reminders: [checkRegReminders, 'Sent the registration reminders that were due, if any.'],
  dms: [checkDmReminders, 'Sent the 1-hour DMs that were due, if any.'],
};

export async function checkNow({ name }) {
  if (!Object.hasOwn(CHECKS, name)) return { error: 'pick tournaments, reminders or dms' };
  const [check, said] = CHECKS[name];
  await check();
  return { ok: true, said };
}
