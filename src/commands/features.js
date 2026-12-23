import { state, save } from '../store.js';
import { STAT_REPLY_MODES, messageSettings } from '../message-settings.js';
import { t } from '../i18n/index.js';
import { COMMAND_GROUPS } from './groups.js';
import { syncPicker } from './picker.js';
import { replyEphemeral } from './replies.js';
import { onOff } from './shared.js';
import { isTO, notTO } from './to.js';

// each command group with whether it's on here and the commands in it, for /t-o feature-select
function commandGroupLines() {
  const { commandsOff, statReplies } = messageSettings();
  const lines = Object.entries(COMMAND_GROUPS).map(([key, { label, commands }]) => {
    // the Apps menu ones have capitals in their names and no slash
    const names = commands.map((name) => (/[A-Z]/.test(name) ? t(name) : `\`/${name}\``)).join(' ');
    return t`**${t(label)}:** ${onOff(!commandsOff.includes(key))} · ${names}`;
  });
  lines.push('', t`**Who sees stat answers:** ${t(STAT_REPLY_MODES[statReplies])}`);
  return lines;
}

// /t-o feature-select changes which commands are registered and who sees stat answers.
async function commandGroups(interaction) {
  const group = interaction.options.getString('group');
  const on = interaction.options.getBoolean('on');
  const statReplies = interaction.options.getString('stat_replies');
  const note = t('-# Disabled groups are hidden from Discord and help. `/scout` and `/run` always answer privately. Server Settings > Integrations can also hide commands from roles or channels.');
  if (on === null && statReplies === null) return replyEphemeral(interaction, [...commandGroupLines(), note].join('\n'));
  if (on !== null && !Object.hasOwn(COMMAND_GROUPS, group ?? '')) return replyEphemeral(interaction, t('Pick a `group` to turn on or off.'));
  if (statReplies !== null && !Object.hasOwn(STAT_REPLY_MODES, statReplies)) return replyEphemeral(interaction, t('Pick both, private or public for stat answers.'));
  if (!isTO(interaction)) return notTO(interaction, t('turn commands on or off'));
  // off, there'd be nothing left in discord to turn it back on with
  if (on !== null && group === 'setup' && !interaction.master) return replyEphemeral(interaction, t('Only the bot\'s owner can switch the setup commands, from `/master`.'));
  const changed = [];
  const next = { ...state.messages };
  if (on !== null) {
    const off = new Set(messageSettings().commandsOff);
    if (on) off.delete(group);
    else off.add(group);
    next.commandsOff = [...off];
    const label = `**${t(COMMAND_GROUPS[group].label)}**`;
    changed.push(on ? t`Turned on ${label}.` : t`Turned off ${label}.`);
  }
  if (statReplies !== null) {
    next.statReplies = statReplies;
    changed.push(t`Stat answers set to **${t(STAT_REPLY_MODES[statReplies])}**.`);
  }
  state.messages = next;
  save();
  await replyEphemeral(interaction, [...changed, '', ...commandGroupLines()].join('\n'));
  await syncPicker(interaction);
}

export { commandGroups };
