import { isMultiGuild, state } from '../store.js';
import * as embeds from '../embeds/index.js';
import { secondsNow } from '../time.js';
import { announcementServers, isGoingOut, sendAnnouncements } from '../tracker/announcements.js';
import { audit } from './audit.js';

// the owner's message to every server: a preview, then sending it. see tracker/announcements.js

export const MESSAGE_LENGTH = 2000;
const KEPT = 20;
const inServers = (n) => (n === 1 ? '1 server' : `${n} servers`);

// what they typed, or why it can't go out
function check({ text }) {
  if (!isMultiGuild()) return { error: 'This bot is only in one server, so write there yourself.' };
  const message = String(text ?? '').trim();
  if (!message) return { error: 'Write a message first.' };
  if (message.length > MESSAGE_LENGTH) return { error: `That's ${message.length} characters, and ${MESSAGE_LENGTH} is the most.` };
  const { ids, skipped } = announcementServers();
  if (!ids.length) return { error: 'No server can get a message right now.' };
  // a second press, or a second tab
  if (state.announcements.some((each) => each.text === message && isGoingOut(each))) return { error: 'That one is still going out.' };
  return { message, ids, skipped };
}

export const announceActions = {
  'preview-announcement': (_, params) => {
    const { error, message, ids, skipped } = check(params);
    if (error) return { error };
    return { text: message, servers: ids.length, skipped, embeds: embeds.withImage([embeds.announcement(message)]).map((card) => card.toJSON()) };
  },
  announce: (viewer, params) => {
    const { error, message, ids } = check(params);
    if (error) return { error };
    const entry = { at: secondsNow(), by: viewer.name, text: message, servers: ids.length, waiting: ids };
    state.announcements = [...state.announcements, entry].slice(-KEPT);
    audit(viewer, 'Sent a message to every server', inServers(ids.length));
    // a hundred servers take longer than a browser waits
    sendAnnouncements().catch(console.error);
    return { said: `Sending it to ${inServers(ids.length)}. Refresh the page to see how many have it.` };
  },
};

// the ones sent before, newest first, for the page
export const sentAnnouncements = () => state.announcements.map((each) => (
  { at: each.at, by: each.by, text: each.text, servers: each.servers, got: each.servers - each.waiting.length, goingOut: isGoingOut(each) })).reverse();
