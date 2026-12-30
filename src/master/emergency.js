import { flushSave, state } from '../store.js';
import { secondsNow } from '../time.js';
import { audit } from './audit.js';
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

// what the bot's own log calls each, and what the page says once it's done
const CALLED = {
  kill: 'Stopped the bot', restart: 'Started the bot again', rollback: 'Requested a rollback', deploy: 'Requested the newest version',
  'restart-service': 'Requested a service restart',
};
const SAID = {
  kill: 'Stopped the bot. Nothing runs until you start it again here.',
  restart: 'The bot is running again.',
  rollback: 'Rolling back. This page can stop working for a minute.',
  deploy: 'Deploying the newest version. This page can stop working for a minute.',
  'restart-service': 'Restarting the bot. This page can stop working for a minute.',
};

export async function emergencyAction(viewer, { op }) {
  // the loops and handlers check this saved switch, so neither needs railway
  if (op === 'kill' || op === 'restart') {
    saveEmergency({ killed: op === 'kill' });
    audit(viewer, CALLED[op]);
    return { ok: true, said: SAID[op] };
  }
  if (!Object.hasOwn(RAILWAY, op)) return { error: `unknown emergency op ${op}` };
  // railway gets one change at a time, so a double click or a second tab can't roll back or deploy twice
  if (railwayBusy) return { error: 'Railway is still working on the last change. Try again in a minute.' };
  railwayBusy = true;
  const [change, saved] = RAILWAY[op];
  try {
    // before it goes, since a deploy can end this process
    audit(viewer, CALLED[op]);
    try {
      await change();
    } catch (err) {
      audit(viewer, 'Railway did not confirm the change', op);
      return { error: err.message };
    }
    if (saved) saveEmergency(saved);
    audit(viewer, 'Railway confirmed the request', op);
    return { ok: true, said: SAID[op] };
  } finally {
    railwayBusy = false;
  }
}
