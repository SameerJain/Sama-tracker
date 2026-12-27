import * as embeds from '../embeds/index.js';
import { activePause, serverOff } from '../message-settings.js';
import { inGuildContext, postsChannelId, save, state } from '../store.js';
import { HOUR, secondsNow } from '../time.js';
import { areaChannel, eachGuild, joinedServers } from './channels.js';
import { sendCard } from './posts.js';

// a message the bot's owner writes on the website for every server. it goes where bot updates do, whether or not a server has
// those on, and still goes out while the owner has the bot stopped, since that's when people wonder what's going on

// a server discord wouldn't take it in gets tried again this long
const TRY_FOR = HOUR;
export const isGoingOut = ({ at, waiting }) => waiting.length > 0 && secondsNow() < at + TRY_FOR;

const canGet = (id) => !serverOff(id) && Boolean(postsChannelId(id)) && !inGuildContext(id, activePause);

// the servers one would go to now, and how many it wouldn't: paused, switched off, or with no bot channel yet
export function announcementServers() {
  const joined = [...joinedServers().keys()];
  const ids = joined.filter(canGet);
  return { ids, skipped: joined.length - ids.length };
}

let sending = false;

// sends what's still waiting. each server comes off the list as it gets one, so a restart partway carries on with the rest
export async function sendAnnouncements() {
  const goingOut = state.announcements.filter(isGoingOut);
  if (sending || !goingOut.length) return;
  sending = true;
  try {
    await eachGuild(async (id, channel) => {
      for (const announcement of goingOut) {
        if (!announcement.waiting.includes(id) || activePause()) continue;
        try {
          await sendCard(await areaChannel('updates', channel), embeds.announcement(announcement.text));
          announcement.waiting = announcement.waiting.filter((each) => each !== id);
          save();
        } catch (err) {
          console.error(`posting the owner's message failed in ${id}:`, err.message);
        }
      }
    });
  } finally {
    sending = false;
  }
}
