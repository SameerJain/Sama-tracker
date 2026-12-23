// who came and how often, from entrant lists
import { byPeriod, byStart, monthOf, yearOf } from './dates.mjs';
import { entrantIds } from './entrants.mjs';

// nights per player, once per row. rows: [{ entrants: [{ name, players: [{ id, tag }] }] }]
export function attendanceRanking(rows, winsById = {}) {
  const entered = {};
  for (const row of rows) for (const [id, tag] of entrantIds(row)) {
    entered[id] ??= { names: new Set(), events: 0 };
    entered[id].events++;
    entered[id].names.add(tag);
  }
  return Object.entries(entered).map(([id, player]) => {
    const names = [...player.names].sort((a, b) => b.length - a.length);
    return { id, tag: names[0], names, events: player.events, wins: winsById[id] ?? 0 };
  }).sort((a, b) => b.events - a.events || a.tag.localeCompare(b.tag));
}

// who came each night, one row per tournament: its ultimate bracket or off-week brackets, plus anyone in a melee event that
// night. someone in more than one is still there once, since every count here goes per row. melee rows only join a night
// already counted, so a club night that ran nothing but melee stays out. nightOf says which night a tournament id belongs
// to, for two tournaments that were one evening
export function nightsAttended(bracketRows, meleeRows = [], nightOf = (id) => id) {
  const nights = new Map();
  for (const row of bracketRows) {
    const key = nightOf(row.tournamentId);
    const night = nights.get(key);
    if (night) night.entrants.push(...row.entrants);
    else nights.set(key, { ...row, entrants: [...row.entrants] });
  }
  for (const row of meleeRows) nights.get(nightOf(row.tournamentId))?.entrants.push(...row.entrants);
  return [...nights.values()];
}

// each date's crowd. two tournaments on one date were one evening, like a club night with melee next door, and start.gg
// counts each on its own, so anyone on both entrant lists comes off once. the biggest one stands for the night
export function attendanceNights(tournaments, rows, dayOf) {
  const listed = Map.groupBy(rows, (row) => row.tournamentId);
  const peopleAt = (t) => [...new Set((listed.get(t.id) ?? []).flatMap((row) => [...entrantIds(row).keys()]))];
  return [...Map.groupBy(tournaments, (t) => dayOf(t.startAt)).values()].map((sameDay) => {
    if (sameDay.length === 1) return sameDay[0];
    const people = sameDay.flatMap(peopleAt);
    const twice = people.length - new Set(people).size;
    const main = sameDay.reduce((best, t) => ((t.numAttendees ?? 0) > (best.numAttendees ?? 0) ? t : best));
    const others = sameDay.filter((t) => t !== main).map((t) => t.name);
    const attendees = sameDay.reduce((sum, t) => sum + (t.numAttendees ?? 0), 0);
    return { ...main, name: [main.name, ...others].join(' + '), numAttendees: attendees - twice };
  }).sort(byStart);
}

// histogram sections come from the data: one per count up to 5, then wider bands that grow with the biggest attendance,
// the last ending at that max
export function histogramBuckets(maxEvents = 0) {
  const starts = [1, 2, 3, 4, 5, 6, 10, 15];
  let width = 10;
  if (maxEvents > 200) width = 20;
  if (maxEvents > 400) width = 50;
  for (let start = 20; start <= maxEvents; start += width) starts.push(start);
  return starts.filter((min) => min <= maxEvents).map((min, i, all) => {
    const max = all[i + 1] ? all[i + 1] - 1 : maxEvents;
    return { label: min === max ? String(min) : `${min}–${max}`, min, max };
  });
}

export function attendanceHistogram(entered) {
  const maxEvents = Math.max(0, ...entered.map((player) => player.events));
  return histogramBuckets(maxEvents).map((bucket) => ({
    ...bucket,
    players: entered.filter((player) => player.events >= bucket.min && player.events <= bucket.max).length,
  })).filter((bucket) => bucket.players > 0);
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
];

// average attendance by month, pooled over every year. all 12 come back, empty ones as null, since a school-year series
// goes quiet every summer and that's worth seeing
export function seasonality(tournaments) {
  return MONTHS.map((name, month) => {
    const nights = tournaments.filter((t) => monthOf(t.startAt) === month);
    const totalAttendees = nights.reduce((sum, t) => sum + (t.numAttendees ?? 0), 0);
    const avgAttendees = nights.length ? Math.round((totalAttendees / nights.length) * 10) / 10 : null;
    return { month, name, short: name.slice(0, 3), tournaments: nights.length, totalAttendees, avgAttendees };
  });
}

// how many at each event were there for a 1st time, a 2nd or more, and the same per year. startAtOf(row) says when a row was
export function attendanceFlow(rows, startAtOf) {
  const counts = {};
  const perYear = {};
  const perEvent = rows.toSorted((a, b) => startAtOf(a) - startAtOf(b)).map((row) => {
    const startAt = startAtOf(row);
    const event = {
      eventId: row.eventId ?? null, tournamentId: row.tournamentId ?? null, startAt,
      entrants: 0, first: 0, second: 0, returning: 0,
    };
    const year = perYear[yearOf(startAt)] ??= { year: yearOf(startAt), entrants: 0, first: 0, second: 0, returning: 0 };
    for (const id of entrantIds(row).keys()) {
      counts[id] = (counts[id] ?? 0) + 1;
      const visit = { 1: 'first', 2: 'second' }[counts[id]] ?? 'returning';
      for (const total of [event, year]) {
        total.entrants++;
        total[visit]++;
      }
    }
    return event;
  });
  return { counts, perEvent, perYear: Object.values(perYear) };
}

// how many players came back a 2nd, 3rd, 4th time. firstTimeRate is first-time entries over all of them, and each later
// stage is a share of the one before
export function returnRates(counts) {
  const events = Object.values(counts);
  const distinct = events.length;
  const totalEntries = events.reduce((sum, n) => sum + n, 0);
  // every 10 events past the first few, as far as the most devoted player has gone
  const tens = Array.from({ length: Math.floor(Math.max(0, ...events) / 10) }, (_, i) => (i + 1) * 10);
  const stages = [...new Set([1, 2, 3, 5, ...tens])].map((stage) => ({ stage, players: events.filter((n) => n >= stage).length }));
  return {
    distinct, totalEntries, firstTimeRate: totalEntries ? distinct / totalEntries : 0,
    stages: stages.map(({ stage, players }, i) => ({
      stage, players, pctOfFirst: distinct ? players / distinct : 0,
      conversion: stages[i - 1]?.players ? players / stages[i - 1].players : null,
    })),
  };
}

// running total of distinct players ever, from attendanceFlow's perEvent rows
export function cumulativePlayers(perEvent) {
  let total = 0;
  return perEvent.map((row) => {
    total += row.first;
    return { ...row, total, newPlayers: row.first };
  });
}

// who came back from one period to the next. new is a first event ever, retained also played the period before, back played
// earlier but skipped the last one, and lapsed played the last one but not this
export function retentionLists(rows, startAtOf, periodOf) {
  const ever = new Set();
  let last = new Set();
  return byPeriod(rows, (row) => periodOf(startAtOf(row))).map(([period, periodRows]) => {
    const active = new Set(periodRows.flatMap((row) => [...entrantIds(row).keys()]));
    const { fresh = [], retained = [], back = [] } = Object.groupBy(active, (id) => {
      if (!ever.has(id)) return 'fresh';
      return last.has(id) ? 'retained' : 'back';
    });
    const lapsed = [...last].filter((id) => !active.has(id));
    const row = { period, active: [...active], new: fresh, retained, back, lapsed, prevActive: last.size };
    for (const id of active) ever.add(id);
    last = active;
    return row;
  });
}

export function periodRetention(rows, startAtOf, periodOf) {
  return retentionLists(rows, startAtOf, periodOf).map((row) => ({
    period: row.period, active: row.active.length, new: row.new.length, retained: row.retained.length, back: row.back.length,
    lapsed: row.lapsed.length, prevActive: row.prevActive, retention: row.prevActive ? row.retained.length / row.prevActive : null,
  }));
}

const longest = (tags) => tags.filter(Boolean).sort((a, b) => b.length - a.length)[0];

// players entered in every series, combined. series: [{ slug, entered, winners }]. matched by start.gg player id, so a tag
// change doesn't split someone, and anyone without an id stays out
export function crossSeries(series) {
  const byId = {};
  for (const { slug, entered, winners } of series) {
    const winnerOf = new Map(winners.map((winner) => [winner.id, winner]));
    for (const { id, tag, names = [tag], events } of entered.filter((player) => !player.id.startsWith('name:'))) {
      const winner = winnerOf.get(id);
      const { wins, top8 } = winner ?? { wins: 0, top8: 0 };
      const player = byId[id] ??= { id, tag, names: new Set(), per: {}, series: 0, totalEvents: 0, totalWins: 0, totalTop8: 0 };
      player.per[slug] = { events, wins, top8 };
      player.series++;
      player.totalEvents += events;
      player.totalWins += wins;
      player.totalTop8 += top8;
      for (const name of [...names, ...(winner?.names ?? [])].filter(Boolean)) player.names.add(name);
      player.tag = longest([player.tag, tag, winner?.tag]);
    }
  }
  return Object.values(byId)
    .filter((player) => player.series === series.length)
    .map((player) => ({ ...player, names: [...player.names] }))
    .sort((a, b) => b.totalEvents - a.totalEvents || b.totalWins - a.totalWins || a.tag.localeCompare(b.tag));
}
