import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { client, userOf } from './bot.js';
import { atLeast } from './levels.js';
import { readOptions } from './options.js';
import { postsChannelId, state } from '../store.js';
import { COMMAND_GROUPS } from '../commands/groups.js';
import { funCommands } from '../fun/index.js';

// these only make sense as a post in the channel: a ping for someone, or a fun post taken off its made-ahead queue.
// running one with no bot channel picked says so instead of leaving its answer only on the page. every other
// command's public answer goes out in the channel too, with a copy staying on the page
const POSTS = new Set(['matchmaking search', 'registration-warn', ...Object.values(funCommands).map((fun) => fun.name)]);

const isPrivate = (payload) => Boolean(payload?.flags & MessageFlags.Ephemeral);

const PICTURE_TYPES = { 0xff: 'jpeg', 0x47: 'gif', 0x52: 'webp' };

// a picture a reply uploads, like character art or a rank badge, as something the page can show. a link stays one.
// the type comes from the first byte: a jpeg labelled png shows broken, which is why the go-bills photos never showed here
async function asPicture({ attachment, name }) {
  const isText = typeof attachment === 'string';
  if (isText && /^https?:\/\//.test(attachment)) return [name, attachment];
  const bytes = Buffer.from(isText ? await readFile(attachment) : attachment);
  return [name, `data:image/${PICTURE_TYPES[bytes[0]] ?? 'png'};base64,${bytes.toString('base64')}`];
}

// builders and plain objects both turn up in replies
const asJson = (part) => part.toJSON?.() ?? part;

// a reply as the page shows it. a field left out of an edit stays as it was, the way discord keeps it
async function shown(payload, into = {}) {
  const data = typeof payload === 'string' ? { content: payload } : payload;
  if ('content' in data) into.content = data.content;
  if ('embeds' in data) into.embeds = data.embeds.map(asJson);
  if ('components' in data) {
    into.buttons = data.components.flatMap((row) => asJson(row).components).map(asJson)
      .map(({ custom_id: customId, label, url, disabled }) => ({ customId, label, url, disabled }));
  }
  if ('files' in data) into.files = Object.fromEntries(await Promise.all(data.files.map(asPicture)));
  return into;
}

// what discord asks of someone before they can run a command in a channel
const TO_POST = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];

// where a command's public answer goes. the stats commands can have a channel of their own
function answerChannel(command, guild, by) {
  const main = postsChannelId();
  const isStats = COMMAND_GROUPS.stats.commands.includes(command.name);
  const channel = guild?.channels.cache.get(main && isStats ? state.channels.stats ?? main : main);
  if (channel?.send) {
    if (atLeast(by.level, 'admin') || channel.permissionsFor(by.member)?.has(TO_POST)) return channel;
    throw new Error(`You can't send messages in #${channel.name}, so this can't post there for you. Run it here instead.`);
  }
  if (!POSTS.has(command.name)) return null;
  throw new Error('This one posts in the bot channel, and this server hasn\'t picked one yet. Pick it with /t-o auto-posts channel first.');
}

// a command's name and boxes the way discord.js hands them to a handler. focused is a box still being typed in
function filledIn(command, read, members, focused) {
  const [, ...path] = command?.path ?? [];
  const get = (name) => read[name] ?? null;
  return {
    getSubcommandGroup: () => (path.length === 2 ? path[0] : null),
    getSubcommand: () => path.at(-1) ?? null,
    getString: get,
    getBoolean: get,
    getInteger: get,
    getNumber: get,
    getChannel: get,
    getRole: get,
    getUser: get,
    getAttachment: get,
    getMember: (name) => members[name] ?? null,
    getFocused: (full) => (full ? focused : focused?.value ?? ''),
  };
}

// a stand-in for a discord interaction, so the page runs the bot's own handlers with their checks and wording. what they
// reply collects in messages. with discord on, a public answer goes out in the server for real too, as the bot, the way
// running it there would show it. off is a preview, which never posts and has no channel. by is who's running it and what
// they can do, see actions.js: everyone but the bot's own staff has only what discord gives them
export async function standIn({ command, values = {}, customId = null, focused = null, discord = true }, guildId, guild, by) {
  // a box being filled in asks for its choices before the required ones are
  const { read, members } = command && !focused ? await readOptions(command, values, guild, by) : { read: {}, members: {} };
  const isStaff = atLeast(by.level, 'admin');
  const user = await userOf(by);
  const postsIn = discord && command ? answerChannel(command, guild, by) : null;

  const messages = [];
  // the message in the channel behind each one on the page
  const sent = new Map();
  let current = null;
  // the thinking message, which deleteReply removes. a POSTS command's post in the channel is a message of its own
  let initial = null;

  const keep = async (payload, extra) => {
    current = await shown(payload, extra);
    messages.push(current);
    return current;
  };
  const post = async (message, payload) => {
    if (!postsIn || message.private || state.emergency.killed) return;
    const before = sent.get(message);
    sent.set(message, await (before ? before.edit(payload) : postsIn.send(payload)));
    message.posted = postsIn.name;
  };
  const add = async (payload) => {
    const message = await keep(payload, isPrivate(payload) ? { private: true } : {});
    await post(message, payload);
    return message;
  };
  // a button's own message, which more and Are you sure change in place
  const pressed = () => (current?.replaces ? current : keep({}, { replaces: true }));

  const interaction = {
    // lets them past the switches and checks that are only for discord
    site: by.level,
    master: isStaff,
    messages,
    choices: null,
    id: crypto.randomUUID(),
    guildId,
    guild,
    member: by.member,
    user,
    client: client ?? {},
    // a slow report's late answer goes to this channel, the way it would on discord
    channelId: postsIn?.id ?? null,
    channel: postsIn && { id: postsIn.id, isThread: () => false, send: async (payload) => sent.get(await add(payload)) },
    commandName: command?.path[0] ?? null,
    customId,
    createdTimestamp: Date.now(),
    memberPermissions: isStaff ? { has: () => true } : by.member.permissions,
    // nothing uploads, the browser loads start.gg's pictures from their links
    appPermissions: { has: () => false },
    deferred: false,
    replied: false,
    ephemeral: false,
    message: customId ? { id: 'master', content: null, embeds: [], components: [], flags: { has: () => false } } : undefined,
    isButton: () => Boolean(customId),
    options: filledIn(command, read, members, focused),
    reply: async (payload) => {
      Object.assign(interaction, { replied: true, ephemeral: isPrivate(payload) });
      const message = await add(payload);
      initial ??= message;
      return message;
    },
    deferReply: async (options) => {
      Object.assign(interaction, { deferred: true, ephemeral: isPrivate(options) });
      const message = await keep({}, isPrivate(options) ? { private: true } : {});
      initial ??= message;
      return message;
    },
    editReply: async (payload) => {
      const message = await shown(payload, current ?? await keep({}));
      await post(message, payload);
      return message;
    },
    followUp: add,
    fetchReply: async () => sent.get(current),
    deleteReply: async () => {
      const gone = initial ?? current;
      await sent.get(gone)?.delete();
      if (messages.includes(gone)) messages.splice(messages.indexOf(gone), 1);
      if (current === gone) current = null;
      initial = null;
    },
    deferUpdate: async () => {
      interaction.deferred = true;
      await pressed();
    },
    update: async (payload) => {
      interaction.replied = true;
      return shown(payload, await pressed());
    },
    respond: async (choices) => {
      interaction.choices = choices;
    },
  };
  return interaction;
}
