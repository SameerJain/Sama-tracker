import { inGuildContext, isMultiGuild, state } from '../store.js';
import { SWITCHES, activePause, offEverywhere, serverOff } from '../message-settings.js';
import { COMMAND_GROUPS } from '../commands/groups.js';
import { secondsNow } from '../time.js';
import { runsUntil } from '../tracker/saved-tournament.js';
import { audit } from './audit.js';
import { client, connectedServer, serverName, servers } from './bot.js';
import { deleteServer } from './server-data.js';
import { reasonOf } from './users.js';

// what the bot's owner can do about one server, or about one feature in all of them. none of it can be undone by the people
// who run that server

const GONE = { error: "That server isn't in the list anymore. Refresh the page." };
// a single-server build is only ever in its own, and has Stop the bot for that
const isListed = (id) => isMultiGuild() && servers().some((each) => each.id === id);

const entryFor = (viewer, id, reason) => ({ at: secondsNow(), by: viewer.name, name: serverName(id), reason: reasonOf(reason) });

// what came due while it was off stays skipped, the way it does after /t-o pause
function skipMissed() {
  const now = secondsNow();
  if (!activePause(now)) state.messages.pause = { what: 'all', until: now };
  for (const tournament of Object.values(state.tournaments)) if (now > runsUntil(tournament)) tournament.resultsPosted = true;
}

// the two kinds of switch a feature can have, with what each one is called
const FEATURES = { commands: COMMAND_GROUPS, posts: SWITCHES };
const labelOf = (kind, name) => (Object.hasOwn(FEATURES, kind) && Object.hasOwn(FEATURES[kind], name) ? FEATURES[kind][name].label : null);

// each gets who's asking and what the page sent, and answers with what to say. audit saves
export const controlActions = {
  // stays in the server and does nothing there: no commands, no posts, no start.gg requests
  'server-off': (viewer, { id, reason }) => {
    if (!isListed(id)) return GONE;
    const entry = entryFor(viewer, id, reason);
    state.serversOff[id] = entry;
    audit(viewer, 'Switched the bot off in a server', entry.name);
    return { said: `Switched the bot off in ${entry.name}. Nothing runs there until you switch it back on.` };
  },
  'server-on': (viewer, { id }) => {
    if (!serverOff(id)) return { error: "That server isn't switched off anymore. Refresh the page." };
    const { name } = state.serversOff[id];
    delete state.serversOff[id];
    if (state.guilds[id]) inGuildContext(id, skipMissed);
    audit(viewer, 'Switched the bot back on in a server', name);
    return { said: `Switched the bot back on in ${name}. What came due meanwhile stays skipped.` };
  },
  // its managers can add it back and pick up where they left off
  'leave-server': async (viewer, { id }) => {
    const guild = isListed(id) && connectedServer(id);
    if (!guild) return GONE;
    await guild.leave();
    audit(viewer, 'Took the bot out of a server', guild.name);
    return { said: `The bot left ${guild.name}. Someone with Manage Server there can add it back.` };
  },
  'erase-server': async (viewer, { id }) => {
    if (!isListed(id)) return GONE;
    const name = serverName(id);
    if (connectedServer(id)) {
      await connectedServer(id).leave();
      // discord says it left a moment later, and until then the list would make the server a new empty entry
      client.guilds.cache.delete(id);
    }
    delete state.serversOff[id];
    deleteServer(id, false);
    audit(viewer, 'Took the bot out of a server and deleted its data', name);
    return { said: `The bot isn't in ${name} anymore, and everything saved for it is deleted.` };
  },
  // takes the bot out and keeps it out. what's saved for it stays
  'block-server': async (viewer, { id, reason }) => {
    if (!isListed(id)) return GONE;
    const entry = entryFor(viewer, id, reason);
    await connectedServer(id)?.leave();
    state.blockedServers[id] = entry;
    audit(viewer, 'Blocked a server', entry.name);
    return { said: `Blocked ${entry.name}. If someone adds the bot back, it leaves again.` };
  },
  'unblock-server': (viewer, { id }) => {
    if (!Object.hasOwn(state.blockedServers, id)) return { error: "That server isn't blocked anymore. Refresh the page." };
    const { name } = state.blockedServers[id];
    delete state.blockedServers[id];
    audit(viewer, 'Unblocked a server', name);
    return { said: `Unblocked ${name}. Someone with Manage Server there can add the bot again.` };
  },
  // one command group or automatic post in every server at once, for when it breaks
  'feature-off': (viewer, { kind, name }) => {
    const label = labelOf(kind, name);
    if (!label) return { error: "The bot doesn't have that feature. Refresh the page." };
    if (!offEverywhere(kind, name)) (state.offEverywhere[kind] ??= []).push(name);
    audit(viewer, 'Switched a feature off everywhere', label);
    return { said: `Switched ${label} off in every server.` };
  },
  'feature-on': (viewer, { kind, name }) => {
    const label = labelOf(kind, name);
    if (!label || !offEverywhere(kind, name)) return { error: "That one isn't switched off anymore. Refresh the page." };
    state.offEverywhere[kind] = state.offEverywhere[kind].filter((each) => each !== name);
    audit(viewer, 'Switched a feature back on everywhere', label);
    return { said: `${label} works again wherever a server has it on.` };
  },
};
