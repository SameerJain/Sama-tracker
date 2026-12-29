import { MessageFlags } from 'discord.js';
import * as startgg from '../startgg/index.js';
import { state, save } from '../store.js';
import { findAccount, linkedElsewhere } from '../accounts.js';
import { t } from '../i18n/index.js';
import { buttonPlayer } from './history.js';
import { answer, replyEphemeral, replyEphemeralAfterDefer } from './replies.js';
import { escapeMarkdown } from '../format.js';

// who a command is about: tracked and linked players, server members, and typed names, links and IDs

// players each person picked last, so autocomplete can put them first before anything's typed
const RECENT_PICKS = 5;
const RECENT_PICKERS = 500;

// everyone a lookup can be about, keyed by start.gg user id: tracked players, then other profiles with Discord connected
// for themselves. linked people never get anything posted
function pickable() {
  const linked = Object.values(state.links).filter((link) => !state.players[link.userId]);
  return { ...Object.fromEntries(linked.map((link) => [link.userId, link])), ...state.players };
}

// someone picked from the list, 'all', or whoever ran it if it's left out. trackedOnly is for the
// commands about what gets posted. undefined when it's none of those
function readChoice(interaction, name = 'player', { trackedOnly = false } = {}) {
  const value = interaction.options.getString(name)?.toLowerCase();
  if (value === undefined) return linkedPlayer(interaction.user.id);
  if (value === 'all') return 'all';

  const picked = lookup(trackedOnly ? state.players : pickable(), value, 'tag');
  if (picked) rememberPick(interaction.user.id, picked.userId);
  return picked;
}

function readPlayer(interaction, name, options) {
  const choice = readChoice(interaction, name, options);
  return choice === 'all' ? undefined : choice;
}

// a tracked player picked in player:, or whoever ran it when it's left out. undefined when it's nobody tracked,
// like someone only known from a profile lookup, and replyNotTracked says why
function readTracked(interaction) {
  const player = readPlayer(interaction, 'player', { trackedOnly: true });
  return player && state.players[player.userId] ? player : undefined;
}

// newest first. leaving the player out means yourself, so you don't need to be on your own list
function rememberPick(discordId, userId) {
  const id = String(userId);
  const picks = state.recentPicks[discordId] ?? [];
  if (picks[0] === id || String(linkedPlayer(discordId)?.userId) === id) return;
  delete state.recentPicks[discordId];
  state.recentPicks[discordId] = [id, ...picks.filter((each) => each !== id)].slice(0, RECENT_PICKS);
  // key order is the order they last picked someone
  for (const each of Object.keys(state.recentPicks).slice(0, -RECENT_PICKERS)) delete state.recentPicks[each];
  save();
}

// what someone picked lately, as start.gg user ids, newest first
const recentPicks = (discordId) => state.recentPicks[discordId] ?? [];

// the start.gg profile with this discord connected, in this server and then any other
function linkedPlayer(discordId) {
  const linked = state.links[discordId];
  if (linked) return state.players[linked.userId] ?? linked;
  const tracked = Object.values(state.players).find((player) => player.discordId === discordId);
  if (tracked) return tracked;
  // linked or tracked in another server only, which used to leave them unknown in every server but that one
  const elsewhere = linkedElsewhere(discordId);
  return elsewhere ? state.players[elsewhere.userId] ?? elsewhere : undefined;
}

// whether a tracked or linked player is whoever ran the command: the discord on their start.gg
function isSelf(interaction, player) {
  if (!player || player === 'all') return false;
  if (player.discordId === interaction.user.id) return true;
  const me = linkedPlayer(interaction.user.id);
  return me ? String(me.userId) === String(player.userId) : false;
}

// "Tea | Leo", "tea leo" and "TeaLeo" all come out "tealeo". typing nothing but symbols matches them as typed
const squash = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function nameMatches(name, typed, { start = false } = {}) {
  const [have, want] = squash(typed) ? [squash(name), squash(typed)] : [name.toLowerCase(), typed.toLowerCase()];
  return start ? have.startsWith(want) : have.includes(want);
}

// autocomplete sends the id, typing it out sends the name, spelled close enough.
// hasOwn so typing "constructor" doesn't match Object.prototype
function lookup(records, value, name) {
  if (Object.hasOwn(records, value)) return records[value];
  const all = Object.values(records);
  return all.find((record) => record[name].toLowerCase() === value)
    ?? (squash(value) ? all.find((record) => squash(record[name]) === squash(value)) : undefined);
}

// letters to add, drop or change to get from one to the other
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, swap));
    }
    row = next;
  }
  return row[b.length];
}

// for a name typed that matched nobody: the record with it somewhere in its name, or else the one a typo or
// two away, a letter for every three typed. null when nothing's that close. ids from a list that's changed
// since aren't names
function closest(records, typed, name) {
  const want = squash(typed ?? '');
  if (want.length < 2 || /^\d+$/.test(want)) return null;
  const containing = records.find((record) => squash(record[name]).includes(want));
  if (containing) return containing;
  const [nearest] = records.map((record) => ({ record, apart: distance(squash(record[name]), want) }))
    .filter(({ apart }) => apart <= Math.max(1, Math.floor(want.length / 3)))
    .sort((a, b) => a.apart - b.apart);
  return nearest?.record ?? null;
}

// " Did you mean Leo?" for a typed name, or nothing. escaped and in bold, mentions are off where it goes
function didYouMean(records, typed, name = 'tag', describe = (record) => record[name]) {
  const near = closest(records, typed, name);
  return near ? t` Did you mean **${escapeMarkdown(describe(near))}**?` : '';
}

// what someone typed, ready to go in a code span
const inCode = (typed) => typed.trim().replaceAll('`', '');

function replyNotTracked(interaction) {
  if (interaction.options.getString('player') === null) return replyEphemeral(interaction, t('You aren\'t tracked. `/player-track add` tracks you.'));
  return replyNoPlayer(interaction, { trackedOnly: true });
}

// left out with no start.gg linked, or someone picked who isn't on the list
function replyNoPlayer(interaction, { trackedOnly = false } = {}) {
  const typed = interaction.options.getString('player');
  if (typed === null) return replyEphemeral(interaction, t('Pick a player, or connect Discord on start.gg and look up your profile with `/profile player:`.'));
  const near = didYouMean(Object.values(trackedOnly ? state.players : pickable()), typed);
  const code = typed.replaceAll('`', '');
  if (trackedOnly) return replyEphemeral(interaction, near ? t`Nobody tracked goes by \`${code}\`.${near}` : t('Only tracked players can be picked here. `/player-track list` shows who\'s tracked.'));
  return replyEphemeral(interaction, near ? t`Nobody tracked or linked goes by \`${code}\`.${near}` : t('Only tracked or linked players can be picked. Connect Discord on start.gg.'));
}

// a profile link, or the 8 hex characters start.gg gives every profile. anything else typed in a player box
// is a name that isn't on the list, and isn't worth a start.gg request
const looksLikeProfile = (input) => /user\/[\w-]+/.test(input) || /^[0-9a-f]{8}$/i.test(input.trim());

// the answer to a name like that: the closest tracked or linked one, or how to look anyone else up
function notAPlayer(typed) {
  const near = didYouMean(Object.values(pickable()), typed);
  return near
    ? t`Nobody tracked or linked goes by \`${inCode(typed)}\`.${near}`
    : t`Nobody tracked or linked goes by \`${inCode(typed)}\`. Paste their start.gg profile link or ID, like start.gg/user/abcd1234.`;
}

// the player behind start.gg/user/abcd1234 or just abcd1234
const typedPlayer = (input) => startgg.getPlayer(input.match(/user\/([\w-]+)/)?.[1] ?? input.trim());

// the player behind a typed link or ID, for handlers that deferred first. null and a reply when
// start.gg has nobody for it
async function findPlayer(interaction, input) {
  const player = await typedPlayer(input);
  if (!player) await answer(interaction, t`Couldn't find a start.gg player for \`${inCode(input)}\`. Use their profile link, like start.gg/user/abcd1234.`);
  return player;
}

// whoever a matchup option got that isn't tracked or linked: a start.gg profile link or ID. called
// after deferReply, so a miss drops the thinking reply and answers ephemeral instead. null when nobody
async function fetchPlayer(interaction, input) {
  if (!looksLikeProfile(input)) {
    await replyEphemeralAfterDefer(interaction, notAPlayer(input));
    return null;
  }
  const player = await typedPlayer(input);
  if (!player) {
    const near = didYouMean(Object.values(pickable()), input) || t(' Pick a tracked or linked player, or use a profile link or ID like start.gg/user/abcd1234.');
    await replyEphemeralAfterDefer(interaction, t`Couldn't find a start.gg player for \`${inCode(input)}\`.${near}`);
  }
  return player;
}

// why whoever is in user: can't have a start.gg account here. null when they can
function cantPick(interaction, user) {
  if (user.bot) return t('Bots don\'t have start.gg accounts.');
  return interaction.options.getMember?.('user') ? null : t('Pick someone in this server.');
}

const noAccount = () => t('No start.gg found for that member. Paste their profile link or ask them to connect Discord on start.gg.');

// a member's start.gg, the one with their discord connected, for the commands against someone else
async function memberAccount(interaction, user) {
  const player = linkedPlayer(user.id) ?? await findAccount(user.id);
  if (player) rememberPick(interaction.user.id, player.userId);
  return player;
}

// a stat command's player box: someone picked from the list, whoever ran it when it's left out, or a start.gg profile
// link or ID for anyone at all, tracked or not. a typed one gets looked up, which waits for the defer, so this defers
// when it has to, privately for a command whose answer only its runner sees. a name that isn't anyone's gets the
// closest one suggested. null once it answered
async function statPlayer(interaction, { ephemeral = false } = {}) {
  const defer = () => interaction.deferred || interaction.deferReply(ephemeral ? { flags: MessageFlags.Ephemeral } : {});
  const refuse = async (content) => {
    await replyEphemeral(interaction, content);
    return null;
  };
  const typed = interaction.options.getString('player');
  const user = interaction.options.getUser?.('user');
  if (user) {
    if (typed) return refuse(t('Pick either `user` or `player`, not both.'));
    const problem = cantPick(interaction, user);
    if (problem) return refuse(problem);
    await defer();
    const player = await findAccount(user.id);
    if (!player) await replyEphemeralAfterDefer(interaction, noAccount());
    return player;
  }
  const picked = readPlayer(interaction);
  if (picked) return picked;
  if (typed === null) {
    await replyNoPlayer(interaction);
    return null;
  }
  // answered before deferring, so a typo gets one private reply and no wait
  if (!looksLikeProfile(typed)) return refuse(notAPlayer(typed));
  await defer();
  return fetchPlayer(interaction, typed);
}

// 'all', someone from the list, or a start.gg profile link or ID for anyone. null once it answered
async function playerOrAll(interaction) {
  const listed = interaction.options.getUser?.('user') ? null : readChoice(interaction);
  return listed ?? statPlayer(interaction);
}

// a player from a button: someone tracked or linked, or anyone start.gg still has
async function playerBySlug(slug) {
  const byId = slug.startsWith('#');
  const known = Object.values(pickable()).find((player) => (byId ? String(player.playerId) === slug.slice(1) : player.slug === `user/${slug}`));
  return known ?? buttonPlayer(slug);
}

export {
  pickable, readPlayer, readTracked, rememberPick, recentPicks, linkedPlayer, isSelf, nameMatches, lookup, didYouMean, replyNotTracked,
  looksLikeProfile, notAPlayer, findPlayer, fetchPlayer, cantPick, noAccount, memberAccount, statPlayer, playerOrAll, playerBySlug,
};
