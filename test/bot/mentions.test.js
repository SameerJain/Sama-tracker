import assert from 'node:assert/strict';
import test from 'node:test';
import '../helpers/bot.js';
import { handleMention } from '../../src/ai/mentions.js';
import { forGuild, state } from '../../src/store.js';

state.channelId = 'posts';

const client = { user: { id: 'bot-id', username: 'Sama-tracker' } };
function message({ content, author = 'someone', mentioned = true, replied = false, guildId = 'guild-1' }) {
  const sent = [];
  // discord's reply returns a message, which has its own reply for the follow-ups
  const followUp = async (payload) => {
    sent.push(payload.content);
    return { edit: async (changed) => { sent.push(changed.content); }, reply: followUp };
  };
  return {
    sent, content, guildId, channelId: 'posts', author: { id: author, bot: author === 'bot' },
    // discord counts a reply with its ping on unless it's told not to
    mentions: { has: (user, { ignoreRepliedUser }) => user?.id === 'bot-id' && (mentioned || (replied && !ignoreRepliedUser)) },
    channel: { sendTyping: async () => {} },
    reply: followUp,
  };
}

test("bots and messages without a ping are ignored", async () => {
  assert.equal(await handleMention(message({ author: 'bot' }), client), false);
  assert.equal(await handleMention(message({ mentioned: false }), client), false);
  // someone answering a post isn't asking anything, and what they said is never read
  assert.equal(await handleMention(message({ mentioned: false, replied: true, content: 'lol he got washed' }), client), false);
});

test('an empty ping points at help, a made question gets refused', async () => {
  const empty = message({ content: '<@999>' });
  assert.equal(await handleMention(empty, client), true);
  assert.match(empty.sent.join('\n'), /@/);

  const made = message({ content: '<@999> how were you made' });
  made.author.id = 'other';
  assert.equal(await handleMention(made, client), true);
  assert.match(made.sent.join('\n'), /don't answer that/);
});

test('several questions from one person are answered instead of being rejected by a cooldown', async () => {
  const first = message({ content: '<@999> how often did KingCoreyFTW attend' });
  assert.equal(await handleMention(first, client), true);
  assert.match(first.sent.join('\n'), /KingCoreyFTW/);

  const second = message({ content: '<@999> and Tea?' });
  assert.equal(await handleMention(second, client), true);
  assert.match(second.sent.join('\n'), /couldn't finish that answer/);
  assert.doesNotMatch(second.sent.join('\n'), /Wait 30 seconds/);
});

test('DMs and webhook messages never reach the helper', async () => {
  assert.equal(await handleMention(message({ guildId: null, content: '<@999> hi' }), client), false);
  const webhook = message({ content: '<@999> hi' });
  webhook.webhookId = 'hook';
  assert.equal(await handleMention(webhook, client), false);
});

test('mentions stay silent outside the main channel and its threads unless allowed anywhere', async (t) => {
  const before = { channelId: state.channelId, messages: state.messages, emergency: state.emergency };
  t.after(() => Object.assign(state, before));
  const ping = message({ content: '<@999> how were you made' });
  ping.channelId = 'other';
  ping.channel.sendTyping = t.mock.fn(async () => {});
  assert.equal(await handleMention(ping, client), false);
  ping.channel.parentId = 'posts';
  ping.channel.isThread = () => false;
  assert.equal(await handleMention(ping, client), false);
  ping.channel.isThread = () => true;
  assert.equal(await handleMention(ping, client), true);
  state.channelId = null;
  assert.equal(await handleMention(ping, client), false);
  state.messages = { mentionsAnywhere: true };
  assert.equal(await handleMention(ping, client), true);
  state.emergency = { killed: true };
  assert.equal(await handleMention(ping, client), false);
  assert.equal(ping.channel.sendTyping.mock.callCount(), 2);
  assert.equal(ping.sent.length, 2);
});

test('mentions use each guilds feature switch and language, and stay in the served single guild', async () => {
  const oldMulti = process.env.MULTI_GUILD, oldGuild = process.env.GUILD_ID;
  try {
    process.env.MULTI_GUILD = 'false';
    process.env.GUILD_ID = 'served';
    assert.equal(await handleMention(message({ guildId: 'outside', content: 'who made you' }), client), false);
    process.env.MULTI_GUILD = 'true';
    forGuild('enabled').channelId = 'posts';
    // the bot's owner decides which servers get the AI
    forGuild('enabled').perks = { ai: true, unlimited: false };
    forGuild('enabled').messages = { commandsOff: [], language: 'es' };
    forGuild('disabled').messages = { commandsOff: ['ask'], language: 'en', mentionsAnywhere: true };
    const yes = message({ guildId: 'enabled', content: 'how often did KingCoreyFTW attend' });
    const no = message({ guildId: 'disabled', content: 'how often did KingCoreyFTW attend' });
    await Promise.all([handleMention(yes, client), handleMention(no, client)]);
    assert.match(yes.sent.join('\n'), /torneos registrados/);
    assert.deepEqual(no.sent, []);
    assert.deepEqual(forGuild('disabled').askHistory, []);
  } finally {
    if (oldMulti === undefined) delete process.env.MULTI_GUILD;
    else process.env.MULTI_GUILD = oldMulti;
    if (oldGuild === undefined) delete process.env.GUILD_ID;
    else process.env.GUILD_ID = oldGuild;
  }
});
