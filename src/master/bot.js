import { isMultiGuild, state } from '../store.js';
import { ownerId } from './usage.js';

// the logged in discord client, for the names of servers, channels, roles and members. src/index.js hands it over once live
export let client = null;
export function setMasterClient(value) {
  client = value;
}

export const connectedServer = (id) => client?.guilds.cache.get(id);

export const botAvatar = () => client?.user?.displayAvatarURL({ extension: 'png', size: 256 });

// the page acts as the bot's owner, or the team owner for an app a team owns
export async function owner() {
  const app = client?.application;
  if (app && !app.owner) await app.fetch().catch(() => null);
  const id = ownerId(client);
  const user = id && await client.users.fetch(id).catch(() => null);
  return user || { id: id ?? 'master', bot: false, username: 'master', displayName: 'master' };
}

function serverIds() {
  if (!isMultiGuild()) return [process.env.GUILD_ID].filter(Boolean);
  return [...new Set([...Object.keys(state.guilds), ...(client?.guilds.cache.keys() ?? [])])];
}

// discord stops naming a server once the bot leaves it, so that name is the saved one
function serverName(id) {
  const { left } = state.guilds[id] ?? {};
  return connectedServer(id)?.name ?? (left ? `${left.name ?? id} (left)` : id);
}

// every server the bot serves: the saved ones and any it joined since, or GUILD_ID in a single-server build
export const servers = () => serverIds().map((id) => ({ id, name: serverName(id) }));
