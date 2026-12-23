import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import * as startgg from '../startgg/index.js';
import { t } from '../i18n/index.js';
import { MEMBER_H2H, MEMBER_SCOUT } from './groups.js';

// a button that runs a report again. discord keeps nothing but its id, so that holds everything:
// action:command:player:opponent:melee:game:since:venue, with players as profile slugs so anyone
// start.gg has still works after a restart, or #playerId for someone only known from a set. since is the
// YYYY-MM-DD it was run with, venue offline or online. more swaps the message for the full report, new
// answers with another report, and private answers just whoever pressed it.
// null when it won't fit in discord's 100 characters
function reportButton(label, action, command, { player = null, opponent = null, melee = false, game = null, since = null, venue = null } = {}) {
  const slug = (who) => who?.slug?.replace(/^user\//, '') ?? (who?.playerId ? `#${who.playerId}` : '');
  if ((player && !slug(player)) || (opponent && !slug(opponent))) return null;
  const id = [action, command, slug(player), slug(opponent), melee ? 'melee' : '', game ?? '', since ?? '', venue ?? ''].join(':');
  if (id.length > 100) return null;
  return new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
}

function readButton(customId) {
  // buttons from before since and venue still split short, so those come back null
  const [action, command, player, opponent, melee, game, since, venue] = customId.split(':');
  return { action, command, player, opponent, melee: melee === 'melee', game: Number(game) || null, since: since || null, venue: venue || null };
}

// under a short report, the same as running it with verbose:True
const fullReport = (command, options) => reportButton(t('Full report'), 'more', command, options);

// /h2h between a player and whoever they played or play next in a set. singles only, like /h2h.
// a shortcut for /h2h in the game the set is in: melee sets filter to melee, the rest
// leave the game out so the odds pick their shared one. pressing it runs the short report, no
// second Full report press. discord caps labels at 80
function h2hButton(set, player, { label, action = 'new' } = {}) {
  const them = startgg.fromSide(set, player.playerId)?.them;
  if (!them || set.sides.some((side) => side.playerIds.length !== 1)) return null;
  const opponent = { playerId: them.playerIds[0] };
  return reportButton((label ?? t`H2H vs ${them.name}`).slice(0, 80), action, 'h2h', { player, opponent, melee: isMeleeSet(set) });
}

// the id is the game when start.gg has one, else the display name or event name says melee
function isMeleeSet(set) {
  if (startgg.isMelee(set)) return true;
  if (set.event?.videogame?.displayName === 'Melee') return true;
  return /\b(melee|ssbm)\b/i.test(set.event?.name ?? '');
}

// the row the buttons go in, or none when there aren't any
function buttonRow(...buttons) {
  const shown = buttons.filter(Boolean);
  return shown.length ? [new ActionRowBuilder().addComponents(shown)] : [];
}

// /stats, for telling someone about their command. buttons and the Apps menu ones say the report they run
function commandLabel(interaction) {
  if (interaction.isButton?.()) return `/${readButton(interaction.customId).command}`;
  return { [MEMBER_H2H]: '/h2h', [MEMBER_SCOUT]: '/scout' }[interaction.commandName] ?? `/${interaction.commandName}`;
}

// a Full report press swaps the report it's on instead of answering with a new message
const swapsReport = (interaction) => Boolean(interaction.isButton?.()) && readButton(interaction.customId).action === 'more';

export { reportButton, readButton, fullReport, h2hButton, buttonRow, commandLabel, swapsReport };
