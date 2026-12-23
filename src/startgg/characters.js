import { query } from './queue.js';
import { playerSetsQuery, singlesFilters } from './history.js';
import { namedGame } from './sets.js';

// the characters and stages someone reported, for /characters and /scout

const CHARACTER_QUERY = playerSetsQuery(`
  id
  completedAt
  event { name videogame { id displayName } }
  slots { entrant { id participants { player { id } } } }
  games { winnerId stage { name } selections { entrant { id } character { name } } }
`);

// about how many objects start.gg counts in a reply toward its limit
function objectCount(value) {
  if (Array.isArray(value)) return value.reduce((sum, each) => sum + objectCount(each), 0);
  if (!value || typeof value !== 'object') return 0;
  return 1 + Object.values(value).reduce((sum, each) => sum + objectCount(each), 0);
}

// players whose last page of characters went over the limit, so their next ones go straight to halves
// instead of trying 40 first. halves that would have fit as one let them try 40 again. pages near each
// other are alike, and a page asked for as halves costs 2 requests against 3 for one that goes over
const denseCharacters = new Map();
const OBJECT_LIMIT = 1000;
// in-memory only, so just keep the recent ones
const DENSE_KEPT = 500;
function noteDense(playerId, dense) {
  denseCharacters.delete(playerId);
  denseCharacters.set(playerId, dense);
  for (const old of [...denseCharacters.keys()].slice(0, -DENSE_KEPT)) denseCharacters.delete(old);
}

// every game they reported a character for, newest set first, 40 sets a page.
// the limit counts what comes back, and a bo5 with characters and stages is ~51 objects. most sets have
// nothing reported so 40 usually fit. pages that go over split into 20, then 10 if needed
export async function getCharacterSets(playerId, page, perPage = 40, since) {
  let halved = false;
  const data = await query(CHARACTER_QUERY, () => {
    halved = perPage === 40 && Boolean(denseCharacters.get(playerId));
    const args = halved ? { page: page * 2 - 1, perPage: 20 } : { page, perPage };
    return { id: playerId, ...args, filters: singlesFilters(since) };
  }).catch((err) => {
    if (perPage <= 10 || !err.message.includes('complexity')) throw err;
  });
  if (halved) {
    const first = data ? characterPage(data, playerId) : await splitCharacterPage(playerId, page * 2 - 1, 20, since);
    const second = await getCharacterSets(playerId, page * 2, 20, since);
    noteDense(playerId, first.objects + second.objects > OBJECT_LIMIT);
    return { totalPages: Math.ceil(first.totalPages / 2), sets: [...first.sets, ...second.sets] };
  }
  if (!data) {
    if (perPage === 40) noteDense(playerId, true);
    return splitCharacterPage(playerId, page, perPage, since);
  }
  if (perPage === 40) noteDense(playerId, false);
  return characterPage(data, playerId);
}

async function splitCharacterPage(playerId, page, perPage, since) {
  const halves = await Promise.all([page * 2 - 1, page * 2].map((half) => getCharacterSets(playerId, half, perPage / 2, since)));
  return {
    totalPages: Math.ceil(halves[0].totalPages / 2),
    sets: halves.flatMap((half) => half.sets),
    objects: halves.reduce((sum, half) => sum + half.objects, 0),
  };
}

// { totalPages, sets, objects } out of one reply
function characterPage(data, playerId) {
  const connection = data.player?.sets;
  // no event means it got deleted, so there's no game to put it under
  const sets = (connection?.nodes ?? []).filter((node) => node.event?.videogame).map((node) => {
    const isTheirs = (slot) => slot.entrant?.participants?.some((participant) => participant.player?.id === playerId);
    const mine = node.slots?.find(isTheirs)?.entrant.id;
    const games = [];
    for (const game of node.games ?? []) {
      const picks = game.selections ?? [];
      const character = picks.find((pick) => pick.entrant?.id === mine)?.character?.name;
      const against = picks.find((pick) => pick.entrant?.id !== mine)?.character?.name;
      if (character && game.winnerId) games.push({ character, against, stage: game.stage?.name, won: game.winnerId === mine });
    }
    return { id: String(node.id), completedAt: node.completedAt, videogame: namedGame(node.event).videogame, games };
  });
  return { totalPages: connection?.pageInfo?.totalPages ?? 0, sets, objects: objectCount(data) };
}
