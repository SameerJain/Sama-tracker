import { ApplicationCommandOptionType as Option, PermissionFlagsBits } from 'discord.js';
import { client } from './bot.js';
import { atLeast } from './levels.js';
import { state } from '../store.js';

// discord checks every option against its definition before a handler sees it, and the handlers count on that, like
// /t-o auto-posts saving threads as it comes. so the page's values get the same checks here, and user, channel and role ids
// become the objects discord would send

const fetchUser = (id) => client?.users.fetch(id).catch(() => null);

// members whose discord name starts with this. the bot only knows the ones it came across since it started, so discord looks
export async function searchMembers(guild, name) {
  const found = name && await guild?.members.search({ query: name, limit: 100 }).catch(() => null);
  return [...(found?.values() ?? [])];
}

// someone by the start.gg tag the page lists them under, or a server member by their discord name
async function userByName(raw, guild) {
  const wanted = String(raw).trim().toLowerCase();
  const matches = (name) => name?.toLowerCase() === wanted;
  const tagged = [
    ...Object.values(state.players).filter(({ discordId, tag }) => discordId && matches(tag)).map(({ discordId }) => discordId),
    ...Object.keys(state.links).filter((id) => matches(state.links[id].tag)),
  ];
  for (const id of tagged) {
    const user = await fetchUser(id);
    if (user) return user;
  }
  const isThem = ({ displayName, user }) => [displayName, user.username, user.displayName].some(matches);
  const known = [...(guild?.members.cache.values() ?? [])].find(isThem);
  return (known ?? (await searchMembers(guild, wanted)).find(isThem))?.user;
}

function readNumber({ type, min_value: min = -Infinity, max_value: max = Infinity }, raw) {
  const value = Number(raw);
  const fits = type === Option.Integer ? Number.isInteger(value) : Number.isFinite(value);
  return fits && value >= min && value <= max ? value : null;
}

// discord only offers someone the channels they can see
export const canSee = (channel, { level, member }) => (
  atLeast(level, 'admin') || Boolean(channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel)));

function readChannel({ channel_types: types }, raw, guild, by) {
  const channel = guild?.channels.cache.get(String(raw));
  return channel && (!types || types.includes(channel.type)) && canSee(channel, by) ? channel : null;
}

// a picture already up on discord, by its link, since sam.ai only takes discord's own
function readPicture({ name }, raw) {
  if (!/^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\/\S+$/.test(raw)) {
    throw new Error(`${name} needs a link to a picture in Discord`);
  }
  const { pathname } = new URL(raw);
  const type = pathname.match(/\.(png|jpe?g|gif|webp)$/i)?.[1].toLowerCase();
  return { url: raw, name: pathname.split('/').pop(), contentType: type ? `image/${type}` : '' };
}

// each gives nothing for a value discord would turn down
const READERS = {
  [Option.Boolean]: (_, raw) => (typeof raw === 'boolean' ? raw : null),
  [Option.String]: ({ max_length: longest = 6000 }, raw) => (String(raw).length <= longest ? String(raw) : null),
  [Option.Integer]: readNumber,
  [Option.Number]: readNumber,
  [Option.User]: (_, raw, guild) => (/^\d{17,20}$/.test(raw) ? fetchUser(raw) : userByName(raw, guild)),
  [Option.Channel]: readChannel,
  [Option.Role]: (_, raw, guild) => guild?.roles.cache.get(String(raw)),
  [Option.Attachment]: readPicture,
};

// what a command's boxes came in as, by option name: the values, and the server member behind each user
export async function readOptions(command, values, guild, by) {
  const read = {};
  const members = {};
  for (const option of command.options) {
    const { name, type, required, choices } = option;
    const raw = values[name] ?? '';
    if (raw === '') {
      if (required) throw new Error(`${name} is needed`);
      continue;
    }
    const value = await READERS[type](option, raw, guild, by) ?? null;
    if (value === null || (choices && !choices.some((choice) => choice.value === value))) {
      const said = String(raw).slice(0, 60);
      throw new Error(type === Option.User ? `Nobody here goes by ${said}. Try their exact Discord name or their ID.` : `${name} can't be ${said}`);
    }
    read[name] = value;
    if (type === Option.User) members[name] = await guild?.members.fetch(value.id).catch(() => null);
  }
  return { read, members };
}
