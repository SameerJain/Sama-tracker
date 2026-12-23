import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import '../helpers/bot.js';

// the queue only engages with an AI client, so this file keeps a key and stubs its endpoint
process.env.ANTHROPIC_API_KEY = 'test-key';
globalThis.fetch = async (url, options) => {
  if (String(url).includes('api.anthropic.com')) {
    const request = JSON.parse(options.body);
    return new Response(JSON.stringify({
      id: 'test-message', type: 'message', role: 'assistant', model: request.model,
      content: [{ type: 'text', text: request.system?.startsWith('Check whether') ? 'YES' : 'Queued helper answer.' }],
      stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 },
    }), { headers: { 'content-type': 'application/json' } });
  }
  throw Error(`no fake for ${url}`);
};
const { handleMention } = await import('../../src/ai/mentions.js');
const { state } = await import('../../src/store.js');
state.channelId = 'posts';
const { inAskQueue } = await import('../../src/ai/ask-queue.js');

const nextTurn = () => new Promise(setImmediate);
const client = { user: { id: 'bot-id', username: 'Sama-tracker' } };
function message({ content, author = 'someone', typing = () => {} }) {
  const sent = [];
  // discord's reply returns a message, which has its own reply for the follow-ups
  const followUp = async (payload) => {
    sent.push(payload.content);
    return { edit: async (changed) => { sent.push(changed.content); }, reply: followUp };
  };
  return {
    sent, content, guildId: 'guild-1', channelId: 'posts', author: { id: author, bot: false },
    mentions: { has: (user) => user?.id === 'bot-id' },
    channel: { sendTyping: async () => { typing(); } },
    reply: followUp,
  };
}

test('a queued mention shows its position, then the typing line, then the answer', async () => {
  const releases = [];
  const blockers = [0, 1, 2].map(() => inAskQueue(() => new Promise((resolve) => releases.push(resolve))));
  await nextTurn();
  const msg = message({ content: '<@999> Should I attend Monday Night SmashBall?' });
  const answered = handleMention(msg, client);
  for (let i = 0; i < 20 && msg.sent.length === 0; i++) await nextTurn();
  assert.match(msg.sent[0] ?? '', /queued.*1/);
  releases.forEach((release) => release());
  assert.equal(await answered, true);
  assert.match(msg.sent[1] ?? '', /Sama-tracker is typing/);
  assert.match(msg.sent.at(-1) ?? '', /Queued helper answer/);
  await Promise.all(blockers);
});

test('switching the helper off while queued stops progress and the final reply', async (t) => {
  const releases = [];
  const blockers = [0, 1, 2].map(() => inAskQueue(() => new Promise((resolve) => releases.push(resolve))));
  await nextTurn();
  const msg = message({ content: '<@999> Should I attend Monday Night SmashBall?' });
  const answered = handleMention(msg, client);
  for (let i = 0; i < 20 && !msg.sent.length; i++) await nextTurn();
  const before = state.messages;
  t.after(() => { state.messages = before; });
  state.messages = { commandsOff: ['ask'] };
  releases.forEach((release) => release());
  await Promise.all(blockers);
  assert.equal(await answered, false);
  assert.equal(msg.sent.length, 1);
  assert.match(msg.sent[0], /queued/);
});

test('the typing line keeps refreshing until the answer lands', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  try {
    const releases = [];
    const blockers = [0, 1, 2].map(() => inAskQueue(() => new Promise((resolve) => releases.push(resolve))));
    await nextTurn();
    let typings = 0;
    const msg = message({ content: '<@999> Should I attend Monday Night SmashBall?', typing: () => { typings++; } });
    const answered = handleMention(msg, client);
    for (let i = 0; i < 20 && typings === 0; i++) await nextTurn();
    assert.equal(typings, 1);
    t.mock.timers.tick(8000);
    assert.equal(typings, 2);
    releases.forEach((release) => release());
    assert.equal(await answered, true);
    const done = typings;
    t.mock.timers.tick(8000);
    t.mock.timers.tick(8000);
    assert.equal(typings, done, 'typing stops after the answer');
    await Promise.all(blockers);
  } finally {
    t.mock.timers.reset();
  }
});
