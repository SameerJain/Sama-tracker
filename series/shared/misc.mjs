import { topOf } from '../../src/format.js';
import { card, dstr, esc, scrollTable } from './page.mjs';

const NASB = 'Nickelodeon All-Star Brawl';
const NASB_NAME = /\bnickelodeon\s+all[-\s]+stars?[-\s]+brawl\b(?!\s+2\b)/i;

const isNasb = (event) => {
  const game = event.videogame;
  if (game?.id != null) return String(game.id) === '39281';
  return NASB_NAME.test(game?.displayName || event.name || '');
};

// results use the saved standings shape: { eventId, standings: [{ placement, name }] }
function miscBrackets(tournaments, results = []) {
  const winners = new Map();
  for (const result of results) {
    if (result.eventId == null || result.projected) continue;
    const first = (result.standings ?? []).filter((standing) => standing.placement === 1);
    if (first.length === 1 && first[0].name?.trim()) winners.set(String(result.eventId), first[0].name.trim());
  }

  const brackets = new Map();
  for (const tournament of tournaments) {
    for (const event of tournament.events ?? []) {
      if (event.id == null || !isNasb(event) || brackets.has(String(event.id))) continue;
      const entrants = Number.isInteger(event.numEntrants) && event.numEntrants >= 0 ? event.numEntrants : null;
      const winner = winners.get(String(event.id));
      brackets.set(String(event.id), {
        eventId: event.id,
        eventName: event.name ?? '',
        eventSlug: event.slug ?? null,
        game: NASB,
        tournamentId: tournament.id,
        tournamentName: tournament.name ?? '',
        tournamentSlug: tournament.slug ?? null,
        startAt: event.startAt ?? tournament.startAt ?? null,
        entrants,
        ...(winner ? { winner } : {}),
        status: winner ? 'Verified result' : entrants != null && entrants < 2 ? 'Fewer than 2 entrants listed' : 'Results not collected',
      });
    }
  }
  return [...brackets.values()].sort((a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity));
}

// the few numbers NASB has, from its own brackets and nothing else on the night. rows come from miscBrackets. a bracket
// with fewer than 2 entrants never ran, and only one with saved standings can name its players
function nasbStats(rows, results = [], foldId = (id) => id) {
  const played = rows.filter((row) => (row.entrants ?? 0) >= 2);
  const byEvent = new Map(played.map((row) => [String(row.eventId), row]));
  const people = new Map();
  for (const result of results) {
    const bracket = byEvent.get(String(result.eventId));
    if (!bracket || result.projected) continue;
    for (const standing of result.standings ?? []) {
      const player = standing.players?.[0];
      const key = player?.id != null ? String(foldId(player.id)) : 'name:' + standing.name;
      if (!people.has(key)) people.set(key, { id: key, tag: player?.tag ?? standing.name, wins: 0, podiums: 0, brackets: 0, won: [] });
      const person = people.get(key);
      person.brackets++;
      if (standing.placement <= 3) person.podiums++;
      if (standing.placement === 1) {
        person.wins++;
        person.won.push(bracket);
      }
    }
  }
  const board = [...people.values()].sort((a, b) => b.wins - a.wins || b.podiums - a.podiums || b.brackets - a.brackets || String(a.tag).localeCompare(String(b.tag)));
  const dates = played.map((row) => row.startAt).filter((at) => at != null);
  const biggestTied = topOf(played, (row) => row.entrants);
  return {
    played, listedOnly: rows.length - played.length, board, leaders: topOf(board.filter((person) => person.wins > 0), (person) => person.wins),
    entries: played.reduce((sum, row) => sum + row.entrants, 0),
    biggest: biggestTied[0] ?? null, biggestTied,
    first: dates.length ? Math.min(...dates) : null, last: dates.length ? Math.max(...dates) : null,
    withResults: played.filter((row) => row.winner).length,
  };
}

function nasbCard(stats) {
  const rows = stats.board.filter((p) => p.podiums > 0).map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.tag)}</td><td>${p.wins}</td><td>${p.podiums}</td><td>${p.brackets}</td></tr>`).join('');
  return card('nasb-stats', 'The numbers',
    `<p>${stats.played.length} bracket${stats.played.length === 1 ? '' : 's'} played, with ${stats.entries} entries, averaging ${stats.played.length ? (stats.entries / stats.played.length).toFixed(1) : 0} a bracket. `
    + `${stats.listedOnly} more ${stats.listedOnly === 1 ? 'was' : 'were'} listed with fewer than 2 entrants and never ran.</p>`
    + (rows ? `<h3>Top finishers</h3><p><small>From the ${stats.withResults} brackets with results saved. Top 3s include wins.</small></p>`
      + scrollTable('<th>#</th><th class="tx">Player</th><th>Wins</th><th>Top 3s</th><th>Brackets</th>', rows) : ''));
}

function miscCard(rows) {
  const verified = rows.filter((row) => row.winner).length;
  const nights = new Set(rows.map((row) => row.tournamentId)).size;
  const dates = rows.map((row) => row.startAt).filter((at) => at != null);
  const span = dates.length ? ` across ${nights} tournament${nights === 1 ? '' : 's'}, ${dstr(Math.min(...dates))} → ${dstr(Math.max(...dates))}` : '';
  const link = (slug, name) => slug ? `<a href="https://www.start.gg/${esc(slug)}">${esc(name)}</a>` : esc(name);
  const body = rows.map((row) => `<tr>`
    + `<td>${row.startAt == null ? 'Date not listed' : dstr(row.startAt)}</td>`
    + `<td>${link(row.tournamentSlug, row.tournamentName)}</td>`
    + `<td>${link(row.eventSlug, row.eventName)}</td>`
    + `<td>${esc(row.game)}</td>`
    + `<td>${row.entrants == null ? 'Not listed' : esc(row.entrants)}</td>`
    + `<td>${row.winner ? `Winner: ${esc(row.winner)}` : esc(row.status)}</td>`
    + `</tr>`).join('');
  return card('misc-brackets', 'NASB side brackets',
    '<p>These are the Nickelodeon All-Star Brawl (NASB) side brackets from UB club nights, including ones with no results saved. They only show up on this page and never count toward Ultimate or Melee.</p>'
    + `<p>${rows.length} bracket${rows.length === 1 ? '' : 's'} listed${span}, and ${verified} with results saved. Entrant counts are whoever signed up on start.gg, so they don't prove a bracket actually ran.</p>`
    + (rows.length ? scrollTable('<th>Date</th><th class="tx">Tournament</th><th class="tx">Bracket</th><th class="lo">Game</th><th class="lo">Entrants listed</th><th class="wr">Result</th>', body) : '<p>No saved NASB brackets listed.</p>'));
}

export { miscBrackets, miscCard, nasbStats, nasbCard };
