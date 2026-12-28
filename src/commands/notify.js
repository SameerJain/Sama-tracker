import { MessageFlags, RESTJSONErrorCodes, escapeMarkdown } from 'discord.js';
import { state, save } from '../store.js';
import { REG_ROLE, activeNotifications, switchedOn } from '../message-settings.js';
import { t } from '../i18n/index.js';
import { notifyEveryone } from './notify-all.js';
import { linkedPlayer, readTracked, replyNotTracked } from './people.js';
import { findRegRole } from './ping-roles.js';
import { PINGS, dmsAreTheirs, isTheirs, pingsOff } from './pings.js';
import { answer, replyEphemeral } from './replies.js';
import { onOff } from './shared.js';
import { changeRole, createRole, isTO, notTO } from './to.js';

// where someone's pings are at, plus their posts if they're tracked. name is whose when
// it isn't whoever ran it, already escaped
function notifyText(discordId, me, name = null) {
  const has = (ping) => state[PINGS[ping].list].includes(discordId);
  const yours = !name;
  // match calls, next opponents and stream alerts go by start.gg, so they're on in name only until there's an account
  const byStartgg = (ping) => {
    if (!has(ping)) return t('off');
    if (me) return t('on');
    return yours ? t('on, but nothing to go by until you connect Discord on start.gg') : t('on, but nothing to go by until they connect Discord on start.gg');
  };
  const lines = [
    yours ? t('**Your pings**') : t`**${name}'s pings**`,
    ...activeNotifications().map((ping) => PINGS[ping].line(PINGS[ping].unlinked ? byStartgg(ping) : onOff(has(ping)))),
  ];
  if (me && state.players[me.userId] && switchedOn('sets') && switchedOn('streams')) {
    const posts = t('so set results and stream alerts post here');
    lines.push(yours ? t`-# You're tracked as ${escapeMarkdown(me.tag)}, ${posts}` : t`-# They're tracked as ${escapeMarkdown(me.tag)}, ${posts}`);
  }
  return lines.join('\n');
}

// saves one person's changes and says what changed. linked is their start.gg, which match calls, next opponents and
// stream alerts need
function changePings(discordId, changes, linked, self, roleName) {
  const lines = [];
  for (const [ping, on] of Object.entries(changes)) {
    if (!self && isTheirs(ping, on)) continue;
    if (PINGS[ping].unlinked && on && !linked) {
      lines.push(PINGS[ping].unlinked(self));
      continue;
    }
    const list = PINGS[ping].list;
    state[list] = state[list].filter((each) => each !== discordId);
    if (on) state[list].push(discordId);
    lines.push(on ? PINGS[ping].on(self, roleName) : PINGS[ping].off());
  }
  if (!self && Object.entries(changes).some(([ping, on]) => isTheirs(ping, on))) lines.push(dmsAreTheirs());
  save();
  return lines;
}

// what the reg reminders role is called here, before it's made too
const regRoleName = (guild) => findRegRole(guild)?.name ?? REG_ROLE;

// the reg reminders role: the one a TO picked with /t-o role set-reminders, or the Reg Reminders role,
// made the first time. it has to be mentionable or the reg reminder that pings it notifies nobody
async function setRegRole(guild, member, on) {
  let role = findRegRole(guild);
  if (!on) return role && member.roles.remove(role);
  if (!role) {
    role = await createRole(guild, { name: REG_ROLE, permissions: [], mentionable: true, reason: 'shows who has /notification-settings registration on' });
  } else if (!role.mentionable) {
    await role.edit({ mentionable: true }, 'reg reminders ping this role').catch(() => {});
  }
  return member.roles.add(role);
}

// saves the changes, says what they did and hands out or takes back the reg reminders role
async function savePings(interaction, { discordId, linked, self, findMember }, changes) {
  const roleName = regRoleName(interaction.guild);
  const lines = changePings(discordId, changes, linked, self, roleName);
  if (!Object.hasOwn(changes, 'registration')) return replyEphemeral(interaction, lines.join('\n'));
  // handing out a role can take discord past the 3 seconds a command gets
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const member = await findMember();
  // the pings still work without the role
  if (member && !await changeRole(() => setRegRole(interaction.guild, member, changes.registration))) {
    lines.push(self
      ? t`-# I couldn't change your ${roleName} role though, that needs Manage Roles and my role above it.`
      : t`-# I couldn't change their ${roleName} role though, that needs Manage Roles and my role above it.`);
  }
  return answer(interaction, lines.join('\n'));
}

// player:, TOs only. it goes by the discord on their start.gg, since they might not be a member to pick
async function notifyPlayer(interaction, changes) {
  const player = readTracked(interaction);
  if (!player) return replyNotTracked(interaction);
  const tag = escapeMarkdown(player.tag);
  const id = player.discordId;
  if (!Object.keys(changes).length) return replyEphemeral(interaction, notifyText(id ?? '', id && (linkedPlayer(id) ?? player), tag));
  if (!id) return replyEphemeral(interaction, t`${tag} has no Discord connected on start.gg, so there is nobody to ping.`);
  const findMember = () => interaction.guild.members.fetch(id).catch(() => null);
  return savePings(interaction, { discordId: id, linked: linkedPlayer(id), self: id === interaction.user.id, findMember }, changes);
}

// yours, or a member's picked with user:, which only TOs can do
async function notifyMember(interaction, picked, changes) {
  const target = picked ?? interaction.user;
  const self = target.id === interaction.user.id;
  if (picked?.bot) return replyEphemeral(interaction, t('Bots don\'t need pings.'));
  const member = picked ? interaction.options.getMember('user') : interaction.member;
  if (picked && !member) return replyEphemeral(interaction, t('Pick someone in this server.'));
  if (!self && !isTO(interaction)) return notTO(interaction, t('see or change someone else\'s pings. Leave out `user` for yours'));

  const me = linkedPlayer(target.id);
  if (!Object.keys(changes).length) {
    const name = self ? null : escapeMarkdown(member.displayName ?? target.displayName ?? target.username);
    return replyEphemeral(interaction, notifyText(target.id, me, name));
  }
  return savePings(interaction, { discordId: target.id, linked: me, self, findMember: () => member }, changes);
}

// /notification-settings: your pings, or anyone's for a TO with user: or player:. user: takes a server member,
// player: a tracked player or all. only one of them
function notify(interaction) {
  const picked = interaction.options.getUser('user');
  const player = interaction.options.getString('player');
  if (picked && player !== null) return replyEphemeral(interaction, t('Pick either `user` or `player`, not both.'));

  const all = interaction.options.getString('all');
  const active = activeNotifications();
  if (!active.length) return replyEphemeral(interaction, pingsOff());
  const changes = {};
  for (const ping of Object.keys(PINGS)) {
    const value = interaction.options.getString(ping);
    if (value && !active.includes(ping)) return replyEphemeral(interaction, pingsOff());
    if (active.includes(ping) && (value ?? all)) changes[ping] = (value ?? all) === 'on';
  }
  if (player === null) return notifyMember(interaction, picked, changes);
  if (player.toLowerCase() === 'all') {
    if (!isTO(interaction)) return notTO(interaction, t('see or change everyone\'s pings. Leave out `player` for yours'));
    return notifyEveryone(interaction, changes);
  }
  if (!isTO(interaction)) return notTO(interaction, t('see or change a tracked player\'s pings. Leave out `player` for yours'));
  return notifyPlayer(interaction, changes);
}

// someone deleting their data comes off the reminder role in this server too, or its next post would still ping them. false
// when it's still on them
async function leaveReminders(guild, id) {
  if (!state.regPings.includes(id)) return true;
  try {
    await setRegRole(guild, await guild.members.fetch(id), false);
    return true;
  } catch (err) {
    // leaving the server took the role off already
    return err.code === RESTJSONErrorCodes.UnknownMember;
  }
}

export { leaveReminders, notify };
