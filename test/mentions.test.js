import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-mentions-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { handleMention } = await import('../src/mentions.js');
const { forGuild } = await import('../src/store.js');
after(() => rmSync(directory, { recursive: true, force: true }));

const client = { user: { id: 'bot-id', username: 'Sama-tracker' } };
function message({ content, author = 'someone', mentioned = true, guildId = 'guild-1' }) {
  const sent = [];
  // discord's reply returns a message, which has its own reply for the follow-ups
  const followUp = async (payload) => {
    sent.push(payload.content);
    return { edit: async (changed) => { sent.push(changed.content); }, reply: followUp };
  };
  return {
    sent, content, guildId, author: { id: author, bot: author === 'bot' },
    mentions: { has: (user) => mentioned && user?.id === 'bot-id' },
    channel: { sendTyping: async () => {} },
    reply: followUp,
  };
}

test("bots and messages without a ping are ignored", async () => {
  assert.equal(await handleMention(message({ author: 'bot' }), client), false);
  assert.equal(await handleMention(message({ mentioned: false }), client), false);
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

test('mentions use each guilds feature switch and language, and stay in the served single guild', async () => {
  const oldMulti = process.env.MULTI_GUILD, oldGuild = process.env.GUILD_ID;
  try {
    process.env.MULTI_GUILD = 'false';
    process.env.GUILD_ID = 'served';
    assert.equal(await handleMention(message({ guildId: 'outside', content: 'who made you' }), client), false);
    process.env.MULTI_GUILD = 'true';
    forGuild('enabled').messages = { commandsOff: [], language: 'es' };
    forGuild('disabled').messages = { commandsOff: ['ask'], language: 'en' };
    const yes = message({ guildId: 'enabled', content: 'how often did KingCoreyFTW attend' });
    const no = message({ guildId: 'disabled', content: 'how often did KingCoreyFTW attend' });
    await Promise.all([handleMention(yes, client), handleMention(no, client)]);
    assert.match(yes.sent.join('\n'), /torneos registrados/);
    assert.match(no.sent.join('\n'), /helper is off in this server/);
    assert.doesNotMatch(no.sent.join('\n'), /recorded tournaments/);
  } finally {
    if (oldMulti === undefined) delete process.env.MULTI_GUILD;
    else process.env.MULTI_GUILD = oldMulti;
    if (oldGuild === undefined) delete process.env.GUILD_ID;
    else process.env.GUILD_ID = oldGuild;
  }
});
