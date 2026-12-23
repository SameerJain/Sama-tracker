import { DiscordAPIError, HTTPError, MessageFlags, PermissionFlagsBits, RESTJSONErrorCodes } from 'discord.js';
import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { split } from '../embeds/shared.js';
import { ApiError } from '../errors.js';
import { t, count } from '../i18n/index.js';
import { keptPromises } from './lookup-cache.js';
import { commandLabel, swapsReport } from './report-buttons.js';

// a slow lookup's reply says how far along start.gg is once there's at least this long left, or this long
// with a quick answer to show meanwhile. the first check waits for the first pages, since those say how many more there are
const WAIT_SHOWN_SECONDS = 20;
const WAIT_PREVIEW_SECONDS = 5;
const WAIT_FIRST_SECONDS = 5;
const WAIT_UPDATE_SECONDS = 15;
// a public answer later than this pings whoever asked, see sendLate
const LATE_SECONDS = 60;
// start.gg pictures uploaded with a reply, see withPictures. discord takes 10 files and 10MB a message
const MESSAGE_FILES = 10;
const PICTURE_BYTES = 8 * 1024 * 1024;
const PICTURE_SECONDS = 10;

// mentions stay off in every answer, so a start.gg tag or a typed link can't ping anyone. only sendLate pings on purpose
const NO_PINGS = { allowedMentions: { parse: [] } };

// the answer to a command that already deferred, with cards or files in extra
const answer = (interaction, content, extra = {}) => interaction.editReply({ content, ...extra, ...NO_PINGS });
const answerCard = (interaction, card) => answer(interaction, null, { embeds: embeds.withImage([card]) });

// the first message back, whether or not the command had to defer
const respond = (interaction, payload) => (interaction.deferred ? interaction.editReply(payload) : interaction.reply(payload));

// failures and switches don't need the channel to see them
const replyEphemeral = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, ...NO_PINGS });

// an ephemeral reply that works after deferring too: the thinking reply gets dropped and the answer
// goes out as its own ephemeral follow-up, since editing would put it in the channel for everyone
async function replyEphemeralAfterDefer(interaction, content) {
  if (!interaction.deferred) return replyEphemeral(interaction, content);
  await interaction.deleteReply();
  return interaction.followUp({ content, flags: MessageFlags.Ephemeral, ...NO_PINGS });
}

// discord turns down a message over 2000 characters, so a long answer goes out as the reply and follow-ups,
// split between lines. a private reply keeps every part private
async function replyInParts(interaction, lines, { ephemeral = false } = {}) {
  const extra = { ...NO_PINGS, ...(ephemeral && { flags: MessageFlags.Ephemeral }) };
  const [first, ...rest] = split(lines, 2000).map((part) => part.join('\n'));
  await respond(interaction, { content: first, ...extra });
  for (const content of rest) await interaction.followUp({ content, ...extra });
}

// what to tell someone whose command threw, naming whose fault it was. the details stay in the logs, since
// start.gg's and discord's own wording can carry ids and reads badly in the channel
function failureMessage(err) {
  if (err instanceof ApiError) return apiFailure(err);
  if (err instanceof DiscordAPIError) return discordFailure(err);
  if (err instanceof HTTPError) return t('Discord is having trouble right now. Try again in a few minutes.');
  return t('Something went wrong in the bot itself, not start.gg or Discord. It\'s in the bot\'s logs.');
}

// start.gg's or slippi's fault
function apiFailure(err) {
  const { source, status } = err;
  if (source === 'start.gg' && startgg.badToken(err)) return t('start.gg turned down the bot\'s API token, so nothing from start.gg works until whoever runs the bot makes a new one.');
  // the whole site, not one slow request. says so plainly, so nobody keeps retrying or blames the bot
  const down = source === 'start.gg' && (status === null || status >= 500) && startgg.startggDownSince();
  if (down) return t`start.gg has been down since <t:${down}:R>, so anything that needs it can't run right now. The bot is fine and picks back up on its own once start.gg answers. \`/sama-status\` shows if it's still down.`;
  if (status === 429) return t`${source} is limiting how fast the bot can ask right now. Try again in a minute.`;
  if (status === null) return t`${source} didn't answer in time. Try again in a minute.`;
  if (status >= 500) return t`${source} is having trouble right now. Try again in a few minutes.`;
  return t`Couldn't get that from ${source} right now. Try again in a minute.`;
}

function discordFailure({ code }) {
  if (code === RESTJSONErrorCodes.MissingPermissions) return t('Discord says I\'m missing a permission for that. A server admin can check my role, in server settings and on this channel.');
  if (code === RESTJSONErrorCodes.MissingAccess) return t('Discord says I can\'t see what that needs. A server admin can check that my role can view this channel.');
  if (code === RESTJSONErrorCodes.UnknownMember) return t('That person isn\'t in this server anymore.');
  return t('Discord didn\'t let me do that just now. Try again in a minute.');
}

// discord.js only knows for replies it sent itself, so a pressed button goes by the message it's on
const isEphemeral = (interaction) => Boolean(interaction.ephemeral ?? interaction.message?.flags.has(MessageFlags.Ephemeral));

// says how old a report answered from a saved copy is. null when it's fresh from start.gg
function savedNote() {
  const at = startgg.savedAt();
  return at ? t`-# Results from ${`<t:${Math.floor(at / 1000)}:R>`}. Run it again for anything newer.` : null;
}

// whatever doesn't fit in the reply goes in follow-ups, which are only ephemeral when the reply is.
// buttons and files go with the reply, and leaving buttons out clears the ones a pressed button's message had.
// start.gg pictures go with whichever message has them, see withPictures
async function sendEmbeds(interaction, list, components = [], files = []) {
  const batches = embeds.messages(list);
  // the downloads can take longer than the 3 seconds discord gives a reply
  const hasPictures = batches.flat().some((card) => startggPictures(card).length);
  if (hasPictures && !interaction.deferred && !interaction.replied) await interaction.deferReply();
  const outgoing = await withPictures(interaction, batches, files);
  if (!outgoing.length || await sendLate(interaction, outgoing, components)) return;
  const [first, ...rest] = outgoing;
  // no content clears a countdown from withCountdown
  await respond(interaction, { content: savedNote(), embeds: first.batch, components, files: first.files, ...NO_PINGS });
  const flags = isEphemeral(interaction) ? { flags: MessageFlags.Ephemeral } : {};
  for (const { batch, files: uploads } of rest) await interaction.followUp({ embeds: batch, files: uploads, ...NO_PINGS, ...flags });
}

// a public answer this long after the command scrolled up the channel with nobody watching, and discord
// stops taking edits 15 minutes in. it goes out as a new message that pings whoever asked instead, and
// the old reply goes. false when it can't, so the usual reply goes out
async function sendLate(interaction, messages, components) {
  const waited = (Date.now() - interaction.createdTimestamp) / 1000;
  if (!interaction.deferred || !(waited >= LATE_SECONDS) || isEphemeral(interaction) || !interaction.channel?.send) return false;
  const [first, ...rest] = messages;
  const { id } = interaction.user;
  try {
    await interaction.channel.send({
      content: [t`<@${id}> here's your ${commandLabel(interaction)}.`, savedNote()].filter(Boolean).join('\n'),
      embeds: first.batch,
      components,
      files: first.files,
      allowedMentions: { users: [id] },
    });
  } catch (err) {
    console.error(`late ${commandLabel(interaction)} couldn't be posted as a new message:`, err.message);
    return false;
  }
  for (const { batch, files } of rest) await interaction.channel.send({ embeds: batch, files, ...NO_PINGS });
  // the report a Full report press was swapping stays, just without its greyed out buttons
  if (swapsReport(interaction)) await interaction.editReply({ content: null, components: [] }).catch(() => {});
  else await interaction.deleteReply().catch(() => {});
  return true;
}

// where a card can have a picture, and how to change it. null takes it off, and the author keeps its name
const PICTURE_SPOTS = [
  [(card) => card.data.thumbnail?.url, (card, url) => card.setThumbnail(url)],
  [(card) => card.data.image?.url, (card, url) => card.setImage(url)],
  [
    (card) => card.data.author?.icon_url,
    (card, url) => card.setAuthor({ name: card.data.author.name, url: card.data.author.url, iconURL: url ?? undefined }),
  ],
];

const startggPictures = (card) => PICTURE_SPOTS.map(([get]) => get(card)).filter(startgg.isStartggImage);

// profile and tournament pictures, by link. the same report asked for again, or a crowd pressing one button
// for their own private answers, downloads each once. a picture can be a few MB, so only a few are kept
const PICTURE_CACHE_MINUTES = 10;
const PICTURE_CACHE_SIZE = 20;
const pictures = keptPromises(PICTURE_CACHE_MINUTES, PICTURE_CACHE_SIZE);
const picture = (url) => pictures(url, () => startgg.getImage(url, 'picture', PICTURE_SECONDS * 1000));

// discord can't always load images.start.gg from a link, and a card whose picture doesn't load shows nothing
// there, not even the avatar. so a message's start.gg pictures go up with it as files, like character art. one
// that won't download comes off its card so the avatar can stand in, and one past discord's file limits stays
// a link. [{ batch, files }] for each message, the caller's files going with the first
async function withPictures(interaction, batches, files) {
  // without Attach Files a message with files fails, so the links are the best there is
  const canUpload = interaction.appPermissions?.has(PermissionFlagsBits.AttachFiles) !== false;
  const urls = canUpload ? [...new Set(batches.flat().flatMap(startggPictures))] : [];
  // one download each, since the same player's picture can be on every card, named for this message
  const downloads = new Map(urls.map((url, i) => [url, picture(url)
    .then(({ attachment, name }) => ({ attachment, name: name.replace('picture', `picture-${i}`) }), () => null)]));
  return Promise.all(batches.map(async (batch, i) => {
    const uploads = await uploadPictures(batch, downloads, i ? [] : files);
    return { batch: embeds.withImage(batch), files: uploads };
  }));
}

// points one message's cards at the pictures that go up with it, and returns its files
async function uploadPictures(batch, downloads, files) {
  const uploads = [...files];
  let bytes = 0;
  for (const card of batch) {
    for (const [get, set] of PICTURE_SPOTS) {
      const download = downloads.get(get(card));
      if (!download) continue;
      const file = await download;
      if (!file) {
        set(card, null);
        continue;
      }
      if (!uploads.includes(file)) {
        if (uploads.length >= MESSAGE_FILES || bytes + file.attachment.length > PICTURE_BYTES) continue;
        uploads.push(file);
        bytes += file.attachment.length;
      }
      set(card, `attachment://${file.name}`);
    }
  }
  return uploads;
}

// about 40 seconds, about 3 minutes
function roughly(seconds) {
  return seconds < 90 ? count(Math.ceil(seconds / 10) * 10, 'second') : count(Math.round(seconds / 60), 'minute');
}

// awaits work, which is already running. while start.gg has a lot left for this command, the reply says how
// far along it is, above preview if there's a quick answer to show in the meantime. an edit already going out
// finishes first, so it can't land after the answer and replace it
async function withCountdown(interaction, doing, work, preview) {
  const progress = startgg.commandProgress();
  let edit = Promise.resolve();
  let timer;
  let previewed = false;
  const update = () => {
    const { sent, waiting, seconds } = progress();
    // with a preview there's something to look at, so it goes up for a shorter wait
    if (!waiting || seconds < (preview ? WAIT_PREVIEW_SECONDS : WAIT_SHOWN_SECONDS)) return;
    const content = t`**${doing}** · ${sent} of ${sent + waiting} start.gg requests done, about ${roughly(seconds)} left\n-# start.gg allows 80 requests a minute, so the first look takes a while. Asking again in the next few hours is quick`;
    // a Full report press is already on the quick answer, and new cards would leave its uploaded picture behind,
    // which discord then shows full size
    const cards = preview && !previewed && !swapsReport(interaction) ? { embeds: embeds.messages(preview)[0] } : {};
    previewed ||= Boolean(preview);
    edit = edit.then(() => answer(interaction, content, cards)).catch(() => {});
  };
  const check = ([seconds, ...later]) => {
    timer = setTimeout(() => {
      update();
      check(later.length ? later : [WAIT_UPDATE_SECONDS]);
    }, seconds * 1000);
  };
  // more pages on top of cached ones are all queued right away, so a preview can go up then. a fresh
  // history only queues the rest once its first page is back, so it's checked again a little later
  check(preview ? [0, WAIT_FIRST_SECONDS] : [WAIT_FIRST_SECONDS]);
  try {
    return await work;
  } finally {
    clearTimeout(timer);
    await edit;
  }
}

export {
  NO_PINGS, answer, answerCard, respond, replyEphemeral, replyEphemeralAfterDefer, replyInParts, failureMessage, sendEmbeds, withCountdown, roughly,
};
