// who keeps coming: most events, return visits, retention and the people who play in both series
import { count, ordinal } from '../../../src/format.js';
import { BOTH_SERIES } from '../../configs.mjs';
import { retentionLists } from '../../stats/attendance.mjs';
import { entrantIds, inTop8, standingId } from '../../stats/entrants.mjs';
import { attendedBars, histogramBars, newcomerBars } from '../bars.mjs';
import { barList, foldedBars, growthLine, wideAndNarrow } from '../charts.mjs';
import { nightLink } from '../links.mjs';
import { aboutCount, card, esc, filterInput, fold, scrollTable } from '../page.mjs';

const tenths = (share) => `${(Math.round(share * 1000) / 10).toFixed(1)}%`;

export function attendedCard(page) {
  const { game, otherGame, folder, offweekIds, entered, attendanceRows, people, opens } = page;
  // up to three aliases, and an ellipsis when there are more
  const aliases = ({ id, names }) => {
    const shown = people.shownAliases.get(id) ?? names;
    return esc(shown.slice(0, 3).join(' / ')) + (shown.length > 3 ? '…' : '');
  };
  const rows = entered.map((player, i) => `<tr data-events="${player.events}"><td>${i + 1}</td>`
    + `<td>${people.personLink(player.id, player.tag)}</td><td>${opens(`e:${player.id}`, player.events)}</td>`
    + `<td>${aliases(player)}</td></tr>`);
  const bars = attendedBars(page);
  const chart = (shown) => foldedBars(shown, { labelW: 170 });
  const both = `Ultimate and Melee events${offweekIds.size ? ' + off-week brackets' : ''}`;
  const from = otherGame || folder ? `${game} events` : both;
  return {
    id: 'attended', label: 'Most events',
    html: card('attended', `Most events attended (${from}, ${attendanceRows.length} events with entrant lists)`,
      '<p><small>Click a bar to see every tournament that person came to. '
      + 'Playing more than one bracket on the same day counts once.</small></p>'
      + '<p><label><input type="checkbox" id="fewtoggle"> hide players with 1–2 events</label></p>'
      + `<div class="scroll" id="attp-all">${chart(bars)}</div>`
      + `<div class="scroll" id="attp-regular" style="display:none">${chart(bars.filter((bar) => bar.value >= 3))}</div>`
      + filterInput('attended-q', 'attended-tbl', 'Search players…')
      + scrollTable('<th>#</th><th class="tx">Player</th><th>Events</th><th class="lo">Aliases</th>', rows.join('\n'),
        { id: 'attended-tbl' })),
  };
}

// everyone in each bar of the histogram, most events first
function addHistogramPopups({ histogram, entered, addPopup, personAndEvents }) {
  for (const [i, { label, min, max }] of histogram.entries()) {
    const players = entered.filter(({ events }) => events >= min && events <= max);
    addPopup(`h:${i}`, {
      title: `Players with ${label} ${label === '1' ? 'event' : 'events'} (${players.length})`,
      items: players.map(({ id, tag }) => personAndEvents(id, tag)),
    });
  }
}

// everyone who played their first event in each year
function addNewcomerPopups({ attendanceRows, startAtOf, period, tagOf, addPopup, personAndEvents }) {
  for (const { period: year, new: ids } of retentionLists(attendanceRows, startAtOf, period.of)) {
    const newcomers = ids.map((id) => ({ id, tag: tagOf(id) })).sort((a, b) => a.tag.localeCompare(b.tag));
    addPopup(`nw:${period.label(year)}`, {
      title: `Newcomers ${period.label(year)} · ${count(ids.length, 'player')}`,
      items: newcomers.map(({ id, tag }) => personAndEvents(id, tag)),
    });
  }
}

function returnTables({ rates, flow, newcomers, opens, opensNew, nameOf }) {
  const reached = (stage, players) => {
    const who = Object.entries(flow.counts).filter(([, events]) => events >= stage)
      .sort(([idA, a], [idB, b]) => b - a || nameOf(idA).localeCompare(nameOf(idB)));
    return opensNew(`reached:${stage}`, players, {
      title: `Reached a ${ordinal(stage)} event · ${count(players, 'player')}`,
      items: who.map(([id, events]) => `${esc(nameOf(id))} · ${count(events, 'event')}`),
    });
  };
  // as far as anyone has gone, however many events that is
  const stages = rates.stages.filter(({ players }) => players).map(({ stage, players, pctOfFirst, conversion }) =>
    `<tr><td>${ordinal(stage)} event</td><td>${reached(stage, players)}</td><td>${tenths(pctOfFirst)}</td>`
    + `<td>${conversion == null ? '—' : tenths(conversion)}</td></tr>`);
  // each count next to its share of that year's entries
  const years = newcomers.map(({ year, entrants, first, second, returning }) => {
    const cells = [[opens(`nw:${year}`, first), first], [second, second], [returning, returning]]
      .map(([shown, entries]) => `<td>${shown}</td><td>${tenths(entrants ? entries / entrants : 0)}</td>`);
    return `<tr><td>${year}</td><td>${entrants}</td>${cells.join('')}</tr>`;
  });
  return '<h3>Return rates</h3><p><small>Conversion is how many from the row above made it to this row.</small></p>'
    + scrollTable('<th>Reached</th><th>Players</th><th>% of first-timers</th><th>Conversion</th>', stages.join('\n'))
    + '<h3>First-time and second-time entries by year</h3>'
    + scrollTable('<th>Year</th><th>Entries</th><th class="lo">First-time</th><th>First-time rate</th><th class="lo">Second-time</th>'
      + '<th>Second-time rate</th><th class="lo">3rd+</th><th>3rd+ rate</th>', years.join('\n'));
}

export function returnsCard(page) {
  const { rates, growth, newcomers, whole } = page;
  addHistogramPopups(page);
  addNewcomerPopups(page);
  const cameBack = (stage) => tenths(rates.stages.find((each) => each.stage === stage).conversion);
  const who = whole ? 'players at on-week and off-week events' : 'unique lifetime players';
  return {
    id: 'returns', label: 'Return visits',
    html: card('returns', `Growth and return rates (${aboutCount(rates.distinct)} ${who})`,
      `<p><b>${cameBack(2)}</b> of first-timers came back for a 2nd event, and <b>${cameBack(3)}</b> of those came back for a 3rd.</p>`
      + '<h3>Cumulative unique players</h3><p><small>Click a dot for its date and how many different people had played by then. '
      + 'It only goes up, since each event adds its first-timers.</small></p>'
      + `<div class="scroll">${wideAndNarrow(growthLine(growth), growthLine(growth, { width: 380, compact: true }))}</div>`
      + '<h3>Newcomers per year</h3><p><small>Click a bar to see who played their first event that year.</small></p>'
      + `<div class="scroll">${barList(newcomerBars(newcomers), { labelW: 50 })}</div>`
      + '<h3>Events attended</h3><p><small>How many people came to each number of events. Click a bar to see who.</small></p>'
      + `<div class="scroll">${barList(histogramBars(page), { labelW: 90 })}</div>`
      + fold('Show the return rate tables', returnTables(page)), '#9467bd'),
  };
}

const KEPT = { active: 'Active', new: 'New', retained: 'Kept', back: 'Back', lapsed: 'Lapsed' };

// who stayed from one year to the next
export function retentionCard({ retention, attendanceRows, startAtOf, period, yearWord, opensPeople }) {
  const now = period.of(Date.now() / 1000);
  const whole = (share) => `${Math.round(share * 100)}%`;
  const lists = new Map(retentionLists(attendanceRows, startAtOf, period.of).map((row) => [row.period, row]));
  const rows = retention.map((row) => {
    const year = period.label(row.period);
    const cells = Object.entries(KEPT).map(([field, label]) => {
      const title = `${year} · ${label} · ${count(row[field], 'player')}`;
      return `<td>${opensPeople(`ret:${field}:${row.period}`, row[field], title, lists.get(row.period)[field])}</td>`;
    });
    const rate = row.retention == null ? '<td data-v="">—</td>' : `<td data-v="${row.retention.toFixed(4)}">${whole(row.retention)}</td>`;
    return `<tr><td>${year}${row.period === now ? ' <small>so far</small>' : ''}</td>${cells.join('')}${rate}</tr>`;
  });
  // the last year that's over, unless every year with a rate is the running one
  const rated = retention.filter((row) => row.retention != null).reverse();
  const last = rated.find((row) => row.period !== now) ?? rated[0];
  const before = last && period.label(retention[retention.indexOf(last) - 1].period);
  const kept = last ? `<p class="stat">Of the ${last.prevActive} players in ${before}, `
    + `<b>${last.retained} (${whole(last.retention)})</b> played again in ${period.label(last.period)}.</p>` : '';
  const headers = '<th class="wr">Year</th><th>Active</th><th>New</th><th>Kept</th><th class="lo">Back</th><th>Lapsed</th>'
    + '<th>Retention</th>';
  const table = scrollTable(headers, rows.join('\n'));
  return {
    id: 'churn', label: 'Retention',
    html: card('churn', `Retention and churn by ${yearWord}`, kept + fold('Show every year', table), '#72b7b2'),
  };
}

const KINDS = { events: 'event', wins: 'win', top8: 'top 8' };
const OWN_KEYS = { events: 'e', wins: 'p1', top8: 'top8' };

// this series' numbers open the lists it already has. the others' lists get built here, only for the people in both
function addOtherSeriesPopups({ inBothSeries, otherSeries, allSeries, resultLink, addPopup }) {
  for (const { slug, tournaments, entrantRows, standings } of otherSeries) {
    const nights = new Map(tournaments.map((t) => [t.id, t]));
    const found = [
      ...entrantRows.flatMap((row) => [...entrantIds(row).keys()]
        .map((id) => ({ key: `events:${id}`, link: nightLink(nights.get(row.tournamentId)) }))),
      ...standings.flatMap((row) => row.standings.filter(inTop8).flatMap((standing) => {
        const link = resultLink({ ...row, tournamentName: row.tournamentName ?? nights.get(row.tournamentId).name }, standing.placement);
        return (standing.placement === 1 ? ['top8', 'wins'] : ['top8']).map((kind) => ({ key: `${kind}:${standingId(standing)}`, link }));
      })),
    ];
    const links = Map.groupBy(found, ({ key }) => key);
    const { label } = allSeries.find((each) => each.slug === slug);
    for (const { id, tag } of inBothSeries) for (const [kind, word] of Object.entries(KINDS)) {
      const own = links.get(`${kind}:${id}`)?.map(({ link }) => link);
      if (own) addPopup(`x:${slug}:${kind}:${id}`, { title: `${tag} · ${label} · ${count(own.length, word)}`, links: own });
    }
  }
}

export function bothSeriesCard(page) {
  const { slug, otherGame, inBothSeries, allSeries, people, opens, opensNew } = page;
  // a melee page counts melee people only, so it gets no both-series card, like UB's
  if (!inBothSeries.length || otherGame) return null;
  addOtherSeriesPopups(page);
  const keyOf = (series, kind, id) => (series.slug === slug ? `${OWN_KEYS[kind]}:${id}` : `x:${series.slug}:${kind}:${id}`);
  // a total reads the same lists as the series next to it, so its numbers can't disagree with theirs
  const total = ({ id, tag }, kind, value) => (value ? opensNew(`xt:${kind}:${id}`, value, {
    title: `${tag} · both series · ${count(value, KINDS[kind])}`, from: allSeries.map((series) => keyOf(series, kind, id)),
  }) : '0');
  const rows = inBothSeries.map((player, i) => {
    const each = allSeries.map((series) => `<td>${opens(keyOf(series, 'events', player.id), player.per[series.slug].events)}</td>`);
    return `<tr><td>${i + 1}</td><td>${people.personLink(player.id, player.tag)}</td>`
      + `<td>${total(player, 'events', player.totalEvents)}</td>${each.join('')}`
      + `<td>${total(player, 'wins', player.totalWins)}</td><td>${total(player, 'top8', player.totalTop8)}</td></tr>`;
  });
  const headers = '<th>#</th><th class="tx">Player</th><th>Total events</th>'
    + allSeries.map(({ label }) => `<th>${esc(label)} events</th>`).join('')
    + '<th>Total wins</th><th class="lo">Total top 8s</th>';
  return {
    id: 'cross', label: 'Both series',
    html: card('cross', `Buffalo overall: plays both series (${inBothSeries.length} players)`,
      `<p><small>Everyone who's played both ${esc(BOTH_SERIES)}, matched by start.gg account.</small></p>`
      + filterInput('cross-q', 'cross-tbl', 'Search players…') + scrollTable(headers, rows.join('\n'), { id: 'cross-tbl' }), '#e45756'),
  };
}
