// stands in for discord and every website when test/bot/bot-entry.test.js runs the real src/index.js in its own
// process, loaded with node --import. FAKE_BOT in the env is the scenario, as json. nothing here can reach the
// real discord: login never connects, and fetch only ever answers from this file
import { mkdirSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import timers from 'node:timers/promises';
import { Client, Events, PermissionFlagsBits } from 'discord.js';

const GIVE_UP_MS = 20_000;
const scenario = JSON.parse(process.env.FAKE_BOT ?? '{}');
const failure = (spec) => Object.assign(new Error(spec.message ?? 'Discord said no'), { code: spec.code });
const say = (kind, body) => console.log(`FAKE ${kind} ${JSON.stringify(body ?? null)}`);

// what the bot has logged, for a scenario that waits on a line instead of guessing how long it takes
const logged = [];
const realLog = console.log;
console.log = (...line) => {
  logged.push(line.join(' '));
  realLog(...line);
};

// the bot waits a minute before giving up on a login, which a test only needs to know about
const realWait = timers.setTimeout;
timers.setTimeout = (ms, ...rest) => {
  say('waits', ms);
  return realWait(0, ...rest);
};
syncBuiltinESMExports();

const { setRequestGap } = await import('../../src/startgg/queue.js');
setRequestGap(0);

globalThis.fetch = async (url, options) => {
  if (url === process.env.ALERT_WEBHOOK) {
    say('alert', JSON.parse(options.body).content);
    return { ok: true };
  }
  if (String(url).includes('api.anthropic.com')) {
    const request = JSON.parse(options.body);
    return new Response(JSON.stringify({
      id: 'test-message', type: 'message', role: 'assistant', model: request.model,
      content: [{ type: 'text', text: request.system?.startsWith('Check whether') ? 'YES' : 'Direct helper answer.' }],
      stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 },
    }), { headers: { 'content-type': 'application/json' } });
  }
  if (!String(url).includes('start.gg')) return { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
  if (scenario.startgg === 'hangs') return new Promise(() => {});
  const statuses = { 'bad-token': 401, down: 500 };
  const status = statuses[scenario.startgg] ?? 200;
  if (status !== 200) return { ok: false, status, json: async () => ({ message: `start.gg ${status}` }) };
  const { query } = JSON.parse(options.body);
  // someone to look up, with a long history, for a command that asks start.gg plenty of times
  const person = { id: 7, slug: 'user/deadbeef', images: [], player: { id: 70, gamerTag: 'Looked Up' }, authorizations: [] };
  let data = {};
  if (query.includes('user(slug')) {
    console.log('FAKE looked up a start.gg profile');
    data = { user: person };
  }
  else if (query.includes('sets(') || query.includes('events(query:')) data = { player: { sets: { pageInfo: { totalPages: scenario.pages ?? 1 }, nodes: [] } }, user: { events: { pageInfo: { totalPages: 1 }, nodes: [] } } };
  return { ok: true, status: 200, json: async () => ({ data }) };
};

function fakeChannel(spec = {}) {
  const denied = spec.denied ?? [];
  return {
    id: spec.id ?? 'posts', name: spec.name ?? 'posts', guild: null, client: { user: { id: 'bot' } },
    isTextBased: () => spec.text ?? true,
    threads: spec.noThreads ? undefined : {},
    permissionsFor: () => ({
      missing: (needed) => Object.keys(PermissionFlagsBits).filter((name) => denied.includes(name) && needed.includes(PermissionFlagsBits[name])),
      has: (flag) => !denied.some((name) => PermissionFlagsBits[name] === flag),
    }),
    send: async (message) => {
      if (spec.refuses) throw failure(spec.refuses);
      say('sent', message.content ?? message.embeds?.[0].data.description ?? 'card');
      return { id: 'm', channelId: spec.id ?? 'posts' };
    },
  };
}

function fakeGuild(spec = {}) {
  return {
    id: spec.id ?? 'guild', name: spec.name === undefined ? 'Guild' : spec.name,
    members: { fetch: async () => { throw new Error('nobody in this fake server'); } },
    roles: { cache: new Map() },
    commands: commandManager(spec.register),
    leave: async () => {
      if (spec.leave) throw failure(spec.leave);
      say('left', spec.id);
    },
    systemChannel: spec.systemChannel ? fakeChannel(spec.systemChannel) : null,
  };
}

function commandManager(fails) {
  let left = fails?.once ? 1 : Infinity;
  return {
    set: async (list) => {
      if (fails?.never) return new Promise(() => {});
      if (fails && left-- > 0) throw failure(fails);
      say('registered', list.length);
    },
  };
}

// a slash command, button or autocomplete as discord would hand it over. each answer gets printed for the test
function fakeInteraction(spec) {
  const answer = (kind) => async (body) => {
    say(kind, body?.content ?? body ?? null);
    if (spec.failing?.includes(kind)) throw failure({ message: `${kind} refused` });
    if (kind === 'reply') run.replied = true;
    if (kind === 'defer') run.deferred = true;
    return { id: 'reply' };
  };
  const run = {
    id: `i${Math.random()}`, commandName: spec.command ?? 'help', customId: spec.customId, createdTimestamp: Date.now(),
    guildId: spec.guildId ?? 'guild', guild: { id: spec.guildId ?? 'guild', roles: { cache: new Map() } }, channelId: 'posts',
    user: { id: spec.user ?? 'someone' }, member: { roles: { cache: new Map() } }, memberPermissions: { has: () => true }, replied: spec.replied ?? false, deferred: spec.deferred ?? false, ephemeral: false,
    channel: fakeChannel(), client: { user: { id: 'bot' } }, appPermissions: { has: () => true },
    message: spec.customId ? { id: 'pressed', content: '', embeds: [], components: [], flags: { has: () => false } } : undefined,
    inGuild: () => spec.inGuild ?? true,
    isAutocomplete: () => spec.kind === 'autocomplete',
    isButton: () => spec.kind === 'button',
    isChatInputCommand: () => (spec.kind ?? 'command') === 'command',
    isUserContextMenuCommand: () => false,
    options: {
      getBoolean: (name) => spec.booleans?.[name] ?? null, getString: (name) => spec.strings?.[name] ?? null, getInteger: () => null, getUser: () => null, getMember: () => null, getSubcommand: () => null, getSubcommandGroup: () => null, getFocused: () => '',
    },
    respond: answer('respond'), reply: answer('reply'), deferReply: answer('defer'), deferUpdate: answer('defer'), editReply: answer('edit'), followUp: answer('followUp'), deleteReply: answer('delete'),
  };
  return run;
}

async function afterBoot(client) {
  // going live is what adds the signal handlers, so nothing would hear a shutdown before that. a start that
  // quits is already gone by then. one that threw would sit there for good, so that ends with its own code
  const giveUpAt = Date.now() + GIVE_UP_MS;
  while (!process.listenerCount('SIGTERM')) {
    if (Date.now() > giveUpAt) {
      say('never went live');
      process.exit(99);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  for (const spec of scenario.interactions ?? []) {
    client.emit(Events.InteractionCreate, fakeInteraction(spec));
    await new Promise((resolve) => setTimeout(resolve, spec.wait ?? 30));
    const stopAt = Date.now() + GIVE_UP_MS;
    while (spec.untilLogged && !logged.some((line) => line.includes(spec.untilLogged)) && Date.now() < stopAt) await new Promise((resolve) => setTimeout(resolve, 5));
  }
  for (const spec of scenario.messages ?? []) {
    const message = {
      guildId: process.env.GUILD_ID, channelId: process.env.CHANNEL_ID, content: spec.content, author: { id: 'mentioner' },
      mentions: { has: () => true }, channel: { sendTyping: async () => say('typing') },
      reply: async (payload) => {
        if (spec.fails) throw Error('missing reply permission');
        say('mention', payload);
        return { edit: async (changed) => say('mention edit', changed) };
      },
    };
    await Promise.all(client.listeners(Events.MessageCreate).map((handler) => handler(message)));
  }
  for (const guild of scenario.joins ?? []) client.emit(Events.GuildCreate, fakeGuild(guild));
  for (const guild of scenario.leaves ?? []) client.emit(Events.GuildDelete, fakeGuild(guild));
  for (const guildId of scenario.channelsGone ?? []) client.emit(Events.ChannelDelete, { guildId });
  if (scenario.disconnect) client.emit(Events.ShardDisconnect, { code: scenario.disconnect }, 0);
  await new Promise((resolve) => setTimeout(resolve, scenario.settle ?? 30));
  // a folder where the temp file goes makes the save on the way out throw
  if (scenario.saveFails) mkdirSync(join(process.env.STATE_DIR, 'state.json.tmp'));
  // windows has no real signals to send a process, so the handlers get called the way node would
  process.emit('SIGTERM');
  process.emit('SIGINT');
}

Client.prototype.destroy = async function destroy() { say('destroyed'); };

Client.prototype.login = async function login() {
  if (scenario.login) throw failure(scenario.login);
  say('shards', this.options.shards);
  this.user = { id: 'bot', tag: 'Bot#0', displayAvatarURL: () => 'https://example.com/bot.png', setPresence: () => {} };
  const channels = Object.fromEntries((scenario.channels ?? [{ id: process.env.CHANNEL_ID ?? 'posts' }]).map((spec) => [spec.id, spec]));
  this.channels = {
    fetch: async (id) => {
      if (scenario.channelFetch) throw failure(scenario.channelFetch);
      const spec = channels[id];
      if (!spec) throw failure({ code: 10003, message: 'Unknown Channel' });
      if (spec.fails) throw failure(spec.fails);
      return fakeChannel(spec);
    },
  };
  const guilds = (scenario.guilds ?? []).map((spec) => fakeGuild(spec));
  this.guilds = {
    cache: new Map(guilds.map((guild) => [guild.id, guild])),
    fetch: async (id) => {
      if (scenario.guildFetch) throw failure(scenario.guildFetch);
      return fakeGuild({ id, register: scenario.register });
    },
  };
  this.application = { fetch: async () => { this.application.owner = scenario.owner; }, commands: commandManager(process.env.MULTI_GUILD === 'true' ? scenario.register : null) };
  setImmediate(() => this.emit(Events.ClientReady, this));
  afterBoot(this).catch((err) => say('harness failed', err.message));
  return 'token';
};
