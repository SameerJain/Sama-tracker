import { ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { guildId } from '../store.js';
import { actingAs } from '../master/activity.js';
import { t } from '../i18n/index.js';
import { turnedOff } from './access.js';
import { NO_PINGS, replyEphemeral, respond } from './replies.js';
import { buttonRow } from './report-buttons.js';

// a removal can be put back this long after
const UNDO_SECONDS = 60;

// are-you-sure for hard-to-undo, undo for removals. discord keeps
// nothing but a button's id, so it's choice:kind:target:discordId, with discordId whoever ran the command,
// the only one who can press it. each kind is set up with confirmable by the module whose command it is:
//   command: the command, for telling anyone else who presses it, and for its /t-o feature-select group
//   run(target, press): makes the change, returning { content } and undo, what was removed, when it can be put back.
//     press is the button interaction, for anything that needs its server. run and undo can also return
//     { content, afterUpdate }, for work that's too slow to do before the reply
//   authorize(press, target, record): recheck permission at the press. Undo has the removed record
//     because it no longer appears in the list
//   cancel(target, press): the reply when they press Cancel
//   undo(record, discordId, press): puts record back, returning the reply
//   tooLate(): the reply when Undo is pressed after the minute
// each returns its text already in the server's language, worked out at the press, not at import
const kinds = new Map();
const CHOICES = ['confirm', 'cancel', 'undo'];

// what Undo would put back, in memory since it's only kept a minute. a restart in that minute loses it.
// keyed by server too, so the same person pressing the same button in two servers doesn't share one
const removed = new Map();
// a double press before the first update lands runs twice without this
const confirming = new Set();

// starts with the server this press is in, so undo records don't leak between servers. the button id itself
// stays without it for discord's 100 characters, and old buttons still press
const scopedKey = (interaction, ...parts) => [interaction.guildId ?? guildId() ?? '', ...parts].join(':');

function confirmable(kind, spec) {
  kinds.set(kind, spec);
}

const isChoice = (customId) => CHOICES.includes(customId.split(':')[0]);
// the command behind one of these buttons, for the website, which has checks of its own
const choiceCommand = (customId) => kinds.get(customId.split(':')[1])?.command.slice(1);

function choiceButton(choice, kind, target, discordId, label, style) {
  return new ButtonBuilder().setCustomId([choice, kind, target, discordId].join(':')).setLabel(label).setStyle(style);
}

// the question goes in the channel like the answer would have, with label on the button that goes ahead.
// a command that had to look something up first already deferred, so it edits that in
function askFirst(interaction, kind, target, question, label, { ephemeral = false } = {}) {
  const { id } = interaction.user;
  return respond(interaction, {
    content: question,
    ...(ephemeral && { flags: MessageFlags.Ephemeral }),
    components: buttonRow(
      choiceButton('confirm', kind, target, id, label, ButtonStyle.Danger),
      choiceButton('cancel', kind, target, id, t('Cancel'), ButtonStyle.Secondary),
    ),
    ...NO_PINGS,
  });
}

// an Undo button that puts record back, and comes off the message once the minute is up. reply is the
// interaction whose reply has the button
function undoRow(interaction, kind, target, record) {
  const { id } = interaction.user;
  const key = scopedKey(interaction, kind, target, id);
  const kept = { record, at: Date.now() };
  removed.set(key, kept);
  setTimeout(() => {
    if (removed.get(key) === kept) removed.delete(key);
    interaction.editReply({ components: [] }).catch(() => {});
  }, UNDO_SECONDS * 1000).unref?.();
  return buttonRow(choiceButton('undo', kind, target, id, t('Undo'), ButtonStyle.Secondary));
}

async function handleChoice(interaction) {
  // target could hold a colon one day, so the outer parts are pinned and the middle stays whole
  const parts = interaction.customId.split(':');
  const [choice, kind] = parts;
  const discordId = parts.at(-1);
  const target = parts.slice(2, -1).join(':');
  const spec = kinds.get(kind);
  if (parts.length < 4 || !target || !spec) return replyEphemeral(interaction, t('That button doesn\'t work anymore.'));
  if (interaction.user.id !== discordId) return replyEphemeral(interaction, t`Only whoever ran \`${spec.command}\` can press this.`);

  if (choice === 'cancel') return interaction.update({ content: spec.cancel(target, interaction), components: [], ...NO_PINGS });
  return choice === 'confirm' ? confirm(interaction, spec, kind, target) : undo(interaction, spec, kind, target);
}

// swaps the message for what happened, then does whatever was too slow to do before that
async function answerChoice(interaction, { content, components = [], afterUpdate }) {
  const result = await interaction.update({ content, components, ...NO_PINGS });
  await afterUpdate?.();
  return result;
}

async function confirm(interaction, spec, kind, target) {
  const off = turnedOff(interaction, spec.command.slice(1));
  if (off) return replyEphemeral(interaction, off);
  if (spec.authorize && !spec.authorize(interaction, target)) {
    return replyEphemeral(interaction, t('You\'re not a TO anymore, so this change won\'t go through. Run the command again if you get it back.'));
  }
  const key = scopedKey(interaction, interaction.customId);
  if (confirming.has(key)) return replyEphemeral(interaction, t('Already on it, one press is enough.'));
  confirming.add(key);
  try {
    const { content, undo: record, afterUpdate } = actingAs(interaction, spec.command, () => spec.run(target, interaction));
    return await answerChoice(interaction, { content, components: record && undoRow(interaction, kind, target, record), afterUpdate });
  } finally {
    confirming.delete(key);
  }
}

async function undo(interaction, spec, kind, target) {
  const { id } = interaction.user;
  const key = scopedKey(interaction, kind, target, id);
  const kept = removed.get(key);
  if (!kept || Date.now() - kept.at > UNDO_SECONDS * 1000) {
    removed.delete(key);
    await interaction.update({ components: [] });
    return interaction.followUp({ content: spec.tooLate(), flags: MessageFlags.Ephemeral, ...NO_PINGS });
  }
  // turning its group (or website-only controls) on in between stops the Undo too, like the Confirm
  const off = turnedOff(interaction, spec.command.slice(1));
  if (off) return replyEphemeral(interaction, off);
  if (spec.authorize && !spec.authorize(interaction, target, kept.record)) {
    return replyEphemeral(interaction, t('You\'re not a TO anymore. If you get the role back before the minute is up, press Undo again.'));
  }
  removed.delete(key);
  const undone = actingAs(interaction, `Undo ${spec.command}`, () => spec.undo(kept.record, id, interaction));
  return answerChoice(interaction, undone.content ? undone : { content: undone });
}

export { confirmable, isChoice, choiceCommand, askFirst, scopedKey, undoRow, handleChoice };
