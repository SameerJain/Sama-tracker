// who a doubles team is, and what each one has won
import { isDq, personFinder } from './entrants.mjs';

const byNumber = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });
export const byDate = (a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity) || byNumber(a.eventId, b.eventId);

// a team's players under their merged ids, each once and in a set order, so the same two always read as the same team
export function canonicalPlayers(players = [], folded = new Map()) {
  const personOf = personFinder(folded);
  const merged = players.map((player) => ({ ...player, id: player.id == null ? null : personOf(player.id) }));
  return [...Map.groupBy(merged, (player) => player.id ?? `name:${player.tag}`).values()].map(([player]) => player)
    .sort((a, b) => byNumber(a.id ?? a.tag, b.id ?? b.tag));
}

// a saved standing or entrant as a team. a new partner makes a new one. names without ids can be shown, but aren't enough
// to merge teams across events, so those get no id
export function teamOf(entry, gameId, folded) {
  const players = canonicalPlayers(entry.players, folded);
  const playerIds = players.map((player) => player.id);
  const isKnown = players.length > 1 && !playerIds.includes(null);
  return {
    ...entry, id: isKnown ? `${gameId}:${playerIds.join('+')}` : null, players, playerIds,
    name: entry.name || players.map((player) => player.tag || player.id).join(' / ') || 'Team not named',
  };
}

// each team's record over some doubles events, the most wins first
export function doublesTeams(rows) {
  const teams = new Map();
  const recordOf = (entry, { eventId, gameId, game }) => {
    const { id, playerIds, players, name } = teamOf(entry, gameId);
    if (!id) return null;
    if (!teams.has(id)) teams.set(id, {
      id, gameId, game, playerIds, players, name, names: [], eventIds: [],
      wins: 0, placements: [], setWins: 0, setLosses: 0, recordedSets: 0,
    });
    const team = teams.get(id);
    if (!team.names.includes(name)) team.names.push(name);
    if (!team.eventIds.includes(eventId)) team.eventIds.push(eventId);
    return team;
  };
  for (const row of rows.toSorted(byDate)) {
    for (const entrant of row.entrants) recordOf(entrant, row);
    for (const standing of row.standings) {
      const team = recordOf(standing, row);
      if (!team) continue;
      team.placements.push({ eventId: row.eventId, placement: standing.placement });
      if (row.winners.some((winner) => winner.id === team.id)) team.wins++;
    }
    for (const set of row.sets) {
      const winner = recordOf({ players: set.wPlayers }, row), loser = recordOf({ players: set.lPlayers }, row);
      if (!winner || !loser || winner === loser) continue;
      winner.recordedSets++;
      loser.recordedSets++;
      if (isDq(set)) continue;
      winner.setWins++;
      loser.setLosses++;
    }
  }
  return [...teams.values()].map((team) => ({ ...team, events: team.eventIds.length }))
    .sort((a, b) => b.wins - a.wins || b.setWins - a.setWins || b.events - a.events
      || a.game.localeCompare(b.game) || a.name.localeCompare(b.name));
}
