// only direct mentions in a served guild reach the read-only helper.
import { inGuildContext, isMultiGuild, postsChannelId, state } from '../store.js';
import { commandsOn, commandsPaused, offEverywhere } from '../message-settings.js';
import { askSmash } from './ask.js';
import { logAskHistory } from './ask-history.js';
import { countQuestion } from './daily-limit.js';
import { split } from '../embeds/shared.js';
import { t } from '../i18n/index.js';
import { asCommand } from '../startgg/index.js';

function canAnswer(message) {
  if (state.emergency?.killed || commandsPaused() || !commandsOn('ask') || offEverywhere('commands', 'ask')) return false;
  if (state.messages.mentionsAnywhere) return true;
  const main = postsChannelId();
  return main && (message.channelId === main || (message.channel?.isThread?.() && message.channel.parentId === main));
}

export async function handleMention(message, client) {
  if (!message.guildId || message.author?.bot || message.webhookId) return false;
  if (!isMultiGuild() && process.env.GUILD_ID && message.guildId !== process.env.GUILD_ID) return false;
  // only a ping someone typed. replying to a post pings the bot too, and "lol he got washed" isn't a question for it
  if (!message.mentions?.has(client.user, { ignoreRepliedUser: true, ignoreRoles: true, ignoreEveryone: true })) return false;
  let progress;
  const payload = (content) => ({ content, allowedMentions: { parse: [], repliedUser: false } });
  const onStatus = async (content) => {
    if (!canAnswer(message)) return;
    if (progress?.edit) await progress.edit(payload(content));
    else progress = await message.reply(payload(content));
  };
  const run = async () => {
    if (!canAnswer(message)) return false;
    const key = `${message.guildId}:${message.author.id}`;
    const q = String(message.content ?? '').replace(/<@!?\d+>/g, '').trim();
    if (!q) {
      await message.reply(payload(t('Ask me with your question after the ping, like "@Sama-tracker how often did Tea attend"')));
      return true;
    }
    const noMore = countQuestion({ user: message.author, client });
    if (noMore) {
      await message.reply(payload(noMore));
      return true;
    }
    const typing = () => canAnswer(message) && message.channel.sendTyping().catch(() => {});
    typing();
    // discord's typing line fades after ~10s, so it needs refreshing
    const keepTyping = setInterval(typing, 8000);
    let answer;
    try {
      answer = await asCommand(() => askSmash(q, { scope: key, contextKey: `${key}:${message.channelId ?? message.channel?.id ?? ''}`, onStatus }), undefined, message.guildId);
    } finally {
      clearInterval(keepTyping);
    }
    for (const [index, part] of split(answer.split('\n'), 2000).entries()) {
      if (!canAnswer(message)) return false;
      const reply = payload(part.join('\n'));
      if (index === 0 && progress?.edit) await progress.edit(reply);
      else await message.reply(reply);
    }
    logAskHistory({ kind: 'mention', question: q, answer, by: message.author.id, name: message.author.globalName ?? message.author.username });
    return true;
  };
  return inGuildContext(message.guildId, run);
}
