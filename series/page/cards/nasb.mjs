// the NASB page's own two cards: its numbers and its list of brackets
import { count } from '../../../src/format.js';
import { dstr } from '../../stats/dates.mjs';
import { card, esc, scrollTable, startggLink } from '../page.mjs';

export function nasbCard({ played, board, listedOnly, entries, withResults }) {
  const rows = board.filter((person) => person.podiums > 0).map((person, i) =>
    `<tr><td>${i + 1}</td><td>${esc(person.tag)}</td><td>${person.wins}</td><td>${person.podiums}</td><td>${person.brackets}</td></tr>`);
  return card('nasb-stats', 'The numbers',
    `<p>${count(played.length, 'bracket')} played, with ${entries} entries, averaging ${(entries / played.length).toFixed(1)} a bracket. `
    + `${listedOnly} more ${listedOnly === 1 ? 'was' : 'were'} listed with fewer than 2 entrants and never ran.</p>`
    + `<h3>Top finishers</h3><p><small>From the ${withResults} brackets with results saved. Top 3s include wins.</small></p>`
    + scrollTable('<th>#</th><th class="tx">Player</th><th>Wins</th><th>Top 3s</th><th>Brackets</th>', rows.join('')));
}

const HEADERS = '<th>Date</th><th class="tx">Tournament</th><th class="tx">Bracket</th><th class="lo">Game</th>'
  + '<th class="lo">Entrants listed</th><th class="wr">Result</th>';

export function miscCard(rows) {
  const nights = new Set(rows.map((row) => row.tournamentId)).size;
  const body = rows.map((row) => `<tr><td>${dstr(row.startAt)}</td>`
    + `<td>${startggLink(row.tournamentSlug, row.tournamentName)}</td><td>${startggLink(row.eventSlug, row.eventName)}</td>`
    + `<td>${esc(row.game)}</td><td>${row.entrants ?? 'Not listed'}</td>`
    + `<td>${row.winner ? `Winner: ${esc(row.winner)}` : row.status}</td></tr>`);
  return card('misc-brackets', 'NASB side brackets',
    '<p>These are the Nickelodeon All-Star Brawl (NASB) side brackets from UB club events, including ones with no results saved. '
    + 'They only show up on this page and never count toward Ultimate or Melee.</p>'
    + `<p>${count(rows.length, 'bracket')} listed across ${count(nights, 'tournament')}, `
    + `${dstr(rows[0].startAt)} → ${dstr(rows.at(-1).startAt)}, and ${rows.filter((row) => row.winner).length} with results saved. `
    + "Entrant counts are whoever signed up on start.gg, so they don't prove a bracket actually ran.</p>"
    + scrollTable(HEADERS, body.join('')));
}
