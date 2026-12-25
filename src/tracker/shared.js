import { AsyncLocalStorage } from 'node:async_hooks';
import * as startgg from '../startgg/index.js';
import { state } from '../store.js';
import { secondsNow } from '../time.js';

// after downtime, don't post sets older than this
export const CATCH_UP_HOURS = 3;
// what the bot can't post in a channel without, and what /t-o auto-posts threads needs on top, named the way discord's
// settings show them. replies put them through permissionList so they read in the server's language
export const POSTING_PERMISSIONS = { ViewChannel: 'View Channel', SendMessages: 'Send Messages', EmbedLinks: 'Embed Links' };
export const THREAD_PERMISSIONS = { CreatePublicThreads: 'Create Public Threads', SendMessagesInThreads: 'Send Messages in Threads' };

// for /sama-status
export const health = {
  startedAt: secondsNow(),
  downSince: null,
  skippedBefore: null,
  setCheck: null,
  setError: null,
  tournamentCheck: null,
  slippiCheck: null,
  slippiError: null,
  threadError: null,
  billsCheck: null,
  billsError: null,
  sabresCheck: null,
  sabresError: null,
};

// the posts channel. a single-server build sets it once at startup. multi-server checks all run at once,
// so each server's goes inside inChannel: a shared variable would let a check that awaited start.gg come
// back to the channel another server's check had switched it to, and post there
const channelLocal = new AsyncLocalStorage();
let rootChannel = null;

export function setChannel(postChannel) {
  rootChannel = postChannel;
}

export const currentChannel = () => channelLocal.getStore() ?? rootChannel;
export const inChannel = (postChannel, fn) => channelLocal.run(postChannel, fn);

// one run at a time so nothing posts twice. if a run is already waiting, extra calls
// get dropped since it'll see the latest players anyway. background even when a
// command kicks it off, so it doesn't cut in front of other commands. isLive is for sets going on now, which go ahead of
// the slower checks
export function queued(check, line) {
  let last = Promise.resolve();
  let waiting = false;
  return () => {
    if (waiting) return last;
    waiting = true;
    last = last.then(() => {
      waiting = false;
      // the website's kill switch: checked when the run starts, so a kill mid-wait still stops it
      if (state.emergency?.killed) return;
      return startgg.inBackground(check, line);
    }).catch(console.error);
    // whoever kicked a check off (the master view's buttons) can await the run that covers it instead
    // of being told it finished while it was only queued
    return last;
  };
}
