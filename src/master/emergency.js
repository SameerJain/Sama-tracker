import { flushSave, state } from '../store.js';
import { secondsNow } from '../time.js';
import { deployLatest, restartService, rollbackDeployment } from './railway.js';

function saveEmergency(changes) {
  state.emergency = { ...state.emergency, ...changes, at: secondsNow() };
  flushSave();
}

// what each button asks railway for, and what's saved once railway confirms it. a failed one saves nothing, so the bot
// stays exactly as it was
const RAILWAY = {
  rollback: [rollbackDeployment, { awaiting: 'rollback' }],
  // clears a kill in the same save, so the newest version comes up running
  deploy: [deployLatest, { killed: false, awaiting: null }],
  'restart-service': [restartService],
};

let railwayBusy = false;

export async function emergencyAction({ op }) {
  // the loops and handlers check this saved switch, so neither needs railway
  if (op === 'kill' || op === 'restart') {
    saveEmergency({ killed: op === 'kill' });
    return { ok: true };
  }
  if (!Object.hasOwn(RAILWAY, op)) return { error: `unknown emergency op ${op}` };
  // railway gets one change at a time, so a double click or a second tab can't roll back or deploy twice
  if (railwayBusy) return { error: 'Railway is still working on the last change. Try again in a minute.' };
  railwayBusy = true;
  const [change, saved] = RAILWAY[op];
  try {
    await change();
    if (saved) saveEmergency(saved);
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  } finally {
    railwayBusy = false;
  }
}
