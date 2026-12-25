import { listOf } from '../i18n/index.js';
import { switchedOn } from '../message-settings.js';
import { startggUrl } from '../startgg/index.js';
import { CHARACTERS_SHOWN, STARTGG_FOOTER, baseEmbed, characterRank, colors, count, playerCard, playerLink, t, thumbnail } from './shared.js';

// file is the uploaded art of their main. no game means it covers every game. note goes at the bottom.
// searched is how many sets got looked through across every game
export function characters(player, usage, { game, file, note, searched = 0 } = {}) {
  const embed = playerCard(player, undefined, game ? `${STARTGG_FOOTER} · ${game}` : undefined)
    .setAuthor({ name: game === 'Melee' ? t('Melee characters') : t('Characters') });
  if (file) embed.setThumbnail(`attachment://${file}`);
  if (!usage.reported) {
    const nothing = noCharacters(usage, game, searched);
    return embed.setDescription(note ? `${nothing}\n-# ${note}` : nothing);
  }

  const lines = [];
  for (const [i, character] of usage.characters.slice(0, CHARACTERS_SHOWN).entries()) {
    lines.push(characterRank(usage, character, i));
    if (i === 0 && usage.best) lines.push(t`-# Best vs ${usage.best.name} ${usage.best.wins}-${usage.best.games - usage.best.wins}`);
  }
  if (usage.characters.length > CHARACTERS_SHOWN) lines.push(t`-# and ${usage.characters.length - CHARACTERS_SHOWN} more`);
  lines.push('', t`-# Characters were reported in ${usage.reported} of ${lastSets(usage.scanned, game)}`);
  if (note) lines.push(`-# ${note}`);
  return embed.setDescription(lines.join('\n'));
}

function noCharacters({ scanned }, game, searched) {
  if (scanned) return t`No characters reported in ${lastSets(scanned, game)}. Lots of tournaments don't bother.`;
  // only a few hundred get looked at, so they could have older ones
  if (searched) {
    const last = count(searched, 'singles set');
    return game ? t`No ${game} singles sets in their last ${last}.` : t`No singles sets in their last ${last}.`;
  }
  return game ? t`No ${game} singles sets on start.gg yet.` : t('No singles sets on start.gg yet.');
}

// their last 30 Melee singles sets, or their last 30 singles sets
function lastSets(n, game) {
  if (!game) return t`their last ${count(n, 'singles set')}`;
  return n === 1 ? t`their last 1 ${game} singles set` : t`their last ${n} ${game} singles sets`;
}

// /profile. who they are here on top, their start.gg under it. a list pick has no discord avatar
export function profile(account, member) {
  const url = startggUrl(account.slug);
  const author = { name: member.name };
  if (member.avatar) author.iconURL = member.avatar;
  return playerCard(account)
    .setAuthor(author)
    .setDescription(`[${url.replace('https://www.', '')}](${url})\n${t('-# Discord connected on start.gg')}`);
}

// off is what to do when none of their posts are on
export function added(player, off) {
  const kinds = { placements: t('placements'), sets: t('set results'), streams: t('stream alerts') };
  const on = listOf(Object.keys(kinds).filter(switchedOn).map((type) => kinds[type]));
  const text = off ? `${t`Now tracking ${playerLink(player)}.`} ${off}` : t`Now tracking ${playerLink(player)}. Their ${on} post here.`;
  return thumbnail(baseEmbed(colors.brand).setDescription(text), player.image);
}
