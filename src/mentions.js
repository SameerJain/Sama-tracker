// only direct mentions in a served guild reach the read-only helper.
import { forGuild, guildLocal, isMultiGuild } from './store.js';
import { commandsOn } from './message-settings.js';
import { askSmash } from './ask.js';
import { split } from './embeds/shared.js';
import { t } from './i18n.js';
import { asCommand } from './startgg.js';

const lastAsked = new Map();
export async function handleMention(message, client) {
  if (!message.guildId || message.author?.bot || message.webhookId) return false;
  if (!isMultiGuild() && process.env.GUILD_ID && message.guildId !== process.env.GUILD_ID) return false;
  const direct = message.mentions?.users?.has(client.user.id) ?? message.mentions?.has(client.user);
  if (!direct) return false;
  const run = async () => {
    if (!commandsOn('ask')) return t('The Smash helper is off in this server. A TO can turn it back on with `/t-o feature-select`.');
    const key = `${message.guildId}:${message.author.id}`;
    const at = lastAsked.get(key);
    if (at && Date.now() - at < 30000) return t('The helper is busy. Wait 30 seconds and try again.');
    lastAsked.set(key, Date.now());
    while (lastAsked.size > 500) lastAsked.delete(lastAsked.keys().next().value);
    const q = String(message.content ?? '').replace(/<@!?\d+>/g, '').trim();
    if (!q) return t('Ask me with your question after the ping, like "@Sama-tracker how often did Tea attend"');
    await message.channel.sendTyping().catch(() => {});
    return asCommand(() => askSmash(q, { scope: key }), undefined, message.guildId);
  };
  if (isMultiGuild()) forGuild(message.guildId);
  const answer = isMultiGuild() ? await guildLocal.run(message.guildId, run) : await run();
  for (const part of split(answer.split('\n'), 2000)) {
    await message.reply({ content: part.join('\n'), allowedMentions: { parse: [], repliedUser: false } });
  }
  return true;
}

export const __resetMentions = () => lastAsked.clear();
