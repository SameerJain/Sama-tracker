import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { answer, fakeInteraction, replies } from '../helpers/interaction.js';
import '../helpers/bot.js';
import { state } from '../../src/store.js';
import { groupOf } from '../../src/commands/groups.js';
import { handleCommand } from '../../src/commands/index.js';
import { handleMention } from '../../src/ai/mentions.js';

beforeEach(() => {
  Object.assign(state, { channelId: 'posts', messages: { commandsOff: [] } });
});

const slash = () => fakeInteraction('ask-me', { values: { prompt: 'hi' }, user: 'me', manager: false, guild: {}, member: {} });

const client = { user: { id: 'bot-id' } };
function ping(content) {
  const sent = [];
  const followUp = async (payload) => { sent.push(payload.content); return { reply: followUp }; };
  return {
    sent, content, guildId: 'test-guild', channelId: 'posts', author: { id: 'someone', bot: false },
    mentions: { has: (user) => user?.id === 'bot-id' },
    channel: { sendTyping: async () => {} },
    reply: followUp,
  };
}

test('/ask-me is in the Smash helper group, off and on like any feature', async () => {
  assert.equal(groupOf('ask-me'), 'ask');

  state.messages.commandsOff = ['ask'];
  const off = slash();
  await handleCommand(off);
  assert.match(answer(off).content, /turned off in this server/);

  state.messages.commandsOff = [];
  const on = slash();
  await handleCommand(on);
  assert.match(replies(on).at(-1).content, /couldn't finish that answer/);
});

test('@mentions answer when on and stay silent when off', async () => {
  state.messages.commandsOff = ['ask'];
  const off = ping('<@999> how often did Tea attend');
  assert.equal(await handleMention(off, client), false);
  assert.deepEqual(off.sent, []);

  state.messages.commandsOff = [];
  const on = ping('<@999> how often did KingCoreyFTW attend');
  assert.equal(await handleMention(on, client), true);
  assert.match(on.sent.join('\n'), /KingCoreyFTW/);
});
