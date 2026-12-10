import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-ask-feature-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { state } = await import('../src/store.js');
const { groupOf } = await import('../src/commands/definitions.js');
const { handleCommand } = await import('../src/commands/index.js');
const { handleMention, __resetMentions } = await import('../src/mentions.js');
after(() => rmSync(directory, { recursive: true, force: true }));

beforeEach(() => {
  Object.assign(state, { messages: { commandsOff: [] } });
  __resetMentions();
});

function slash() {
  const calls = [];
  return {
    calls, commandName: 'ask-me', guild: {}, user: { id: 'me' }, member: {},
    memberPermissions: { has: () => false },
    options: { getSubcommandGroup: () => null, getSubcommand: () => null, getString: () => 'hi', getBoolean: () => null },
    reply: async (result) => calls.push(['reply', result]),
    deferReply: async () => {},
    editReply: async (result) => calls.push(['edit', result]),
  };
}

const client = { user: { id: 'bot-id' } };
function ping(content) {
  const sent = [];
  const followUp = async (payload) => { sent.push(payload.content); return { reply: followUp }; };
  return {
    sent, content, guildId: 'test-guild', author: { id: 'someone', bot: false },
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
  assert.match(off.calls.map(([, result]) => result.content).join('\n'), /turned off in this server/);

  state.messages.commandsOff = [];
  const on = slash();
  await handleCommand(on);
  assert.match(on.calls.map(([, result]) => result.content ?? '').join('\n'), /Buffalo file covers/);
});

test('@mentions answer when on and point at feature-select when off', async () => {
  state.messages.commandsOff = ['ask'];
  const off = ping('<@999> how often did Tea attend');
  assert.equal(await handleMention(off, client), true);
  assert.match(off.sent.join('\n'), /turn it back on with `\/t-o feature-select`/);

  state.messages.commandsOff = [];
  const on = ping('<@999> how often did KingCoreyFTW attend');
  assert.equal(await handleMention(on, client), true);
  assert.match(on.sent.join('\n'), /KingCoreyFTW/);
});
