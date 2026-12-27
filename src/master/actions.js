import { inGuildContext, state } from '../store.js';
import { serverOff } from '../message-settings.js';
import { accessIn, turnedAway } from './access.js';
import { asActor } from './activity.js';
import { NEEDS_YES, botActions, pageActions } from './admin.js';
import { audit } from './audit.js';
import { connectedServer, servers } from './bot.js';
import { pressButton, runCommand, setupLocked, suggestOptions } from './commands.js';
import { emergencyAction } from './emergency.js';
import { BOT_ACTIONS, SERVER_ACTIONS, atLeast, needsRecentLogin } from './levels.js';
import { checkNow, postNow, postProgress } from './post-now.js';
import { PRESETS, applyPreset } from './presets.js';
import { previewTracking, trackPlayers } from './tracking.js';
import { userActions } from './users.js';

// everything a server's pages can do, by the name they send. each runs inside that server and gets what the page sent, the
// server's id, its discord side, which is null once the bot left, and by: { viewer, level, member }, who's asking. it
// answers with an error or with what the page needs back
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
};

// the same for what's about the whole bot, which gets who's asking and what the page sent
const FOR_THE_BOT = {
  ...userActions,
  ...botActions,
  emergency: emergencyAction,
  check: (_, params) => checkNow(params),
};

const needsYes = (action, { op }) => NEEDS_YES.has(action) || (action === 'emergency' && ['kill', 'rollback'].includes(op));

export const LOG_IN_AGAIN = 'This one needs a login from the last 15 minutes. Log in again, then come back and press it.';
export const NO_SERVER = "You can't manage that server here, or the bot isn't in it.";

// why this can't go ahead, or nothing
function refusal(viewer, level, levels, action, params) {
  // a name nobody gave a level, __proto__ included, is a no
  if (!Object.hasOwn(levels, action)) return { status: 400, error: "The page asked for something the bot doesn't know. Refresh it." };
  if (!atLeast(level, levels[action])) return turnedAway(viewer, "You can't change that here.");
  if (needsRecentLogin(action, params) && !viewer.recent) return { status: 403, error: LOG_IN_AGAIN, again: true };
  if (needsYes(action, params) && params.confirmed !== true) return { error: 'Refresh the page and confirm this one.' };
}

// what the Activity section says a change came from
function sourceOf(action, { preset }) {
  if (action === 'apply-preset' && Object.hasOwn(PRESETS, preset)) return PRESETS[preset].name;
  return action === 'undo-activity' ? 'Undo' : 'Website';
}

// what goes in the bot's own log too, since these are the owner's powers or can't be taken back
const LOGGED = {
  'delete-server': "Deleted a server's data",
  'export-server': "Downloaded a server's data",
  perks: 'Changed what a server is allowed',
};

// what someone can do in a server, and why this can't go ahead there. what can't be taken back asks discord a second time,
// right now, but only once the kept answer lets it through: asking for just anyone would let them keep discord busy
async function checkAccess(viewer, guildId, action, params, fresh = false) {
  const access = await accessIn(viewer, guildId, { fresh });
  const refused = access ? refusal(viewer, access.level, SERVER_ACTIONS, action, params) : turnedAway(viewer, NO_SERVER);
  if (refused || fresh || !needsRecentLogin(action, params)) return { access, refused };
  return checkAccess(viewer, guildId, action, params, true);
}

// a TO changes these with the setup commands in discord, so switching those off holds for them too
const SETUP = new Set(['help-replies', 'back-online', 'sports-channel']);

export async function serverAction(viewer, guildId, action, params = {}) {
  const { access, refused } = await checkAccess(viewer, guildId, action, params);
  if (refused) return refused;
  const { name } = servers().find(({ id }) => id === guildId);
  return inGuildContext(guildId, async () => {
    if (state.emergency.killed && !(action === 'command' && params.name === 'sama-status' && viewer.owner)) {
      return { error: 'The bot is stopped right now, so nothing here can change.' };
    }
    // its data is still theirs to delete
    if (serverOff(guildId) && !['delete-server', 'export-server'].includes(action)) return { error: "The bot's owner switched it off in this server, so nothing here can change." };
    const locked = SETUP.has(action) && setupLocked(access.level);
    if (locked) return { error: locked };
    const who = { by: viewer.id, name: viewer.name, what: sourceOf(action, params) };
    const result = await asActor(who, () => ACTIONS[action](params, guildId, connectedServer(guildId), { viewer, ...access }));
    if (LOGGED[action] && !result.error) audit(viewer, LOGGED[action], name);
    return result;
  });
}

export async function botAction(viewer, action, params = {}) {
  const level = (viewer.owner && 'owner') || (viewer.admin && 'admin');
  return refusal(viewer, level, BOT_ACTIONS, action, params) ?? FOR_THE_BOT[action](viewer, params);
}
