import { esc, dstr, scrollTable } from './page.mjs';

const SHOWN = 10, MOST = 25;
// past the first ten a set has to be a real upset to earn a place, and an arrow that opens a row or two isn't worth having
const NOTABLE_UNDER = 0.3, MIN_MORE = 3;

export function upsetTable(report, { game = 'Ultimate', nameOf = (id, tag) => esc(tag), setUrl = () => null } = {}) {
  if (!report) return '<p>No global-history snapshot is saved for this view yet.</p>';
  // ranked by pregame chance, lowest first: only sets where the prediction gave the winner less than half a chance
  const ranked = report.top.filter((r) => r.game === game)
    .map((r) => ({ ...r, pregame: r.botPrediction ? r.botPrediction.probability : null }))
    .filter((r) => r.pregame != null && r.pregame < 0.5)
    .sort((a, b) => a.pregame - b.pregame || a.completedAt - b.completedAt || String(a.setId).localeCompare(String(b.setId)));
  if (!ranked.length) return '<p>No upsets to show here yet.</p>';
  const notable = ranked.slice(SHOWN, MOST).filter((r) => r.pregame < NOTABLE_UNDER);
  const more = notable.length >= MIN_MORE ? notable : [];
  const rows = [...ranked.slice(0, SHOWN), ...more].map((r, i) => {
    const set = setUrl(r.eventId, r.setId);
    const record = (p) => `${p.record.wins}–${p.record.losses}`;
    return `<tr${i >= SHOWN ? ' class="upset-more"' : ''}><td>${i + 1}</td><td>${set ? `<a href="${esc(set)}">${dstr(r.completedAt)}</a>` : dstr(r.completedAt)}${r.tournamentName ? `<br><small>${esc(r.tournamentName)}</small>` : ''}</td>`
      + `<td>${nameOf(r.winner.playerId, r.winner.tag)}<br><small>${record(r.winner)}</small></td>`
      + `<td>${nameOf(r.loser.playerId, r.loser.tag)}<br><small>${record(r.loser)}</small></td>`
      + `<td>${r.h2h.wins}–${r.h2h.losses}</td><td>${(r.pregame * 100).toFixed(1)}%</td></tr>`;
  }).join('');
  // an attribute handler, since the hub puts this in with innerHTML and a script tag there wouldn't run
  const arrow = more.length
    ? `<button type="button" class="showmore" aria-expanded="false" onclick="this.setAttribute('aria-expanded',this.closest('.upsetlist').classList.toggle('open'))"><span class="more-closed">▸ Show ${more.length} more</span><span class="more-open">▾ Show fewer</span></button>`
    : '';
  return `<p><small>The lowest pregame chances out of ${report.coverage.evaluated.toLocaleString('en-US')} singles sets, lowest first. Records and head-to-heads are from before that set.</small></p>`
    + `<div class="upsetlist">${scrollTable('<th>#</th><th>Date / set source</th><th class="tx">Winner · prior record</th><th class="tx">Loser · prior record</th><th>Prior H2H</th><th class="wr">Pregame prediction</th>', rows)}${arrow}</div>`;
}
