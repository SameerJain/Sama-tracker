import { escapeMarkdown } from 'discord.js';
import { linkTo } from '../embeds/shared.js';
import { archive } from './stats.js';
import { count, ordinal, t } from '../i18n/index.js';
import { percent } from '../format.js';
import { MELEE, ULTIMATE } from '../startgg/index.js';

// facts from the saved Buffalo brackets, singles only. nothing here asks start.gg

// seeds aren't saved with a bracket, so a plain elo over every set in date order says who was expected to win. K came
// from trying a few on every set between two players with MIN_SETS already: at 56, the underdogs it gave 15%, 25% and 35%
// won 11%, 21% and 32% of the time
const K = 56;
const MIN_SETS = 10;
const START = 1500;
// the same line the Buffalo pages draw for a notable upset
const UPSET = 0.3;
// a game's saved singles brackets, oldest first. they ship with the bot, so they never change while it runs
const saved = new Map();
function brackets(gameId) {
  if (!saved.has(gameId)) {
    saved.set(gameId, archive().filter(({ event, entrants }) => event.videogame?.id === gameId && !entrants.some(({ players }) => players?.length > 1))
      .sort((a, b) => a.tournament.startAt - b.tournament.startAt));
  }
  return saved.get(gameId);
}
const played = ({ sets }) => sets.filter(({ dq, wPlayers, lPlayers }) => !dq && wPlayers.length === 1 && lPlayers.length === 1);

// every set two players with enough behind them have played, with the chance its winner had going in
const rated = new Map();
function ratedSets(gameId) {
  if (rated.has(gameId)) return rated.get(gameId);
  const players = new Map();
  const of = (id) => {
    if (!players.has(id)) players.set(id, { rating: START, sets: 0 });
    return players.get(id);
  };
  const list = [];
  for (const bracket of brackets(gameId)) {
    const { tournament, event } = bracket;
    const moves = [];
    for (const set of played(bracket)) {
      const [winner, loser] = [set.wPlayers[0], set.lPlayers[0]];
      const [w, l] = [of(winner.id), of(loser.id)];
      const chance = 1 / (1 + 10 ** ((l.rating - w.rating) / 400));
      if (w.sets >= MIN_SETS && l.sets >= MIN_SETS) list.push({ set, tournament, event, winner, loser, chance });
      moves.push([w, 1 - chance], [l, chance - 1]);
      w.sets++;
      l.sets++;
    }
    // sets are saved in no particular order, so everyone goes by the rating they walked in with
    for (const [player, move] of moves) player.rating += K * move;
  }
  rated.set(gameId, list);
  return list;
}

// the biggest upsets, least likely first. grands going to a second set is the same upset twice
function upsets(gameId) {
  const seen = new Set();
  return ratedSets(gameId)
    .filter(({ chance }) => chance < UPSET)
    .sort((a, b) => a.chance - b.chance)
    .filter(({ event, winner, loser }) => {
      const key = [event.id, winner.id, loser.id].join(':');
      return !seen.has(key) && seen.add(key);
    });
}

function everyone(list) {
  const rows = new Map();
  const of = (player) => {
    if (!rows.has(player.id)) rows.set(player.id, { id: player.id, nights: new Set(), titles: 0, first: Infinity });
    // newer brackets come later, so this ends on the tag they go by now
    return Object.assign(rows.get(player.id), { tag: player.tag, ...(player.slug && { slug: player.slug }) });
  };
  for (const { tournament, entrants, standings, ...bracket } of list) {
    // a bracket nobody has played yet has everyone tied
    if (!played(bracket).length) continue;
    for (const { players } of entrants) for (const player of players ?? []) {
      const row = of(player);
      row.nights.add(tournament.id);
      row.first = Math.min(row.first, tournament.startAt);
    }
    for (const { placement, players } of standings) for (const player of players ?? []) {
      if (placement === 1) of(player).titles++;
    }
  }
  return [...rows.values()];
}

const bold = (player) => `**${escapeMarkdown(player.tag)}**`;
const day = (at) => `<t:${at}:D>`;

// each says one thing about a game's saved brackets, picked at random from the top of a list so they don't repeat much
const FACTS = [
  ({ game, sets, pick }) => {
    const pairs = new Map();
    for (const { wPlayers: [winner], lPlayers: [loser] } of sets) {
      const [a, b] = [winner, loser].sort((x, y) => x.id - y.id);
      const key = `${a.id}:${b.id}`;
      if (!pairs.has(key)) pairs.set(key, { a, b, wins: 0, total: 0 });
      const pair = pairs.get(key);
      pair.total++;
      if (winner.id === a.id) pair.wins++;
    }
    const { a, b, wins, total } = pick([...pairs.values()].sort((x, y) => y.total - x.total), 20);
    const lines = t`${bold(a)} and ${bold(b)} have played each other in ${count(total, 'set')} of Buffalo ${game}.`;
    if (wins * 2 === total) return `${lines} ${t`It's tied ${wins}-${wins}.`}`;
    const ahead = wins * 2 > total;
    return `${lines} ${t`${bold(ahead ? a : b)} leads ${Math.max(wins, total - wins)}-${Math.min(wins, total - wins)}.`}`;
  },
  ({ game, list, pick }) => {
    const { tournament, entrants, standings } = pick([...list].sort((x, y) => y.entrants.length - x.entrants.length), 10);
    const winner = standings.find(({ placement }) => placement === 1)?.players?.[0];
    const size = t`${linkTo(tournament)} is one of the 10 biggest ${game} brackets saved from Buffalo, with ${count(entrants.length, 'entrant')} on ${day(tournament.startAt)}.`;
    return winner ? `${size} ${t`${bold(winner)} won it.`}` : size;
  },
  ({ game, people, pick }) => {
    const row = pick([...people].sort((x, y) => y.nights.size - x.nights.size), 20);
    return t`${bold(row)} has entered ${game} at ${count(row.nights.size, 'tournament')} in Buffalo, going back to ${day(row.first)}.`;
  },
  ({ game, people, pick }) => {
    const row = pick([...people].sort((x, y) => y.titles - x.titles), 15);
    return t`${bold(row)} has won ${count(row.titles, 'bracket')} of Buffalo ${game}.`;
  },
  ({ game, gameId, pick }) => {
    const { set, winner, loser, tournament, chance } = pick(upsets(gameId), 40);
    const score = set.wScore === null ? '' : ` ${set.wScore}-${set.lScore}`;
    return t`${bold(winner)} beat ${bold(loser)}${score} in ${game} at ${linkTo(tournament)} on ${day(tournament.startAt)}, with about a ${percent(chance, 1)} chance going in.`;
  },
  ({ game, list, pick }) => {
    const picks = new Map();
    for (const { wChar, lChar } of list.flatMap(({ games }) => games)) {
      for (const [name, won] of [[wChar, 1], [lChar, 0]]) {
        if (!name) continue;
        const row = picks.get(name) ?? { name, games: 0, wins: 0 };
        picks.set(name, { name, games: row.games + 1, wins: row.wins + won });
      }
    }
    const ranked = [...picks.values()].sort((x, y) => y.games - x.games);
    const row = pick(ranked, 20);
    return t`${`**${row.name}**`} is the ${ordinal(ranked.indexOf(row) + 1)} most reported character in Buffalo ${game}: ${count(row.games, 'game')}, ${percent(row.wins, row.games)} of them won.`;
  },
  ({ game, list }) => {
    const [{ tournament, entrants }] = list;
    return t`The oldest ${game} bracket saved from Buffalo is ${linkTo(tournament)} on ${day(tournament.startAt)}, with ${count(entrants.length, 'entrant')}.`;
  },
  ({ game, sets }) => {
    const scored = sets.filter(({ wScore, lScore }) => wScore > 0 && lScore >= 0);
    const close = scored.filter(({ wScore, lScore }) => wScore - lScore === 1 && lScore > 0);
    return t`${percent(close.length, scored.length)} of ${count(scored.length, 'set')} of Buffalo ${game} went to the last game.`;
  },
];

// random is there for tests
function randomFact(random = Math.random) {
  const any = (list) => list[Math.floor(random() * list.length)];
  const gameId = any([ULTIMATE, MELEE]);
  const list = brackets(gameId).filter((bracket) => played(bracket).length);
  return any(FACTS)({
    gameId, game: gameId === MELEE ? 'Melee' : 'Ultimate', list, sets: list.flatMap(played), people: everyone(list),
    pick: (ranked, top) => any(ranked.slice(0, top)),
  });
}

export { randomFact, upsets };
