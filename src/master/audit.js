import { flushSave, state } from '../store.js';
import { secondsNow } from '../time.js';

// what happened to the bot as a whole: who logged in, and what its owner and admins did. a server's own settings have their
// activity list for that. it goes in the log as well, so clearing one doesn't clear the other
const KEPT = 1000;

// about is who or what it was done to
export function audit(viewer, what, about = null) {
  const { id: by, name } = viewer;
  state.audit = [...state.audit, { at: secondsNow(), by, name, what, about }].slice(-KEPT);
  flushSave();
  console.log(`website: ${what}${about ? ` (${about})` : ''}, by ${by ?? name}`);
}
