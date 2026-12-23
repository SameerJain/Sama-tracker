import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { MessageFlags } from 'discord.js';
import '../helpers/bot.js';

process.env.MASTER_KEY = 'test-key';
process.env.GUILD_ID = 'guild-1';

const { state } = await import('../../src/store.js');
const { forgetFunPosts, post, takeTurn } = await import('../../src/fun/index.js');
const { masterAction } = await import('../../src/master/index.js');
const { messageSettings } = await import('../../src/message-settings.js');

const LIMITS = { user: 30, server: 5, minute: 10 };
beforeEach(() => { forgetFunPosts(); state.messages = {}; });

test('one person waits 30 seconds, anyone else 5, and a server gets 10 a minute', () => {
  assert.equal(takeTurn('g1', 'sam', LIMITS, 1000), 0);
  assert.equal(takeTurn('g1', 'sam', LIMITS, 1010), 1030);
  assert.equal(takeTurn('g1', 'max', LIMITS, 1002), 1005);
  assert.equal(takeTurn('g1', 'max', LIMITS, 1005), 0);
  assert.equal(takeTurn('g1', 'sam', LIMITS, 1030), 0, 'being turned down doesn\'t push the wait back');
  // 10 people in a row, 5 seconds apart, then the 11th waits for the first to be a minute old
  for (let i = 0; i < 10; i++) assert.equal(takeTurn('g2', `person-${i}`, LIMITS, 2000 + i * 5), 0);
  assert.equal(takeTurn('g2', 'person-10', LIMITS, 2050), 2060);
  assert.equal(takeTurn('g2', 'person-10', LIMITS, 2060), 0);
});

test('one server\'s posts never slow another, and 0 turns a limit off', () => {
  assert.equal(takeTurn('g1', 'sam', LIMITS, 1000), 0);
  assert.equal(takeTurn('g2', 'sam', LIMITS, 1000), 0);
  const off = { user: 0, server: 0, minute: 0 };
  for (let i = 0; i < 30; i++) assert.equal(takeTurn('g3', 'sam', off, 1000), 0);
  // an hour on, a quiet server is forgotten and starts over
  assert.equal(takeTurn('g3', 'sam', { ...LIMITS, user: 3600 }, 5000), 0);
});

const fun = { name: 'melee', line: 'wavedash', enabled: false };
const interaction = (more = {}) => {
  const replies = [];
  return { replies, guildId: 'g1', channelId: 'c1', user: { id: 'sam' }, reply: async (body) => replies.push(body), ...more };
};

test('two at once can\'t both post, the second is told privately, and a dm counts on its own', async () => {
  const both = [interaction(), interaction()];
  await Promise.all(both.map((each) => post(each, fun)));
  assert.deepEqual(both[0].replies, ['wavedash']);
  assert.match(both[1].replies[0].content, /^Fun posts are taking a breather\. Try again <t:\d+:R>\.$/);
  assert.equal(both[1].replies[0].flags, MessageFlags.Ephemeral);
  const dm = interaction({ guildId: null });
  await post(dm, fun);
  assert.deepEqual(dm.replies, ['wavedash']);
});

test('the owner\'s page is never held back and doesn\'t use up anyone\'s turn', async () => {
  for (const each of [interaction({ master: true }), interaction({ master: true }), interaction()]) {
    await post(each, fun);
    assert.deepEqual(each.replies, ['wavedash']);
  }
});

test('/master saves the limits for the server and turns down anything out of range', async () => {
  const save = (params) => masterAction('guild-1', 'fun-limits', params);
  assert.deepEqual(messageSettings().funLimits, LIMITS);
  assert.deepEqual(await save({ user: '60', server: '0', minute: '3' }), { said: 'Saved the fun post limits.' });
  assert.deepEqual(messageSettings().funLimits, { user: 60, server: 0, minute: 3 });
  for (const params of [{ user: '-1', server: '5', minute: '10' }, { user: '', server: '5', minute: '10' }, { user: '30', server: '5.5', minute: '10' }, { user: '30', server: '5', minute: '61' }, {}]) {
    assert.match((await save(params)).error, /is 0 to \d+, and 0 turns it off/);
  }
  assert.deepEqual(messageSettings().funLimits, { user: 60, server: 0, minute: 3 }, 'nothing saves unless all three are fine');
});

test('/master picks the fun post model, turns down unpriced ones, and clears the queue', async () => {
  assert.deepEqual(await masterAction('guild-1', 'fun-model', { model: 'claude-haiku-5-5' }), { said: 'Saved. New fun posts use claude-haiku-5-5. Clear the queue to remake the ones waiting.' });
  assert.equal(state.funModel, 'claude-haiku-5-5');
  assert.match((await masterAction('guild-1', 'fun-model', { model: 'claude-next' })).error, /Pick a model from the list\./);
  assert.equal(state.funModel, 'claude-haiku-5-5', 'nothing saves on a bad pick');

  state.funQueue.melee = [{ id: 1, text: 'waiting' }];
  assert.match((await masterAction('guild-1', 'clear-fun-queue', {})).error, /confirm this action/);
  assert.deepEqual(state.funQueue.melee, [{ id: 1, text: 'waiting' }], 'nothing clears without the confirm');
  assert.deepEqual(await masterAction('guild-1', 'clear-fun-queue', { confirmed: true }), { said: 'Cleared the fun post queue. New posts are being made.' });
  assert.deepEqual(state.funQueue.melee, []);
  state.funModel = null;
});
