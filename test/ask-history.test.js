import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeDocument, fakeStorage } from './helpers/fake-dom.js';

const directory = mkdtempSync(join(tmpdir(), 'sama-ask-history-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
process.env.MASTER_KEY = 'test-key';
process.env.GUILD_ID = 'guild-1';
delete process.env.MULTI_GUILD;

const { state } = await import('../src/store.js');
const { logAskHistory, ASK_HISTORY_KEPT } = await import('../src/ask-history.js');
const { handleCommand } = await import('../src/commands/index.js');
const { handleMention } = await import('../src/mentions.js');
const master = await import('../src/master.js');
const { masterScript } = await import('../src/master/client.js');
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (String(url).includes('sam-ai-olive.vercel.app')) return { ok: true, status: 200, text: async () => 'lucina, i just press A\n' };
  if (String(url).includes('api.start.gg')) return { ok: true, json: async () => ({ data: {} }) };
  return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) };
};
after(() => { globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });

function slash(commandName, values = {}, user = { id: 'user-1', displayName: 'Asker', username: 'asker' }) {
  const calls = [];
  return {
    calls, commandName, user, guild: {}, guildId: 'guild-1',
    member: {}, memberPermissions: { has: () => false },
    client: { user: { displayAvatarURL: () => 'https://cdn.example/avatar.png' } },
    options: {
      getSubcommandGroup: () => null,
      getSubcommand: () => null,
      getString: (name) => values[name] ?? null,
      getBoolean: (name) => values[name] ?? null,
      getAttachment: (name) => values[name] ?? null,
      getUser: () => null,
      getMember: () => null,
    },
    reply: async (result) => calls.push(['reply', result]),
    deferReply: async () => {},
    editReply: async (result) => calls.push(['edit', result]),
    followUp: async (result) => calls.push(['followUp', result]),
  };
}

function ping(content, author = { id: 'user-2', username: 'pinger', bot: false }) {
  const sent = [];
  return {
    sent, content, guildId: 'guild-1', author,
    mentions: { has: () => true },
    channel: { sendTyping: async () => {} },
    reply: async (payload) => { sent.push(payload.content); return { edit: async () => {} }; },
  };
}

test('it saves who asked, when and the answer, capped at 50', () => {
  state.askHistory = [];
  logAskHistory({ kind: 'ask-me', question: 'q', answer: 'a', by: 'user-1', name: 'Asker' });
  const entry = state.askHistory.at(-1);
  assert.equal(entry.by, 'user-1');
  assert.equal(entry.name, 'Asker');
  assert.equal(entry.kind, 'ask-me');
  assert.equal(entry.question, 'q');
  assert.equal(entry.answer, 'a');
  assert.ok(Number.isInteger(entry.at) && entry.at > 0);
  for (let i = 0; i < ASK_HISTORY_KEPT + 5; i += 1) logAskHistory({ kind: 'ask-me', question: `q${i}`, answer: 'a', by: 'u', name: 'N' });
  assert.equal(state.askHistory.length, ASK_HISTORY_KEPT);
  assert.equal(state.askHistory[0].question, 'q5');
});

test('the feed includes /ask-me replies sent in Discord, but leaves /samai and dashboard previews out', async () => {
  state.askHistory = [];
  state.messages = { commandsOff: [] };
  await handleCommand(slash('ask-me', { prompt: 'how do I use the bot' }));
  assert.equal(state.askHistory.length, 1);
  assert.equal(state.askHistory[0].kind, 'ask-me');
  assert.equal(state.askHistory[0].by, 'user-1');
  assert.equal(state.askHistory[0].name, 'Asker');
  assert.match(state.askHistory[0].question, /how do I use the bot/);

  const other = slash('samai', { prompt: 'whats your main' });
  await handleCommand(other);
  assert.match(JSON.stringify(other.calls), /lucina/);
  await handleCommand({ ...slash('ask-me', { prompt: 'how do I use the bot' }), master: true });
  assert.equal(state.askHistory.length, 1);
});

test('a failed Discord reply, a disabled helper and an empty ping leave no question behind', async () => {
  state.askHistory = [];
  const question = slash('ask-me', { prompt: 'how do I use the bot' });
  question.editReply = async () => { throw new Error('failed to send'); };
  await assert.rejects(handleCommand(question), /failed to send/);
  const client = { user: { id: '1' } };
  await handleMention(ping('<@1>'), client);
  state.messages = { commandsOff: ['ask'] };
  await handleMention(ping('<@1> is anyone there?'), client);
  assert.deepEqual(state.askHistory, []);
});

test('a mention only reaches the feed of the server that received the reply', async (t) => {
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  state.askHistory = [];
  const message = ping('<@1> how do I use the bot');
  await handleMention(message, { user: { id: '1' } });
  const entries = master.masterSnapshot('guild-1').askHistory;
  assert.equal(entries.length, 1);
  assert.equal(entries[0].answer, message.sent[0]);
  assert.deepEqual(state.askHistory, []);
});

test('an @mention saves its question and answer', async () => {
  state.askHistory = [];
  state.messages = { commandsOff: [] };
  const message = ping('<@1> how often did KingCoreyFTW attend');
  assert.equal(await handleMention(message, { user: { id: 'bot-id' } }), true);
  assert.equal(state.askHistory.length, 1);
  assert.equal(state.askHistory[0].kind, 'mention');
  assert.equal(state.askHistory[0].by, 'user-2');
  assert.equal(state.askHistory[0].name, 'pinger');
  assert.match(state.askHistory[0].question, /KingCoreyFTW/);
  assert.match(state.askHistory[0].answer, /KingCoreyFTW|couldn't finish/);
});

test('the master snapshot carries the history and the page shows who, when and the answer', async () => {
  state.askHistory = [{ at: 1700000000, by: 'user-1', name: 'Asker', kind: 'ask-me', question: 'how do I beat Snake?', answer: 'shield more' }];
  state.askHistory.push({ kind: 'samai', question: 'other service' });
  master.setMasterClient(null);
  const snap = master.masterSnapshot('guild-1');
  assert.deepEqual(snap.askHistory, [state.askHistory[0]]);

  const doc = fakeDocument();
  const win = { sessionStorage: fakeStorage({ master_pw: 'test-key' }), setTimeout: (fn) => { fn(); return 1; }, clearTimeout: () => {}, fetch: async () => ({ ok: true, status: 200, json: async () => snap }) };
  masterScript(doc, win);
  const $ = (id) => doc.getElementById(id);
  for (let i = 0; i < 300 && !$('view').innerHTML.includes('Questions (1)'); i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.match($('view').innerHTML, /Questions \(1\)/);
  assert.match($('view').innerHTML, /Asker/);
  assert.match($('view').innerHTML, /how do I beat Snake\?/);
  assert.match($('view').innerHTML, /shield more/);
  assert.match($('view').innerHTML, /ask-me/);
});
