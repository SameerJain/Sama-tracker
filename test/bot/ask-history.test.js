import { openPage } from '../helpers/master-page.js';
import { fakeServer, ownerSees, signIn } from '../helpers/website.js';
import { mockApi } from '../helpers/startgg.js';
import { fakeInteraction, replies } from '../helpers/interaction.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ASK_HISTORY_KEPT, logAskHistory } from '../../src/ai/ask-history.js';
import { handleMention } from '../../src/ai/mentions.js';
import { handleCommand } from '../../src/commands/index.js';
import { dateTime } from '../../src/master/page/parts.js';
import { forGuild, state } from '../../src/store.js';

process.env.CHANNEL_ID = 'posts';
mockApi(() => ({}));

const client = { user: { id: '1', displayAvatarURL: () => 'https://cdn.example/avatar.png' } };
const ask = (prompt, rest) => fakeInteraction('ask-me', {
  values: { prompt }, user: { id: 'user-1', displayName: 'Asker', username: 'asker' }, guild: {}, guildId: 'home', client, ...rest,
});

// an @mention, with what the bot answered in sent
function mention(content) {
  const sent = [];
  return {
    sent, content, guildId: 'home', channelId: 'posts', author: { id: 'user-2', username: 'pinger', bot: false },
    mentions: { has: () => true },
    channel: { sendTyping: async () => {} },
    reply: async (payload) => { sent.push(payload.content); },
  };
}

test('it saves who asked, when and the answer, capped at 50', () => {
  for (let i = 0; i < ASK_HISTORY_KEPT + 5; i += 1) {
    logAskHistory({ kind: 'ask-me', question: `q${i}`, answer: 'a', by: 'user-1', name: 'Asker' });
  }
  assert.equal(state.askHistory.length, ASK_HISTORY_KEPT);
  const [{ at, ...oldest }] = state.askHistory;
  assert.deepEqual(oldest, { kind: 'ask-me', question: 'q5', answer: 'a', by: 'user-1', name: 'Asker' });
  assert.ok(Number.isInteger(at) && at > 0);
});

test('someone who deleted their data while the helper was answering isn\'t in it', (t) => {
  t.after(() => { state.optedOut = []; });
  state.optedOut = ['user-1'];
  logAskHistory({ kind: 'ask-me', question: 'q', answer: 'a', by: 'user-1', name: 'Asker' });
  assert.deepEqual([state.askHistory.at(-1).by, state.askHistory.at(-1).name], [null, 'Someone who deleted their data']);
});

test('the feed includes /ask-me replies sent in Discord, but leaves /samai and the bot\'s own staff on the website out', async () => {
  await handleCommand(ask('how do I use the bot'));
  const [{ kind, by, name, question }] = state.askHistory;
  assert.deepEqual([kind, by, name, question], ['ask-me', 'user-1', 'Asker', 'how do I use the bot']);

  globalThis.fetch = async () => new Response('lucina, i just press A\n');
  const samai = fakeInteraction('samai', { values: { prompt: 'whats your main' }, guild: {}, guildId: 'home', client });
  await handleCommand(samai);
  assert.match(JSON.stringify(replies(samai)), /lucina/);
  await handleCommand(ask('how do I use the bot', { master: true }));
  assert.equal(state.askHistory.length, 1);
});

test('a failed Discord reply, a disabled helper and an empty ping leave no question behind', async () => {
  const editReply = async () => { throw new Error('failed to send'); };
  await assert.rejects(handleCommand(ask('how do I use the bot', { editReply })), /failed to send/);
  await handleMention(mention('<@1>'), client);
  state.messages = { commandsOff: ['ask'] };
  await handleMention(mention('<@1> is anyone there?'), client);
  assert.deepEqual(state.askHistory, []);
});

test('a mention only reaches the feed of the server that received the reply', async (t) => {
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  forGuild('home').perks = { ai: true, unlimited: false };
  const message = mention('<@1> how do I use the bot');
  assert.equal(await handleMention(message, client), true);
  const [{ kind, by, name, question, answer }] = state.guilds.home.askHistory;
  assert.deepEqual([kind, by, name, question, answer], ['mention', 'user-2', 'pinger', 'how do I use the bot', message.sent[0]]);
  assert.deepEqual(state.askHistory, []);
});

test('the website gets the questions to the helper, and never another service\'s', async () => {
  state.askHistory = ['ask-me', 'mention', 'samai'].map((kind) => ({ at: 1, kind, question: kind }));
  assert.deepEqual((await ownerSees()).askHistory.map(({ kind }) => kind), ['ask-me', 'mention']);
});

test('the page lists the questions with who asked and the answer, and never another service\'s', async () => {
  const at = 1_700_000_000;
  state.askHistory = [
    { at, by: 'user-1', name: 'Asker', kind: 'ask-me', question: 'how do I beat **Snake**?', answer: 'shield <more>' },
    { by: 'user-2', kind: 'mention', question: 'who is best?', answer: 'you' },
    { by: '', kind: 'mention', question: 'anyone?', answer: 'yes' },
    { kind: 'samai', question: 'other service' },
  ];
  signIn(fakeServer());
  const { all, view } = await openPage('/servers/home/questions');
  const rows = all('tr').slice(1).map((row) => row.children.slice(0, 3).map((cell) => cell.textContent));
  assert.deepEqual(rows, [
    ['', 'Someone', '@mention'],
    ['', 'user-2', '@mention'],
    [dateTime(at), 'Asker', '/ask-me'],
  ]);
  assert.match(view(), /how do I beat <b>Snake<\/b>\?<\/td><td data-label="Answer">shield &lt;more&gt;/);
});
