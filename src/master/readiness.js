import { PermissionFlagsBits } from 'discord.js';
import { postsChannelId, state } from '../store.js';
import { startggDownSince } from '../startgg/index.js';
import { CHANNEL_AREAS, SWITCHES, activePause, commandsOn, messageSettings, switchedOn, trackedCount } from '../message-settings.js';
import { COMMAND_GROUPS, everythingOff } from '../commands/groups.js';
import { count } from '../format.js';

// the Ready check on the website: what to look at before handing the bot to a server

const CHANNEL_PERMISSIONS = {
  ViewChannel: ['Can see the channel', 'Give it View Channel there.'],
  SendMessages: ['Can send messages', 'Give it Send Messages there.'],
  EmbedLinks: ['Can show cards', 'Give it Embed Links there.'],
  AttachFiles: ['Can attach pictures', 'Without Attach Files, character art, rank badges and fun posts have no picture.'],
};

// nothing in the bot uses these, so a role with one gives it more power than it needs. Manage Roles and Manage Events stay
// out: the invite asks for them, and a feature that needs one can be switched on later
const NEVER_NEEDED = {
  Administrator: 'Administrator',
  ManageGuild: 'Manage Server',
  ManageChannels: 'Manage Channels',
  ManageMessages: 'Manage Messages',
  ManageWebhooks: 'Manage Webhooks',
  ManageNicknames: 'Manage Nicknames',
  KickMembers: 'Kick Members',
  BanMembers: 'Ban Members',
  ModerateMembers: 'Timeout Members',
  MentionEveryone: 'Mention Everyone',
};

// false so an Administrator role doesn't count as having every one of them
const permissionsToDrop = (me) => Object.keys(NEVER_NEEDED)
  .filter((name) => me.permissions.has(PermissionFlagsBits[name], false))
  .map((name) => NEVER_NEEDED[name]);

const postsOn = () => Object.keys(SWITCHES).filter(switchedOn).map((type) => SWITCHES[type].label);

function mainChannel(channel) {
  if (channel) return `#${channel.name}`;
  if (postsChannelId()) return 'The saved one is gone or hidden from the bot. Pick another under Posts and channels.';
  return 'Pick one under Posts and channels.';
}

// off is fine until there's something to post about, unless the commands are all off too, like in a new server
function automaticPosts() {
  const on = postsOn();
  if (everythingOff()) return { ok: null, say: 'Everything is still off. Turn on what this server wants under Features.' };
  if (on.length) return { ok: true, say: `${on.length} on: ${on.join(', ')}.` };
  const isTracking = trackedCount('players') + trackedCount('tournaments') > 0;
  return isTracking ? { ok: null, say: "All off, so nothing posts about what's tracked here. Turn some on under Features." } : { ok: true, say: 'All off' };
}

function usedElsewhere() {
  const { sportsMainOnly, mentionsAnywhere } = messageSettings();
  return [
    !sportsMainOnly && ['bills', 'sabres'].some(commandsOn) && 'Bills and Sabres fan commands',
    mentionsAnywhere && commandsOn('ask') && 'Smash helper mentions',
  ].filter(Boolean);
}

const PAUSED = { all: 'Everything is paused.', posts: 'Automatic posts are paused.' };

const must = (label, ok, problem) => ({ label, ok: Boolean(ok), say: ok ? 'Yes' : problem });
// something to know about that isn't wrong, so its ok is null
const note = (label, about) => ({ label, ok: about ? null : true, say: about || 'Yes' });

// each line is { label, ok, say }
export function readiness(guild) {
  const channel = guild?.channels.cache.get(postsChannelId());
  const me = guild?.members?.me;
  const allowed = channel?.permissionsFor(me);
  const down = startggDownSince();
  const downSince = new Date(down * 1000).toLocaleString('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' });
  const elsewhere = usedElsewhere();
  const extra = me ? permissionsToDrop(me) : [];
  return [
    must('Connected to Discord', guild, 'No. The bot isn\'t in this server, or it\'s still starting.'),
    must('start.gg is answering', !down, `Not since ${downSince}.`),
    { label: 'Main bot channel picked', ok: Boolean(channel), say: mainChannel(channel) },
    ...Object.entries(CHANNEL_PERMISSIONS).map(([name, [label, why]]) => (
      must(label, allowed?.has(PermissionFlagsBits[name]), channel ? `No. ${why}` : 'No channel to check yet.'))),
    ...(switchedOn('events')
      ? [must('Can make Discord events', me?.permissions.has(PermissionFlagsBits.CreateEvents), 'No. Give its role Create Events.')] : []),
    note('Only used in the main channel', elsewhere.length > 0 && `Allowed anywhere: ${elsewhere.join(', ')}.`),
    { label: 'Automatic posts', ...automaticPosts() },
    note('No extra permissions', extra.length > 0
      && `Doesn't need ${extra.join(', ')}. Take ${extra.length === 1 ? 'it' : 'them'} off its role.`),
    note('Not paused', PAUSED[activePause()?.what]),
  ];
}

const mark = (ok) => {
  if (ok === null) return 'Note';
  return ok ? 'OK' : 'Fix';
};

// the server's setup as text, to paste somewhere. no ids and nobody's name
export function configSummary(guild) {
  const { funLimits: { user, server, minute }, privateHelp, trialEnds } = messageSettings();
  const channelName = (id) => `#${guild?.channels.cache.get(id)?.name ?? 'unknown'}`;
  const areas = Object.entries(CHANNEL_AREAS).filter(([area]) => state.channels[area]);
  const groups = Object.keys(COMMAND_GROUPS);
  const labels = (keys) => keys.map((key) => COMMAND_GROUPS[key].label).join(', ') || 'None';
  const tracked = Object.values(state.tournaments).filter((tournament) => tournament.tracked);
  return [
    `Sama-tracker in ${guild?.name ?? 'this server'}`,
    `Main bot channel: ${postsChannelId() ? channelName(postsChannelId()) : 'not picked'}`,
    ...areas.map(([area, { label }]) => `${label}: ${channelName(state.channels[area])}`),
    `Commands on: ${labels(groups.filter(commandsOn))}`,
    `Commands off: ${labels(groups.filter((group) => !commandsOn(group)))}`,
    `Automatic posts on: ${postsOn().join(', ') || 'None'}`,
    `/help answers: ${privateHelp ? 'private' : 'public'}`,
    `Fun posts: ${user}s per person, ${server}s apart, ${minute} a minute`,
    `Tracking: ${count(Object.keys(state.players).length, 'player')}, ${count(tracked.length, 'tournament')}`,
    ...(trialEnds ? [`Trial ends: ${new Date(trialEnds * 1000).toLocaleDateString('en-US')}`] : []),
    '',
    'Ready check',
    ...readiness(guild).map(({ label, ok, say }) => `${mark(ok)} - ${label}: ${say}`),
  ].join('\n');
}
