import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { MessageFlags } from 'discord.js';
import { answer, fakeInteraction } from '../helpers/interaction.js';
import '../helpers/bot.js';
import { state } from '../../src/store.js';
import { handleButton } from '../../src/commands/buttons.js';
import { handleCommand } from '../../src/commands/index.js';
import { forgetFunPosts } from '../../src/fun/index.js';

beforeEach(() => {
  state.messages = {};
});

// a server with these channels, so a saved one that was deleted can be told apart
const guild = (...ids) => ({ id: 'server', channels: { cache: new Map(ids.map((id) => [id, { id }])) } });

// runs a command in a channel, or in a thread of parent, with these option values, and says what it answered.
// a long answer's follow-ups are joined onto the reply
async function run(command, { channelId = 'general', parent = null, values, server = guild('bots', 'stats', 'general') } = {}) {
  const channel = { id: channelId, parentId: parent, isThread: () => Boolean(parent) };
  const interaction = fakeInteraction(command, { values, user: 'someone', channelId, channel, guild: server });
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
  state.channelId = null;
  assert.match((await run('help')).content, /t-o auto-posts channel:/);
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
