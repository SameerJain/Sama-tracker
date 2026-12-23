// which of a night's brackets get saved, and the row each one is saved as
import { MELEE, ULTIMATE } from '../../src/startgg/queue.js';
import { getCharGames, getEntrants } from './scrape.mjs';

// entries a TO adds so a bracket will run. they aren't anybody
const FILLER_RE = /^filler\s*\d*$/i;

// a bracket of one game that somebody entered
export const inGame = (event, game) => event.videogame?.id === game && (event.numEntrants ?? 0) > 0;
export const isSmash = (event) => [ULTIMATE, MELEE].includes(event.videogame?.id);
export const isRedemption = (event) => /redemption/i.test(event.name);
export const biggest = (events) => events.toSorted((a, b) => b.numEntrants - a.numEntrants)[0];

// one of a night's other ultimate brackets, like redemption or randoms. someone who only played that one was still there, so
// it counts toward who came and nothing else
export const isSideBracket = (event, mainIds) => inGame(event, ULTIMATE) && !mainIds.has(String(event.id));

// a redemption or melee bracket's results are worth keeping however few played, as long as somebody could win it
export const savesSideResults = (event) => event.numEntrants >= 2
  && (inGame(event, MELEE) || (inGame(event, ULTIMATE) && isRedemption(event)));

// what an off week's winner goes by: its biggest ultimate bracket, whatever the format, that isn't redemption
export const offWeekMain = (events) => biggest(events.filter((event) => inGame(event, ULTIMATE) && !isRedemption(event)));

export const standingsRow = (night, event, standings) => ({
  tournamentId: night.id,
  tournamentName: night.name,
  slug: night.slug,
  startAt: night.startAt,
  numAttendees: night.numAttendees,
  eventId: event.id,
  eventName: event.name,
  numEntrants: event.numEntrants,
  game: event.videogame?.displayName ?? '',
  eventSlug: event.slug,
  standings,
});

export const entrantsRow = async (night, event) => ({ eventId: event.id, tournamentId: night.id, entrants: await getEntrants(event.id) });

export async function sideRow(night, event) {
  const isFiller = (entrant) => entrant.players.every((player) => FILLER_RE.test(player.tag ?? entrant.name ?? ''));
  const entrants = await getEntrants(event.id);
  return { eventId: event.id, tournamentId: night.id, eventName: event.name, entrants: entrants.filter((entrant) => !isFiller(entrant)) };
}

// an event saved without its game is an old ultimate one
function gameName({ videogame }) {
  if (videogame?.id === MELEE) return 'Melee';
  return videogame?.id && videogame.id !== ULTIMATE ? videogame.displayName : 'Ultimate';
}

export async function charRow(night, event) {
  const { totalSets, sets, games, gamesTotal, setsWithChars, gamesPlayed } = await getCharGames(event.id);
  return {
    eventId: event.id,
    tournamentId: night.id,
    tournamentName: night.name,
    startAt: night.startAt,
    game: gameName(event),
    eventName: event.name,
    numEntrants: event.numEntrants,
    totalSets,
    gamesReported: games.length,
    gamesTotal,
    setsWithChars,
    gamesPlayed,
    sets,
    games,
  };
}
