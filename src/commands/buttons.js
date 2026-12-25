import { HTTPError, MessageFlags, RESTJSONErrorCodes } from 'discord.js';
import { verifiedCaller } from '../accounts.js';
import { messageSettings } from '../message-settings.js';
import { t } from '../i18n/index.js';
import { ALWAYS_PRIVATE, forcePrivate, inGuild, paused, stopped, turnedOff, wrongChannel } from './access.js';
import { charactersReport } from './characters.js';
import { handleChoice, isChoice } from './confirm.js';
import { STAT_COMMANDS } from './groups.js';
import { headToHeadReport, notLinked, predictReport, scoutReport } from './matchups.js';
import { playerBySlug } from './people.js';
import { NO_PINGS, failureMessage, replyEphemeral, replyEphemeralAfterDefer } from './replies.js';
import { readButton } from './report-buttons.js';
import { parseSince } from './shared.js';
import { doublesReport, progressReport, statsReport } from './stats.js';

// a report's button. more greys out the buttons and swaps the message for the full report, new answers with
// another report, and private does too but only for whoever pressed it, so buttons on the automatic posts
// don't fill the channel. head-to-head buttons run the short report with no second press. the button
// only has profile slugs or player ids, so the players get looked up again

// what each one runs. /progress and /predict have no button anymore, but older messages in the channel still do
const REPORTS = {
  progress: progressReport,
  scout: scoutReport,
  h2h: headToHeadReport,
  stats: statsReport,
  doubles: doublesReport,
  characters: charactersReport,
  predict: predictReport,
};

// a Full report press swapped twice at once shares the first lookup instead of asking
// start.gg again. the swap lands on the message it's on, so the key adds that message.
// every other press runs its own report: a private answer only shows for whoever pressed it,
// and a new one posts for them too. the history caches share the lookups underneath either way
const inflightButtons = new Map();
// those other presses by each person that haven't answered yet. pressing one again before then would only
// post the same report twice
const pressing = new Set();

export const handleButton = (interaction) => inGuild(interaction, () => pressButton(interaction));

async function pressButton(interaction) {
  const { customId } = interaction;
  const halted = stopped(interaction) ?? paused(interaction);
  if (halted) return replyEphemeral(interaction, halted);
  // Are you sure and Undo answer by changing the message they're on, see confirm.js
  if (isChoice(customId)) return handleChoice(interaction);
  const { action, command } = readButton(customId);
  // a report button from before its group was turned off
  const off = turnedOff(interaction, command);
  if (off) return replyEphemeral(interaction, off);

  const sourcePrivate = Boolean(interaction.message?.flags?.has(MessageFlags.Ephemeral));
  const statPrivate = STAT_COMMANDS.has(command) && messageSettings().statReplies === 'private';
  const staysPrivate = sourcePrivate || statPrivate || ALWAYS_PRIVATE.has(command);
  // private messages' buttons and Private-mode stat buttons never post publicly
  const answersPrivately = (action === 'new' && staysPrivate) || (action === 'more' && !sourcePrivate && statPrivate);
  const effective = answersPrivately ? 'private' : action;
  const elsewhere = effective !== 'private' && !sourcePrivate && wrongChannel(interaction, command);
  if (elsewhere) return replyEphemeral(interaction, elsewhere);
  const active = effective === 'private' || staysPrivate ? forcePrivate(interaction) : interaction;
  const press = async () => {
    if (await deferButtonOrRetry(active, effective)) return answerButton(active, effective);
  };
  // only a Full report swaps the message it's on, so only that can be pressed twice before it's done
  const messageId = interaction.message?.id;
  if (effective === 'more' && messageId) return swapOnce(interaction, `${customId} ${messageId}`, press);
  return pressOnce(interaction, press);
}

async function pressOnce(interaction, press) {
  const mine = `${interaction.guildId} ${interaction.user.id} ${interaction.customId}`;
  if (pressing.has(mine)) return replyEphemeral(interaction, t('Already on it, one press is enough.'));
  pressing.add(mine);
  try {
    return await press();
  } finally {
    pressing.delete(mine);
  }
}

function swapOnce(interaction, key, press) {
  const running = inflightButtons.get(key);
  return running ? sameReport(interaction, running, key) : shareSwap(key, press());
}

// kept before the first wait, so a second press in the meantime sees it
async function shareSwap(key, done) {
  inflightButtons.set(key, done);
  try {
    return await done;
  } finally {
    if (inflightButtons.get(key) === done) inflightButtons.delete(key);
  }
}

// the same Full report pressed again while it's still swapping. it says start.gg is on it instead of
// asking again, since the first press swaps the answer in for all to see. when the first
// press fails there's nothing to wait for, so the waiters share one retry instead of each asking alone
async function sameReport(interaction, running, key) {
  try {
    await deferButton(interaction, 'more');
  } catch (err) {
    // already acknowledged is still alive. anything else is dead, and the first press owns delivery anyway
    if (err.code !== RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged) {
      console.error(`/${readButton(interaction.customId).command} button waiter couldn't answer:`, err.message);
      return;
    }
  }
  const content = t('Start.gg is already working on that one. The full report swaps in when it\'s done.');
  await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
  if (await running.then(() => true, () => false)) return;
  // a waiter ahead of this one already started the retry, so share that instead of asking alone
  return inflightButtons.get(key) ?? shareSwap(key, answerButton(interaction));
}

// pressing the same button twice greys it out for all first, so this is only the moment before that
function deferButton(interaction, action) {
  if (action === 'more') return interaction.deferUpdate();
  return interaction.deferReply(action === 'private' ? { flags: MessageFlags.Ephemeral } : {});
}

// discord's "didn't respond in time" means the press expired before the ack landed, and that press
// can never be answered. so a dead ack runs the report once more and delivers it as a new message
// instead of leaving the timeout. true when the press is answered, false when the retry took over
async function deferButtonOrRetry(interaction, action) {
  try {
    await deferButton(interaction, action);
    return true;
  } catch (err) {
    // already answered, so the press is still alive
    if (err.code === RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged) return true;
    if (err.code === RESTJSONErrorCodes.UnknownInteraction || err instanceof HTTPError) {
      await retryExpiredButton(interaction, action);
      return false;
    }
    throw err;
  }
}

async function answerButton(interaction, effectiveAction = readButton(interaction.customId).action) {
  const { action, command, player, opponent, melee, game, since: sinceText, venue } = readButton(interaction.customId);
  if (effectiveAction === 'more') await interaction.editReply({ components: disabled(interaction.message) });
  const report = REPORTS[command];
  if (!report || !['more', 'new', 'private'].includes(action)) return buttonFailed(interaction, t('That button doesn\'t work anymore, run the command again.'));

  // /scout compares with whoever ran it, and nobody else can see its buttons
  const who = command === 'scout' ? await verifiedCaller(interaction.user.id) : player && await playerBySlug(player);
  if (!who && command === 'scout') return buttonFailed(interaction, notLinked());
  const against = opponent ? await playerBySlug(opponent) : null;
  if (!who || (opponent && !against)) return buttonFailed(interaction, t`Couldn't find a start.gg account for that player. Run \`/${command}\` again.`);
  // buttons only ever hold dates the command accepted, so a bad one just means no filter
  const { since } = parseSince(sinceText);
  // head-to-head buttons on /run, match calls and stream alerts are a shortcut for /h2h
  // in the set's game, so they run the short report with no second press
  return report(interaction, { player: who, opponent: against, verbose: action === 'more', melee, game, since, venue });
}

// the same buttons, greyed out
function disabled(message) {
  return message.components.map((row) => {
    const { components, ...rest } = row.toJSON();
    return { ...rest, components: components.map((button) => ({ ...button, disabled: true })) };
  });
}

// only whoever pressed it hears what went wrong. a report that was being swapped goes back the way it was
export async function buttonFailed(interaction, content) {
  if (readButton(interaction.customId).action !== 'more' || !interaction.deferred) return replyEphemeralAfterDefer(interaction, content);
  const { message } = interaction;
  // the cards are still the short report's. sent again they'd lose their uploaded picture, see withCountdown
  await interaction.editReply({ content: message.content || null, components: message.components, ...NO_PINGS });
  return interaction.followUp({ content, flags: MessageFlags.Ephemeral });
}

// one more try for an expired press. public reports go to the channel pinging whoever pressed, and
// private or ephemeral ones go by DM so they stay private. failures here only log, the press itself
// is already dead
async function retryExpiredButton(interaction, effectiveAction) {
  const { action, command } = readButton(interaction.customId);
  const { user, channel, message } = interaction;
  const inChannel = effectiveAction !== 'private' && !message.flags.has(MessageFlags.Ephemeral) && Boolean(channel?.send);
  let home = channel;
  if (!inChannel) {
    try {
      home = await user.createDM();
    } catch (err) {
      console.error(`/${command} button retry failed: couldn't open a DM (${err.message})`);
      return;
    }
  }
  try {
    await home.send({
      content: t`${inChannel ? `<@${user.id}> ` : ''}The button press expired before I could answer. Retrying /${command} now.`,
      allowedMentions: inChannel ? { users: [user.id] } : { parse: [] },
    });
  } catch (err) {
    console.error(`/${command} button retry failed: couldn't post (${err.message})`);
    return;
  }
  // the dead press can't grey out its own buttons, so take them off directly
  if (action === 'more' && inChannel) await message.edit({ components: disabled(message) }).catch(() => {});
  const { relay, flush } = expiredRelay(interaction, home, inChannel);
  try {
    await answerButton(relay);
    await flush();
  } catch (err) {
    console.error(`/${command} button retry failed:`, err);
    await home.send({ content: failureMessage(err), ...NO_PINGS }).catch(() => {});
  }
}

// stands in for a dead press while its retry runs. sends go to the new message's home, and
// content-only edits stay out since those are loading progress, flushed at the end when the
// retry had nothing else to say
function expiredRelay(interaction, home, inChannel) {
  let sent = false;
  let lastContent = null;
  const send = async ({ content, embeds, components, files }) => {
    if (!embeds?.length) {
      lastContent = content || lastContent;
      return { id: null };
    }
    // buttons stay in the server. one pressed in a DM gets no answer, see index.js
    await home.send({ content: content ?? undefined, embeds, components: (inChannel && components) || [], files: files ?? [], ...NO_PINGS });
    sent = true;
    return { id: null };
  };
  const relay = {
    customId: interaction.customId,
    user: interaction.user,
    message: { content: null, embeds: [], components: [], flags: { has: () => false } },
    deferred: true,
    replied: false,
    ephemeral: false,
    createdTimestamp: Date.now(),
    channel: home,
    appPermissions: interaction.appPermissions,
    isButton: () => true,
    deferReply: async () => {},
    deleteReply: async () => {},
    reply: send,
    editReply: send,
    followUp: send,
  };
  const flush = () => (!sent && lastContent ? home.send({ content: lastContent, ...NO_PINGS }) : undefined);
  return { relay, flush };
}
