// only direct mentions in a served guild reach the read-only helper.
import { inGuildContext, isMultiGuild, state } from './store.js';
import { commandsOn, withSetup } from './message-settings.js';
import { askSmash } from './ask.js';
import { logAskHistory } from './ask-history.js';
import { split } from './embeds/shared.js';
import { t } from './i18n.js';
import { asCommand } from './startgg.js';

export async function handleMention(message, client) {
  if (!message.guildId || message.author?.bot || message.webhookId) return false;
  if (!isMultiGuild() && process.env.GUILD_ID && message.guildId !== process.env.GUILD_ID) return false;
  const direct = message.mentions?.users?.has(client.user.id) ?? message.mentions?.has(client.user);
  if (!direct) return false;
  let progress;
  const payload = (content) => ({ content, allowedMentions: { parse: [], repliedUser: false } });
  const onStatus = async (content) => {
    if (progress?.edit) await progress.edit(payload(content));
    else progress = await message.reply(payload(content));
  };
  const run = async () => {
    if (state.emergency?.killed) return message.reply(payload(t('The bot is stopped by its owner from the emergency section of `/master`.')));
    if (!commandsOn('ask')) return message.reply(payload(withSetup(t('The Smash helper is off in this server.'), t('A TO can turn it back on with `/t-o feature-select`.'))));
    const key = `${message.guildId}:${message.author.id}`;
    const q = String(message.content ?? '').replace(/<@!?\d+>/g, '').trim();
    if (!q) return message.reply(payload(t('Ask me with your question after the ping, like "@Sama-tracker how often did Tea attend"')));
    const typing = () => message.channel.sendTyping().catch(() => {});
    typing();
    // discord's typing line fades after ~10s, so it needs refreshing
    const keepTyping = setInterval(typing, 8000);
    let answer;
    try {
      answer = await asCommand(() => askSmash(q, { scope: key, contextKey: `${key}:${message.channelId ?? message.channel?.id ?? ''}`, onStatus }), undefined, message.guildId);
    } finally {
      clearInterval(keepTyping);
    }
    const [first, ...rest] = split(answer.split('\n'), 2000).map((part) => part.join('\n'));
    if (progress?.edit) await progress.edit(payload(first));
    else await message.reply(payload(first));
    for (const content of rest) await message.reply(payload(content));
    logAskHistory({ kind: 'mention', question: q, answer, by: message.author.id, name: message.author.globalName ?? message.author.username });
  };
  await inGuildContext(message.guildId, run);
  return true;
}
