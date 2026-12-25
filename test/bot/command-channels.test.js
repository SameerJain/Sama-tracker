import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { MessageFlags } from 'discord.js';
import { answer, fakeInteraction } from '../helpers/interaction.js';
import '../helpers/bot.js';
import { state } from '../../src/store.js';
import { handleButton } from '../../src/commands/buttons.js';
import { nothingPosts } from '../../src/commands/access.js';
import { COMMAND_GROUPS, worksInDMs } from '../../src/commands/groups.js';
import { anywhereCommands, handleCommand } from '../../src/commands/index.js';
import { forgetFunPosts } from '../../src/fun/index.js';
import { MESSAGE_TYPES } from '../../src/message-settings.js';

beforeEach(() => {
  state.messages = {};
});

// a server with these channels, so a saved one that was deleted can be told apart
const guild = (...ids) => ({ id: 'server', channels: { cache: new Map(ids.map((id) => [id, { id }])) } });

// runs a command in a channel, or in a thread of parent, with these option values, and says what it answered.
// a long answer's follow-ups are joined onto the reply
async function run(command, { channelId = 'general', parent = null, values, server = guild('bots', 'stats', 'general') } = {}) {
  const channel = { id: channelId, parentId: parent, isThread: () => Boolean(parent) };
  const interaction = fakeInteraction(command, { values, user: 'someone', guildId: 'server', channelId, channel, guild: server });
  await handleCommand(interaction);
  return answer(interaction);
}

const settings = (values) => run('t-o auto-posts', { values });

test('the posts channel is the one place for public commands, including its threads', async () => {
  state.channelId = 'bots';
  state.messages.commandChannels = ['stats'];
  const refused = await run('help', { channelId: 'general' });
  assert.match(refused.content, /Use the bot in <#bots>/);
  assert.ok(refused.flags & MessageFlags.Ephemeral);
  assert.ok((await run('help', { channelId: 'bots' })).embeds?.length);
  assert.ok((await run('help', { channelId: 'a-thread', parent: 'bots' })).embeds?.length);
  assert.match((await run('help', { channelId: 'stats' })).content, /Use the bot in <#bots>/);
});

test('settings remain available privately anywhere, including before a channel is set', async () => {
  state.channelId = 'bots';
  const reply = await settings({});
  assert.match(reply.content, /Posts channel:\*\* <#bots>/);
  assert.ok(reply.flags & MessageFlags.Ephemeral);
});

test('with no bot channel yet, /help works anywhere, just for whoever ran it, and says where to start', async (t) => {
  t.after(() => { for (const name of ['MASTER_KEY', 'DISCORD_CLIENT_SECRET', 'SITE_URL', 'RAILWAY_PUBLIC_DOMAIN']) delete process.env[name]; });
  state.channelId = null;
  const start = async () => {
    const reply = await run('help');
    assert.ok(reply.flags & MessageFlags.Ephemeral);
    return reply.embeds[0].data.description.split('\n').slice(0, 2);
  };
  const line = 'This server has no bot channel yet. A TO picks it with `/t-o auto-posts channel:`.';
  assert.deepEqual(await start(), ['### Start here', line]);
  // a website only this computer can open isn't worth a link, and neither is one only the owner's recovery key opens
  process.env.DISCORD_CLIENT_SECRET = 'not a real one';
  assert.deepEqual(await start(), ['### Start here', line]);
  process.env.RAILWAY_PUBLIC_DOMAIN = 'bot.up.railway.app';
  delete process.env.DISCORD_CLIENT_SECRET;
  process.env.MASTER_KEY = 'a key';
  assert.deepEqual(await start(), ['### Start here', line]);
  process.env.DISCORD_CLIENT_SECRET = 'not a real one';
  const page = 'Someone with Manage Server can set the bot up here: https://bot.up.railway.app/servers/server';
  assert.deepEqual(await start(), ['### Start here', `${line} ${page}`]);
  process.env.SITE_URL = 'https://bot.example/';
  assert.match((await start())[1], /here: https:\/\/bot\.example\/servers\/server$/);
  // /help ends with where the website, the support server and the privacy page are
  const last = (await run('help')).embeds.at(-1).data.description.split('\n').at(-1);
  assert.match(last, /^-# \[Website\]\(https:\/\/bot\.example\) · \[Support server\]\(https:\/\/discord\.gg\/\w+\) · \[Privacy\]\(https:\/\/bot\.example\/privacy\)$/);
  // and tracking something while its posts are off links to the switches
  assert.equal(nothingPosts({ guildId: 'server' }, ['sets', 'bills']), null);
  state.messages = { sets: false };
  assert.match(nothingPosts({ guildId: 'server' }, ['sets', 'bills']), /can turn them on here: https:\/\/bot\.example\/servers\/server\/features$/);
  state.messages = {};
  // anything else still waits for a channel, and says the same
  const refused = await run('sama-status');
  assert.ok(refused.flags & MessageFlags.Ephemeral);
  assert.match(refused.content, /^This server has no bot channel yet\. .*bot\.example\/servers\/server$/);
  // with the setup commands off there's only the website
  state.messages = { commandsOff: ['setup'] };
  assert.match((await start())[1], /^This server has no bot channel yet\. Someone with Manage Server can set the bot up here: \S+$/);
  // and with no website at all, nothing but the command
  delete process.env.DISCORD_CLIENT_SECRET;
  delete process.env.MASTER_KEY;
  assert.deepEqual(await start(), ['### Start here', line]);

  state.channelId = 'bots';
  assert.doesNotMatch((await run('help', { channelId: 'bots' })).embeds[0].data.description, /Start here|\[Website\]/);
});

test('/help in a new server with a channel says where to turn things on, until something is', async (t) => {
  Object.assign(process.env, { DISCORD_CLIENT_SECRET: 'not a real one', SITE_URL: 'https://bot.example' });
  t.after(() => { delete process.env.DISCORD_CLIENT_SECRET; delete process.env.SITE_URL; });
  state.channelId = 'bots';
  state.messages = { commandsOff: Object.keys(COMMAND_GROUPS), ...Object.fromEntries(Object.keys(MESSAGE_TYPES).map((type) => [type, false])) };
  const opening = async () => (await run('help', { channelId: 'bots' })).embeds[0].data.description;
  assert.match(await opening(), /### Start here\nEverything is still off\. Someone with Manage Server can turn on what this server wants here: https:\/\/bot\.example\/servers\/server\/features/);
  state.messages.commandsOff = state.messages.commandsOff.filter((group) => group !== 'stats');
  assert.doesNotMatch(await opening(), /Start here/);
});

test('/help in a DM says what the bot is and where to add it, and nothing else runs there', async (t) => {
  const inDM = async (command) => {
    const interaction = fakeInteraction(command, { guildId: null, guild: null });
    await handleCommand(interaction);
    return answer(interaction);
  };
  const about = (reply) => reply.embeds[0].data.description;
  // nothing on it came from start.gg, which every other card credits
  assert.equal((await inDM('help')).embeds[0].data.footer.text, 'Sama-tracker by Samatron');
  assert.match(about(await inDM('help')), /I work in servers\. Run `\/help` in one I'm in/);
  Object.assign(process.env, { DISCORD_CLIENT_SECRET: 'not a real one', SITE_URL: 'https://bot.example' });
  t.after(() => { delete process.env.DISCORD_CLIENT_SECRET; delete process.env.SITE_URL; });
  assert.match(about(await inDM('help')), /Add me to a server: https:\/\/bot\.example\n[\s\S]*\[Privacy\]\(https:\/\/bot\.example\/privacy\)/);
  assert.deepEqual(anywhereCommands().map(({ name }) => name), ['help', 'go-bills', 'go-sabres']);
  assert.equal(worksInDMs({ commandName: 'stats' }), false);
});

test('the separate command-channel options are gone in both modes', async () => {
  const { commands } = await import('../../src/commands/definitions.js');
  const options = commands.find(command => command.name === 't-o').options.find(option => option.name === 'auto-posts').options;
  assert.ok(options.some(option => option.name === 'channel'));
  assert.ok(!options.some(option => ['commands_channel', 'commands_anywhere'].includes(option.name)));
});

test('matchmaking keeps its channel choice outside the bot channel', async () => {
  state.channelId = 'bots';
  const reply = await run('matchmaking channel', { values: { game: 'ult' } });
  assert.match(reply.content, /Ultimate.*searches post wherever the command runs/);
});

test('changing the single-server channel switches replies and background posts together', async () => {
  const { currentChannel } = await import('../../src/tracker/index.js');
  const { postsChannelId } = await import('../../src/store.js');
  const channel = { id: 'stats', isTextBased: () => true };
  const reply = await settings({ channel });
  assert.ok(reply.flags & MessageFlags.Ephemeral);
  assert.equal(postsChannelId(), 'stats');
  assert.equal(currentChannel(), channel);
  assert.ok((await run('help', { channelId: 'stats' })).embeds?.length);
  assert.match((await run('help', { channelId: 'bots' })).content, /Use the bot in <#stats>/);
});

test('public report buttons in the old channel point to the new bot channel', async () => {
  state.channelId = 'bots';
  let reply;
  await handleButton({
    channelId: 'old', customId: 'new:stats:crew:::::', user: { id: 'someone' },
    reply: async (result) => { reply = result; },
    deferReply: async () => assert.fail('old channel must not start a public report'),
  });
  assert.match(reply.content, /Use the bot in <#bots>/);
  assert.ok(reply.flags & MessageFlags.Ephemeral);
});

test('fan commands default to any channel and can follow the main channel without restricting DMs', async () => {
  state.channelId = 'bots';
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  try {
    for (const commandName of ['go-bills', 'go-sabres']) {
      const server = guild('bots', 'general');
      for (const { channelId, guild, parent, mainOnly } of [
        { channelId: 'general', guild: server },
        { channelId: 'bots', guild: server, mainOnly: true },
        { channelId: 'thread', guild: server, parent: 'bots', mainOnly: true },
        { channelId: 'dm', guild: null, mainOnly: true },
      ]) {
        state.messages = mainOnly ? { sportsMainOnly: true } : {};
        forgetFunPosts();
        const calls = [];
        await handleCommand({
          commandName, guild, channelId, channel: { id: channelId, parentId: parent, isThread: () => !!parent }, user: { id: 'someone' },
          options: { getSubcommandGroup: () => null, getSubcommand: () => null },
          deferReply: async () => calls.push('defer'),
          editReply: async (reply) => calls.push(reply),
          reply: async (reply) => calls.push(reply),
        });
        assert.equal(calls[0], 'defer', JSON.stringify(calls));
        assert.doesNotMatch(JSON.stringify(calls), /Use the bot in/);
      }
      state.messages = { sportsMainOnly: true };
      const blocked = await run(commandName);
      assert.match(blocked.content, /Use the bot in <#bots>/);
      assert.ok(blocked.flags & MessageFlags.Ephemeral);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});
