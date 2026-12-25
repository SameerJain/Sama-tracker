import { leaveReminders } from '../commands/notify.js';
import { inGuildContext } from '../store.js';
import { LOG_IN_AGAIN } from './actions.js';
import { connectedServer, servers } from './bot.js';
import { STAYS, countMyData, deleteMyData, myData } from './my-data.js';
import { endSessions, sessionsOf } from './sessions.js';

// someone's own page: where they're logged in, and what the bot has saved about them

export function accountSnapshot({ id, sessionId }) {
  return {
    sessions: sessionsOf(id ?? 'recovery').map(({ id: session, at, seenAt, browser }) => ({ id: session, at, seenAt, browser, current: session === sessionId })),
    data: id ? countMyData(id) : [],
    stays: STAYS,
  };
}

const NOBODY = { error: "The recovery key isn't a person, so there's nothing saved about it." };

// the names of the servers where discord wouldn't let the bot take the reminder role off them
async function keptReminders(id) {
  const guilds = servers().map((server) => connectedServer(server.id)).filter(Boolean);
  const left = await Promise.all(guilds.map((guild) => inGuildContext(guild.id, () => leaveReminders(guild, id))));
  return guilds.filter((_, i) => !left[i]).map(({ name }) => name);
}

const ACTIONS = {
  'end-session': ({ id }, params) => {
    const mine = sessionsOf(id ?? 'recovery').find((session) => session.id === params.id);
    if (!mine) return { error: 'That one is already logged out.' };
    endSessions([mine.id]);
    return { said: `Logged out ${mine.browser}.` };
  },
  'end-others': ({ id, sessionId }) => {
    const others = sessionsOf(id ?? 'recovery').filter((session) => session.id !== sessionId);
    // each one writes the whole file twice, so not for nothing
    if (others.length) endSessions(others.map((session) => session.id));
    return { said: 'Logged out everywhere else.' };
  },
  'download-data': ({ id }) => {
    if (!id) return NOBODY;
    return { said: 'Downloaded everything saved about you.', file: `sama-tracker-my-data-${new Date().toISOString().slice(0, 10)}.json`, data: myData(id) };
  },
  'delete-data': async ({ id, recent }, params) => {
    if (!id) return NOBODY;
    if (!recent) return { status: 403, error: LOG_IN_AGAIN, again: true };
    if (params.confirmed !== true) return { error: 'Refresh the page and confirm this one.' };
    const kept = await keptReminders(id);
    deleteMyData(id);
    const role = kept.length ? [`The registration reminder role is still on you in ${kept.join(', ')}, so ask a mod there to take it off.`] : [];
    return { said: ["Your data is deleted and you're logged out everywhere.", ...role, ...STAYS].join(' '), kept: kept.length > 0 };
  },
};

export function accountAction(viewer, action, params) {
  if (!Object.hasOwn(ACTIONS, action)) return { error: "The page asked for something the bot doesn't know. Refresh it." };
  return ACTIONS[action](viewer, params);
}
