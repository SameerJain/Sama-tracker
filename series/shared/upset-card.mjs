import { esc, dstr, scrollTable } from './page.mjs';

const MOST = 10;
// a set has to be a real upset to earn a place, so a view without ten worth showing just shows fewer
const UNDER = 0.3;

export function upsetTable(report, { game = 'Ultimate', nameOf = (id, tag) => esc(tag), setUrl = () => null } = {}) {
  if (!report) return '<p>No global-history snapshot is saved for this view yet.</p>';
  // ranked by pregame chance, lowest first
  const ranked = report.top.filter((r) => r.game === game)
    .map((r) => ({ ...r, pregame: r.botPrediction ? r.botPrediction.probability : null }))
    .filter((r) => r.pregame != null && r.pregame < UNDER)
    .sort((a, b) => a.pregame - b.pregame || a.completedAt - b.completedAt || String(a.setId).localeCompare(String(b.setId)));
  if (!ranked.length) return '<p>No upsets to show here yet.</p>';
  const rows = ranked.slice(0, MOST).map((r, i) => {
    const set = setUrl(r.eventId, r.setId);
    return `<tr><td>${i + 1}</td><td>${set ? `<a href="${esc(set)}">${dstr(r.completedAt)}</a>` : dstr(r.completedAt)}${r.tournamentName ? `<br><small>${esc(r.tournamentName)}</small>` : ''}</td>`
      + `<td>${nameOf(r.winner.playerId, r.winner.tag)}</td>`
      + `<td>${nameOf(r.loser.playerId, r.loser.tag)}</td></tr>`;
  }).join('');
  return `<p><small>The biggest upsets out of ${report.coverage.evaluated.toLocaleString('en-US')} singles sets, lowest first.</small></p>`
    + scrollTable('<th>#</th><th>Date / set source</th><th class="tx">Winner</th><th class="tx">Opponent</th>', rows);
}
