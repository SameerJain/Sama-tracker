// who has won the most, with every account they've won on
import { count } from '../../../src/format.js';
import { winnerBars } from '../bars.mjs';
import { barList, foldedBars } from '../charts.mjs';
import { card, charHead, dateHtml, esc, filterInput, scrollTable, startggLink } from '../page.mjs';
import { byStart, dstr } from '../../stats/dates.mjs';

// one account's part of a merged person's popup: its wins, or where it played if it has none
function accountItems({ id, tag }, { accounts, people, startOf, nightOf }) {
  const won = accounts.wins.get(id) ?? [];
  const nights = won.length ? won
    : [...accounts.nights.get(id)].map((tournamentId) => ({ tournamentId, startAt: startOf.get(tournamentId) }));
  const heading = `${people.accountLink(id, tag)} · ${count(won.length, 'tournament win')}${won.length ? '' : ' · appearances below'}`;
  return [heading, ...nights.toSorted(byStart).map(({ tournamentId, startAt }) => {
    const { slug, name } = nightOf({ tournamentId });
    return `<div style="margin-left:14px">${startggLink(slug, name)} <small>${dateHtml(startAt)}</small></div>`;
  })];
}

// the winner's name goes to start.gg: one link for one account, or a popup listing each account when early start.gg days
// split them across several. slugs come from player-slugs.json, filled by series/backfill/slugs.mjs, and ids with no
// account behind them stay plain
function winnerName({ id, tag }, page) {
  const { accounts, people, addPopup } = page;
  const others = people.accountsOf(id).filter((each) => accounts.nights.has(each));
  if (!others.length) return people.personLink(id, tag);
  const everyAccount = [{ id, tag }, ...others.map((each) => ({ id: each, tag: accounts.wins.get(each)?.[0].tag ?? tag }))]
    .filter((account) => accounts.nights.has(account.id));
  const wins = everyAccount.reduce((sum, account) => sum + (accounts.wins.get(account.id)?.length ?? 0), 0);
  addPopup(`pa:${id}`, {
    title: `${tag} · ${count(wins, 'tournament win')} across ${everyAccount.length} accounts`,
    items: everyAccount.flatMap((account) => accountItems(account, page)),
  });
  return `<span class="clickable" style="cursor:pointer" data-k="pa:${id}" title="several start.gg accounts, click to choose">`
    + `${esc(tag)} <small>(${everyAccount.length} accounts)</small></span>`;
}

function winnersTable(page) {
  const { game, winners, opens } = page;
  const rows = winners.map((winner, i) => {
    const { id, wins, seconds, thirds, fourths, fifths, sevenths, top8, sig } = winner;
    const places = Object.entries({ 1: wins, 2: seconds, 3: thirds, 4: fourths, 5: fifths, 7: sevenths });
    const character = sig ? `${opens(`c:${sig[0]}`, `${sig[0]} (${sig[1]})`)} ${charHead(game, sig[0])}` : '';
    return `<tr><td>${i + 1}</td><td>${winnerName(winner, page)}</td>`
      + places.map(([place, times]) => `<td>${opens(`p${place}:${id}`, times)}</td>`).join('')
      + `<td>${opens(`top8:${id}`, top8)}</td><td>${character}</td></tr>`;
  });
  const headers = '<th>#</th><th class="tx">Player</th><th>1st</th><th class="lo">2nd</th><th class="lo">3rd</th><th class="lo">4th</th>'
    + '<th class="lo">5th</th><th class="lo">7th</th><th>Top 8s</th><th class="wr">Most used character</th>';
  return scrollTable(headers, rows.join('\n'), { id: 'winners-tbl' });
}

function streakRows({ streaks, mainStandings, people, nightOf, runLink, opensNew }) {
  return streaks.map(({ pid, tag, n, from, to }, i) => {
    const won = mainStandings.filter((row) => row.startAt >= from && row.startAt <= to
      && row.standings.some(({ placement, players }) => placement === 1 && String(players[0].id) === pid));
    const popup = { title: `${tag} · streak of ${n} (${dstr(from)} → ${dstr(to)})`, links: won.map((row) => runLink(nightOf(row))) };
    // each date stays whole when the span wraps on a phone
    return `<tr><td>${people.personLink(pid, tag)}</td><td>${opensNew(`s:${i}`, n, popup)}</td>`
      + `<td><span class="nw">${dateHtml(from)}</span> → <span class="nw">${dateHtml(to)}</span></td></tr>`;
  });
}

export function winnersCard(page) {
  const { game, winners, streaks, shownDoubles, offweekIds } = page;
  const streakBars = streaks.map(({ tag, n }, i) => ({ label: tag, value: n, color: '#54a24b', key: `s:${i}` }));
  return {
    id: 'winners', label: 'Winners',
    html: card('winners', `Most ${offweekIds.size ? 'wins, on and off weeks' : `${game} wins`} (by start.gg player id, all aliases merged)`,
      `<p><small>${shownDoubles.length ? 'Singles only. Doubles wins and team records have their own section. ' : ''}`
      + 'Click a bar to see the tournaments. Top 8s can be more than the columns add up to, '
      + 'since a bracket can end with a 6th or 8th place.</small></p>'
      + `<div class="scroll">${foldedBars(winnerBars(winners), { labelW: 170 })}</div>`
      + `<h3>Longest win streaks (consecutive tournaments)</h3><div class="scroll">${barList(streakBars, { labelW: 170 })}</div>`
      + scrollTable('<th class="tx">Player</th><th>Streak</th><th class="wr">Span</th>', streakRows(page).join('\n'))
      + filterInput('winners-q', 'winners-tbl', 'Search players…') + winnersTable(page), '#4c78a8'),
  };
}
