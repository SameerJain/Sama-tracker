import { PermissionFlagsBits, escapeMarkdown } from 'discord.js';
import { state, save } from '../store.js';
import { REG_ROLE } from '../message-settings.js';
import { t } from '../i18n/index.js';
import { MATCHMAKING } from './options.js';
import { NO_PINGS, replyEphemeral } from './replies.js';
import { isTORole, managesServer } from './to.js';

// the roles people give themselves to get pinged, for matchmaking and reg reminders

const STAFF_PERMISSIONS = [
  'Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'KickMembers', 'BanMembers', 'ManageWebhooks', 'ModerateMembers', 'ManageMessages',
  'ManageEvents', 'ManageThreads', 'ManageNicknames', 'MuteMembers', 'DeafenMembers', 'MoveMembers', 'ViewAuditLog', 'MentionEveryone', 'PinMessages',
].map((name) => PermissionFlagsBits[name]);

// anyone can hand themselves one, so using a staff role would grant its powers to everyone
function unsafePingRole(role) {
  return role.managed || role.id === role.guild?.id || isTORole(role) || STAFF_PERMISSIONS.some((bit) => role.permissions?.has(bit));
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
  return interaction.reply({ content: t`Using ${escapeMarkdown(role.name)} for reg reminder pings now.`, ...NO_PINGS });
}

// the one picked with set-reminders, or one named Reg Reminders. null without a safe one
function findRegRole(guild) {
  const roles = guild?.roles?.cache;
  const role = roles && (roles.get(state.regRole) ?? roles.find((each) => each.name === REG_ROLE));
  return role && !unsafePingRole(role) ? role : null;
}

export { unsafePingRole, findRegRole, toSetMatchmaking, toSetReminders };
