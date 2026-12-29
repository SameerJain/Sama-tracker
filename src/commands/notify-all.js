import { state, save } from '../store.js';
import { activeNotifications } from '../message-settings.js';
import { count, listOf, t } from '../i18n/index.js';
import { askFirst, confirmable } from './confirm.js';
import { setRegRoles, tellFailed } from './ping-roles.js';
import { PINGS, dmsAreTheirs, isTheirs, pingsOff } from './pings.js';
import { replyEphemeral } from './replies.js';
import { isTO } from './to.js';

// /notification-settings player:all, which changes every tracked player's pings at once

// tracked players with a discord to ping. bulk only touches these, leaving linked-only pings alone
function eligibleNotify() {
  return Object.values(state.players).filter((player) => player.discordId);
}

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

const forOthers = (changes) => Object.fromEntries(Object.entries(changes).filter(([ping, on]) => !isTheirs(ping, on)));

// bulk only adds or removes the tracked discord ids, so someone outside the track list keeps theirs
function applyNotifyBulk(changes, press) {
  if (Object.keys(changes).some((ping) => !activeNotifications().includes(ping))) return { content: pingsOff() };
  const eligible = eligibleNotify();
  const ids = new Set(eligible.map((player) => player.discordId));
  // a question from before DMs were left out can still be waiting for its press
  for (const [ping, on] of Object.entries(forOthers(changes))) {
    const list = PINGS[ping].list;
    state[list] = state[list].filter((each) => !ids.has(each));
    if (on) state[list].push(...ids);
  }
  save();
  const skipped = Object.keys(state.players).length - eligible.length;
  let content = t`Updated /notification-settings for ${count(eligible.length, 'tracked player')}.`;
  if (skipped) content += t` Skipped ${skipped} without Discord on start.gg.`;
  const { registration } = forOthers(changes);
  if (registration === undefined) return { content };
  return { content, afterUpdate: async () => tellFailed(press, await setRegRoles(press.guild, registration ? state.regPings : [...ids], registration)) };
}

confirmable('notify_all', {
  command: '/notification-settings player:all',
  authorize: (press) => isTO(press),
  run: (target, press) => applyNotifyBulk(decodeNotifyChanges(target), press),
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
    const lines = [
      t`**Pings for ${count(eligible.length, 'tracked player')}**`,
      ...activeNotifications().map((ping) => PINGS[ping].line(t`on for ${on(ping)}`)),
    ];
    if (skipped === 1) lines.push(t('-# 1 tracked player has no Discord on start.gg and stays out'));
    else if (skipped) lines.push(t`-# ${skipped} tracked players have no Discord on start.gg and stay out`);
    return replyEphemeral(interaction, lines.join('\n'));
  }
  if (!eligible.length) return replyEphemeral(interaction, t('No tracked players have Discord connected on start.gg, so there is nobody to ping.'));
  const theirs = forOthers(changes);
  if (!Object.keys(theirs).length) return replyEphemeral(interaction, dmsAreTheirs());
  const base = t`Change /notification-settings for ${count(eligible.length, 'tracked player')}? ${notifyChangesText(theirs)}.`;
  const question = base + (skipped ? t` ${count(skipped, 'tracked player')} without Discord on start.gg will be skipped.` : '');
  const dms = Object.keys(theirs).length < Object.keys(changes).length ? ` ${dmsAreTheirs()}` : '';
  return askFirst(interaction, 'notify_all', encodeNotifyChanges(theirs), question + dms, t('Change pings'));
}

export { notifyEveryone };
