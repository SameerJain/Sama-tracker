// everything a page counts, worked out once from what it loaded. each step adds its numbers to the page for the ones after
import path from 'node:path';
import { tiedNames, topOf } from '../../src/format.js';
import { VIEWER } from '../configs.mjs';
import { MAIN_BRACKET_RE } from '../shared/brackets.mjs';
import { readFolders, readJSON, readRows } from '../shared/files.mjs';
import {
  attendanceFlow, attendanceHistogram, attendanceRanking, crossSeries, cumulativePlayers, periodRetention, returnRates,
  seasonality,
} from '../stats/attendance.mjs';
import { characterCoverage, charStats, charUsers, matchupMatrix, mostUsedChars } from '../stats/characters.mjs';
import { byPeriod, byStart, dstr } from '../stats/dates.mjs';
import { isDoubles, standingTag, winnerOf } from '../stats/entrants.mjs';
import { rankGlobalUpsets } from '../stats/global-upsets.mjs';
import { headToHead } from '../stats/head-to-head.mjs';
import { loadSeriesPlayers } from '../stats/player-data.mjs';
import { playedBrackets, totalsOf, wholeSeries } from '../stats/totals.mjs';
import { favourites, streaksFromStandings, top8Rates, top8Trend, winnersFromStandings, winSpread } from '../stats/winners.mjs';
import { isMeleeRun, numberedRuns, overTime } from './history.mjs';
import { isMeleeSingles, isOnline, REDEMPTION_RE } from './load.mjs';
import { miscBrackets, nasbStats } from '../stats/nasb.mjs';
import { ACADEMIC, CALENDAR } from './periods.mjs';


function crowdNumbers({ crowds }) {
  const nights = crowds.map((t) => ({
    date: dstr(t.startAt), startAt: t.startAt, name: t.name, slug: t.slug, id: t.id, attendees: t.numAttendees, online: isOnline(t),
  }));
  const attendees = (night) => night.attendees;
  const biggest = topOf(nights, attendees);
  return {
    nights, biggest,
    // a record set online isn't a full room, so a view with both kinds names the in-person one too
    biggestInPerson: biggest.every((night) => night.online) ? topOf(nights.filter((night) => !night.online), attendees) : [],
    season: seasonality(crowds),
  };
}

function winnerNumbers({ mainStandings, offweekMainIds, standings, charRows }) {
  const mostUsed = mostUsedChars(charRows.flatMap((row) => row.games));
  const winners = winnersFromStandings(mainStandings).map((winner) => {
    const character = mostUsed[winner.id];
    return { ...winner, sig: character ? [character.name, character.games] : null };
  });
  const winnerOfNight = new Map(mainStandings.map((row) => {
    const winner = winnerOf(row);
    // an off week's bracket says which format it was
    const bracket = offweekMainIds.has(row.eventId) && !MAIN_BRACKET_RE.test(row.eventName) ? row.eventName : null;
    return [row.tournamentId, winner
      ? { name: winner.name, id: winner.players[0].id, tag: standingTag(winner), startAt: row.startAt, bracket } : null];
  }));
  // who won a night's bracket with this name
  const bracketWinner = (tournamentId, nameRe) => {
    const row = standings.find((each) => each.tournamentId === tournamentId && !isDoubles(each) && nameRe.test(each.eventName));
    const winner = row && winnerOf(row);
    return { tag: winner ? standingTag(winner) : '', entrants: row?.numEntrants ?? '' };
  };
  return {
    winners, winnerOfNight, bracketWinner,
    winsOf: Object.fromEntries(winners.map((winner) => [winner.id, winner.wins])),
    topWinners: topOf(winners.filter((winner) => winner.wins), (winner) => winner.wins),
    streaks: streaksFromStandings(mainStandings),
  };
}

function championsOf(tournaments, winnerOfNight) {
  const champions = new Map();
  for (const t of tournaments.filter((each) => winnerOfNight.get(each.id))) {
    const { id, tag } = winnerOfNight.get(t.id);
    const won = champions.get(String(id))?.won ?? [];
    champions.set(String(id), { id, tag, won: [...won, t] });
  }
  return [...champions.values()].sort((a, b) => b.won.length - a.won.length);
}

// each year's events, average crowd and champions. two tournaments on one date count once, and so does someone at both
function yearRows({ crowds, tournaments, winnerOfNight }, period) {
  return byPeriod(crowds, (t) => period.of(t.startAt)).map(([year, nights]) => {
    const played = tournaments.filter((t) => period.of(t.startAt) === year);
    const champions = championsOf(played, winnerOfNight);
    const best = topOf(champions, (champion) => champion.won.length);
    const names = tiedNames(best.toSorted((a, b) => a.id - b.id).map((champion) => champion.tag));
    return {
      key: String(year), year: period.label(year), editions: nights.length,
      avgAtt: Math.round(nights.reduce((sum, t) => sum + t.numAttendees, 0) / nights.length),
      distinctChamps: champions.length,
      topChamp: best.length ? `${names} (${best[0].won.length})` : '',
      played, champions, best,
    };
  });
}

// a school-year series reads by school year everywhere it's shown
function yearNumbers(page) {
  const [period, yearWord] = page.cfg.academic ? [ACADEMIC, 'academic year'] : [CALENDAR, 'year'];
  return { period, yearWord, years: yearRows(page, period), calendarYears: yearRows(page, CALENDAR) };
}

// who came, how often and whether they came back
function attendanceNumbers({ attendanceRows, startOf, tournaments, period, winsOf }) {
  const entered = attendanceRanking(attendanceRows, winsOf);
  const startAtOf = (row) => startOf.get(row.tournamentId);
  const flow = attendanceFlow(attendanceRows, startAtOf);
  const newcomers = byPeriod(flow.perEvent, (event) => period.of(event.startAt)).map(([year, events]) => {
    const total = (key) => events.reduce((sum, event) => sum + event[key], 0);
    const [entrants, first, second, returning] = ['entrants', 'first', 'second', 'returning'].map(total);
    return { year: period.label(year), entrants, first, second, returning };
  });
  const names = new Map(tournaments.map((t) => [t.id, t.name]));
  // one tag per player id everywhere on the page: the attendance list's longest alias, or whatever the row itself has
  const tags = new Map(entered.map((player) => [player.id, player.tag]));
  return {
    entered, flow, newcomers, startAtOf,
    tagOf: (id, fallback) => tags.get(String(id)) ?? fallback ?? id,
    histogram: attendanceHistogram(entered),
    rates: returnRates(flow.counts),
    growth: cumulativePlayers(flow.perEvent).map((event) => ({ ...event, date: dstr(event.startAt), name: names.get(event.tournamentId) })),
    retention: periodRetention(attendanceRows, startAtOf, period.of),
  };
}

function characterNumbers({ charRows, crowds, period, cfg }) {
  const games = charRows.flatMap((row) => row.games);
  const characters = charStats(games);
  return {
    characters, coverage: characterCoverage(charRows),
    // every character in a game with both reported and every pair that met, however few games they have
    matchups: matchupMatrix(games, characters.length),
    playersOf: charUsers(games),
    over: overTime({ tournaments: crowds, charRows, periodOf: period.of, homeNames: cfg.homeNames }),
  };
}

// head-to-heads go by every finished set's winner and score, and the night's date rides along for first and last met
function competitionNumbers({ root, slim, charRows, mainStandings, playedLists, period, people }) {
  const history = readJSON(path.join(root, 'series/data/global-player-history.json'));
  const favouriteResults = favourites(mainStandings, playedLists);
  return {
    rivalries: headToHead(charRows.flatMap((row) => row.sets.map((set) => ({ ...set, startAt: row.startAt })))),
    top8Players: top8Rates(mainStandings, playedLists),
    top8Years: top8Trend(mainStandings, playedLists, period.of),
    favouriteResults, winSpread: winSpread(favouriteResults, period.of),
    globalUpsets: history && !slim
      ? rankGlobalUpsets(charRows, { ...history, aliases: Object.fromEntries(people.folded), guessed: [...people.guessed.keys()] }) : null,
  };
}

// the same people's events and results in every other series, straight from its folder. a separate set of nights stays
// separate, so it has none
function otherSeriesNumbers({ slug, registry, root, folder, people, entered, winners }) {
  const otherSeries = folder ? [] : Object.entries(registry).filter(([other]) => other !== slug)
    .map(([other, { researchDir }]) => ({ slug: other, ...loadSeriesPlayers(path.join(root, researchDir), people) }));
  const everySeries = [{ slug, entered, winners }, ...otherSeries.map((other) => ({
    slug: other.slug,
    entered: other.attendance.map(({ id, tag, eventsEntered }) => ({ id, tag, events: eventsEntered })),
    winners: other.winners.map((winner) => ({ ...winner, names: winner.aliases })),
  }))];
  return {
    otherSeries, inBothSeries: otherSeries.length ? crossSeries(everySeries) : [],
    allSeries: everySeries.map((each) => ({ slug: each.slug, label: VIEWER[each.slug]?.short ?? registry[each.slug].name })),
  };
}

// what a page's numbers count: its own nights, everyone at them, and every bracket and set there in any game. the view with
// all of UB Smash in it counts every saved folder, Melee-only events and Misc. Events too. the numbers at the top and the
// running totals both read this, so they finish on the same numbers
function totals(page) {
  const { view, dir, people, tournaments, attendanceRows, mainNights, standings, doubles, setRows } = page;
  const whole = view?.numbers ? wholeSeries(dir, { ...people, dayOf: dstr }) : null;
  const counted = whole?.sources ?? {
    tournaments, rows: attendanceRows, charRows: setRows, dayOf: dstr,
    brackets: [
      ...mainNights.flatMap(playedBrackets),
      ...standings.filter((row) => row.standings.length),
      ...doubles.filter((row) => row.entrants.length || row.standings.length),
    ],
  };
  return {
    whole, counted, shown: totalsOf(counted), countedNights: counted.tournaments.toSorted(byStart),
    sums: whole?.sums ?? page.playerSums, everyone: whole?.everyone ?? page.entered,
  };
}

// the brackets next to the main one that get a card of their own
function sideNumbers({ cfg, standings, winsOf }) {
  const has = (extra) => cfg.extras.includes(extra);
  const singles = standings.filter((row) => !isDoubles(row));
  const meleeBrackets = singles.filter((row) => isMeleeSingles(row) && row.numEntrants > 0);
  const redemptionBrackets = singles.filter((row) => REDEMPTION_RE.test(row.eventName));
  const named = (re) => singles.filter((row) => new RegExp(re, 'i').test(row.eventName));
  const sideGroups = (cfg.sideGroups ?? []).map((group) => ({ ...group, rows: named(group.re) })).filter((group) => group.rows.length);
  return {
    meleeBrackets, redemptionBrackets, sideGroups,
    meleeWinners: has('melee') ? winnersFromStandings(meleeBrackets) : [],
    redemptionWinners: has('redemption')
      ? winnersFromStandings(redemptionBrackets).map((winner) => ({ ...winner, ultWins: winsOf[winner.id] ?? 0 })) : [],
    otherSides: singles.filter((row) => !MAIN_BRACKET_RE.test(row.eventName) && row.game !== 'Melee'
      && !sideGroups.some((group) => group.rows.includes(row))),
  };
}

// each numbered series the students have run, all ult first and then all melee, so the two games read as two blocks. a
// series with one long run shows it only on the view that has the numbers card
function runNumbers({ cfg, view, dir, tournaments, everyEvent, offweeksOnly, countOffweeks, place }) {
  if (!cfg.numberedSeries || !(cfg.academic || view?.totals)) return { runs: [], meleeSeriesNights: [] };
  // melee's own series stay on this chart as part of the history, and nowhere else on an ultimate page
  const withMelee = (everyEvent || offweeksOnly) && countOffweeks && place !== 'online';
  const meleeSeriesNights = withMelee ? readRows(path.join(dir, 'melee/tournaments-events.json')) : [];
  const runs = numberedRuns([...tournaments, ...meleeSeriesNights], cfg.numberedSeries)
    .sort((a, b) => isMeleeRun(a.name) - isMeleeRun(b.name) || a.from - b.from);
  return { runs, meleeSeriesNights };
}

function nasbNumbers({ nasbOnly, dir, people }) {
  if (!nasbOnly) return { nasb: null };
  const results = readRows(path.join(dir, 'misc-standings.json'));
  const nights = readFolders(dir, ['tournaments-events.json'], ['', 'pre-rebrand', 'one-offs']);
  const brackets = miscBrackets([...nights, ...readRows(path.join(dir, 'misc-tournaments.json'))], results);
  return { nasb: { brackets, ...nasbStats(brackets, results, people.foldId) } };
}

const STEPS = [
  crowdNumbers, winnerNumbers, yearNumbers, attendanceNumbers, characterNumbers, competitionNumbers, otherSeriesNumbers, totals,
  sideNumbers, runNumbers, nasbNumbers,
];
export const workOut = (loaded) => STEPS.reduce((page, step) => ({ ...page, ...step(page) }), loaded);
