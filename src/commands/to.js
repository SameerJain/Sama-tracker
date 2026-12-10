import { PermissionFlagsBits, escapeMarkdown } from 'discord.js';
import * as startgg from '../startgg.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { serverMembers } from '../accounts.js';
import { REG_ROLE } from '../message-settings.js';
import { MATCHMAKING } from './definitions.js';
import { replyEphemeral, sendEmbeds, t } from './shared.js';

// the role's name when the bot makes it. one made by hand with this name counts too
const TO_ROLE = 'TO';
// the first TO, given the role once so someone can hand out the rest. found by the discord on their start.gg,
// the only proof of who someone is. only once, so another TO can still take it off them
const FIRST_TO = 'user/f64a83c8';
// discord's code for missing permissions, which includes a role sitting above the bot's
const MISSING_PERMISSIONS = 50013;
// /t-o role list goes by the TOs the bot has seen, since listing everyone with a role needs a privileged intent
const KNOWN_KEPT = 100;

// what the role lets someone do, for the replies that hand it out
const TO_POWERS = 'TOs can control automatic messages, track, untrack, change posts and set pings for anyone, take anyone off the Slippi watchlist, and use `/t-o tournament` and `/t-o cleanup`.';

// the saved id first, so renaming it in server settings keeps it, then the name. whichever turns up gets saved
function findRole(guild) {
  const roles = guild?.roles?.cache;
  if (!roles) return null;
  const role = roles.get(state.toRole.id) ?? roles.find((each) => each.name === TO_ROLE);
  if (role && state.toRole.id !== role.id) {
    state.toRole.id = role.id;
    save();
  }
  return role ?? null;
}

// it grants nothing in discord, the bot checks for it. no color, which would recolor everyone who has it
async function makeRole(guild) {
  const role = await guild.roles.create({ name: TO_ROLE, permissions: [], reason: 'Sama-tracker TOs' });
  state.toRole.id = role.id;
  save();
  return role;
}

// a member from an interaction has its roles as a cache, a raw one as a list of ids
function hasRole(member, role) {
  const roles = member?.roles;
  return Array.isArray(roles) ? roles.includes(role.id) : Boolean(roles?.cache?.has(role.id));
}

function remember(discordId) {
  if (state.toRole.members.includes(discordId)) return;
  state.toRole.members = [...state.toRole.members, discordId].slice(-KNOWN_KEPT);
  save();
}

function forget(discordId) {
  if (!state.toRole.members.includes(discordId)) return;
  state.toRole.members = state.toRole.members.filter((each) => each !== discordId);
  save();
}

// whoever ran it has the TO role. until the server has one, Manage Server counts, so a bot that can't make the
// role doesn't lock everyone out. someone handed the role in server settings gets remembered for /t-o role list
function isTO(interaction) {
  // the master web view runs commands as the bot's owner, whoever's TO in the server
  if (interaction.master) return true;
  const role = findRole(interaction.guild);
  if (!role) return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
  const yes = hasRole(interaction.member, role);
  if (yes) remember(interaction.user.id);
  return yes;
}

// the private no for someone who isn't a TO. doing finishes "Only TOs can", like "untrack someone else". no pointer
// to /t-o role list, since /t-o is hidden from them
function notTO(interaction, doing) {
  return replyEphemeral(interaction, t`Only TOs can ${doing}.`);
}

// the member picked in user:, or a reply saying why there's nobody to change. null when it replied
async function pickedMember(interaction) {
  const user = interaction.options.getUser('user', true);
  const member = interaction.options.getMember('user');
  if (user.bot) {
    await replyEphemeral(interaction, t('Bots can\'t be TOs.'));
    return null;
  }
  if (!member) {
    await replyEphemeral(interaction, t('Pick someone in this server.'));
    return null;
  }
  return { user, member, name: escapeMarkdown(member.displayName ?? user.displayName) };
}

// /t-o role add: TOs hand each other the role. it gets made the first time, which can take discord past the 3 seconds
async function toAdd(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('add TOs'));
  const picked = await pickedMember(interaction);
  if (!picked) return;
  const { user, member, name } = picked;
  const role = findRole(interaction.guild);
  if (role && hasRole(member, role)) {
    remember(user.id);
    return replyEphemeral(interaction, t`${name} is already a TO.`);
  }

  await interaction.deferReply();
  try {
    await member.roles.add(role ?? await makeRole(interaction.guild), 'added with /t-o role add');
  } catch (err) {
    if (err.code !== MISSING_PERMISSIONS) throw err;
    return interaction.editReply({ content: t`I couldn't give ${name} the TO role. That needs Manage Roles, with my role above TO.`, allowedMentions: { parse: [] } });
  }
  remember(user.id);
  return interaction.editReply({ content: t`${name} is a TO now. ${t(TO_POWERS)}`, allowedMentions: { parse: [] } });
}

// /t-o role set: a server manager can point the bot at a role that already exists
async function toSet(interaction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return replyEphemeral(interaction, t('You need Manage Server permission to set the TO role.'));
  }
  const role = interaction.options.getRole('role', true);
  state.toRole.id = role.id;
  state.toRole.members = [];
  if (hasRole(interaction.member, role)) state.toRole.members.push(interaction.user.id);
  save();
  return interaction.reply({ content: t`${escapeMarkdown(role.name)} is the TO role now.`, allowedMentions: { parse: [] } });
}

// /t-o role remove: any TO can take it off another, or off themselves
async function toRemove(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('remove TOs'));
  const picked = await pickedMember(interaction);
  if (!picked) return;
  const { user, member, name } = picked;
  const role = findRole(interaction.guild);
  if (!role || !hasRole(member, role)) {
    forget(user.id);
    return replyEphemeral(interaction, t`${name} isn't a TO.`);
  }

  await interaction.deferReply();
  const known = await serverMembers(interaction.guild, state.toRole.members);
  const others = [...known].some(([id, knownMember]) => id !== user.id && hasRole(knownMember, role));
  if (!others) {
    return interaction.editReply({ content: t`${name} is the last known TO. Add another TO first, or have someone with Manage Server set the TO role.`, allowedMentions: { parse: [] } });
  }
  try {
    await member.roles.remove(role, 'removed with /t-o role remove');
  } catch (err) {
    if (err.code !== MISSING_PERMISSIONS) throw err;
    return interaction.editReply({ content: t`I couldn't take the TO role off ${name}. That needs Manage Roles, with my role above TO.`, allowedMentions: { parse: [] } });
  }
  forget(user.id);
  return interaction.editReply({ content: t`${name} isn't a TO anymore.`, allowedMentions: { parse: [] } });
}

// /t-o role list: anyone can see who the TOs are. each one the bot has seen gets checked against the server, so
// someone who left or lost the role drops off
async function toList(interaction) {
  isTO(interaction);
  const role = findRole(interaction.guild);
  if (!role) return sendEmbeds(interaction, [embeds.toList([], null)]);
  await interaction.deferReply();
  const members = await serverMembers(interaction.guild, state.toRole.members);
  const tos = [...members].filter(([, member]) => hasRole(member, role)).map(([id]) => id);
  const kept = state.toRole.members.filter((id) => tos.includes(id));
  if (kept.length !== state.toRole.members.length) {
    state.toRole.members = kept;
    save();
  }
  return sendEmbeds(interaction, [embeds.toList(tos, role.name)]);
}

// gives the first TO the role, once, so there's someone to hand out the rest. runs in the background at
// startup and tries again on the next one until it works
async function seedFirstTO(guild) {
  if (state.toRole.seeded || !guild) return;
  try {
    const player = await startgg.getPlayer(FIRST_TO);
    const member = player?.discordId && await guild.members.fetch(player.discordId).catch(() => null);
    if (!member) {
      console.error(`couldn't give the first TO the role: ${FIRST_TO} needs this server's Discord connected on start.gg`);
      return;
    }
    const role = findRole(guild) ?? await makeRole(guild);
    if (!hasRole(member, role)) await member.roles.add(role, 'first TO');
    remember(member.id);
    state.toRole.seeded = true;
    save();
  } catch (err) {
    console.error('giving the first TO the role failed:', err.message);
  }
}

// /t-o role set-matchmaking game: role:: point Ultimate or Melee pings at a role that already exists,
// like a wifi role. needs Manage Server, since it changes who gets pinged
async function toSetMatchmaking(interaction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return replyEphemeral(interaction, t('You need Manage Server permission to set the matchmaking roles.'));
  }
  const game = interaction.options.getString('game', true);
  if (!MATCHMAKING[game]) return replyEphemeral(interaction, t('Pick Ultimate or Melee for game:.'));
  const role = interaction.options.getRole('role', true);
  const invalid = pingRoleProblem(interaction, role);
  if (invalid) return replyEphemeral(interaction, invalid);
  state.matchmaking[game] = role.id;
  // old timers must not remove a different role chosen after they were started.
  for (const key of Object.keys(state.matchmakingExpiry)) if (key.endsWith(`:${game}`)) delete state.matchmakingExpiry[key];
  save();
  return interaction.reply({ content: t`Using ${escapeMarkdown(role.name)} for ${MATCHMAKING[game].label} matchmaking pings now.`, allowedMentions: { parse: [] } });
}

// /t-o role set-reminders role:: point reg reminder pings at a role that already exists. needs Manage Server
async function toSetReminders(interaction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return replyEphemeral(interaction, t('You need Manage Server permission to set the reg reminders role.'));
  }
  const role = interaction.options.getRole('role', true);
  const invalid = pingRoleProblem(interaction, role);
  if (invalid) return replyEphemeral(interaction, invalid);
  state.regRole = role.id;
  save();
  return interaction.reply({ content: t`Using ${escapeMarkdown(role.name)} for reg reminder pings now.`, allowedMentions: { parse: [] } });
}

// these roles are self-assignable, so selecting a staff role would grant its powers to everyone.
function pingRoleProblem(interaction, role) {
  if (role.managed || role.id === interaction.guild?.id || role.editable === false
    || role.id === state.toRole.id || role.name === TO_ROLE
    || role.permissions?.has([PermissionFlagsBits.Administrator], false)
    || [PermissionFlagsBits.ManageGuild, PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageChannels,
      PermissionFlagsBits.KickMembers, PermissionFlagsBits.BanMembers, PermissionFlagsBits.ManageWebhooks,
      PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ManageEvents,
      PermissionFlagsBits.ManageThreads, PermissionFlagsBits.ManageNicknames, PermissionFlagsBits.MuteMembers,
      PermissionFlagsBits.DeafenMembers, PermissionFlagsBits.MoveMembers, PermissionFlagsBits.ViewAuditLog,
      PermissionFlagsBits.MentionEveryone, PermissionFlagsBits.PinMessages].some((bit) => role.permissions?.has(bit))) {
    return t('Pick a non-staff role below my role, not a managed role or @everyone. People can give themselves this role.');
  }
  if (!role.mentionable) return t('Make this role mentionable in Discord first, then select it again.');
  return null;
}

function findRegRole(guild) {
  const roles = guild?.roles?.cache;
  if (!roles) return null;
  const named = (each) => each.name === REG_ROLE;
  const role = (state.regRole && roles.get?.(state.regRole)) ?? roles.find?.(named) ?? [...(roles.values?.() ?? [])].find(named);
  return role ?? null;
}

export { isTO, notTO, toAdd, toSet, toRemove, toList, toSetMatchmaking, toSetReminders, findRegRole, seedFirstTO, TO_ROLE, FIRST_TO, TO_POWERS };
