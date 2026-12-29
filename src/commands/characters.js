import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { characterUsage, characterUsageByGame } from '../stats/characters.js';
import { listOf, t } from '../i18n/index.js';
import { characterHistory, lifetimeCharacterHistory } from './history.js';
import { PICKABLE_GAMES } from './options.js';
import { statPlayer } from './people.js';
import { sendEmbeds, withCountdown } from './replies.js';
import { buttonRow, fullReport } from './report-buttons.js';
import { flag } from './shared.js';
import { slippiFor } from './slippi-lookup.js';
import { escapeMarkdown } from '../format.js';

// /characters verbose, so the cards fit in one message
const CHARACTER_GAMES = 6;

async function characters(interaction) {
  const player = await statPlayer(interaction);
  if (!player) return null;

  if (!interaction.deferred) await interaction.deferReply();
  return charactersReport(interaction, { player, verbose: flag(interaction, 'verbose'), game: interaction.options.getInteger('game') });
}

// game is the one picked, null for whichever has more reported
async function charactersReport(interaction, { player, verbose, game: picked }) {
  let sets = await withCountdown(interaction, t`Going through ${escapeMarkdown(player.tag)}'s reported characters`, characterHistory(player.playerId));
  if (verbose) {
    // every game is the same pages and more, so the usual card shows while it loads
    const { game, usage } = mainGame(characterUsageByGame(sets), picked);
    const usual = embeds.characters(player, usage, { game: game.displayName, searched: sets.length });
    sets = await withCountdown(interaction, t('Every game on its way'), lifetimeCharacterHistory(player.playerId), [usual]);
  }
  const { cards, note } = verbose ? everyGame(sets, picked) : { cards: [mainGame(characterUsageByGame(sets), picked)] };

  // ranked characters go on the melee card, which can have them when TOs reported nothing
  const ranked = cards.some(({ game }) => game?.id === startgg.MELEE) ? await slippiFor(player) : null;
  const art = await Promise.all(cards.map(mainArt));
  const shown = cards.map(({ game, usage }, i) => {
    const card = embeds.characters(player, usage, {
      game: game?.displayName, file: art[i]?.name, note: i === cards.length - 1 ? note : undefined, searched: sets.length,
    });
    return game?.id === startgg.MELEE ? embeds.withRankedCharacters(card, ranked) : card;
  });
  // the files replace the art when a button swaps in the full report
  await sendEmbeds(interaction, shown, verbose ? [] : buttonRow(fullReport('characters', { player, game: picked })), art.filter(Boolean));
}

// no picture beats no reply
function mainArt({ game, usage }) {
  const [main] = usage.characters;
  return game && main ? startgg.getCharacterArt(main.name, game.id).catch(() => null) : null;
}

const mostGames = (a, b) => b.usage.games - a.usage.games;

// the picked game, or the one with more reported games, then more sets. a tie goes to ultimate
function mainGame(games, picked) {
  const pickable = PICKABLE_GAMES.map((game) => games.find((each) => each.game.id === game.id) ?? { usage: characterUsage([]) })
    .map(({ usage }, i) => ({ game: PICKABLE_GAMES[i], usage }));
  return pickable.find(({ game }) => game.id === picked)
    ?? pickable.toSorted((a, b) => mostGames(a, b) || b.usage.scanned - a.usage.scanned)[0];
}

// verbose has a card for each game with characters reported, and a note naming the ones without
function everyGame(sets, picked) {
  const games = characterUsageByGame(sets);
  const top = mainGame(games, picked);
  // picked goes first even with nothing reported, since it's what they asked about
  const first = picked || top.usage.reported ? [top] : [];
  const rest = games.filter(({ game, usage }) => game.id !== top.game.id && usage.reported).sort(mostGames);
  const cards = [...first, ...rest].slice(0, CHARACTER_GAMES);
  if (!cards.length) return { cards: [{ usage: characterUsage(sets) }] };
  // so it's clear the rest got looked at too
  const unreported = games.filter(({ game, usage }) => !usage.reported && !cards.some((card) => card.game.id === game.id))
    .sort((a, b) => b.usage.scanned - a.usage.scanned).map(({ game }) => game.displayName);
  if (!unreported.length) return { cards };
  const list = listOf(unreported.length > 4 ? [...unreported.slice(0, 3), t`${unreported.length - 3} other games`] : unreported);
  return { cards, note: t`No characters reported for ${list}` };
}

export { characters, charactersReport };
