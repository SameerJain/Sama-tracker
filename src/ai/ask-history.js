// who asked the helper, when, and what it said back, per server for /master to show.
// only Smash helper replies sent in Discord. cap the history per server.
import { state, save } from '../store.js';
import { secondsNow } from '../time.js';

export const ASK_HISTORY_KEPT = 50;

export function logAskHistory({ kind, question, answer, by, name }) {
  state.askHistory = [...state.askHistory, {
    at: secondsNow(),
    by, name, kind,
    question: String(question ?? ''),
    answer: String(answer ?? ''),
  }].slice(-ASK_HISTORY_KEPT);
  save();
}
