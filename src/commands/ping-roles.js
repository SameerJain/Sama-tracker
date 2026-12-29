import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { state, save } from '../store.js';
import { REG_ROLE } from '../message-settings.js';
import { serverMembers } from '../accounts.js';
import { count, t } from '../i18n/index.js';
import { MATCHMAKING } from './options.js';
import { NO_PINGS, replyEphemeral } from './replies.js';
import { createRole, isTORole, managesServer } from './to.js';
import { escapeMarkdown } from '../format.js';

// the roles people give themselves to get pinged, for matchmaking and reg reminders

const STAFF_PERMISSIONS = [
  'Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'KickMembers', 'BanMembers', 'ManageWebhooks', 'ModerateMembers', 'ManageMessages',
  'ManageEvents', 'ManageThreads', 'ManageNicknames', 'MuteMembers', 'DeafenMembers', 'MoveMembers', 'ViewAuditLog', 'MentionEveryone', 'PinMessages',
].map((name) => PermissionFlagsBits[name]);

const isStaff = (permissions) => STAFF_PERMISSIONS.some((bit) => permissions?.has(bit));

// anyone can hand themselves one, so using a staff role would grant its powers to everyone, whether it has them in the
// whole server or in one channel
function unsafePingRole(role) {
  return role.managed || role.id === role.guild?.id || isTORole(role) || isStaff(role.permissions)
    || Boolean(role.guild?.channels?.cache.some((channel) => isStaff(channel.permissionOverwrites?.cache.get(role.id)?.allow)));
}

function pingRoleProblem(interaction, role) {
  if (role.id === interaction.guild?.id || role.editable === false || unsafePingRole(role)) {
    return t('Pick a non-staff role below my role, not a managed role or @everyone. People can give themselves this role.');
  }
  return role.mentionable ? null : t('Make this role mentionable in Discord first, then select it again.');
}

// /t-o role set-matchmaking game: role:: point Ultimate or Melee pings at a role that already exists,
// like a wifi role. needs Manage Server, since it changes who gets pinged
async function toSetMatchmaking(interaction) {
  if (!managesServer(interaction)) return replyEphemeral(interaction, t('You need Manage Server permission to set the matchmaking roles.'));
  const game = interaction.options.getString('game', true);
  if (!MATCHMAKING[game]) return replyEphemeral(interaction, t('Pick Ultimate or Melee for game:.'));
  const role = interaction.options.getRole('role', true);
  const problem = pingRoleProblem(interaction, role);
  if (problem) return replyEphemeral(interaction, problem);
  state.matchmaking[game] = role.id;
  // old timers must not remove a different role chosen after they were started
  for (const key of Object.keys(state.matchmakingExpiry)) if (key.endsWith(`:${game}`)) delete state.matchmakingExpiry[key];
  save();
  return interaction.reply({ content: t`Using ${escapeMarkdown(role.name)} for ${MATCHMAKING[game].label} matchmaking pings now.`, ...NO_PINGS });
}

// /t-o role set-reminders role:: point reg reminder pings at a role that already exists. needs Manage Server
async function toSetReminders(interaction) {
  if (!managesServer(interaction)) return replyEphemeral(interaction, t('You need Manage Server permission to set the reg reminders role.'));
  const role = interaction.options.getRole('role', true);
  const problem = pingRoleProblem(interaction, role);
  if (problem) return replyEphemeral(interaction, problem);
  state.regRole = role.id;
  save();
  await interaction.reply({ content: t`Using ${escapeMarkdown(role.name)} for reg reminder pings now.`, ...NO_PINGS });
  // whoever already asked for the pings needs the new role to get them
  await tellFailed(interaction, await setRegRoles(interaction.guild, state.regPings, true));
}

// the one picked with set-reminders, or one named Reg Reminders. null without a safe one
function findRegRole(guild) {
  const roles = guild?.roles?.cache;
  const role = roles && (roles.get(state.regRole) ?? roles.find((each) => each.name === REG_ROLE));
  return role && !unsafePingRole(role) ? role : null;
}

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

// the same for a lot of people at once. once there's a role only it gets pinged, so someone whose setting changed without it
// would never hear, or keep hearing. returns a line about the ones it couldn't change, or null
async function setRegRoles(guild, ids, on) {
  if (!guild || !ids.length || (!on && !findRegRole(guild))) return null;
  let failed = 0;
  try {
    for (const member of (await serverMembers(guild, ids)).values()) {
      if (Boolean(member.roles.cache?.has(findRegRole(guild)?.id)) === on) continue;
      await setRegRole(guild, member, on).catch((err) => {
        console.error('changing the reg reminders role failed:', err.message);
        failed += 1;
      });
    }
  } catch (err) {
    console.error('finding members for the reg reminders role failed:', err.message);
    failed = ids.length;
  }
  const name = escapeMarkdown(findRegRole(guild)?.name ?? REG_ROLE);
  return failed ? t`I couldn't change the ${name} role for ${count(failed, 'player')}, so their reg reminder pings don't match their setting. That needs Manage Roles and my role above it.` : null;
}

const tellFailed = (interaction, line) => line && interaction.followUp({ content: line, flags: MessageFlags.Ephemeral, ...NO_PINGS });

export { unsafePingRole, findRegRole, setRegRole, setRegRoles, tellFailed, toSetMatchmaking, toSetReminders };
