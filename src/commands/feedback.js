import { save, state } from '../store.js';
import { DAY, secondsNow } from '../time.js';
import { t } from '../i18n/index.js';
import { alertOwner } from '../alert.js';
import { escapeMarkdown } from '../format.js';
import { replyEphemeral } from './replies.js';

// enough for someone who means it, without one person filling up the list
const PER_DAY = 5;
const KEPT = 200;

// what's safe to put in an alert to whoever runs the bot: no pings, no tokens or webhook addresses a report might
// paste in, nothing formatted as a link, and only so much of it. the report itself stays as typed on the website,
// where it shows as text
const safe = (text, most) => escapeMarkdown(String(text ?? '').trim().slice(0, most)
  .replace(/https?:\/\/[^\s]*webhooks[^\s]*/gi, '[link removed]')
  .replace(/@everyone|@here|<@[!&]?\d+>|<#\d+>/gi, '(ping removed)')
  .replace(/\b[\w-]{24,}\.[\w-]{6,}\.[\w-]{27,}\b/g, '[token removed]')
  .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[token removed]'));

// goes to the website, where the owner marks it investigating or resolved. it answers privately, so it works in any channel
function feedback(interaction) {
  const { user } = interaction;
  const message = interaction.options.getString('message').trim();
  if (!message) return replyEphemeral(interaction, t('Write what you want to say in `message:`.'));
  const now = secondsNow();
  if (state.feedback.filter(({ by, at }) => by === user.id && at > now - DAY).length >= PER_DAY) {
    return replyEphemeral(interaction, t`That's ${PER_DAY} in a day, which is the most the bot takes. Try again tomorrow.`);
  }
  const command = interaction.options.getString('command')?.trim().slice(0, 100) || undefined;
  const type = interaction.options.getString('type');
  const sent = {
    id: interaction.id, at: now, by: user.id, name: user.globalName ?? user.username,
    type, message, status: 'open', ...(command && { command }),
  };
  state.feedback = [...state.feedback, sent].slice(-KEPT);
  save();
  if (type === 'bug') {
    // the website entry above is the record. this is only the knock on the door, with what helps find the bug and
    // nothing about who sent it; alertOwner sends at most one an hour
    const detail = [
      `Command: ${safe(command ?? 'not given', 100)}`,
      `Server: ${safe(interaction.guildId ?? 'unknown', 32)}`,
      `When: ${new Date(now * 1000).toISOString()}`,
      `Bot version: ${safe(state.deploy?.message ?? 'unknown', 120)}`,
      `Report: ${safe(message, 500)}`,
    ].join('\n');
    void alertOwner('A bug report came in through /feedback', detail);
  }
  return replyEphemeral(interaction, t('Sent to whoever runs the bot, with your name on it. Thanks.'));
}

export { feedback };
