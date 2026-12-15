import { PermissionFlagsBits } from 'discord.js';
import { postsChannelId, state, save } from '../store.js';
import { dropAreaChannels, missingThreadPermissions } from '../tracker.js';
import { POSTING_PERMISSIONS } from '../tracker/shared.js';
import { CHANNEL_AREAS } from '../message-settings.js';
import { permissionList, t } from '../i18n.js';
import { replyEphemeral, replyInParts } from './shared.js';
import { isTO, notTO } from './to.js';

// /t-o channels: route tournament feed, bot updates, other automatic posts or stat lookups to separate channels.
// any area left unset uses the main posts channel
function channelLines() {
  const main = postsChannelId();
  const lines = [main ? t`**Main posts channel:** <#${main}>` : t('**Main posts channel:** not set')];
  for (const [area, { label, about }] of Object.entries(CHANNEL_AREAS)) {
    const id = state.channels?.[area];
    lines.push(id
      ? t`**${t(label)}:** <#${id}> · ${t(about)}`
      : t`**${t(label)}:** ${t('Same as posts channel')} · ${t(about)}`);
  }
  lines.push(t('-# Any area left unset uses the main posts channel. If a saved channel is deleted or loses permissions, it falls back there. `/t-o auto-posts channel:` changes the main channel.'));
  return lines;
}

function configureChannels(interaction) {
  const fail = (content) => replyEphemeral(interaction, content);
  const picked = {};
  for (const area of Object.keys(CHANNEL_AREAS)) {
    const channel = interaction.options.getChannel?.(area);
    if (channel) picked[area] = channel;
  }
  const same = interaction.options.getString('same');
  if (!Object.keys(picked).length && !same) return replyEphemeral(interaction, channelLines().join('\n'));
  if (!isTO(interaction)) return notTO(interaction, t('change server settings'));
  if (same && (same === 'all' ? Object.keys(picked).length : Object.hasOwn(picked, same))) {
    return fail(t('Pick either a channel or `same:` for the same area, not both.'));
  }
  if (same && same !== 'all' && !Object.hasOwn(CHANNEL_AREAS, same)) return fail(t('Pick an area or all of them for `same:`.'));

  const notes = [];
  for (const [area, channel] of Object.entries(picked)) {
    const check = checkChannel(interaction, channel, { threads: area === 'tournaments' });
    if (typeof check === 'string') return fail(check);
    notes.push(...check);
  }
  const main = postsChannelId();
  const next = same === 'all' ? {} : { ...state.channels };
  if (same && same !== 'all') delete next[same];
  for (const [area, channel] of Object.entries(picked)) {
    if (channel.id === main) delete next[area];
    else next[area] = channel.id;
  }
  state.channels = next;
  dropAreaChannels();
  save();
  return replyInParts(interaction, [...channelLines(), ...notes], { ephemeral: true });
}

// checks that the bot can post in channel. returns an error string or an array of non-fatal permission notes
function checkChannel(interaction, channel, { threads = false } = {}) {
  if (!interaction.guildId && !interaction.guild?.id) return t('Run `/t-o auto-posts` in a server, not in DMs.');
  if (!channel.isTextBased?.()) return t('Pick a text channel.');
  // a channel discord didn't send in full has no permissionsFor, and goes unchecked
  const has = channel.permissionsFor?.(interaction.client.user);
  const missing = has ? Object.keys(POSTING_PERMISSIONS).filter((name) => !has.has(PermissionFlagsBits[name])).map((name) => POSTING_PERMISSIONS[name]) : [];
  if (missing.length) return t`I need ${permissionList(missing)} in <#${channel.id}> to post there. Add them to my role or the channel, then try again.`;
  const lines = [];
  if (has && !has.has(PermissionFlagsBits.AttachFiles)) lines.push(t('-# Without Attach Files there, posts that upload character art, rank badges or the Slippi logo fail.'));
  if (threads) {
    // a tracked tournament always posts in a thread, whatever /t-o auto-posts threads says
    const missingThreads = missingThreadPermissions(channel);
    if (missingThreads?.length) lines.push(t`-# Without ${permissionList(missingThreads)} there, set results, stream alerts, match calls and next opponents post in the channel instead of threads.`);
    else lines.push(...pinNote(channel, interaction.client?.user));
  }
  return lines;
}

// string is the private error, array is notes for the main posts channel
function channelChange(interaction, channel) {
  const checked = checkChannel(interaction, channel, { threads: true });
  return typeof checked === 'string' ? checked : [t`Automatic posts go in <#${channel.id}>.`, ...checked];
}

// pinning a thread's card needs Pin Messages, which discord split off from Manage Messages. threads work
// without it, so it's a note and never a reason to turn the change down
function pinNote(postChannel, me) {
  const has = postChannel.permissionsFor?.(me);
  return has && !has.has(PermissionFlagsBits.PinMessages) ? [t('-# Without Pin Messages there, thread cards don\'t get pinned.')] : [];
}

export { configureChannels, checkChannel, channelChange, pinNote };
