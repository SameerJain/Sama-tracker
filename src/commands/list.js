import { escapeMarkdown } from 'discord.js';
import { state, save } from '../store.js';
import { LIST_POSTS, savedList } from '../message-settings.js';
import { count, listOf, readTracked, replyEphemeral, replyInParts, replyNotTracked, t } from './shared.js';
import { isTO, notTO } from './to.js';

// /t-o saved-list: the saved list, a TO-picked part of the tracked players that chosen posts can be narrowed to. anyone can
// look, TOs change it. someone untracked stops counting, and the next change drops them for good
const onList = (userIds, userId) => userIds.map(String).includes(String(userId));

function change(changes) {
  const list = savedList();
  state.savedList = { ...list, userIds: list.userIds.filter((id) => state.players[id]), ...changes };
  save();
}

// who's on it and which posts only cover them
function summary() {
  const { name, userIds, posts } = savedList();
  const players = userIds.map((id) => state.players[id]).filter(Boolean).sort((a, b) => a.tag.localeCompare(b.tag));
  const lines = [t`**${name ? escapeMarkdown(name) : t('Saved list')}** · ${count(players.length, 'player')}`];
  lines.push(players.length ? listOf(players.map((player) => escapeMarkdown(player.tag))) : t('Nobody on it yet. `/t-o saved-list add` puts a tracked player on it.'), '');
  if (!posts.length) {
    lines.push(t('No posts are narrowed to it yet, so every post covers everyone tracked. `/t-o saved-list settings` picks which ones only cover it.'));
    return lines;
  }
  lines.push(t`**Only covers the list:** ${posts.map((kind) => t(LIST_POSTS[kind])).join(', ')}`, t('-# Every other post covers everyone tracked.'));
  if (!players.length) lines.push(t('-# Nobody is on it, so those posts won\'t go out until someone is.'));
  return lines;
}

function listShow(interaction) {
  return replyInParts(interaction, summary(), { ephemeral: true });
}

function listAdd(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('change the saved list'));
  const player = readTracked(interaction);
  if (!player) return replyNotTracked(interaction);
  const tag = escapeMarkdown(player.tag);
  const { userIds } = savedList();
  if (onList(userIds, player.userId)) return replyEphemeral(interaction, t`${tag} is already on the list.`);
  change({ userIds: [...userIds.filter((id) => state.players[id]), player.userId] });
  return replyInParts(interaction, [t`Put ${tag} on the list.`, '', ...summary()], { ephemeral: true });
}

function listRemove(interaction) {
  if (!isTO(interaction)) return notTO(interaction, t('change the saved list'));
  const player = readTracked(interaction);
  if (!player) return replyNotTracked(interaction);
  const tag = escapeMarkdown(player.tag);
  const { userIds } = savedList();
  if (!onList(userIds, player.userId)) return replyEphemeral(interaction, t`${tag} isn't on the list.`);
  change({ userIds: userIds.filter((id) => String(id) !== String(player.userId)) });
  return replyInParts(interaction, [t`Took ${tag} off the list.`, '', ...summary()], { ephemeral: true });
}

// nothing picked shows it, like /t-o saved-list show
function listSettings(interaction) {
  const typed = interaction.options.getString('name')?.trim();
  const scopes = Object.keys(LIST_POSTS).map((kind) => [kind, interaction.options.getString(kind)]).filter(([, scope]) => scope);
  if (!typed && !scopes.length) return listShow(interaction);
  if (!isTO(interaction)) return notTO(interaction, t('change the saved list'));
  const posts = new Set(savedList().posts);
  for (const [kind, scope] of scopes) {
    if (scope === 'list') posts.add(kind);
    else posts.delete(kind);
  }
  change({ ...(typed && { name: typed.slice(0, 40) }), posts: Object.keys(LIST_POSTS).filter((kind) => posts.has(kind)) });
  return replyInParts(interaction, [t('Saved.'), '', ...summary()], { ephemeral: true });
}

export { listShow, listAdd, listRemove, listSettings };
