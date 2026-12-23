import { state, save } from '../store.js';
import { PAUSES, PAUSE_LENGTHS, activePause } from '../message-settings.js';
import { HOUR, secondsNow } from '../time.js';
import { t } from '../i18n/index.js';
import { replyEphemeral } from './replies.js';
import { isTO, managesServer, notTO } from './to.js';

// /t-o pause: the server's own stop button. it has no feature switch and takes Manage Server as well as the TO role, so
// whoever runs the server never has to wait on the bot's owner to quiet it
async function pauseServer(interaction) {
  if (!managesServer(interaction) && !isTO(interaction)) return notTO(interaction, t('pause the bot'));
  const what = interaction.options.getString('what', true);
  if (!Object.hasOwn(PAUSES, what)) return replyEphemeral(interaction, t('Pick everything, automatic posts only or resume.'));
  const now = secondsNow();
  const active = activePause(now);

  if (what === 'resume') {
    if (!active) return replyEphemeral(interaction, t('Nothing is paused.'));
    // ending it now instead of deleting it, so messageEnabled still skips what came due during it
    state.messages.pause = { what: active.what, until: now };
    if (active.trial) delete state.messages.trialEnds;
    save();
    return replyEphemeral(interaction, t('Back on. Posts that came due while it was paused stay skipped.'));
  }

  const hours = PAUSE_LENGTHS[interaction.options.getString('for')]?.hours;
  const until = hours ? now + hours * HOUR : null;
  // a trial that already ended outranks a saved pause, so a new one replaces it instead of sitting under it
  if (active?.trial) delete state.messages.trialEnds;
  state.messages.pause = { what, until };
  save();
  const lines = [
    what === 'all' ? t('Paused in this server. Commands and automatic posts are off.') : t('Automatic posts are paused in this server. Commands still work.'),
    until ? t`It comes back on its own <t:${until}:R>, or sooner with \`/t-o pause what:Resume\`.` : t('`/t-o pause what:Resume` turns it back on.'),
  ];
  return replyEphemeral(interaction, lines.join(' '));
}

export { pauseServer };
