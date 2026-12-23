// the downloads in a site's data/ folder. a .csv gets rows, anything else goes out as json
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { MAIN_BRACKET_RE } from '../shared/brackets.mjs';
import { writeAtomic } from '../shared/files.mjs';
import { wilson } from '../stats/characters.mjs';
import { dstr } from '../stats/dates.mjs';
import { REDEMPTION_RE } from './load.mjs';
import { csv } from './page.mjs';
import { winnersFromStandings } from '../stats/winners.mjs';

const urlOf = (slug) => `https://www.start.gg/${slug}`;
// percentages to one decimal, the way every download has them
const tenths = (share) => Math.round(share * 1000) / 10;
const percent = (share) => `${tenths(share).toFixed(1)}%`;

const tournamentFiles = ({ tournaments, entrantsOf, winnerOfNight, bracketWinner }) => ({
  'tournaments.json': tournaments.map((t) => ({
    id: t.id, name: t.name, slug: t.slug, url: urlOf(t.slug), date: dstr(t.startAt), startAt: t.startAt,
    attendees: t.numAttendees, ultimateEntrants: entrantsOf.get(t.id) ?? null, winner: winnerOfNight.get(t.id) ?? null,
    ultimateWinner: bracketWinner(t.id, MAIN_BRACKET_RE),
    redemptionWinner: bracketWinner(t.id, REDEMPTION_RE),
    meleeWinner: bracketWinner(t.id, /melee/i),
  })),
  'tournaments.csv': [
    ['id', 'date', 'name', 'attendees', 'ultimate_entrants', 'winner_tag', 'url'],
    ...tournaments.map((t) => [
      t.id, dstr(t.startAt), t.name, t.numAttendees, entrantsOf.get(t.id), winnerOfNight.get(t.id)?.tag, urlOf(t.slug),
    ]),
  ],
});

const winnerFiles = ({ winners }) => ({
  'winners.json': winners.map((w) => ({
    id: w.id, tag: w.tag, aliases: w.names,
    wins: w.wins, seconds: w.seconds, thirds: w.thirds, fourths: w.fourths, fifths: w.fifths, sevenths: w.sevenths, top8: w.top8,
    mostUsedCharacter: w.sig ? { name: w.sig[0], games: w.sig[1] } : null, first: dstr(w.firstDate), last: dstr(w.lastDate),
  })),
  'winners.csv': [
    ['player_id', 'tag', 'wins', '2nd', '3rd', '4th', '5th', '7th', 'top8', 'most_used_character', 'aliases'],
    ...winners.map((w) => [
      w.id, w.tag, w.wins, w.seconds, w.thirds, w.fourths, w.fifths, w.sevenths, w.top8,
      w.sig ? `${w.sig[0]} (${w.sig[1]})` : '', w.names.join(' | '),
    ]),
  ],
});

const matchupRows = ({ matchups: { chars, cells } }) => chars.flatMap((character) => chars
  .filter((opponent) => opponent !== character && cells[character]?.[opponent])
  .map((opponent) => {
    const { games, wins, winrate } = cells[character][opponent];
    return { character, opponent, games, wins, winrate: tenths(winrate) };
  }));

const chartFiles = (page) => ({
  'charts-data.json': {
    attendance: page.nights,
    winners: page.winners.filter((w) => w.wins),
    characters: page.characters,
    editionsPerYear: page.calendarYears.map(({ played, champions, best, ...year }) => year),
    largest: { ...page.biggest[0], url: urlOf(page.biggest[0].slug) },
    streaks: page.streaks,
    meleeTop: page.meleeWinners,
    entered: page.entered.map((player) => ({ ...player, ultWins: player.wins })),
    attendanceHistogram: page.histogram,
    returnRates: page.rates,
    seasonality: page.season,
    newcomersByYear: page.flow.perYear,
    cumulativePlayers: page.growth.map(({ date, startAt, newPlayers, total }) => ({ date, startAt, newPlayers, distinctEver: total })),
    matchups: { characters: page.matchups.chars, rows: matchupRows(page) },
    crossSeries: page.inBothSeries,
    redemption: page.redemptionWinners.filter((w) => w.wins).map(({ tag, wins, top8, ultWins }) => ({ tag, wins, top8, ultWins })),
  },
});

function characterFiles(page) {
  const { characters, coverage, playersOf, matchups } = page;
  if (!characters.length) return {};
  const rows = matchupRows(page);
  const ranges = characters.map((c) => ({ ...c, players: playersOf[c.name] ?? 0, ...wilson(c.wins, c.games) }));
  return {
    'characters.json': {
      coverage: { ...coverage, gamesWithCharacters: coverage.sampleGames },
      note: 'winrateLow95/High95: 95% wilson interval on the winrate. players: distinct player ids who played the character',
      characters: ranges.map(({ low, high, ...c }) => ({ ...c, winrateLow95: tenths(low), winrateHigh95: tenths(high) })),
    },
    'characters.csv': [
      ['character', 'games', 'players', 'game_wins', 'winrate', 'winrate_low_95', 'winrate_high_95'],
      ...ranges.map((c) => [c.name, c.games, c.players, c.wins, `${tenths(c.winrate)}%`, percent(c.low), percent(c.high)]),
    ],
    'matchups.json': {
      characters: matchups.chars,
      note: 'row character winrate, games with both characters reported only, mirror matches excluded. '
        + 'every character pair with a reported game, not just the ones in the page matrix',
      matchups: rows,
    },
    'matchups.csv': [
      ['character', 'opponent', 'games', 'wins', 'winrate'],
      ...rows.map((r) => [r.character, r.opponent, r.games, r.wins, `${r.winrate}%`]),
    ],
  };
}

const attendanceFiles = ({ entered, rates, histogram, flow, growth, retention, period, season, shownDoubles }) => ({
  'attendance.json': entered.map((p) => ({ id: p.id, tag: p.tag, eventsEntered: p.events, ultimateWins: p.wins })),
  'attendance.csv': [
    ['player_id', 'tag', 'events_entered', 'ultimate_wins'],
    ...entered.map((p) => [p.id, p.tag, p.events, p.wins]),
  ],
  'doubles.json': shownDoubles,
  'retention.json': {
    distinctPlayers: rates.distinct, totalEntries: rates.totalEntries, firstTimeRate: tenths(rates.firstTimeRate),
    histogram, returnRates: rates.stages, byYear: flow.perYear,
    cumulative: growth.map(({ date, newPlayers, total }) => ({ date, newPlayers, distinctEver: total })),
    byPeriod: retention.map((r) => ({
      ...r, period: period.label(r.period), retention: r.retention == null ? null : tenths(r.retention),
    })),
  },
  'retention.csv': [['events_entered', 'people'], ...histogram.map(({ label, players }) => [label, players])],
  'seasonality.json': season,
  'seasonality.csv': [
    ['month', 'tournaments', 'total_attendees', 'avg_attendees'],
    ...season.map((r) => [r.name, r.tournaments, r.totalAttendees, r.avgAttendees]),
  ],
});

function bothSeriesFiles({ inBothSeries, allSeries }) {
  if (!inBothSeries.length) return {};
  const heads = (column) => allSeries.map(({ label }) => `${label}_${column}`);
  const each = (player, key) => allSeries.map(({ slug }) => player.per[slug]?.[key] ?? 0);
  return {
    'cross-series.json': inBothSeries.map((r) => ({
      id: r.id, tag: r.tag, aliases: r.names,
      combinedEvents: r.totalEvents, combinedWins: r.totalWins, combinedTop8: r.totalTop8, perSeries: r.per,
    })),
    'cross-series.csv': [
      ['player_id', 'tag', 'combined_events', ...heads('events'), 'combined_wins', ...heads('wins'), 'aliases'],
      ...inBothSeries.map((r) => [r.id, r.tag, r.totalEvents, ...each(r, 'events'), r.totalWins, ...each(r, 'wins'), r.names.join(' | ')]),
    ],
  };
}

const sideFiles = ({ cfg, mainStandings, sideGroups }) => (cfg.extras.includes('sides') ? {
  'standings-ultimate.json': mainStandings,
  'side-winners.json': sideGroups.map(({ label, rows }) => ({
    group: label, events: rows.length,
    winners: winnersFromStandings(rows).map((w) => ({ tag: w.tag, aliases: w.names, wins: w.wins, top8: w.top8 })),
  })),
} : {});

function headToHeadFiles({ rivalries, tagOf }) {
  if (!rivalries.length) return {};
  const person = ({ id, tag }) => ({ id, tag: tagOf(id, tag) });
  const total = (key) => rivalries.reduce((sum, pair) => sum + pair[key], 0);
  const pairs = rivalries.map((r) => ({
    a: person(r.a), b: person(r.b), sets: r.sets, aSets: r.aSets, bSets: r.bSets, aGames: r.aGames, bGames: r.bGames,
    scoredSets: r.scoredSets, first: dstr(r.first), last: dstr(r.last),
  }));
  return {
    'head-to-head.json': {
      note: 'all completed Ultimate Singles sets, excluding DQs and doubles. '
        + 'games come from set scores, so only scoredSets of them add games',
      sets: total('sets'), scoredSets: total('scoredSets'), pairs,
    },
    'head-to-head.csv': [
      ['player_a_id', 'player_a', 'player_b_id', 'player_b', 'sets', 'a_sets', 'b_sets', 'a_games', 'b_games', 'scored_sets',
        'first_met', 'last_met'],
      ...pairs.map(({ a, b, ...pair }) => [a.id, a.tag, b.id, b.tag, ...Object.values(pair)]),
    ],
  };
}

function top8Files({ top8Players, top8Years, period, tagOf }) {
  // each player's events, top 8s and wins per year, for the trend
  const yearsOf = new Map(top8Years.players.map(({ id, per }) => [id, Object.fromEntries(Object.entries(per)
    .map(([year, { entered, top8, wins }]) => [period.label(Number(year)), { entered, top8, wins }]))]));
  const players = top8Players.map((p) => ({ ...p, tag: tagOf(p.id, p.tag) }));
  return {
    'top8-rates.json': {
      note: 'Ultimate Singles events with an entrant list. top8Rate is top 8s over events entered',
      players: players.map((p) => ({
        id: p.id, tag: p.tag, entered: p.entered, top8: p.top8, wins: p.wins,
        top8Rate: tenths(p.top8Rate), winRate: tenths(p.winRate), byPeriod: yearsOf.get(p.id) ?? {},
      })),
    },
    'top8-rates.csv': [
      ['player_id', 'tag', 'events_entered', 'top8s', 'wins', 'top8_rate', 'win_rate'],
      ...players.map((p) => [p.id, p.tag, p.entered, p.top8, p.wins, percent(p.top8Rate), percent(p.winRate)]),
    ],
  };
}

const favouriteFiles = ({ winSpread, favouriteResults, period, tagOf, nightOf }) => ({
  'favourites.json': {
    note: 'favourite: the entrant with the most tournament wins in the 365 days before that event, ties all count. outcome is '
      + 'favourite, upset, open (nobody had a recent tournament win) or unknown (no entrant list)',
    byPeriod: winSpread.map((r) => ({
      period: period.label(r.period), nights: r.nights, champions: r.champions, firstWinners: r.firstWins,
      mostWins: { tag: tagOf(r.top.id, r.top.tag), wins: r.top.wins }, topShare: tenths(r.topShare),
      favouriteWon: r.favourite, upsets: r.upset,
    })),
    nights: favouriteResults.map((r) => ({
      date: dstr(r.startAt), tournament: nightOf(r).name, winner: tagOf(r.winner.id, r.winner.tag), winnerWinsPastYear: r.winnerWins,
      favourites: r.favourites.map(({ id, tag }) => tagOf(id, tag)), favouriteWinsPastYear: r.favouriteWins,
      favouritePlace: r.favouritePlace, outcome: r.outcome, firstWin: r.firstWin,
    })),
  },
});

const redemptionFiles = ({ cfg, standings, redemptionWinners }) => (cfg.extras.includes('redemption') ? {
  'standings.json': standings,
  'redemption-winners.json': redemptionWinners.map((w) => ({
    id: w.id, tag: w.tag, aliases: w.names, redemptionWins: w.wins, top8: w.top8, ultimateWins: w.ultWins,
  })),
  'redemption-winners.csv': [
    ['player_id', 'tag', 'redemption_wins', 'top8', 'ultimate_wins', 'aliases'],
    ...redemptionWinners.map((w) => [w.id, w.tag, w.wins, w.top8, w.ultWins, w.names.join(' | ')]),
  ],
} : {});

const GROUPS = [
  tournamentFiles, winnerFiles, chartFiles, characterFiles, attendanceFiles, bothSeriesFiles, sideFiles, headToHeadFiles, top8Files,
  favouriteFiles, redemptionFiles,
];
export function writeDataFiles(page) {
  const folder = path.join(page.out, 'data', page.dataFolder ?? '');
  mkdirSync(folder, { recursive: true });
  const files = Object.assign({ 'global-upsets.json': page.globalUpsets }, ...GROUPS.map((group) => group(page)));
  for (const [name, value] of Object.entries(files)) {
    writeAtomic(path.join(folder, name), name.endsWith('.csv') ? csv(value) : JSON.stringify(value, null, 2));
  }
}
