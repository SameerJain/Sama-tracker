import { state, save } from '../store.js';
import { LIST_POSTS, messageSettings, savedList, setupInDiscord } from '../message-settings.js';
import { count, listOf, t } from '../i18n/index.js';
import { readTracked, replyNotTracked } from './people.js';
import { replyEphemeral, replyInParts } from './replies.js';
import { isTO, notTO } from './to.js';
import { escapeMarkdown } from '../format.js';

// /t-o saved-list: the saved list, a TO-picked part of the tracked players that chosen posts can be narrowed to. anyone can
// look, TOs change it. someone untracked stops counting, and the next change drops them for good
function change(changes) {
  const list = { ...savedList(), ...changes };
  state.savedList = { ...list, userIds: list.userIds.filter((id) => state.players[id]) };
  save();
}

// who's on it and which posts only cover them
function summary() {
  const { name, userIds, posts } = savedList();
  const { webOnly } = messageSettings();
  const players = userIds.map((id) => state.players[id]).filter(Boolean).sort((a, b) => a.tag.localeCompare(b.tag));
  const nobody = webOnly
    ? t('Nobody on it yet. A TO puts tracked players on it on the bot\'s website.')
    : t('Nobody on it yet. `/t-o saved-list add` puts a tracked player on it.');
  const lines = [
    t`**${name ? escapeMarkdown(name) : t('Saved list')}** · ${count(players.length, 'player')}`,
    listOf(players.map((player) => escapeMarkdown(player.tag))) || nobody,
    '',
  ];
  if (posts.length) lines.push(t`**Only covers the list:** ${posts.map((kind) => t(LIST_POSTS[kind])).join(', ')}`);
  else if (webOnly) lines.push(t('No posts are narrowed to it yet. A TO picks which ones on the bot\'s website.'));
  else lines.push(t('No posts are narrowed to it yet. Choose which ones with `/t-o saved-list settings`.'));
  if (setupInDiscord()) lines.push(t('-# Use `/t-o standings` for separate results.'));
  if (posts.length && !players.length) lines.push(t('-# Nobody is on it, so those posts won\'t go out until someone is.'));
  return lines;
}

function listShow(interaction) {
  return replyInParts(interaction, summary(), { ephemeral: true });
}

// puts the picked player on or takes them off, whichever adding says
function setListed(interaction, adding) {
  if (!isTO(interaction)) return notTO(interaction, t('change the saved list'));
  const player = readTracked(interaction);
  if (!player) return replyNotTracked(interaction);
  const tag = escapeMarkdown(player.tag);
  const { userIds } = savedList();
  const others = userIds.filter((id) => String(id) !== String(player.userId));
  const listed = others.length < userIds.length;
  if (listed === adding) return replyEphemeral(interaction, adding ? t`${tag} is already on the list.` : t`${tag} isn't on the list.`);
  change({ userIds: adding ? [...others, player.userId] : others });
  return replyInParts(interaction, [adding ? t`Put ${tag} on the list.` : t`Took ${tag} off the list.`, '', ...summary()], { ephemeral: true });
}

const listAdd = (interaction) => setListed(interaction, true);
const listRemove = (interaction) => setListed(interaction, false);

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
