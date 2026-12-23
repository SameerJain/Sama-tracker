import { MELEE, ULTIMATE } from './queue.js';

// what start.gg gets asked for about a set, and what the bot makes of it

export const SET_SLOTS = `
  slots {
    entrant { id name initialSeedNum participants { player { id } } }
    standing { stats { score { value } } }
  }
`;

export const SET_FIELDS = `
  id
  state
  completedAt
  updatedAt
  fullRoundText
  winnerId
  vodUrl
  stream { streamName streamSource }
  station { number }
  event {
    name
    slug
    videogame { id displayName }
    tournament { name slug isOnline images(type: "profile") { url } }
  }
  ${SET_SLOTS}
  games {
    selections { entrant { id } character { name } }
  }
`;

// match calls also read the connect code a netplay registration asks for, so players can add each other.
// connectedAccounts is plain JSON, which start.gg doesn't count against its object limit
export const CALLED_FIELDS = SET_FIELDS.replace('participants { player { id } }', 'participants { player { id } connectedAccounts }');

// for sets that haven't been played: no games, VOD or scores, so they stay small. round is the number,
// negative in losers, and the tournament's times tell a live one from an abandoned one
export const UNPLAYED_FIELDS = `
  id
  state
  round
  fullRoundText
  startAt
  stream { streamName streamSource }
  station { number }
  phaseGroup { id }
  event {
    id
    name
    slug
    videogame { id displayName }
    tournament { name slug isOnline images(type: "profile") { url } startAt endAt }
  }
  slots {
    entrant { id name initialSeedNum participants { player { id } } }
  }
`;

// every character an entrant played in a set, each once
function charactersPlayed(games, entrantId) {
  const names = new Set();
  for (const game of games ?? []) {
    for (const pick of game.selections ?? []) {
      if (pick.entrant?.id === entrantId && pick.character) names.add(pick.character.name);
    }
  }
  return [...names];
}

export function toSet(node) {
  // its event got deleted, which old sets far back in someone's history can have
  if (!node.event) return null;
  // still waiting on a player
  if (node.slots?.length !== 2 || !node.slots[0].entrant || !node.slots[1].entrant) return null;

  const sides = node.slots.map((slot) => ({
    id: slot.entrant.id,
    name: slot.entrant.name,
    seed: slot.entrant.initialSeedNum,
    playerIds: (slot.entrant.participants ?? []).map((participant) => participant.player?.id),
    // only the doubles history asks for tags, to name partners
    tags: (slot.entrant.participants ?? []).map((participant) => participant.player?.gamerTag ?? null),
    // only match calls ask for these, the slippi connect codes typed in at registration
    codes: (slot.entrant.participants ?? []).map((participant) => participant.connectedAccounts?.slippi?.value).filter(Boolean),
    score: slot.standing?.stats?.score?.value ?? null,
    characters: charactersPlayed(node.games, slot.entrant.id),
  }));

  return {
    id: String(node.id),
    state: node.state,
    completedAt: node.completedAt,
    updatedAt: node.updatedAt,
    round: node.fullRoundText,
    roundNumber: node.round ?? null,
    groupId: node.phaseGroup?.id ?? null,
    winnerId: node.winnerId,
    // the TO's VOD link, null when they didn't add one
    vod: typeof node.vodUrl === 'string' && /^https?:\/\//i.test(node.vodUrl.trim()) ? node.vodUrl.trim() : null,
    stream: node.stream,
    // only /run asks for these
    station: node.station?.number ?? null,
    startAt: node.startAt ?? null,
    event: namedGame(node.event),
    sides,
  };
}

export const toSets = (nodes) => nodes.map(toSet).filter(Boolean);

// one of each, for lists that can name the same set twice, like one between two tracked players
export const uniqueSets = (sets) => [...new Map(sets.map((set) => [set.id, set])).values()];

// who won and the score, the part of a set a TO fixes when they reported it wrong. the same for a parsed set
// and for getSetOutcomes, so the two can be compared
export function outcomeOf(set) {
  return [set.winnerId, ...set.sides.map((side) => side.score)].join(':');
}

// TOs pick the game from a list and sometimes pick the wrong one, like a "Melee Singles" tagged as Ultimate.
// the name is typed by hand, so when it names the other one of the two, that's the game it was. other games
// are left alone, a P+ event can mention Melee
const NAMED_GAMES = [
  { id: MELEE, displayName: 'Melee', named: /\b(melee|ssbm)\b/i },
  { id: ULTIMATE, displayName: 'Ultimate', named: /\b(ultimate|ssbu)\b/i },
];

export function namedGame(event) {
  const tagged = NAMED_GAMES.find((game) => game.id === event?.videogame?.id);
  if (!tagged || !event.name) return event;
  const named = NAMED_GAMES.filter((game) => game.named.test(event.name));
  if (named.length !== 1 || named[0] === tagged) return event;
  return { ...event, videogame: { ...event.videogame, id: named[0].id, displayName: named[0].displayName } };
}

// null if they weren't in it. a score of -1 is a DQ
export function fromSide(set, playerId) {
  const me = set.sides.find((side) => side.playerIds.includes(playerId));
  if (!me) return null;
  const them = set.sides.find((side) => side !== me);
  return { set, me, them, won: me.id === set.winnerId, dq: me.score === -1 || them.score === -1 };
}

// singles results from the player's side, DQs left out
export function singles(sets, player) {
  return sets.map((set) => fromSide(set, player.playerId)).filter((result) => result && !result.dq);
}

// sets, standings and events carry their game under event, character sets at the top, and results
// wrap their set. one predicate covers every list a melee option filters
export const isMelee = (entry) => ((entry.set ?? entry).event?.videogame ?? entry.videogame)?.id === MELEE;
