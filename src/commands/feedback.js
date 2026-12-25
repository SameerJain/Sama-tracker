import { save, state } from '../store.js';
import { DAY, secondsNow } from '../time.js';
import { t } from '../i18n/index.js';
import { replyEphemeral } from './replies.js';

// enough for someone who means it, without one person filling up the list
const PER_DAY = 5;
const KEPT = 200;

// goes to the website, where the owner marks it investigating or resolved. it answers privately, so it works in any channel
function feedback(interaction) {
  const { user } = interaction;
  const message = interaction.options.getString('message').trim();
  if (!message) return replyEphemeral(interaction, t('Write what you want to say in `message:`.'));
  const now = secondsNow();
  if (state.feedback.filter(({ by, at }) => by === user.id && at > now - DAY).length >= PER_DAY) {
    return replyEphemeral(interaction, t`That's ${PER_DAY} in a day, which is the most the bot takes. Try again tomorrow.`);
  }
  const sent = {
    id: interaction.id, at: now, by: user.id, name: user.globalName ?? user.username,
    type: interaction.options.getString('type'), message, status: 'open',
  };
  state.feedback = [...state.feedback, sent].slice(-KEPT);
  save();
  return replyEphemeral(interaction, t('Sent to whoever runs the bot, with your name on it. Thanks.'));
}

export { feedback };
