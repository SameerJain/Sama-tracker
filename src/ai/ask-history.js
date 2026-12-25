// who asked the helper, when, and what it said back, per server for the website to show.
// only Smash helper replies sent in Discord. cap the history per server.
import { isOptedOut } from '../accounts.js';
import { state, save } from '../store.js';
import { secondsNow } from '../time.js';

export const ASK_HISTORY_KEPT = 50;

export function logAskHistory({ kind, question, answer, by, name }) {
  // someone who deleted their data, maybe while the helper was still answering
  const who = isOptedOut(by) ? { by: null, name: 'Someone who deleted their data' } : { by, name };
  state.askHistory = [...state.askHistory, {
    at: secondsNow(),
    ...who, kind,
    question: String(question ?? ''),
    answer: String(answer ?? ''),
  }].slice(-ASK_HISTORY_KEPT);
  save();
}
