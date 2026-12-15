import { MessageFlags, escapeMarkdown } from 'discord.js';
import { state, save } from '../store.js';
import { REG_ROLE, activeNotifications, messageEnabled } from '../message-settings.js';
import { count } from '../embeds/shared.js';
import { listOf, t } from '../i18n.js';
import { linkedPlayer, readTracked, replyEphemeral, replyNotTracked } from './shared.js';
import { askFirst, confirmable } from './confirm.js';
import { findRegRole, isTO, notTO } from './to.js';

// Each notification has its own saved preferences. Turning a server post off hides them until it returns.
const PINGS = {
  calls: {
    line: (value) => t`**Match calls:** ${value}`,
    list: 'callPings',
    changed: (on) => (on ? t('match calls on') : t('match calls off')),
    on: (self) => (self ? t('You\'ll get pinged when your match is called.') : t('They\'ll get pinged when their match is called.')),
    off: () => t('No more match call pings.'),
    unlinked: (self) => (self
      ? t('Match call pings need your start.gg, so connect Discord on start.gg first.')
      : t('Match call pings need their start.gg. Ask them to connect Discord on start.gg.')),
  },
  next: {
    line: (value) => t`**Next opponents:** ${value}`,
    list: 'nextPings',
    changed: (on) => (on ? t('next opponents on') : t('next opponents off')),
    on: (self) => (self ? t('You\'ll get pinged when your next opponent is set.') : t('They\'ll get pinged when their next opponent is set.')),
    off: () => t('No more next opponent pings.'),
    unlinked: (self) => (self
      ? t('Next opponent pings need your start.gg, so connect Discord on start.gg first.')
      : t('Next opponent pings need their start.gg. Ask them to connect Discord on start.gg.')),
  },
  streams: {
    line: (value) => t`**Stream alerts:** ${value}`,
    list: 'streamPings',
    changed: (on) => (on ? t('stream alerts on') : t('stream alerts off')),
    on: (self) => (self ? t('You\'ll get pinged when your set is on stream.') : t('They\'ll get pinged when their set is on stream.')),
    off: () => t('No more stream alert pings.'),
    unlinked: (self) => (self
      ? t('Stream alert pings need your start.gg, so connect Discord on start.gg first.')
      : t('Stream alert pings need their start.gg. Ask them to connect Discord on start.gg.')),
  },
  registration: {
    line: (value) => t`**Reg reminders:** ${value}`,
    list: 'regPings',
    changed: (on) => (on ? t('reg reminders on') : t('reg reminders off')),
    on: (self, roleName = REG_ROLE) => (self
      ? t`You'll get the ${roleName} role and its pings for tracked tournaments.`
      : t`They'll get the ${roleName} role and its pings for tracked tournaments.`),
    off: () => t('No more reg reminder pings.'),
  },
  dm_registration: {
    line: (value) => t`**Registration DMs:** ${value}`,
    list: 'regDmPings',
    changed: (on) => (on ? t('registration DMs on') : t('registration DMs off')),
    on: (self) => (self
      ? t('You\'ll get a DM 1 hour before registration closes, with the link, location and tournament image. Skipped once you\'re registered.')
      : t('They\'ll get a DM 1 hour before registration closes, with the link, location and tournament image. Skipped once they\'re registered.')),
    off: () => t('No more registration DMs.'),
  },
  dm_start: {
    line: (value) => t`**Start DMs:** ${value}`,
    list: 'startDmPings',
    changed: (on) => (on ? t('start DMs on') : t('start DMs off')),
    on: (self) => (self
      ? t('You\'ll get a DM 1 hour before the tournament starts, with the link, location and tournament image.')
      : t('They\'ll get a DM 1 hour before the tournament starts, with the link, location and tournament image.')),
    off: () => t('No more start DMs.'),
  },
};

const UNAVAILABLE = 'Those notifications are off in this server. A TO can enable them in `/t-o auto-posts`.';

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
  const onOff = (on) => (on ? t('on') : t('off'));
  const lines = [
    yours ? t('**Your pings**') : t`**${name}'s pings**`,
    ...activeNotifications().map((ping) => PINGS[ping].line(PINGS[ping].unlinked ? byStartgg(ping) : onOff(has(ping)))),
  ];
  if (me && state.players[me.userId] && messageEnabled('sets') && messageEnabled('streams')) {
    const posts = t('so set results and stream alerts post here');
    lines.push(yours ? t`-# You're tracked as ${escapeMarkdown(me.tag)}, ${posts}` : t`-# They're tracked as ${escapeMarkdown(me.tag)}, ${posts}`);
  }
  return lines.join('\n');
}

// saves one person's changes and says what changed. linked is their start.gg, which match calls, next opponents and
// stream alerts need
function changePings(discordId, changes, linked, self, roleName = REG_ROLE) {
  const lines = [];
  for (const [ping, on] of Object.entries(changes)) {
    if (PINGS[ping].unlinked && on && !linked) {
      lines.push(PINGS[ping].unlinked(self));
      continue;
    }
    const list = PINGS[ping].list;
    state[list] = state[list].filter((each) => each !== discordId);
    if (on) state[list].push(discordId);
    lines.push(on ? PINGS[ping].on(self, roleName) : PINGS[ping].off());
  }
  save();
  return lines;
}

// the reg reminders role: the one a TO picked with /t-o role set-reminders, or the Reg Reminders role,
// made the first time. it has to be mentionable or the reg reminder that pings it notifies nobody
async function setRegRole(guild, member, on) {
  let role = findRegRole(guild);
  if (!on) {
    if (role) await member.roles.remove(role);
    return role?.name ?? REG_ROLE;
  }
  if (!role) {
    role = await guild.roles.create({ name: REG_ROLE, permissions: [], mentionable: true, reason: 'shows who has /notification-settings registration on' });
  } else {
    if (!role.mentionable && typeof role.edit === 'function') {
      await role.edit({ mentionable: true }, 'reg reminders ping this role').catch(() => {});
    }
  }
  await member.roles.add(role);
  return role.name;
}

// after the defer, since handing out a role can take discord past the 3 seconds a command gets
async function replyWithRegRole(interaction, member, on, self, lines) {
  let roleName = findRegRole(interaction.guild)?.name ?? REG_ROLE;
  try {
    if (member) roleName = await setRegRole(interaction.guild, member, on);
  } catch (err) {
    // missing permissions. the pings still work without the role
    if (err.code !== 50013) throw err;
    lines.push(self
      ? t`-# I couldn't change your ${roleName} role though, that needs Manage Roles and my role above it.`
      : t`-# I couldn't change their ${roleName} role though, that needs Manage Roles and my role above it.`);
  }
  return interaction.editReply(lines.join('\n'));
}

// tracked players with a discord to ping. bulk only touches these, leaving linked-only pings alone
function eligibleNotify() {
  return Object.values(state.players).filter((player) => player.discordId);
}

// "Match calls on and stream alerts off", capitalized like /player-track posts
function notifyChangesText(changes) {
  const text = listOf(Object.entries(changes).map(([ping, on]) => PINGS[ping].changed(on)));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// short so the button id stays under discord's 100 characters, even with all six and a long discord id.
// one char per ping in PINGS order: 1 on, 0 off, - left alone. the old longer form still decodes for buttons already out
const PING_ORDER = Object.keys(PINGS);

function encodeNotifyChanges(changes) {
  return PING_ORDER.map((ping) => {
    if (changes[ping] === undefined) return '-';
    return changes[ping] ? '1' : '0';
  }).join('');
}

// Change pings buttons from before next opponents carry one char for each of these. the question never expires
const OLD_PING_ORDER = ['calls', 'streams', 'registration', 'dm_registration', 'dm_start'];

function decodeNotifyChanges(target) {
  const changes = {};
  const order = [PING_ORDER, OLD_PING_ORDER].find((each) => each.length === target.length);
  if (order && /^[01-]+$/.test(target)) {
    order.forEach((ping, i) => {
      if (target[i] !== '-') changes[ping] = target[i] === '1';
    });
    return changes;
  }
  // calls-on_streams-off
  for (const part of target.split('_')) {
    const [ping, on] = part.split('-');
    if (PINGS[ping]) changes[ping] = on === 'on';
  }
  return changes;
}

// bulk only adds or removes the tracked discord ids, so someone outside the track list keeps theirs
function applyNotifyBulk(changes) {
  if (Object.keys(changes).some((ping) => !activeNotifications().includes(ping))) return { content: t(UNAVAILABLE) };
  const eligible = eligibleNotify();
  const ids = new Set(eligible.map((player) => player.discordId));
  for (const [ping, on] of Object.entries(changes)) {
    const list = PINGS[ping].list;
    state[list] = state[list].filter((each) => !ids.has(each));
    if (on) state[list].push(...ids);
  }
  save();
  const skipped = Object.keys(state.players).length - eligible.length;
  let content = t`Updated /notification-settings for ${count(eligible.length, 'tracked player')}.`;
  if (skipped) content += t` Skipped ${skipped} without Discord on start.gg.`;
  return { content };
}

confirmable('notify_all', {
  command: '/notification-settings player:all',
  authorize: (press) => isTO(press),
  run: (target) => applyNotifyBulk(decodeNotifyChanges(target)),
  cancel: () => t('Bulk ping changes stay the way they were.'),
});

// player:all, TOs only. looking counts everyone, changing asks first
function notifyEveryone(interaction, changes) {
  const players = Object.values(state.players);
  const eligible = eligibleNotify();
  const skipped = players.length - eligible.length;
  if (!Object.keys(changes).length) {
    if (!players.length) return replyEphemeral(interaction, t('Nobody is tracked yet, `/player-track add` someone first.'));
    const on = (ping) => eligible.filter((player) => state[PINGS[ping].list].includes(player.discordId)).length;
    const summary = `${t`**Pings for ${count(eligible.length, 'tracked player')}**`}\n`
      + activeNotifications().map((ping) => PINGS[ping].line(t`on for ${on(ping)}`)).join('\n')
      + (skipped ? `\n${skipped === 1 ? t('-# 1 tracked player has no Discord on start.gg and stays out') : t`-# ${skipped} tracked players have no Discord on start.gg and stay out`}` : '');
    return replyEphemeral(interaction, summary);
  }
  if (!eligible.length) return replyEphemeral(interaction, t('No tracked players have Discord connected on start.gg, so there is nobody to ping.'));
  const base = t`Change /notification-settings for ${count(eligible.length, 'tracked player')}? ${notifyChangesText(changes)}.`;
  const question = base + (skipped ? t` ${count(skipped, 'tracked player')} without Discord on start.gg will be skipped.` : '');
  return askFirst(interaction, 'notify_all', encodeNotifyChanges(changes), question, t('Change pings'));
}

// player:, TOs only. it goes by the discord on their start.gg, since they might not be a member to pick
async function notifyPlayer(interaction, changes) {
  const player = readTracked(interaction);
  if (!player) return replyNotTracked(interaction);
  const tag = escapeMarkdown(player.tag);
  const id = player.discordId;
  if (!Object.keys(changes).length) return replyEphemeral(interaction, notifyText(id ?? '', id && (linkedPlayer(id) ?? player), tag));
  if (!id) return replyEphemeral(interaction, t`${tag} has no Discord connected on start.gg, so there is nobody to ping.`);

  const lines = changePings(id, changes, linkedPlayer(id), false, findRegRole(interaction.guild)?.name ?? REG_ROLE);
  if (!Object.hasOwn(changes, 'registration')) return replyEphemeral(interaction, lines.join('\n'));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const member = await interaction.guild.members.fetch(id).catch(() => null);
  return replyWithRegRole(interaction, member, changes.registration, false, lines);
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
  const lines = changePings(target.id, changes, me, self, findRegRole(interaction.guild)?.name ?? REG_ROLE);
  if (!Object.hasOwn(changes, 'registration')) return replyEphemeral(interaction, lines.join('\n'));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  return replyWithRegRole(interaction, member, changes.registration, self, lines);
}

// /notification-settings: your pings, or anyone's for a TO with user: or player:. user: takes a server member,
// player: a tracked player or all. only one of them
function notify(interaction) {
  const picked = interaction.options.getUser('user');
  const player = interaction.options.getString('player');
  if (picked && player !== null) return replyEphemeral(interaction, t('Pick either `user` or `player`, not both.'));

  const all = interaction.options.getString('all');
  const active = activeNotifications();
  if (!active.length) return replyEphemeral(interaction, t(UNAVAILABLE));
  const changes = {};
  for (const ping of PING_ORDER) {
    const value = interaction.options.getString(ping);
    if (value && !active.includes(ping)) return replyEphemeral(interaction, t(UNAVAILABLE));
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

export { notify };
