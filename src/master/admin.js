import { isMultiGuild, save, serverKeys, state } from '../store.js';
import { FUN_LIMITS } from '../message-settings.js';
import { PRICES } from './usage.js';
import { clearFunPosts, switchFunLanguage } from '../fun/index.js';
import { refreshCommands } from '../commands/picker.js';
import { applySettings } from '../commands/settings.js';
import { count } from '../format.js';
import { language } from '../i18n/index.js';
import { secondsNow } from '../time.js';
import { runsUntil } from '../tracker/saved-tournament.js';
import { undoActivity } from './activity.js';
import { audit } from './audit.js';
import { connectedServer, serverName, servers } from './bot.js';
import { configSummary } from './readiness.js';
import { deleteServer, resetSettings } from './server-data.js';
import { reasonOf } from './users.js';

// how long the bot can keep a server's data after the bot leaves it, in days
export const RETENTION = {
  30: 'Delete it after 30 days',
  90: 'Delete it after 90 days',
};

// where a piece of /feedback stands
export const FEEDBACK_STATUSES = { open: 'Open', investigating: 'Investigating', resolved: 'Resolved' };

// a preset changes too much to do by accident, and the rest can't be taken back. the page asks first and sends confirmed along
export const NEEDS_YES = new Set(['apply-preset', 'reset-settings', 'delete-server', 'clear-fun-queue', 'block-server']);

const TOURNAMENT_GONE = 'That tournament isn\'t here anymore. Refresh the page.';
// hasOwn, since the id comes from the browser and could be __proto__
const savedTournament = (id) => (Object.hasOwn(state.tournaments, id) ? state.tournaments[id] : null);

// the Not tracked list: still to come or going on, with a tracked player in it
export const isUntracked = ({ tracked, archivedAt, resultsPosted, userIds, startAt, endAt }) => (
  !tracked && !archivedAt && !resultsPosted && Boolean(userIds?.length) && secondsNow() <= (endAt ?? startAt ?? 0));

function saveSetting(name, value) {
  state.messages[name] = value;
  save();
  return { ok: true };
}

// any channel or the main one. the setting is on when this one is picked
const saveChannelChoice = (name, onWhen) => ({ channel }) => {
  if (!['any', 'main'].includes(channel)) return { error: 'Choose any channel or the main bot channel.' };
  return saveSetting(name, channel === onWhen);
};

// sends discord the server's command list again. a server the bot left has none to send
const sendCommandList = async (guild) => !guild?.commands || refreshCommands(guild);

async function saidWith(said, guild) {
  const sent = await sendCommandList(guild);
  return { said: sent ? said : `${said} Discord didn't take the new command list, so flip any command group to send it again.` };
}

// what only a server's pages can change, by the name its button or dropdown sends, called the way actions.js says. the ones
// behind a button also get the boxes in its section as text, and answer with what to say
export const pageActions = {
  'back-online': ({ on }) => {
    if (typeof on !== 'boolean') return { error: 'Turn Back online on or off.' };
    return saveSetting('backOnline', on);
  },
  'web-only': async ({ on }, _, guild) => {
    if (typeof on !== 'boolean') return { error: 'Turn website-only controls on or off.' };
    return { ...saveSetting('webOnly', on), registered: await sendCommandList(guild) };
  },
  'help-replies': ({ visibility }) => {
    if (!['public', 'private'].includes(visibility)) return { error: 'Choose public or private help replies.' };
    return saveSetting('privateHelp', visibility === 'private');
  },
  'sports-channel': saveChannelChoice('sportsMainOnly', 'main'),
  'mention-channel': saveChannelChoice('mentionsAnywhere', 'any'),
  'fun-limits': (params) => {
    const funLimits = {};
    for (const [key, { label, max }] of Object.entries(FUN_LIMITS)) {
      const value = Number(params[key]);
      if (!/^\d+$/.test(params[key]) || value > max) return { error: `${label} is 0 to ${max}, and 0 turns it off.` };
      funLimits[key] = value;
    }
    saveSetting('funLimits', funLimits);
    return { said: 'Saved the fun post limits.' };
  },
  // parking an untracked tournament: out of Discord's pickers and both lists, still saved here to restore
  'archive-tournament': ({ id }) => {
    const tournament = savedTournament(id);
    if (!tournament) return { error: TOURNAMENT_GONE };
    if (tournament.tracked) return { error: 'That one is tracked. Stop tracking it instead.' };
    if (tournament.resultsPosted) return { error: 'That one already posted its results, so there\'s nothing to park.' };
    tournament.archivedAt = secondsNow();
    save();
    return { said: `Archived ${tournament.name}.` };
  },
  'restore-tournament': ({ id }) => {
    const tournament = savedTournament(id);
    if (!tournament) return { error: TOURNAMENT_GONE };
    delete tournament.archivedAt;
    // nobody wants the results of one from weeks ago
    const isOver = secondsNow() > runsUntil(tournament);
    if (isOver) tournament.resultsPosted = true;
    save();
    return { said: `Restored ${tournament.name}.${isOver ? " It's already over, so nothing posts for it." : ''}` };
  },
  'archive-tournaments': () => {
    const untracked = Object.values(state.tournaments).filter(isUntracked);
    for (const tournament of untracked) tournament.archivedAt = secondsNow();
    if (untracked.length) save();
    return { said: `Archived ${count(untracked.length, 'tournament')}.` };
  },
  'feedback-status': ({ id, status }) => {
    const entry = state.feedback.find((one) => one.id === id);
    if (!entry || !Object.hasOwn(FEEDBACK_STATUSES, status)) return { error: 'That feedback isn\'t here anymore. Refresh the page.' };
    entry.status = status;
    save();
    return { said: `Marked it ${FEEDBACK_STATUSES[status].toLowerCase()}.` };
  },
  'undo-activity': ({ id }, _, guild, { level }) => {
    const { said, error } = undoActivity(id, guild, applySettings, level);
    return error ? { error } : saidWith(said, guild);
  },
  'copy-summary': (_, id, guild) => ({ said: 'Copied. It has no names or ids in it.', copy: configSummary(guild) }),
  'export-server': (_, id) => ({
    said: 'Downloaded a copy of everything saved for this server.',
    file: `sama-tracker-${id}-${new Date().toISOString().slice(0, 10)}.json`,
    data: Object.fromEntries(serverKeys().map((key) => [key, state[key]])),
  }),
  'reset-settings': (_, id, guild) => {
    resetSettings(id);
    return saidWith('Reset the settings.', guild);
  },
  'delete-server': (_, id, guild) => {
    deleteServer(id, Boolean(guild));
    return saidWith('Deleted everything saved for this server.', guild);
  },
  // what the bot's owner allows this server past the usual
  perks: async ({ ai = Boolean(state.perks?.ai), unlimited = Boolean(state.perks?.unlimited) }, _, guild) => {
    if (typeof ai !== 'boolean' || typeof unlimited !== 'boolean') return { error: 'Turn both on or off.' };
    state.perks = { ai, unlimited };
    save();
    // its fun posts get made ahead from now on
    if (ai) switchFunLanguage(language());
    return { ok: true, registered: await sendCommandList(guild) };
  },
};

// 0 means claude never answers
const AI_LIMITS = { dollars: ['Dollars a day', 1000], questions: ['Questions a day', 1000] };

// what's set once for the whole bot. each gets who's asking and what the page sent, and answers with what to say
export const botActions = {
  // one setting like the queues it switches between: only priced models can be picked, so the cost of them is always
  // worked out
  'fun-model': (viewer, { model }) => {
    if (!Object.hasOwn(PRICES, model)) return { error: 'Pick a model from the list.' };
    state.funModel = model;
    audit(viewer, 'Changed the fun post model', model);
    return { said: `Saved. New fun posts use ${model}. Clear the queue to remake the ones waiting.` };
  },
  'clear-fun-queue': (viewer) => {
    clearFunPosts();
    audit(viewer, 'Cleared the fun post queue');
    return { said: 'Cleared the fun post queue. New posts are being made.' };
  },
  'ai-limits': (viewer, params) => {
    const limits = {};
    for (const [key, [label, max]] of Object.entries(AI_LIMITS)) {
      if (!/^\d{1,4}$/.test(params[key]) || Number(params[key]) > max) return { error: `${label} is 0 to ${max}, and 0 means none at all.` };
      limits[key] = Number(params[key]);
    }
    state.aiLimits = limits;
    audit(viewer, 'Changed the AI limits', `$${limits.dollars} and ${limits.questions} questions a day`);
    return { said: 'Saved the AI limits.' };
  },
  // the one copy that isn't on the host. logins stay out of it
  'download-everything': (viewer) => {
    const { webSessions: _logins, ...data } = state;
    audit(viewer, 'Downloaded a copy of everything saved');
    return { said: 'Downloaded a copy of everything saved.', file: `sama-tracker-${new Date().toISOString().slice(0, 10)}.json`, data };
  },
  retention: (viewer, { days }) => {
    if (!Object.hasOwn(RETENTION, days)) return { error: 'Pick how long to keep it from the list.' };
    state.retention = { days: Number(days) };
    audit(viewer, 'Changed how long data is kept', RETENTION[days]);
    return { said: 'Saved how long to keep a server\'s data.' };
  },
  // takes the bot out of a server and keeps it out, which that server's own managers can't undo. what's saved for it stays
  'block-server': async (viewer, { id, reason }) => {
    if (!isMultiGuild() || !servers().some((each) => each.id === id)) return { error: "That server isn't in the list anymore. Refresh the page." };
    const name = serverName(id);
    await connectedServer(id)?.leave();
    state.blockedServers[id] = { at: secondsNow(), by: viewer.name, name, reason: reasonOf(reason) };
    audit(viewer, 'Blocked a server', name);
    return { said: `Blocked ${name}. If someone adds the bot back, it leaves again.` };
  },
  'unblock-server': (viewer, { id }) => {
    if (!Object.hasOwn(state.blockedServers, id)) return { error: "That server isn't blocked anymore. Refresh the page." };
    const { name } = state.blockedServers[id];
    delete state.blockedServers[id];
    audit(viewer, 'Unblocked a server', name);
    return { said: `Unblocked ${name}. Someone with Manage Server there can add the bot again.` };
  },
};
