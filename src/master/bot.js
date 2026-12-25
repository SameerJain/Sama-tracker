import { isMultiGuild, state } from '../store.js';
import { ownerId } from './usage.js';

// the logged in discord client, for the names of servers, channels, roles and members. src/index.js hands it over once live
export let client = null;
export function setMasterClient(value) {
  client = value;
}

// the bot's own picture, once it's logged in
export const botPicture = () => client?.user?.displayAvatarURL({ extension: 'png', size: 256 });

export const connectedServer = (id) => client?.guilds.cache.get(id);

// the bot's owner, or the team owner for an app a team owns
async function owner() {
  const app = client?.application;
  if (app && !app.owner) await app.fetch().catch(() => null);
  const id = ownerId(client);
  const user = id && await client.users.fetch(id).catch(() => null);
  return user || { id: id ?? 'master', bot: false, username: 'master', displayName: 'master' };
}

// the discord user behind a website visit. the recovery key is the owner's
export async function userOf({ viewer, member }) {
  if (viewer.recovery) return owner();
  const { id, name } = viewer;
  return member?.user ?? await client?.users.fetch(id).catch(() => null) ?? { id, bot: false, username: name, displayName: name };
}

function serverIds() {
  if (!isMultiGuild()) return [process.env.GUILD_ID].filter(Boolean);
  return [...new Set([...Object.keys(state.guilds), ...(client?.guilds.cache.keys() ?? [])])];
}

// discord stops naming a server once the bot leaves it, so that name is the saved one
export const serverName = (id) => connectedServer(id)?.name ?? state.guilds[id]?.left?.name ?? id;
const isGone = (id) => state.guilds[id]?.left && !connectedServer(id);

// every server the bot serves: the saved ones and any it joined since, or GUILD_ID in a single-server build
export const servers = () => serverIds().map((id) => ({
  id, name: `${serverName(id)}${isGone(id) ? ' (left)' : ''}`, icon: connectedServer(id)?.iconURL?.({ extension: 'png', size: 128 }) ?? null, here: Boolean(connectedServer(id)),
}));
