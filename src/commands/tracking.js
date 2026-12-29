import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { checkTournaments, newTracked } from '../tracker/index.js';
import { asKept, findAccount, optIn, serverMembers } from '../accounts.js';
import { PLAYER_POSTS, TRACK_LIMITS, trackedCount, trackingRoom } from '../message-settings.js';
import { count, listOf, t } from '../i18n/index.js';
import { SUPPORT } from '../master/guard.js';
import { nothingPosts } from './access.js';
import { askFirst, confirmable, scopedKey } from './confirm.js';
import { cantPick, findPlayer, isSelf, pickable, readTracked, replyNotTracked } from './people.js';
import { answer, answerCard, replyEphemeral, replyEphemeralAfterDefer, sendEmbeds } from './replies.js';
import { flag } from './shared.js';
import { isTO, notTO } from './to.js';
import { escapeMarkdown } from '../format.js';

// who the bot follows: /player-track and /t-o cleanup

// /t-o cleanup's Are you sure names this many, then says how many more
const CLEANUP_NAMED = 10;

// anyone can track themselves: profile left out finds theirs, and a link counts when it has their discord
// connected. only TOs can track someone else, by link or by picking them in user:
async function trackAdd(interaction) {
  const { user } = interaction;
  const input = interaction.options.getString('profile');
  const picked = interaction.options.getUser('user');
  const to = isTO(interaction);
  if (picked) {
    if (input) return replyEphemeral(interaction, t('Pick either `user` or `profile`, not both.'));
    const problem = cantPick(interaction, picked);
    if (problem) return replyEphemeral(interaction, problem);
    if (picked.id !== user.id && !to) return notTO(interaction, t('track someone else. Leave out `user` to track yourself'));
  }

  await interaction.deferReply();
  const player = input ? await findPlayer(interaction, input) : await findAccount((picked ?? user).id);
  // findPlayer says what's wrong with a link
  if (!player) return input ? null : answer(interaction, noStartgg(interaction, picked));
  if (!to && player.discordId !== user.id) {
    const tag = escapeMarkdown(player.tag);
    const why = player.discordId
      ? t`${tag}'s start.gg has a different Discord connected.`
      : t`If ${tag} is you, connect this Discord on your start.gg first.`;
    return replyEphemeralAfterDefer(interaction, t`Only TOs can track someone else. ${why}`);
  }
  if (player.discordId === user.id) optIn(user.id);
  if (state.players[player.userId]) return answer(interaction, t`Already tracking ${escapeMarkdown(player.tag)}.`);
  if (!trackingRoom('players')) return answer(interaction, tooMany());

  state.players[player.userId] = newTracked(player);
  save();
  await answerCard(interaction, embeds.added(player, nothingPosts(interaction, PLAYER_POSTS)));

  // don't wait for the next check for their tournaments to show up
  checkTournaments();
}

const tooMany = () => t`This server already tracks ${TRACK_LIMITS.players} players, the most one server can. Stop tracking someone first, or ask for more in the support server: ${SUPPORT}`;

// why there's nobody to track yet, for whoever ran it or the member a TO picked. a member's name, not a mention, so
// nobody gets pinged
function noStartgg(interaction, picked) {
  if (!picked || picked.id === interaction.user.id) {
    return t`Couldn't find a start.gg with this Discord connected among the accounts I've seen. Connect it on your start.gg profile if you haven't, then run \`/player-track add\` with your profile link, like start.gg/user/abcd1234.`;
  }
  const name = escapeMarkdown(interaction.options.getMember('user')?.displayName ?? picked.displayName ?? picked.username);
  return t`Couldn't find a start.gg with ${name}'s Discord connected. Use \`profile:\` with their start.gg link, or ask them to connect Discord on start.gg.`;
}

// asks first, then has an Undo button for a minute that puts them back with every setting they had.
// anyone can untrack themselves, only TOs can untrack someone else
function trackRemove(interaction) {
  const player = readTracked(interaction);
  if (!player) return replyNotTracked(interaction);
  if (!isSelf(interaction, player) && !isTO(interaction)) {
    return notTO(interaction, t('untrack someone else. Leave out `player` to untrack yourself'));
  }
  const question = t`Stop tracking ${escapeMarkdown(player.tag)}? Their set result and stream alert settings go with them.`;
  return askFirst(interaction, 'untrack', player.userId, question, t('Stop tracking'));
}

confirmable('untrack', {
  command: '/player-track remove',
  authorize: (press, id, removed) => isSelf(press, removed?.player ?? state.players[id]) || isTO(press),
  run: (userId) => {
    const player = state.players[userId];
    if (!player) return { content: t('They aren\'t tracked anymore.') };
    const before = trackedCount('players');
    delete state.players[userId];
    save();
    return { content: t`Stopped tracking ${escapeMarkdown(player.tag)}.`, undo: { player, before } };
  },
  cancel: (userId) => (state.players[userId] ? t`Still tracking ${escapeMarkdown(state.players[userId].tag)}.` : t('They aren\'t tracked anymore.')),
  undo: ({ player, before }) => {
    if (state.players[player.userId]) return t`${escapeMarkdown(player.tag)} is already tracked again.`;
    if (!trackingRoom('players', before)) return tooMany();
    state.players[player.userId] = asKept(player);
    save();
    return t`Tracking ${escapeMarkdown(player.tag)} again, with the same settings as before.`;
  },
  tooLate: () => t('Too late to undo. Use `/player-track add` to track them again.'),
});

// who /t-o cleanup asked about, by server, the id its buttons carry and who ran it, until someone presses one. the
// website can send a button with any id in it. a restart in between loses it, and the button says to run it again. a
// question goes stale after a while, so an old button can't untrack from an old list
const cleanups = new Map();
const CLEANUP_SECONDS = 15 * 60;

// tracked players whose start.gg discord isn't in this server, which is most of a track list that grew from bulk
// adds. no discord on start.gg says nothing about where someone is, so they stay unless no_discord says otherwise.
// asks first, then Undo puts everyone back for a minute. TOs only, since it untracks other people
async function trackCleanup(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('clean up the track list'));
  const noDiscord = flag(interaction, 'no_discord');

  await interaction.deferReply();
  const players = Object.values(state.players);
  const members = await serverMembers(interaction.guild, [...new Set(players.map((player) => player.discordId).filter(Boolean))]);
  const away = players.filter((player) => player.discordId && !members.has(player.discordId));
  const unknown = players.filter((player) => !player.discordId);
  const going = noDiscord ? [...away, ...unknown] : away;
  let kept = '';
  if (!noDiscord && unknown.length) {
    kept = unknown.length === 1
      ? t('\n-# 1 player has no Discord on start.gg and stays. `no_discord:True` untracks them too')
      : t`\n-# ${unknown.length} players have no Discord on start.gg and stay. \`no_discord:True\` untracks them too`;
  }
  if (!going.length) return answer(interaction, t`Everyone tracked has their start.gg Discord in this server.${kept}`);

  const target = String(interaction.id ?? Date.now());
  const key = scopedKey(interaction, target, interaction.user.id);
  cleanups.set(key, going.map((player) => player.userId));
  setTimeout(() => cleanups.delete(key), CLEANUP_SECONDS * 1000).unref?.();
  const names = going.slice(0, CLEANUP_NAMED).map((player) => escapeMarkdown(player.tag));
  if (going.length > CLEANUP_NAMED) names.push(t`${going.length - CLEANUP_NAMED} more`);
  const list = listOf(names);
  const question = noDiscord
    ? t`Untrack ${count(going.length, 'player')} whose start.gg Discord isn't in this server or who have none? ${list}.${kept}`
    : t`Untrack ${count(going.length, 'player')} whose start.gg Discord isn't in this server? ${list}.${kept}`;
  return askFirst(interaction, 'cleanup', target, question, t('Untrack them'));
}

confirmable('cleanup', {
  command: '/t-o cleanup',
  authorize: (press) => isTO(press),
  run: (target, press) => {
    const key = scopedKey(press, target, press.user.id);
    const userIds = cleanups.get(key);
    cleanups.delete(key);
    if (!userIds) return { content: t('That button doesn\'t work anymore. Run `/t-o cleanup` again.') };
    const before = trackedCount('players');
    const removed = userIds.map((userId) => state.players[userId]).filter(Boolean);
    for (const player of removed) delete state.players[player.userId];
    save();
    return { content: t`Untracked ${count(removed.length, 'player')}.`, undo: { removed, before } };
  },
  cancel: (target, press) => {
    cleanups.delete(scopedKey(press, target, press.user.id));
    return t('Everyone stays tracked.');
  },
  undo: ({ removed, before }) => {
    const back = removed.filter((player) => !state.players[player.userId]).slice(0, trackingRoom('players', before));
    for (const player of back) state.players[player.userId] = asKept(player);
    save();
    return t`Tracking ${count(back.length, 'player')} again, with the same settings as before.`;
  },
  tooLate: () => t('Too late to undo. `/player-track add` anyone you want back.'),
});

function trackList(interaction) {
  const linkedOnly = Object.keys(pickable()).length - Object.keys(state.players).length;
  return sendEmbeds(interaction, embeds.trackedList(state.players, linkedOnly, state.tournaments));
}

export { trackAdd, trackRemove, trackCleanup, trackList };
