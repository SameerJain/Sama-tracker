import { PermissionFlagsBits, RESTJSONErrorCodes } from 'discord.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { serverMembers } from '../accounts.js';
import { REG_ROLE, commandsOn } from '../message-settings.js';
import { t } from '../i18n/index.js';
import { publicSite } from '../master/guard.js';
import { atLeast } from '../master/levels.js';
import { MATCHMAKING } from './options.js';
import { NO_PINGS, answer, replyEphemeral, sendEmbeds } from './replies.js';
import { escapeMarkdown } from '../format.js';

// the role's name when the bot makes it. one made by hand with this name counts too
const TO_ROLE = 'TO';
// /t-o role list goes by the TOs the bot has seen, since listing everyone with a role needs a privileged intent
const KNOWN_KEPT = 100;

// what the role lets someone do, for the replies that hand it out
const TO_POWERS = 'TOs can control automatic messages, track, untrack, set pings for anyone, take anyone off the Slippi watchlist, and use `/t-o tournament` and `/t-o cleanup`.';

// for the settings that don't go by the TO role, like picking which role that is
// the website already worked it out, along with whether their server wants two-factor on for it
const managesServer = ({ site, memberPermissions }) => (
  site ? atLeast(site, 'manager') : Boolean(memberPermissions?.has(PermissionFlagsBits.ManageGuild)));

// a role people give themselves can't be the TO role, or anyone could make themselves a TO
function selfService(role) {
  return role.id === state.regRole || Object.values(state.matchmaking).includes(role.id)
    || role.name === REG_ROLE || Object.values(MATCHMAKING).some((game) => game.role === role.name);
}

const isTORole = (role) => role.id === state.toRole.id || role.name === TO_ROLE;

// the server's own staff role is only ever read. the bot hands out just the one it made, and only while that still
// grants nothing in discord, in the server or in any one channel
function canManage(role) {
  return role.id === state.toRole.createdId && !role.permissions?.bitfield && !role.managed
    && !role.guild?.channels?.cache.some((channel) => channel.permissionOverwrites?.cache.get(role.id)?.allow.bitfield);
}

function externalRole(interaction) {
  return replyEphemeral(interaction, t('Manage this role in Discord server settings. I only add and remove people on a TO role I made, while it has no Discord permissions.'));
}

// the saved id first, so renaming it in server settings keeps it, then the name. whichever turns up gets saved
function findRole(guild) {
  const roles = guild?.roles?.cache;
  if (!roles) return null;
  const role = roles.get(state.toRole.id) ?? roles.find((each) => each.name === TO_ROLE);
  if (role && (role.id === guild.id || role.managed || selfService(role))) return null;
  if (role && state.toRole.id !== role.id) {
    state.toRole.id = role.id;
    save();
  }
  return role ?? null;
}

// two people asking for a role that isn't there yet share the one that gets made, or there'd be two with the same name
const making = new Map();
function createRole(guild, options) {
  const key = `${guild.id}:${options.name}`;
  if (!making.has(key)) making.set(key, guild.roles.create(options).finally(() => making.delete(key)));
  return making.get(key);
}

// it grants nothing in discord, the bot checks for it. no color, which would recolor everyone who has it
async function makeRole(guild) {
  // someone else's /t-o role add can have made it since this one looked
  const made = findRole(guild);
  if (made && canManage(made)) return made;
  const role = await createRole(guild, { name: TO_ROLE, permissions: [], reason: 'Sama-tracker TOs' });
  state.toRole.createdId = role.id;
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
  // the website only lets in TOs and up
  if (interaction.site) return true;
  const role = findRole(interaction.guild);
  if (!role) return managesServer(interaction);
  const yes = hasRole(interaction.member, role);
  if (yes) remember(interaction.user.id);
  return yes;
}

// the private no for someone who isn't a TO. doing finishes "Only TOs can", like "untrack someone else". no pointer
// to /t-o role list, since /t-o is hidden from them. whoever runs the server can get in both ways, so it says how
function notTO(interaction, doing) {
  const line = t`Only TOs can ${doing}.`;
  if (!managesServer(interaction)) return replyEphemeral(interaction, line);
  const page = publicSite(`/servers/${interaction.guildId}`);
  return replyEphemeral(interaction, `${line} ${page ? t`You manage this server, so you can do it here: ${page}` : t('You manage this server, so give yourself the TO role first.')}`);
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

// false when the bot isn't allowed to, which includes a role sitting above its own
async function changeRole(change) {
  try {
    await change();
    return true;
  } catch (err) {
    if (err.code !== RESTJSONErrorCodes.MissingPermissions) throw err;
    return false;
  }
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

  if (role && !canManage(role)) return externalRole(interaction);
  await interaction.deferReply();
  const given = await changeRole(async () => member.roles.add(role ?? await makeRole(interaction.guild), 'added with /t-o role add'));
  if (!given) return answer(interaction, t`I couldn't give ${name} the TO role. That needs Manage Roles, with my role above TO.`);
  remember(user.id);
  const lines = [t`${name} is a TO now. ${t(TO_POWERS)}`, t('-# To let TOs see `/t-o` in Discord, allow their role on it in Server Settings > Integrations.')];
  if (!commandsOn('setup')) lines.push(t('-# Changing settings needs Manage Server until **TO setup** is switched on, on the website.'));
  return answer(interaction, lines.join('\n'));
}

// /t-o role set: a server manager can point the bot at a role that already exists
async function toSet(interaction) {
  if (!managesServer(interaction)) return replyEphemeral(interaction, t('You need Manage Server permission to set the TO role.'));
  const role = interaction.options.getRole('role', true);
  if (role.id === interaction.guild?.id || role.managed || selfService(role)) {
    return replyEphemeral(interaction, t('Pick a staff role that members can\'t give themselves.'));
  }
  state.toRole.id = role.id;
  state.toRole.members = [];
  if (hasRole(interaction.member, role)) state.toRole.members.push(interaction.user.id);
  save();
  return interaction.reply({ content: t`${escapeMarkdown(role.name)} is the TO role now.`, ...NO_PINGS });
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

  if (!canManage(role)) return externalRole(interaction);
  await interaction.deferReply();
  const known = await serverMembers(interaction.guild, state.toRole.members);
  const others = [...known].some(([id, knownMember]) => id !== user.id && hasRole(knownMember, role));
  if (!others) {
    return answer(interaction, t`${name} is the last known TO. Add another TO first, or have someone with Manage Server set the TO role.`);
  }
  const taken = await changeRole(() => member.roles.remove(role, 'removed with /t-o role remove'));
  if (!taken) return answer(interaction, t`I couldn't take the TO role off ${name}. That needs Manage Roles, with my role above TO.`);
  forget(user.id);
  return answer(interaction, t`${name} isn't a TO anymore.`);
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
  return sendEmbeds(interaction, [embeds.toList(tos, role.name, canManage(role))]);
}

export { changeRole, createRole, isTO, isTORole, managesServer, notTO, toAdd, toSet, toRemove, toList };
