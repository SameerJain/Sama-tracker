// the Nickelodeon All-Star Brawl side brackets from UB club nights. they have a page of their own and never count toward
// Ultimate or Melee
import { topOf } from '../../src/format.js';
import { byStart } from './dates.mjs';

const NASB = { id: 39281, name: 'Nickelodeon All-Star Brawl' };
const NASB_NAME = /\bnickelodeon\s+all[-\s]+stars?[-\s]+brawl\b(?!\s+2\b)/i;

// some brackets were saved with no game id, and a few with no game at all
const isNasb = ({ videogame, name }) => (videogame?.id == null
  ? NASB_NAME.test(videogame?.displayName || name)
  : Number(videogame.id) === NASB.id);

// one name in first, or nobody. start.gg ties everyone in a bracket nobody finished
function winnerIn(standings) {
  const first = standings.filter((standing) => standing.placement === 1);
  return first.length === 1 ? first[0].name?.trim() : '';
}

function statusOf(winner, entrants) {
  if (winner) return 'Verified result';
  return entrants != null && entrants < 2 ? 'Fewer than 2 entrants listed' : 'Results not collected';
}

// every NASB bracket at these tournaments, oldest first. results are { eventId, standings }
export function miscBrackets(tournaments, results = []) {
  const winners = new Map(results.map((result) => [String(result.eventId), winnerIn(result.standings)]));
  const brackets = new Map();
  for (const tournament of tournaments) for (const event of (tournament.events ?? []).filter(isNasb)) {
    // the first saved copy of a bracket is the one that counts
    if (brackets.has(String(event.id))) continue;
    const winner = winners.get(String(event.id));
    const entrants = event.numEntrants ?? null;
    brackets.set(String(event.id), {
      eventId: event.id,
      eventName: event.name,
      eventSlug: event.slug,
      game: NASB.name,
      tournamentId: tournament.id,
      tournamentName: tournament.name,
      tournamentSlug: tournament.slug,
      startAt: event.startAt ?? tournament.startAt,
      entrants,
      ...(winner && { winner }),
      status: statusOf(winner, entrants),
    });
  }
  return [...brackets.values()].sort(byStart);
}

function finishers(played, results, foldId) {
  const brackets = new Map(played.map((row) => [String(row.eventId), row]));
  const people = new Map();
  for (const { eventId, standings } of results.filter((result) => brackets.has(String(result.eventId)))) {
    // an entrant whose account is gone still has a name
    for (const { placement, name, players: [player = { tag: name }] } of standings) {
      const id = player.id == null ? `name:${player.tag}` : String(foldId(player.id));
      if (!people.has(id)) people.set(id, { id, tag: player.tag, wins: 0, podiums: 0, brackets: 0, won: [] });
      const person = people.get(id);
      person.brackets++;
      if (placement <= 3) person.podiums++;
      if (placement === 1) {
        person.wins++;
        person.won.push(brackets.get(String(eventId)));
      }
    }
  }
  return [...people.values()].sort((a, b) =>
    b.wins - a.wins || b.podiums - a.podiums || b.brackets - a.brackets || a.tag.localeCompare(b.tag));
}

// the few numbers NASB has, from its own brackets and nothing else on the night. a bracket with fewer than 2 entrants
// never ran, and only one with saved standings can name its players
export function nasbStats(rows, results, foldId) {
  const played = rows.filter((row) => row.entrants >= 2);
  const board = finishers(played, results, foldId);
  return {
    played,
    board,
    listedOnly: rows.length - played.length,
    leaders: topOf(board.filter((person) => person.wins > 0), (person) => person.wins),
    entries: played.reduce((sum, row) => sum + row.entrants, 0),
    biggest: topOf(played, (row) => row.entrants),
    withResults: played.filter((row) => row.winner).length,
  };
}
