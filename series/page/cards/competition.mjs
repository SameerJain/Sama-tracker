// how players do against the field and each other: consistency, upsets, new champions and rivalries
import { count } from '../../../src/format.js';
import { isDoubles, entrantIds, standingId, winnerOf } from '../../stats/entrants.mjs';
import { firstTournamentWins, hasTop8 } from '../../stats/winners.mjs';
import { card, dateHtml, esc, filterInput, scrollTable } from '../page.mjs';
import { upsetTable } from './upsets.mjs';

// a game with few events can have nobody at the usual minimum, and a table of nobody says nothing
const MIN_EVENTS = 10;
const FEW_EVENTS = 3;

export function consistencyCard(page) {
  const { game, otherGame, offweekIds, top8Players, mainStandings, playedLists, tagOf, personLink, resultLink, opens, opensNew } = page;
  const steadyAt = (least) => top8Players.filter((player) => player.entered >= least && player.top8);
  const least = steadyAt(MIN_EVENTS).length ? MIN_EVENTS : FEW_EVENTS;
  const steady = steadyAt(least);
  if (!steady.length) return null;
  const label = 'Singles events entered';
  const lists = new Map(playedLists.map((row) => [row.eventId, entrantIds(row)]));
  const brackets = mainStandings.filter(hasTop8);
  const eventIds = brackets.map((row) => row.eventId).join(',');
  const rows = steady.map(({ id, tag, entered, top8, top8Rate }, i) => {
    const links = brackets.filter((row) => lists.get(row.eventId)?.has(id)).map((row) => resultLink(row));
    return `<tr><td>${i + 1}</td><td>${personLink(id, tag)}</td>`
      + `<td>${opensNew(`${label}:${id}:${eventIds}`, entered, { title: `${tagOf(id)} · ${label}`, links })}</td>`
      + `<td>${opens(`top8:${id}`, top8)}</td><td data-v="${top8Rate.toFixed(4)}">${Math.round(top8Rate * 100)}%</td></tr>`;
  });
  const title = offweekIds.size
    ? 'Consistency (top 8s per event entered, on and off weeks)'
    : `Consistency (${otherGame ? game : 'Ultimate Singles'} top 8s per event entered)`;
  const headers = '<th>#</th><th class="tx">Player</th><th>Events</th><th>Top 8s</th><th>Top-8 rate</th>';
  return {
    id: 'form', label: 'Consistency',
    html: card('form', title, `<h3>Most consistent (${least}+ events entered)</h3>${filterInput('form-q', 'form-tbl', 'Search players…')}`
      + scrollTable(headers, rows.join('\n'), { id: 'form-tbl' }), '#54a24b'),
  };
}

export function upsetsCard({ game, mainStandings, favouriteResults, globalUpsets, personLink, setUrl, resultLink }) {
  if (!favouriteResults.length) return null;
  const wonBy = (id, startAt) => mainStandings.find((row) => row.startAt === startAt && winnerOf(row) && standingId(winnerOf(row)) === id);
  const rows = firstTournamentWins(mainStandings).map(({ id, tag, startAt }) =>
    `<tr><td><a href="${esc(resultLink(wonBy(id, startAt)).u)}">${dateHtml(startAt)}</a></td><td>${personLink(id, tag)}</td></tr>`);
  return {
    id: 'upsets', label: 'Upsets',
    html: card('upsets', 'Upsets and new champions',
      `<h3>Notable upsets</h3>${upsetTable(globalUpsets, { game, setUrl, nameOf: personLink })}`
      + `<h3>First tournament wins</h3>${scrollTable('<th>Date</th><th class="tx">Champion</th>', rows.join('\n'))}`, '#e45756'),
  };
}

const pairKey = (...ids) => ids.map(String).sort().join('|');

// the sets behind each pair's record, newest first, each linked to its bracket on start.gg
function setsByPair({ charRows, tagOf, eventSlug, resultLink }) {
  const sets = charRows.flatMap((row) => row.sets
    .filter((set) => !isDoubles(set) && !set.dq)
    .map((set) => {
      const [winner, loser] = [set.wPlayers[0], set.lPlayers[0]];
      const hasScore = [set.wScore, set.lScore].every((score) => Number.isInteger(score) && score >= 0);
      const { d, u } = resultLink(row);
      return {
        pair: pairKey(winner.id, loser.id), at: row.startAt, id: eventSlug(row.eventId) ? set.id : null,
        link: { n: esc(row.tournamentName ?? row.eventName), d, u },
        text: esc(`${tagOf(winner.id, winner.tag)} won${hasScore ? ` ${set.wScore}–${set.lScore}` : ''}`),
      };
    }));
  return Map.groupBy(sets.toSorted((a, b) => b.at - a.at), (set) => set.pair);
}

// the ten pairs who've played the most completed 1v1 singles sets
export function rivalriesCard(page) {
  const { rivalries, tagOf, opensNew } = page;
  if (!rivalries.length) return null;
  const pairs = rivalries.filter((pair) => pair.sets >= 2).slice(0, 10);
  const setsOf = setsByPair(page);
  const rows = pairs.map(({ a, b, sets, aSets, bSets, aGames, bGames, scoredSets, last }, i) => {
    const names = `${tagOf(a.id, a.tag)} vs ${tagOf(b.id, b.tag)}`;
    const popup = { title: `${names} · ${count(sets, 'set')}`, sets: setsOf.get(pairKey(a.id, b.id)) };
    // there are only games for sets the TO gave a score, so a pair with none shows a dash
    const games = scoredSets ? `<td data-v="${aGames - bGames}">${aGames}–${bGames}</td>` : '<td data-v="0">–</td>';
    return `<tr><td>${i + 1}</td><td>${esc(names)}</td><td>${opensNew(`h2h:rivals-tbl:${a.id}|${b.id}`, sets, popup)}</td>`
      + `<td data-v="${aSets - bSets}">${aSets}–${bSets}</td>${games}<td>${dateHtml(last)}</td></tr>`;
  });
  const headers = '<th>#</th><th class="tx">Players</th><th>Sets</th><th>Sets won</th><th>Games won</th><th class="lo">Last met</th>';
  return {
    id: 'rivals', label: 'Most played H2Hs',
    html: card('rivals', `Top ${pairs.length} most played Head-to-Heads`,
      scrollTable(headers, rows.join('\n'), { full: true, id: 'rivals-tbl' }), '#f28e2b'),
  };
}
