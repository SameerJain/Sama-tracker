// the archive added up by player, for the bot's local commands
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { readJSON, writeJSON } from '../shared/files.mjs';

const newPlayer = ({ id, tag, slug }) => ({
  id: String(id), tag, slug: slug ?? null, nights: new Set(), setWins: 0, setLosses: 0, gameWins: 0, gameLosses: 0, titles: 0, best: null,
});

// games only count where both sides have a real score
function gamesIn({ wScore, lScore }) {
  const isScored = wScore != null && lScore != null && wScore >= 0 && lScore >= 0;
  return isScored ? { won: wScore, lost: lScore } : { won: 0, lost: 0 };
}

export function summarize(records) {
  const players = new Map(), tournaments = new Set();
  const playerOf = (player) => {
    const id = String(player.id);
    if (!players.has(id)) players.set(id, newPlayer(player));
    return players.get(id);
  };
  let setCount = 0, gameCount = 0;
  for (const { tournament, entrants, standings, sets } of records) {
    const night = String(tournament.id);
    const played = sets.filter((set) => !set.dq);
    tournaments.add(night);
    setCount += played.length;
    for (const player of entrants.flatMap((entrant) => entrant.players ?? [])) playerOf(player).nights.add(night);
    for (const { placement, players: finishers } of standings) {
      for (const person of (finishers ?? []).map(playerOf)) {
        if (placement > 0) person.best = Math.min(person.best ?? Infinity, placement);
        // nobody won a bracket without a set played
        if (placement === 1 && played.length) person.titles++;
      }
    }
    for (const set of played) {
      const { won, lost } = gamesIn(set);
      gameCount += won + lost;
      for (const person of set.wPlayers.map(playerOf)) {
        person.setWins++;
        person.gameWins += won;
        person.gameLosses += lost;
      }
      for (const person of set.lPlayers.map(playerOf)) {
        person.setLosses++;
        person.gameWins += lost;
        person.gameLosses += won;
      }
    }
  }
  return {
    totals: {
      tournaments: tournaments.size,
      events: records.length,
      players: players.size,
      sets: setCount,
      games: gameCount,
      completeEvents: records.filter((record) => record.complete).length,
    },
    players: [...players.values()].map(({ nights, ...player }) => ({ ...player, tournaments: nights.size }))
      .sort((a, b) => b.tournaments - a.tournaments || b.setWins - a.setWins),
  };
}

export function aggregate(root) {
  const dir = path.join(root, 'src/buffalo');
  const events = path.join(dir, 'events');
  mkdirSync(dir, { recursive: true });
  const files = existsSync(events) ? readdirSync(events).filter((file) => file.endsWith('.json')) : [];
  const brackets = files.map((file) => readJSON(path.join(events, file)));
  // every bracket in one file too, so the bot's first archive read is one file instead of hundreds
  writeJSON(path.join(dir, 'archive.json'), brackets);
  return { generatedAt: new Date().toISOString(), ...summarize(brackets) };
}
