import { inGuildContext, state } from '../store.js';
import { asActor } from './activity.js';
import { NEEDS_YES, pageActions } from './admin.js';
import { connectedServer, servers } from './bot.js';
import { pressButton, runCommand, suggestOptions } from './commands.js';
import { emergencyAction } from './emergency.js';
import { checkNow, postNow, postProgress } from './post-now.js';
import { PRESETS, applyPreset } from './presets.js';
import { previewTracking, trackPlayers } from './tracking.js';

// everything the page can do besides the emergency buttons, by the name it sends. each runs inside the picked server and
// gets what the page sent, the server's id and its discord side, which is null once the bot left. it answers with an error
// or with what the page needs back
const ACTIONS = {
  ...pageActions,
  command: runCommand,
  button: pressButton,
  autocomplete: suggestOptions,
  'apply-preset': applyPreset,
  'preview-tracking': previewTracking,
  'track-players': trackPlayers,
  force: postNow,
  'force-progress': postProgress,
  check: checkNow,
};

const needsYes = (action, { op }) => NEEDS_YES.has(action) || (action === 'emergency' && ['kill', 'rollback'].includes(op));

// what the Activity section says a change came from
function sourceOf(action, { preset }) {
  if (action === 'apply-preset' && Object.hasOwn(PRESETS, preset)) return PRESETS[preset].name;
  return action === 'undo-activity' ? 'Undo' : 'Dashboard';
}

// whoever has the master key is the owner, so nothing here checks who's asking
export async function masterAction(guildId, action, params = {}) {
  const ids = servers().map(({ id }) => id);
  const current = guildId ?? ids[0] ?? null;
  // a typo must not make a junk server, and __proto__ must not reach the store
  if (current !== null && !ids.includes(current)) return { error: 'unknown server' };
  if (needsYes(action, params) && params.confirmed !== true) return { error: 'Refresh the dashboard and confirm this action.' };
  return inGuildContext(current, () => {
    if (action === 'emergency') return emergencyAction(params);
    if (state.emergency.killed && !(action === 'command' && params.name === 'sama-status')) {
      return { error: 'The bot is stopped. Turn it back on in the Emergency section.' };
    }
    if (!Object.hasOwn(ACTIONS, action)) return { error: `unknown action ${action}` };
    const who = { by: null, name: null, what: sourceOf(action, params) };
    return asActor(who, () => ACTIONS[action](params, current, connectedServer(current)));
  });
}
