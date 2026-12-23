// the biggest upsets, from what each set's odds were going in
import { dstr } from '../../stats/dates.mjs';
import { esc, scrollTable } from '../page.mjs';

const MOST = 10;
// a set has to be a real upset to earn a place, so a view without ten worth showing just shows fewer
const UNDER = 0.3;

export function upsetTable(report, { game = 'Ultimate', nameOf = (id, tag) => esc(tag), setUrl = () => null } = {}) {
  if (!report) return '<p>No global-history snapshot is saved for this view yet.</p>';
  const chance = (set) => set.botPrediction?.probability ?? 1;
  const upsets = report.top
    .filter((set) => set.game === game && chance(set) < UNDER)
    .sort((a, b) => chance(a) - chance(b) || a.completedAt - b.completedAt || String(a.setId).localeCompare(String(b.setId)))
    .slice(0, MOST);
  if (!upsets.length) return '<p>No upsets to show here yet.</p>';
  const rows = upsets.map(({ eventId, setId, startAt, completedAt, tournamentName, winner, loser }, i) => {
    const url = setUrl(eventId, setId);
    // the night it happened, the date the rest of the page has, not when a late set got reported
    const date = dstr(startAt ?? completedAt);
    const source = (url ? `<a href="${esc(url)}">${date}</a>` : date) + (tournamentName ? `<br><small>${esc(tournamentName)}</small>` : '');
    return `<tr><td>${i + 1}</td><td>${source}</td>`
      + `<td>${nameOf(winner.playerId, winner.tag)}</td><td>${nameOf(loser.playerId, loser.tag)}</td></tr>`;
  });
  const headers = '<th>#</th><th class="wr">Date / set source</th><th class="tx">Winner</th><th class="tx">Opponent</th>';
  return scrollTable(headers, rows.join(''));
}
