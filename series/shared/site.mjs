// builds a series page from its scrape. every series goes through here, with its folders from
// series.json and its page settings from configs.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hbars, barList, line, growthLine, academicStartYear } from './charts.mjs';
import { overTime, numberedRuns, numberChart, runColor, movers } from './history.mjs';
import {
  winnersFromStandings, streaksFromStandings, attendanceRanking, charStats, mostUsedChars, bestWithoutWin, validateSeries,
  attendanceHistogram, attendanceFlow, returnRates, matchupMatrix, cumulativePlayers, crossSeries,
  seasonality, ULTIMATE_ROSTER, MELEE_ROSTER, wilson, charUsers, headToHead, headToHeadSets, hasTop8, top8Rates, top8Trend,
  periodRetention, favourites, winSpread, attendanceNights, entrantIds, standingId, firstTournamentWins, characterCoverage, isDoubles,
} from './compute.mjs';
import { count, ordinal } from '../../src/format.js';
import { CSS, CSS_EXTRA, esc, dstr, trunc, csv, pill, card, scrollTable, seriesSwitcher, filterInput, pageFooter, coverageNote, charHead, aboutCount, PLAYER_COUNT_NOTE, CLIENT_JS_SORT, CLIENT_JS_UI, CLIENT_JS_NAV, MODAL_HTML, clientModal } from './page.mjs';
import { VIEWER, HUB, BOTH_SERIES } from '../configs.mjs';
import { MAIN_BRACKET_RE } from './nights.mjs';
import { loadPlayerIdentities } from './players.mjs';
import { characterPicker } from './character-picker.mjs';
import { miscBrackets, miscCard, nasbStats, nasbCard } from './misc.mjs';
import { cumulativeSnapshots, timelinePlayer, attendancePlayer } from './timeline.mjs';
import { ALL_OF_IT, playedBrackets, totalsOf, wholeSeries } from './totals.mjs';
import { loadSeriesPlayers } from './player-data.mjs';
import { loadSeriesDoubles, doublesCard, doublesAttendance } from './doubles.mjs';
import { rankGlobalUpsets } from './global-upsets.mjs';
import { upsetTable } from './upset-card.mjs';

const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const MAIN_RE = MAIN_BRACKET_RE;
// where a series keeps the nights from before a rebrand, as the same files its own scrape has, inside researchDir
const PRE_REBRAND = 'pre-rebrand';
// start.gg's flag is right, even for the 2020 UB Smash Offline nights: their own pages call them online tournaments
const onlineNight = (t) => Boolean(t.isOnline);
// reading every saved list takes a moment and a build runs a dozen views, so it happens once
let identities = null;
// the page's sections, in order, and the cards in each. the side menu goes by these too.
// most interesting first for a casual reader, the competitive deep cuts last
const SECTIONS = [
  ['By the numbers', ['numbers']],
  ['Winners', ['winners', 'rivals']],
  ['Attendance', ['att', 'season', 'crowds', 'recent', 'location']],
  ['Characters', ['characters', 'matchups']],
  ['Competition', ['form', 'upsets', 'doubles', 'melee', 'redemption', 'sides']],
  ['Community', ['attended', 'returns', 'churn', 'cross']],
  ['History', ['runs', 'charhistory']],
  ['Full List', ['all']],
  ['About', ['about']],
];
// the one-offs page stays short: 8 casual tournaments carry no rates, trends, winner rankings or
// character stats worth reading, so it keeps its explainer and lists
const SLIM_SECTIONS = [
  ['Tournaments', ['doubles', 'recent', 'all']],
  ['About', ['about']],
];
const SLIM_KEEP = new Set(SLIM_SECTIONS.flatMap(([, ids]) => ids));
// the NASB page is slimmer still: its few numbers, bracket list and explainer
const NASB_SECTIONS = [
  ['NASB brackets', ['nasb-stats', 'misc-brackets']],
  ['About', ['about']],
];

// windows antivirus or sync can hold a file it just saw written for a moment, which fails the whole build.
// those errors wait 200ms and try again, up to 2 seconds
const LOCKED = ['UNKNOWN', 'EPERM', 'EBUSY', 'EACCES'];
function writeRetrying(file, content) {
  for (let tries = 1; ; tries++) {
    try {
      return writeFileSync(file, content);
    } catch (err) {
      if (!LOCKED.includes(err.code) || tries >= 10) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

// a view is one of cfg.views, or the only one a series without views has. everyEvent brings in the nights from before a
// rebrand and has every card count off weeks, place keeps only its online or offline nights, and folder reads a
// separate set of nights instead of the series' own. dataFolder gives its downloads a folder under data/
export function buildSite(slug, { countOffweeks = true, offweeksOnly = false, htmlFile = 'index.html', writeFiles = true, everyEvent = false, place = 'both', folder = null, game = 'Ultimate', dataFolder = null, slim = false, nasbOnly = false } = {}) {
  const reg = JSON.parse(readFileSync(path.join(ROOT, 'series', 'series.json'), 'utf8'))[slug];
  const cfg = VIEWER[slug];
  if (!reg || !cfg) throw new Error('unknown series ' + slug);
  const SRC = path.join(ROOT, reg.researchDir);
  const OUT = path.join(ROOT, reg.outDir);
  // where this view's downloads go, the way the page names them
  const dataPath = dataFolder ? `data/${dataFolder}` : 'data';
  const DATA = `${OUT}/${dataPath}`;
  mkdirSync(DATA, { recursive: true });
  mkdirSync(OUT + '/images', { recursive: true });
  // character heads, fetched once into series/shared/char-icons and copied per page; missing files only
  mkdirSync(OUT + '/images/chars', { recursive: true });
  try {
    for (const file of readdirSync(path.join(ROOT, 'series', 'shared', 'char-icons'))) {
      if (!existsSync(path.join(OUT, 'images', 'chars', file))) copyFileSync(path.join(ROOT, 'series', 'shared', 'char-icons', file), path.join(OUT, 'images', 'chars', file));
    }
  } catch { /* no icons saved yet; names render as plain text */ }
  const readJson = (f, fb) => { try { return JSON.parse(readFileSync(path.join(SRC, f), 'utf8')); } catch { return fb; } };
  const readJsonl = (f) => { try { return readFileSync(path.join(SRC, f), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  // which saved folders this view reads. everything after here works them together, so no card ever splits them, and
  // a separate set of nights, like the one-offs, never reaches another view
  const melee = game === 'Melee';
  // the online view has every online night, including the casual ones the other views leave to Misc. Events
  const otherDirs = everyEvent ? [`${PRE_REBRAND}/`, ...(place === 'online' ? ['one-offs/'] : [])] : [];
  const dirs = folder ? [`${folder}/`] : ['', ...otherDirs];
  const fromAll = (read, f) => dirs.flatMap((dir) => read(dir + f, []));
  const stripped = (rows) => rows.map(({ events, ...t }) => t);
  // an online or offline view keeps just those nights out of all of that
  const placeIds = place === 'both' ? null : new Set([...fromAll(readJson, 'tournaments-events.json'), ...fromAll(readJson, 'offweek-tournaments.json')]
    .filter((t) => Boolean(onlineNight(t)) === (place === 'online')).map((t) => t.id));
  const onlyOffIds = offweeksOnly ? new Set(fromAll(readJson, 'offweek-tournaments.json').map((t) => t.id)) : null;
  const inView = (row) => (!placeIds || placeIds.has(row.tournamentId ?? row.id)) && (!onlyOffIds || onlyOffIds.has(row.tournamentId ?? row.id));
  const readBoth = (f) => fromAll(readJson, f).filter(inView);
  const readBothLines = (f) => fromAll(readJsonl, f).filter(inView);
  // the other views write only their own page, so the data and image files on disk always match the default (counted) view
  const writeOut = (file, content) => { if (writeFiles) writeRetrying(file, content); };

  // a melee bracket at a numbered night counts in the melee view, with its own entrants as that night's crowd
  const meleeAtNights = melee ? readJson('tournaments-events.json', []).flatMap((t) => {
    const brackets = (t.events ?? []).filter((e) => e.videogame?.id === 1 && (e.numEntrants ?? 0) > 0);
    return brackets.length ? [{ ...t, numAttendees: Math.max(...brackets.map((e) => e.numEntrants)), events: brackets }] : [];
  }) : [];
  const tourEvents = [...readBoth('tournaments-events.json'), ...meleeAtNights];
  const numberedTournaments = (!folder && existsSync(path.join(SRC, 'tournaments.json'))
    ? [...readJson('tournaments.json', []).filter(inView), ...otherDirs.flatMap((dir) => stripped(readJson(`${dir}tournaments-events.json`, []).filter(inView)))]
    : stripped(tourEvents)).sort((a, b) => a.startAt - b.startAt);
  // the one-offs an online view pulled in. other groups ran them, so they're neither an on week nor an off week
  const casualIds = new Set(place === 'online' ? readJson('one-offs/tournaments-events.json', []).map((t) => t.id) : []);
  // off-week club nights: counted for attendance, seasonality, crowds, return visits and the list in every view that has them
  const allOffweekTournaments = readBoth('offweek-tournaments.json');
  const allOffweekIds = new Set(allOffweekTournaments.map((t) => t.id));
  const offweekTournaments = countOffweeks ? allOffweekTournaments : [];
  const offweekIds = new Set(offweekTournaments.map((t) => t.id));
  // a view with off weeks counts them in every card, winners and characters included, each one's winner by its main
  // bracket. nothing on a page may stand still when its options change, so no card keeps to on weeks
  const everyNight = countOffweeks && allOffweekIds.size > 0;
  const offMain = everyNight ? readBoth('offweek-standings.json') : [];
  const offMainIds = new Set(offMain.map((s) => s.eventId));
  // nights of nothing but melee have their own page, so the ultimate pages neither list nor count them.
  // a melee view without its own folder keeps only the nights with a saved melee bracket
  const meleeNights = melee && !folder ? new Set(readJson('attendance-melee.json', []).map((r) => r.tournamentId)) : null;
  const tournaments = [...numberedTournaments, ...offweekTournaments].filter((t) => !meleeNights || meleeNights.has(t.id)).sort((a, b) => a.startAt - b.startAt);
  // start.gg's api only gives some nights a zip; the room is on the night's own page
  for (const t of tournaments) if (cfg.venues?.[t.id]) t.venueAddress = cfg.venues[t.id];
  // a melee view without its own folder reads the series' own files, which already hold every game
  const savedStandings = melee && folder ? [...readBoth('standings.json'), ...readJson('standings.json', []).filter((s) => s.game === 'Melee')] : readBoth('standings.json');
  const allStandings = [...savedStandings.filter((s) => countOffweeks || !allOffweekIds.has(s.tournamentId)), ...offMain];
  // a separate set of nights calls its main bracket all sorts of things, so it's whatever isn't redemption.
  // a melee view without its own folder counts the series' own melee singles brackets as its main events
  const mainStandings = folder ? allStandings.filter((s) => !/redemption/i.test(s.eventName))
    : melee ? allStandings.filter((s) => s.game === 'Melee' && /singles|stampede|^melee$/i.test(s.eventName))
    : allStandings.filter((s) => MAIN_RE.test(s.eventName) || offMainIds.has(s.eventId));
  const ultStandings = mainStandings.filter((s) => !isDoubles(s));
  // a team can't have a top-8 rate or be the favourite, so doubles events only count toward wins
  const soloStandings = ultStandings.filter((s) => s.standings.every((p) => (p.players?.length ?? 1) <= 1));
  const offweekRows = countOffweeks ? readBoth('attendance-offweek.json') : [];
  // the bracket lists, for what people did in a main bracket: top-8 rates, favourites and the data checks.
  // without its own folder the series' own melee list is already the whole of it
  const bracketRows = melee
    ? folder ? [...readBoth('attendance-melee.json'), ...readJson('attendance-melee.json', [])] : readBoth('attendance-melee.json')
    : [...readBoth('attendance-ultimate.json'), ...offweekRows];
  // the same, with an off week's list under each of its brackets, since it's one list for the whole night
  const ratedRows = bracketRows.filter((r) => r.eventId != null && !isDoubles(r));
  // who came each night, melee included, for attendance, return visits, newcomers and retention. a person counts once a
  // night, however many brackets or tournaments they entered that evening
  const meleeRows = melee ? [] : readBoth('attendance-melee.json');
  // a melee page counts melee people only: each night's crowd is its melee brackets' entrants, not the whole
  // tournament, so ult players next door never inflate it. nights with no saved list keep start.gg's number
  const appearances = new Map();
  for (const r of [...bracketRows, ...meleeRows]) {
    for (const [id] of entrantIds(r)) {
      if (!appearances.has(id)) appearances.set(id, new Set());
      appearances.get(id).add(r.tournamentId);
    }
  }
  for (const s of allStandings) for (const p of s.standings) for (const pl of p.players ?? []) {
    const id = String(pl.id);
    if (!appearances.has(id)) appearances.set(id, new Set());
    appearances.get(id).add(s.tournamentId);
  }
  identities ??= loadPlayerIdentities();
  const { folded: ghostFold, ghostsOf, profiles, mainProfiles } = identities;
  const foldId = (id) => (id == null ? id : ghostFold.get(String(id)) ?? id);
  const linked = (account, tag) => (account ? `<a href="https://www.start.gg/${esc(account)}">${esc(tag)}</a>` : esc(tag));
  const ownProfile = (pid) => profiles[pid] ?? profiles[foldId(pid)] ?? (ghostsOf.get(String(foldId(pid))) ?? []).map((id) => profiles[id]).find(Boolean);
  // a person's name goes to the account they use most. the popup choosing between accounts links each one's own
  const profileOf = (pid, tag) => linked(mainProfiles.get(String(foldId(pid))) ?? ownProfile(pid), tag);
  const accountOf = (pid, tag) => linked(ownProfile(pid), tag);
  const tournamentIds = new Set(tournaments.map((t) => t.id));
  const doubleRows = loadSeriesDoubles(SRC, { folded: ghostFold }).filter((r) => tournamentIds.has(r.tournamentId) && (!melee || r.game === 'Melee'));
  // attendance keeps both games, since someone there for melee doubles was still there. what a page shows is its own game
  const shownDoubles = doubleRows.filter((r) => r.game === game);
  for (const r of [...bracketRows, ...meleeRows]) {
    for (const e of r.entrants) for (const p of e.players ?? []) p.id = foldId(p.id);
  }
  if (melee) {
    const meleeIds = new Map();
    for (const r of bracketRows) {
      if (!meleeIds.has(r.tournamentId)) meleeIds.set(r.tournamentId, new Set());
      for (const pid of entrantIds(r).keys()) meleeIds.get(r.tournamentId).add(pid);
    }
    for (const t of tournaments) if (meleeIds.has(t.id)) t.numAttendees = meleeIds.get(t.id).size;
  }
  const dayOf = (startAt) => new Date(startAt * 1000).toLocaleDateString('en-CA', { timeZone: reg.schedule?.tz ?? 'America/New_York' });
  const startOf = new Map(tournaments.map((t) => [t.id, t.startAt]));
  // per-account wins before the fold, for the merged-alias popups: kept id and ghosts alike
  const winRows = new Map();
  for (const s of ultStandings) {
    for (const p of s.standings) {
      if (p.placement !== 1) continue;
      for (const pl of p.players ?? []) {
        if (pl.id == null) continue;
        const pid = String(pl.id);
        if (!winRows.has(pid)) winRows.set(pid, []);
        winRows.get(pid).push({ tournamentId: s.tournamentId, startAt: s.startAt, tag: (p.players?.length ?? 1) > 1 ? p.name : (pl.tag ?? p.name) });
      }
    }
  }
  if (ghostFold.size) {
    for (const s of allStandings) for (const p of s.standings) for (const pl of p.players ?? []) pl.id = foldId(pl.id);
  }
  const attendanceRows = doublesAttendance(doubleRows, [...bracketRows, ...meleeRows].map((r) => ({ ...r, startAt: startOf.get(r.tournamentId) })), { folded: ghostFold, dayOf });
  const crowds = attendanceNights(tournaments, [...bracketRows, ...meleeRows, ...doubleRows], dayOf);
  // off-week singles brackets, the real ones. every card has them on a page counting every night, and otherwise
  // they're a layer the rivalries card can add. never in the on-weeks views
  const offSingles = countOffweeks ? readBothLines('offweek-chars-by-event.jsonl').filter((r) => r.sets?.length) : [];
  const charRows = [
    // without its own folder the series' own file already holds the melee rows
    ...readBothLines('chars-by-event.jsonl'), ...((melee && folder) ? readJsonl('chars-by-event.jsonl') : []), ...(everyNight ? offSingles : []),
  ].filter((r) => r.game === game && r.games && !isDoubles(r)).sort((a, b) => a.startAt - b.startAt || a.eventId - b.eventId);
  for (const r of new Set([...charRows, ...offSingles])) {
    for (const each of [...(r.games ?? []), ...(r.sets ?? [])]) {
      for (const p of [...(each.wPlayers ?? []), ...(each.lPlayers ?? [])]) p.id = foldId(p.id);
    }
  }
  for (const r of charRows) {
    if (ratedRows.some((list) => list.eventId === r.eventId)) continue;
    const players = new Map();
    for (const s of r.sets ?? []) for (const p of [...(s.wPlayers ?? []), ...(s.lPlayers ?? [])]) players.set(String(p.id), p);
    if (players.size && players.size >= (r.numEntrants ?? 0)) ratedRows.push({ eventId: r.eventId, tournamentId: r.tournamentId, entrants: [...players.values()].map((p) => ({ name: p.tag, players: [p] })) });
  }
  const games = charRows.flatMap((r) => r.games);
  const entrantsOf = new Map();
  for (const t of tourEvents) for (const e of t.events ?? []) {
    if (MAIN_RE.test(e.name) && !entrantsOf.has(t.id)) entrantsOf.set(t.id, e.numEntrants);
  }
  for (const s of [...offMain, ...(folder ? ultStandings : [])]) if (!entrantsOf.has(s.tournamentId)) entrantsOf.set(s.tournamentId, s.numEntrants);

  const usedChars = mostUsedChars(games);
  const winners = winnersFromStandings(ultStandings).map((w) => {
    const sig = usedChars[w.id];
    return { ...w, sig: sig ? [sig.name, sig.games] : null };
  });
  const winById = Object.fromEntries(winners.map((w) => [w.id, w.wins]));
  const charList = charStats(games);
  const coverage = characterCoverage(charRows);
  const totalSets = coverage.sets, totalGames = coverage.sampleGames;
  const coverageLabel = coverage.gamePercent == null
    ? `${coverage.setPercent?.toFixed(1) ?? '0.0'}% of sets include character data`
    : `${coverage.gamePercent.toFixed(1)}% of scored games include both characters`;
  const att = crowds.map((t) => ({ date: dstr(t.startAt), startAt: t.startAt, name: t.name, slug: t.slug, id: t.id, attendees: t.numAttendees }));
  const top = [...att].sort((a, b) => b.attendees - a.attendees)[0];
  const avg = att.length ? Math.round(att.reduce((s, t) => s + t.attendees, 0) / att.length) : 0;
  const top10 = [...att].sort((a, b) => b.attendees - a.attendees).slice(0, 10);
  const ultWinnerOf = {};
  for (const r of ultStandings) {
    const w = r.standings.find((s) => s.placement === 1);
    // a team goes by its name. an off week's bracket says which format it was
    const tag = (w?.players?.length > 1 ? w.name : w?.players[0]?.tag) ?? w?.name;
    ultWinnerOf[r.tournamentId] = w ? { name: w.name, id: w.players[0]?.id ?? null, tag, startAt: r.startAt, bracket: offMainIds.has(r.eventId) && !MAIN_RE.test(r.eventName) ? r.eventName : null } : null;
  }
  const winnerTag = (tid, re) => {
    const r = allStandings.find((s) => s.tournamentId === tid && !isDoubles(s) && re.test(s.eventName));
    const w = r?.standings.find((s) => s.placement === 1);
    return { tag: w ? (w.players[0]?.tag ?? w.name) : '', entrants: r?.numEntrants ?? '' };
  };
  const byDate = [...tournaments].sort((a, b) => a.startAt - b.startAt);
  const latest10 = [...byDate].reverse().slice(0, 10).map((t) => ({ ...t, winner: ultWinnerOf[t.id], entrants: entrantsOf.get(t.id) ?? winnerTag(t.id, MAIN_RE).entrants, offweek: offweekIds.has(t.id) }));
  // per-period rollup; keyOf(startAt) -> period key, labelOf(key) -> display label
  const rowsForPeriod = (keyOf, labelOf) => {
    const years = {};
    // editions are merged events, so two tournaments on one date count once, not twice
    for (const t of crowds) {
      const y = keyOf(t.startAt);
      years[y] ??= { editions: 0, att: 0, champWins: {}, champTags: {}, champs: new Set() };
      years[y].editions++;
      // the average goes by crowds, so a person at two tournaments on one date counts once
      years[y].att += t.numAttendees;
    }
    for (const t of tournaments) {
      const y = years[keyOf(t.startAt)];
      if (!y) continue;
      const w = ultWinnerOf[t.id];
      if (w) { const k = w.id != null ? String(w.id) : w.tag; y.champs.add(k); y.champWins[k] = (y.champWins[k] || 0) + 1; y.champTags[k] = w.tag; }
    }
    return Object.entries(years).sort((a, b) => Number(a[0]) - Number(b[0])).map(([y, v]) => {
      const topChamp = Object.entries(v.champWins).sort((a, b) => b[1] - a[1])[0];
      return { key: y, year: labelOf(y), editions: v.editions, avgAtt: Math.round(v.att / v.editions), distinctChamps: v.champs.size, topChamp: topChamp ? `${v.champTags[topChamp[0]]} (${topChamp[1]})` : '' };
    });
  };
  const yearRows = rowsForPeriod((ts) => new Date(ts * 1000).getUTCFullYear(), (y) => String(y));
  const acadRows = cfg.academic ? rowsForPeriod((ts) => academicStartYear(ts), (y) => `${y}–${String(Number(y) + 1).slice(2)}`) : null;
  const streaks = streaksFromStandings(soloStandings);
  const enteredList = attendanceRanking(attendanceRows, winById).map((p) => ({ ...p, ultWins: p.wins }));
  const startAtByTournament = new Map(tournaments.map((t) => [t.id, t.startAt]));
  const flow = attendanceFlow(attendanceRows, (r) => startAtByTournament.get(r.tournamentId) ?? 0);
  const histogram = attendanceHistogram(enteredList);
  const rates = returnRates(flow.counts);
  const season = seasonality(crowds);
  const cumulative = cumulativePlayers(flow.perEvent);
  // the whole dataset: every character in a both-reported game and every
  // pair that met, however few games they have
  const matchups = matchupMatrix(games, { minGames: 1 });
  const matchupsFull = matchupMatrix(games, charList.length);
  const pct1 = (f) => (Math.round((f ?? 0) * 1000) / 10).toFixed(1) + '%';
  const pct0 = (f) => Math.round((f ?? 0) * 100) + '%';
  // one tag per player id everywhere on the page: the attendance list's
  // longest alias, falling back to whatever tag the row itself carries
  const tagById = Object.fromEntries(enteredList.map((p) => [p.id, p.tag]));
  const tagOf = (id, fallback) => tagById[id] ?? fallback ?? id;
  // year-by-year tables go by calendar year, or Aug to Jun for a school series
  const periodOf = cfg.academic ? academicStartYear : (ts) => new Date(ts * 1000).getUTCFullYear();
  const periodLabel = (k) => (cfg.academic ? `${k}–${String(Number(k) + 1).slice(2)}` : String(k));
  const unit = cfg.academic ? 'academic year' : 'year';
  // head-to-heads go by every finished set's winner and score. the character
  // games make the smaller sample behind the switch. the night's date rides
  // along for first and last met
  const rivalView = (rows) => {
    const dated = (pick) => rows.flatMap((r) => (r[pick] ?? []).map((each) => ({ ...each, startAt: r.startAt })));
    const all = headToHeadSets(dated('sets'));
    const sample = headToHead(dated('games'));
    const total = (pairs, key) => pairs.reduce((sum, pair) => sum + pair[key], 0);
    return { all, sample, sets: total(all, 'sets'), scored: total(all, 'scoredSets'), sampleSets: total(sample, 'sets') };
  };
  const mainRivals = rivalView(charRows);
  const { all: rivalries, sets: rivalSets, scored: rivalScored } = mainRivals;
  // top-8 rates over the main events each player entered, overall, by
  // period and over the last 10 events
  const MIN_NIGHTS = 10;
  const top8Rows = top8Rates(soloStandings, ratedRows);
  const top8ById = Object.fromEntries(top8Rows.map((p) => [p.id, p]));
  const trend = top8Trend(soloStandings, ratedRows, periodOf);
  const lastNights = soloStandings.filter(hasTop8).sort((a, b) => a.startAt - b.startAt).slice(-10);
  const form = top8Rates(lastNights, ratedRows).filter((p) => p.top8 > 0).sort((a, b) => b.top8 - a.top8 || b.wins - a.wins || a.entered - b.entered);
  const favResults = favourites(soloStandings, ratedRows);
  const spread = winSpread(favResults, periodOf);
  const startAtOfRow = (r) => startAtByTournament.get(r.tournamentId) ?? 0;
  const retention = periodRetention(attendanceRows, startAtOfRow, periodOf);
  const users = charUsers(games);
  // characters with fewer games than this stay out of the winrate chart: a
  // 3-0 character would top it on noise
  const MIN_CHAR_GAMES = 20;

  // cross-series: the same player ids entered in every other series too.
  // reads the other series' research data straight from its folder
  const registry = JSON.parse(readFileSync(path.join(ROOT, 'series', 'series.json'), 'utf8'));
  const seriesData = [{ slug, entered: enteredList, winners }];
  // the same people's events and results in the other series, for the popups on the both-series card
  const otherSeries = [];
  for (const [otherSlug, otherReg] of Object.entries(registry)) {
    if (otherSlug === slug) continue;
    const otherDir = path.join(ROOT, otherReg.researchDir);
    const other = loadSeriesPlayers(otherDir, { folded: ghostFold });
    otherSeries.push({ slug: otherSlug, ...other });
    seriesData.push({ slug: otherSlug, entered: other.attendance.map((p) => ({ id: p.id, tag: p.tag, events: p.eventsEntered })), winners: other.winners.map((w) => ({ ...w, names: w.aliases })) });
  }
  // a separate set of nights stays separate, so it has no both-series card
  const bothSeries = seriesData.length > 1 && !folder ? crossSeries(seriesData) : [];
  const seriesLabel = (s) => VIEWER[s]?.short ?? registry[s]?.name ?? s;
  const otherSlugs = seriesData.slice(1).map((s) => s.slug);

  const has = (x) => cfg.extras.includes(x);
  // which of cfg.views this page is, and how it names its game
  const view = (cfg.views ?? []).find((each) => each.file === htmlFile);
  // the view with all of UB Smash in it counts all of it, Melee-only events and Misc. Events too
  const whole = view?.numbers ? wholeSeries(SRC, { folded: ghostFold, dayOf }) : null;
  // what a page's numbers count: its own nights, everyone at them, and every bracket and set there in any game.
  // the numbers at the top and the running totals both read this, so they finish on the same numbers
  const counted = whole?.sources ?? {
    tournaments, rows: attendanceRows,
    brackets: [...tourEvents.flatMap(playedBrackets), ...allStandings.filter((s) => s.standings?.length), ...doubleRows.filter((r) => r.entrants?.length || r.standings?.length)],
    charRows: melee ? charRows : [...readBothLines('chars-by-event.jsonl'), ...(everyNight ? offSingles : [])],
    startAtOf: (r) => r.startAt ?? startOf.get(r.tournamentId), dayOf,
  };
  const shown = totalsOf(counted);
  const countedNights = [...counted.tournaments].sort((a, b) => a.startAt - b.startAt);
  // how the whole breaks down, each part only what the ones before it didn't have
  const addsUp = (key) => `${whole.parts[0][key].toLocaleString('en-US')} from ${whole.parts[0].label}, ${whole.parts.slice(1).map((part) => `${part[key].toLocaleString('en-US')} more from ${part.label}`).join(' and ')}.`;
  const gameName = melee ? 'Melee' : 'Ultimate';
  const gameTag = melee ? 'Melee' : 'Ultimate';
  const singlesName = melee ? 'Melee' : 'Ultimate Singles';
  const meleeStandings = allStandings.filter((s) => s.game === 'Melee' && !isDoubles(s) && /singles|stampede|^melee$/i.test(s.eventName));
  const meleeTop = has('melee') ? winnersFromStandings(meleeStandings) : [];
  const redStandings = allStandings.filter((s) => /redemption/i.test(s.eventName));
  const redWinners = has('redemption') ? winnersFromStandings(redStandings).map((w) => ({ ...w, ultWins: winById[w.id] ?? 0 })) : [];
  const sideGroups = has('sides') ? (cfg.sideGroups ?? []).map((g) => ({ ...g, rows: allStandings.filter((s) => !isDoubles(s) && new RegExp(g.re, 'i').test(s.eventName)) })).filter((g) => g.rows.length) : [];
  const sideOther = has('sides') ? allStandings.filter((s) => !isDoubles(s) && !MAIN_RE.test(s.eventName) && s.game !== 'Melee' && !sideGroups.some((g) => g.rows.includes(s))) : [];

  // what clicking a bar or dot lists
  const tById = new Map(tournaments.map((t) => [t.id, t]));
  // a date for page html: the year rides bold so year-first dates scan faster. downloads and tooltips keep plain dstr
  const dhtml = (ts) => `<b>${dstr(ts).slice(0, 4)}</b>${dstr(ts).slice(4)}`;
  const tLink = (t) => ({ n: esc(t.name), d: dhtml(t.startAt), u: 'https://www.start.gg/' + t.slug });
  const anyNight = new Map(counted.tournaments.map((t) => [String(t.id), t]));
  const nightOfRow = (s) => tById.get(s.tournamentId) ?? anyNight.get(String(s.tournamentId));
  const resultLink = (s, place) => ({ n: esc(`${s.tournamentName ?? nightOfRow(s)?.name ?? s.eventName} · ${s.eventName}${place ? ' · ' + ordinal(place) : ''}`), d: dhtml(s.startAt), u: 'https://www.start.gg/' + (s.eventSlug ?? s.slug ?? nightOfRow(s)?.slug) });
  const sourceButton = (key, value) => `<button type="button" class="sourcecell clickable" data-k="${esc(key)}">${esc(value)}</button>`;
  // a set's page only opens under its event's path. start.gg sends a bare /set/id to a 404
  // off-week tournaments keep no events list, so theirs come from the standings
  const eventSlugs = new Map([
    ...tourEvents.flatMap((t) => (t.events ?? []).map((e) => [String(e.id), e.slug])),
    ...[...savedStandings, ...readBoth('offweek-standings.json')].map((s) => [String(s.eventId), s.eventSlug]),
  ].filter(([, eventSlug]) => eventSlug));
  const setUrl = (eventId, setId) => (eventSlugs.get(String(eventId)) ? `https://www.start.gg/${eventSlugs.get(String(eventId))}/set/${setId}` : null);
  const placeByPid = {};
  for (const s of ultStandings) {
    const t = tById.get(s.tournamentId);
    if (!t) continue;
    for (const p of s.standings) {
      // both partners of a doubles team
      for (const player of p.players?.length ? p.players : [null]) {
        const pid = player?.id != null ? String(player.id) : 'name:' + p.name;
        placeByPid[pid] ??= Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, []]));
        if (p.placement >= 1 && p.placement <= 8) placeByPid[pid][p.placement].push(resultLink(s, p.placement));
      }
    }
  }
  const enteredByPid = {};
  for (const r of attendanceRows) {
    const t = tById.get(r.tournamentId);
    if (!t) continue;
    const seen = new Set();
    for (const e of r.entrants) for (const p of e.players ?? []) {
      const pid = p.id != null ? String(p.id) : 'name:' + (p.tag ?? e.name);
      if (seen.has(pid)) continue;
      seen.add(pid);
      (enteredByPid[pid] ??= []).push(tLink(t));
    }
  }
  const winInfo = {};
  for (const [pid, places] of Object.entries(placeByPid)) {
    for (const [place, links] of Object.entries(places)) {
      if (links.length) winInfo[`p${place}:${pid}`] = { title: `${tagOf(pid)} · ${ordinal(Number(place))} · ${count(links.length, 'result')}`, links };
    }
    const links = Object.values(places).flat();
    winInfo['top8:' + pid] = { title: `${tagOf(pid)} · ${count(links.length, 'top 8')}`, links };
  }
  const placementCell = (pid, place, value) => `<td>${value ? sourceButton(`p${place}:${pid}`, value) : 0}</td>`;
  const top8Cell = (pid, value) => `<td>${value ? sourceButton('top8:' + pid, value) : 0}</td>`;
  const attendanceCell = (pid, value) => `<td>${value && winInfo['e:' + pid] ? sourceButton('e:' + pid, value) : value}</td>`;
  // a player and the events behind them, for popups that name people. the count opens that player's own list
  const eventsOf = new Map(enteredList.map((p) => [String(p.id), p.events]));
  const personItem = (pid, tag) => `${profileOf(pid, tagOf(pid, tag))}${eventsOf.has(String(pid)) ? ` · ${sourceButton('e:' + pid, count(eventsOf.get(String(pid)), 'event'))}` : ''}`;
  // wins and top 8s from any group of brackets, like redemption or a side bracket, each opening its own results
  const groupResults = (prefix, label, rows) => {
    const results = {};
    for (const s of rows) for (const p of s.standings) {
      if (p.placement < 1 || p.placement > 8) continue;
      // the same ids winnersFromStandings counts, so a cell and its list always match
      for (const pl of p.players?.length ? p.players : [{ id: null }]) {
        const mine = results[pl?.id != null ? String(pl.id) : 'name:' + p.name] ??= { win: [], top8: [] };
        mine.top8.push(resultLink(s, p.placement));
        if (p.placement === 1) mine.win.push(resultLink(s, 1));
      }
    }
    return (w, kind) => {
      const links = results[String(w.id)]?.[kind] ?? [];
      if (!links.length) return '0';
      const key = `${prefix}:${kind}:${w.id}`;
      winInfo[key] = { title: `${w.tag} · ${label} · ${count(links.length, kind === 'win' ? 'win' : 'top 8')}`, links };
      return sourceButton(key, links.length);
    };
  };
  const scopedResults = (pid, value, label, rows, placement = null) => {
    const key = `${label}:${pid}:${rows.map((r) => r.eventId).join(',')}`;
    const links = rows.filter((s) => placement == null
      ? ratedRows.some((r) => r.eventId === s.eventId && entrantIds(r).has(String(pid)))
      : s.standings.some((p) => p.placement <= placement && (p.players ?? []).some((pl) => String(pl.id) === String(pid))))
      .map((s) => resultLink(s));
    if (!links.length) return esc(value);
    winInfo[key] = { title: `${tagOf(pid)} · ${label}`, links };
    return sourceButton(key, value);
  };
  if (has('redemption')) {
    const redWinByPid = {};
    for (const s of redStandings) {
      const t = tById.get(s.tournamentId);
      if (!t) continue;
      const w = s.standings.find((x) => x.placement === 1);
      if (w) {
        const pid = w.players[0]?.id != null ? String(w.players[0].id) : 'name:' + w.name;
        (redWinByPid[pid] ??= []).push(tLink(t));
      }
    }
    for (const w of redWinners) {
      const links = redWinByPid[w.id] ?? [];
      if (links.length) winInfo['r:' + w.id] = { title: `${w.tag} · ${count(links.length, 'redemption win')}`, links };
    }
  }
  for (const p of enteredList) {
    const links = enteredByPid[p.id] ?? [];
    if (links.length) winInfo['e:' + p.id] = { title: `${p.tag} · entered ${count(links.length, 'event')}`, links };
  }
  // attendance histogram bars: everyone in that events-entered bracket, most first
  histogram.forEach((b, i) => {
    const players = enteredList
      .filter((p) => p.events >= b.min && (b.max == null || p.events <= b.max))
      .sort((a, z) => z.events - a.events || a.tag.localeCompare(z.tag));
    if (players.length) winInfo['h:' + i] = {
      title: `Players with ${b.label} event${b.label === '1' ? '' : 's'} (${players.length})`,
      items: players.map((p) => personItem(p.id, p.tag)),
    };
  });
  streaks.forEach((r, i) => {
    const links = [];
    for (const s of ultStandings) {
      const x = s.standings.find((p) => p.placement === 1);
      if (x?.players[0]?.id != null && String(x.players[0].id) === String(r.pid) && s.startAt >= r.from && s.startAt <= r.to) {
        const t = tById.get(s.tournamentId);
        if (t) links.push(tLink(t));
      }
    }
    winInfo['s:' + i] = { title: `${r.tag} · streak of ${r.n} (${dstr(r.from)} → ${dstr(r.to)})`, links };
  });
  // year bars: every tournament in that period, with a mini attendance chart on top of the list
  const minisvg = (ns) => {
    const w = 440, h = 110, pad = 8;
    const max = Math.max(1, ...ns.map((t) => t.numAttendees));
    const X = (i) => pad + (i / Math.max(1, ns.length - 1)) * (w - pad * 2);
    const Y = (v) => pad + (1 - v / max) * (h - pad * 2 - 14);
    const pts = ns.map((t, i) => `${X(i).toFixed(1)},${Y(t.numAttendees).toFixed(1)}`).join(' ');
    const dots = ns.map((t, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(t.numAttendees).toFixed(1)}" r="2.5" fill="#4c78a8"><title>${esc(t.name)} (${dstr(t.startAt)}): ${t.numAttendees}</title></circle>`).join('');
    return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="max-width:100%;height:auto;display:block;margin:4px 0 8px" role="img"><polyline fill="none" stroke="#4c78a8" stroke-width="2" points="${pts}"/>${dots}<text x="${pad}" y="${h - 2}" font-size="10" fill="#666">${dstr(ns[0].startAt)} → ${dstr(ns.at(-1).startAt)}</text></svg>`;
  };
  for (const r of yearRows) {
    const links = byDate.filter((t) => new Date(t.startAt * 1000).getUTCFullYear() === Number(r.key)).map((t) => tLink(t));
    if (links.length) winInfo['y:' + r.key] = { title: `${r.year} · ${count(r.editions, 'event')}`, html: minisvg(byDate.filter((t) => new Date(t.startAt * 1000).getUTCFullYear() === Number(r.key))), links };
  }
  if (acadRows) for (const r of acadRows) {
    const links = byDate.filter((t) => academicStartYear(t.startAt) === Number(r.key)).map((t) => tLink(t));
    if (links.length) winInfo['ya:' + r.key] = { title: `${r.year} academic year · ${count(r.editions, 'event')}`, html: minisvg(byDate.filter((t) => academicStartYear(t.startAt) === Number(r.key))), links };
  }

  // the images/ files stay svg. the page draws its bars as html rows and gives each line chart a
  // compact phone version
  const lineCharts = (wide, narrow) => `<div class="chart-wide">${wide}</div><div class="chart-narrow">${narrow}</div>`;
  // a long bar list shows its top and folds the rest away, on one scale, so a card with 1,300 players isn't 30 phone
  // screens of bars. the table under it still has everyone
  const foldedBars = (items, options) => {
    if (items.length <= 30) return barList(items, options);
    const max = Math.max(...items.map((it) => it.value)) || 1;
    return `${barList(items.slice(0, 25), { ...options, max })}<details class="morebars"><summary>Show all ${items.length}</summary>${barList(items.slice(25), { ...options, max })}</details>`;
  };
  const attChart = line(att);
  const attChartNarrow = line(att, { width: 380, height: 380, compact: true });
  writeOut(`${OUT}/images/attendance.svg`, attChart.svg);
  // a month's popup lists every tournament that ran in it, across all years
  for (const r of season) {
    if (!r.tournaments) continue;
    const links = byDate.filter((t) => new Date(t.startAt * 1000).getUTCMonth() === r.month).map((t) => tLink(t));
    if (links.length) winInfo['m:' + r.month] = { title: `${r.name} · ${count(r.tournaments, 'event')}, avg ${Math.round(r.avgAttendees)}`, links };
  }
  const seasonItems = season.map((r) => ({ label: r.short, value: r.avgAttendees == null ? 0 : Math.round(r.avgAttendees), color: r.tournaments ? '#4c78a8' : '#cccccc', key: r.month }));
  writeOut(`${OUT}/images/seasonality.svg`, hbars(seasonItems, { labelW: 50, valueFn: (it) => it.value ? String(it.value) : '—' }));
  const seasonChart = barList(seasonItems, { labelW: 40, valueFn: (it) => it.value ? String(it.value) : '—', keyFn: (it) => 'm:' + it.key });
  const winItems = winners.filter((w) => w.wins > 0).map((w) => ({ label: w.tag, value: w.wins, color: '#54a24b', pid: w.id }));
  writeOut(`${OUT}/images/winners.svg`, hbars(winItems, { labelW: 190 }));
  const winChart = foldedBars(winItems, { labelW: 170, keyFn: (it) => 'p1:' + it.pid });
  const streakItems = streaks.map((r, i) => ({ label: r.tag, value: r.n, color: '#54a24b', idx: i }));
  const streakChart = barList(streakItems, { labelW: 170, keyFn: (it) => 's:' + it.idx });
  const attPItems = enteredList.map((p) => ({ label: p.tag, value: p.events, color: '#e377c2', pid: p.id }));
  writeOut(`${OUT}/images/attendance-players.svg`, hbars(attPItems, { labelW: 190 }));
  const attPChart = foldedBars(attPItems, { labelW: 170, keyFn: (it) => 'e:' + it.pid });
  const attPChartRegular = foldedBars(attPItems.filter((it) => it.value >= 3), { labelW: 170, keyFn: (it) => 'e:' + it.pid });
  const histItems = histogram.map((b, i) => ({ label: b.label + ' events', value: b.players, color: '#4c78a8', bucket: i }));
  writeOut(`${OUT}/images/attendance-histogram.svg`, hbars(histItems, { labelW: 90 }));
  const histChart = barList(histItems, { labelW: 90, keyFn: (it) => 'h:' + it.bucket });
  const growthPoints = cumulative.map((p) => { const t = tById.get(p.tournamentId); return { ...p, date: dstr(p.startAt), name: t?.name ?? '' }; });
  const growthChart = growthLine(growthPoints);
  writeOut(`${OUT}/images/cumulative-players.svg`, growthChart);
  const growthChartNarrow = growthLine(growthPoints, { width: 380, height: 240, compact: true });
  // newcomers read by the same year the page does: academic years on a school-year series
  const yearRowsShown = cfg.academic
    ? (() => {
      const byYear = new Map();
      for (const r of flow.perEvent) {
        const key = academicStartYear(r.startAt);
        if (!byYear.has(key)) byYear.set(key, { year: `${key}–${String(key + 1).slice(2)}`, entrants: 0, first: 0, second: 0, returning: 0 });
        const o = byYear.get(key);
        o.entrants += r.entrants; o.first += r.first; o.second += r.second; o.returning += r.returning;
      }
      return [...byYear.entries()].sort((a, b) => a[0] - b[0]).map(([, o]) => o);
    })()
    : flow.perYear;
  // a newcomer bar's popup names everyone who played their first event that year
  const firstSeen = new Map();
  for (const r of attendanceRows) {
    const at = startAtOfRow(r);
    for (const [pid, tag] of entrantIds(r).entries()) {
      if (!firstSeen.has(pid) || at < firstSeen.get(pid).at) firstSeen.set(pid, { at, tag });
    }
  }
  const newNames = new Map();
  for (const [pid, { at, tag }] of firstSeen) {
    const year = cfg.academic ? `${academicStartYear(at)}–${String(academicStartYear(at) + 1).slice(2)}` : String(new Date(at * 1000).getUTCFullYear());
    if (!newNames.has(year)) newNames.set(year, []);
    newNames.get(year).push({ pid, tag: tagOf(pid, tag) });
  }
  for (const [year, people] of newNames) {
    people.sort((a, b) => a.tag.localeCompare(b.tag));
    winInfo['nw:' + year] = {
      title: `Newcomers ${year} · ${count(people.length, 'player')}`,
      items: people.map((p) => personItem(p.pid, p.tag)),
    };
  }
  const newcomersChart = barList(yearRowsShown.map((r) => ({ label: String(r.year), value: r.first, color: '#9467bd', key: String(r.year) })), { labelW: 50, keyFn: (it) => 'nw:' + it.key });
  writeOut(`${OUT}/images/newcomers-per-year.svg`, hbars(flow.perYear.map((r) => ({ label: String(r.year), value: r.first, color: '#9467bd' })), { labelW: 80 }));
  writeOut(`${OUT}/images/editions-per-year.svg`, hbars(yearRows.map((r) => ({ label: String(r.year), value: r.editions, color: '#72b7b2' })), { labelW: 80 }));
  const editionsChart = barList(yearRows.map((r) => ({ label: String(r.year), value: r.editions, color: '#72b7b2', key: r.key })), { labelW: 50, keyFn: (it) => 'y:' + it.key });
  const avgChart = barList(yearRows.map((r) => ({ label: String(r.year), value: Math.round(r.avgAtt), color: '#1e40af', key: r.key })), { labelW: 50, keyFn: (it) => 'y:' + it.key, valueFn: (it) => String(it.value) });
  let attChartAcad = null, attChartAcadNarrow = null, editionsAcadChart = '', avgAcadChart = '';
  if (cfg.academic) {
    attChartAcad = line(att, { period: 'academic' });
    attChartAcadNarrow = line(att, { period: 'academic', width: 380, height: 380, compact: true });
    writeOut(`${OUT}/images/attendance-academic.svg`, attChartAcad.svg);
    writeOut(`${OUT}/images/editions-academic.svg`, hbars(acadRows.map((r) => ({ label: r.year, value: r.editions, color: '#72b7b2' })), { labelW: 80 }));
    editionsAcadChart = barList(acadRows.map((r) => ({ label: r.year, value: r.editions, color: '#72b7b2', key: r.key })), { labelW: 70, keyFn: (it) => 'ya:' + it.key });
    avgAcadChart = barList(acadRows.map((r) => ({ label: r.year, value: Math.round(r.avgAtt), color: '#1e40af', key: r.key })), { labelW: 70, keyFn: (it) => 'ya:' + it.key, valueFn: (it) => String(it.value) });
  }
  // a character's popup carries its sample: games, players, wins, winrate and the 95% range
  const characterPlayers = new Map(), characterEvents = new Map();
  for (const row of charRows) for (const g of row.games) {
    if (!g.wChar || !g.lChar) continue;
    for (const [name, players] of [[g.wChar, g.wPlayers], [g.lChar, g.lPlayers]]) {
      if (!characterPlayers.has(name)) characterPlayers.set(name, new Map());
      for (const p of players ?? []) characterPlayers.get(name).set(String(p.id), p.tag);
      if (!characterEvents.has(name)) characterEvents.set(name, new Map());
      characterEvents.get(name).set(row.eventId, resultLink(row));
    }
  }
  for (const c of charList) {
    const r = wilson(c.wins, c.games);
    winInfo['c:' + c.name] = {
      title: `${c.name} · ${c.games} games`,
      items: [
        `${c.wins} game wins · ${(c.winrate * 100).toFixed(1)}% winrate (95% ${(r.low * 100).toFixed(1)}–${(r.high * 100).toFixed(1)}%)`,
        `${users[c.name] ?? 0} players played them`,
        ...[...(characterPlayers.get(c.name) ?? [])].sort((a, b) => tagOf(a[0], a[1]).localeCompare(tagOf(b[0], b[1]))).map(([id, tag]) => profileOf(id, tagOf(id, tag))),
      ],
      html: `<p>${[...(characterEvents.get(c.name)?.values() ?? [])].map((l) => `<a href="${esc(l.u)}">${l.n}</a>`).join(' · ')}</p>`,
    };
  }
  const charGamesItems = charList.map((c) => ({ label: c.name, value: c.games, color: '#4c78a8', key: c.name, icon: charHead(game, c.name) }));
  const charWinItems = charList.filter((c) => c.games >= MIN_CHAR_GAMES).sort((a, b) => b.winrate - a.winrate || b.games - a.games).map((c) => ({ label: `${c.name} (${c.games})`, name: c.name, games: c.games, value: Math.round(c.winrate * 1000) / 10, color: '#eeca3b', key: c.name, icon: charHead(game, c.name) }));
  writeOut(`${OUT}/images/characters-games.svg`, hbars(charGamesItems, { labelW: 150 }));
  if (charWinItems.length) writeOut(`${OUT}/images/characters-winrate.svg`, hbars(charWinItems, { labelW: 150, valueFn: (it) => it.value + '%' }));
  const charGamesChart = foldedBars(charGamesItems, { labelW: 150, keyFn: (it) => 'c:' + it.key });
  // on the page the game count rides in the value, so a phone cutting a long
  // name short still shows the sample size
  const charWinChart = foldedBars(charWinItems.map((it) => ({ ...it, label: it.name })), { labelW: 150, valueW: 6.5, valueFn: (it) => `${it.value.toFixed(1)}% (${it.games})`, keyFn: (it) => 'c:' + it.key });
  let redChart = '';
  if (has('redemption')) {
    const redItems = redWinners.filter((w) => w.wins > 0).map((w) => ({ label: w.tag, value: w.wins, color: '#8c564b', pid: w.id }));
    writeOut(`${OUT}/images/redemption.svg`, hbars(redItems, { labelW: 190 }));
    redChart = foldedBars(redItems, { labelW: 170, keyFn: (it) => 'r:' + it.pid });
  }

  // the downloads in data/. a .csv gets rows, anything else goes out as json
  const writeData = (name, value) => {
    if (writeFiles || dataFolder) writeRetrying(`${DATA}/${name}`, name.endsWith('.csv') ? csv(value) : JSON.stringify(value, null, 2));
  };
  // percentages to one decimal, the way every download has them
  const tenths = (x) => Math.round(x * 1000) / 10;
  writeData('tournaments.json', tournaments.map((t) => ({
    id: t.id, name: t.name, slug: t.slug, url: 'https://www.start.gg/' + t.slug, date: dstr(t.startAt), startAt: t.startAt,
    attendees: t.numAttendees, ultimateEntrants: entrantsOf.get(t.id) ?? null, winner: ultWinnerOf[t.id] ?? null,
    ultimateWinner: winnerTag(t.id, MAIN_RE), redemptionWinner: winnerTag(t.id, /redemption/i), meleeWinner: winnerTag(t.id, /melee/i),
  })));
  writeData('tournaments.csv', [
    ['id', 'date', 'name', 'attendees', 'ultimate_entrants', 'winner_tag', 'url'],
    ...tournaments.map((t) => [t.id, dstr(t.startAt), t.name, t.numAttendees, entrantsOf.get(t.id) ?? '', ultWinnerOf[t.id]?.tag ?? '', 'https://www.start.gg/' + t.slug]),
  ]);
  writeData('winners.json', winners.map((w) => ({
    id: w.id, tag: w.tag, aliases: w.names, wins: w.wins, seconds: w.seconds, thirds: w.thirds, fourths: w.fourths, fifths: w.fifths, sevenths: w.sevenths, top8: w.top8,
    mostUsedCharacter: w.sig ? { name: w.sig[0], games: w.sig[1] } : null, first: dstr(w.firstDate), last: dstr(w.lastDate),
  })));
  writeData('winners.csv', [
    ['player_id', 'tag', 'wins', '2nd', '3rd', '4th', '5th', '7th', 'top8', 'most_used_character', 'aliases'],
    ...winners.map((w) => [w.id, w.tag, w.wins, w.seconds, w.thirds, w.fourths, w.fifths, w.sevenths, w.top8, w.sig ? `${w.sig[0]} (${w.sig[1]})` : '', w.names.join(' | ')]),
  ]);
  const matchupRows = matchupsFull.chars.flatMap((a) => matchupsFull.chars.filter((b) => b !== a && matchupsFull.cells[a]?.[b]).map((b) => {
    const cell = matchupsFull.cells[a][b];
    return { character: a, opponent: b, games: cell.games, wins: cell.wins, winrate: tenths(cell.winrate) };
  }));
  writeData('charts-data.json', {
    attendance: att, winners: winners.filter((w) => w.wins > 0), characters: charList, editionsPerYear: yearRows,
    largest: top ? { ...top, url: 'https://www.start.gg/' + top.slug } : null, streaks, meleeTop, entered: enteredList,
    attendanceHistogram: histogram, returnRates: rates, seasonality: season, newcomersByYear: flow.perYear,
    cumulativePlayers: growthPoints.map((p) => ({ date: p.date, startAt: p.startAt, newPlayers: p.newPlayers, distinctEver: p.total })),
    matchups: { characters: matchupsFull.chars, rows: matchupRows },
    crossSeries: bothSeries,
    redemption: redWinners.filter((w) => w.wins > 0).map((w) => ({ tag: w.tag, wins: w.wins, top8: w.top8, ultWins: w.ultWins })),
  });
  if (charList.length) {
    const range = (c) => wilson(c.wins, c.games);
    writeData('characters.json', {
      coverage: { ...coverage, gamesWithCharacters: totalGames },
      note: 'winrateLow95/High95: 95% wilson interval on the winrate. players: distinct player ids who played the character',
      characters: charList.map((c) => ({ ...c, players: users[c.name] ?? 0, winrateLow95: tenths(range(c).low), winrateHigh95: tenths(range(c).high) })),
    });
    writeData('characters.csv', [
      ['character', 'games', 'players', 'game_wins', 'winrate', 'winrate_low_95', 'winrate_high_95'],
      ...charList.map((c) => [c.name, c.games, users[c.name] ?? 0, c.wins, tenths(c.winrate) + '%', pct1(range(c).low), pct1(range(c).high)]),
    ]);
    writeData('matchups.json', {
      characters: matchupsFull.chars,
      note: 'row character winrate, games with both characters reported only, mirror matches excluded. every character pair with a reported game, not just the ones in the page matrix',
      matchups: matchupRows,
    });
    writeData('matchups.csv', [['character', 'opponent', 'games', 'wins', 'winrate'], ...matchupRows.map((r) => [r.character, r.opponent, r.games, r.wins, r.winrate + '%'])]);
  }
  writeData('attendance.json', enteredList.map((p) => ({ id: p.id, tag: p.tag, eventsEntered: p.events, ultimateWins: p.ultWins })));
  writeData('attendance.csv', [
    ['player_id', 'tag', 'events_entered', 'ultimate_wins'],
    ...enteredList.map((p) => [p.id, p.tag, p.events, p.ultWins]),
  ]);
  writeData('doubles.json', shownDoubles);
  writeData('retention.json', {
    distinctPlayers: rates.distinct, totalEntries: rates.totalEntries, firstTimeRate: tenths(rates.firstTimeRate),
    histogram, returnRates: rates.stages, byYear: flow.perYear,
    cumulative: growthPoints.map((p) => ({ date: p.date, newPlayers: p.newPlayers, distinctEver: p.total })),
    byPeriod: retention.map((r) => ({ ...r, period: periodLabel(r.period), retention: r.retention == null ? null : tenths(r.retention) })),
  });
  writeData('retention.csv', [
    ['events_entered', 'people'],
    ...histogram.map((b) => [b.label, b.players]),
  ]);
  writeData('seasonality.json', season);
  writeData('seasonality.csv', [['month', 'tournaments', 'total_attendees', 'avg_attendees'], ...season.map((r) => [r.name, r.tournaments, r.totalAttendees, r.avgAttendees ?? ''])]);
  if (bothSeries.length) {
    writeData('cross-series.json', bothSeries.map((r) => ({
      id: r.id, tag: r.tag, aliases: r.names, combinedEvents: r.totalEvents, combinedWins: r.totalWins, combinedTop8: r.totalTop8, perSeries: r.per,
    })));
    const eachSeries = (column) => seriesData.map((s) => seriesLabel(s.slug) + '_' + column);
    writeData('cross-series.csv', [
      ['player_id', 'tag', 'combined_events', ...eachSeries('events'), 'combined_wins', ...eachSeries('wins'), 'aliases'],
      ...bothSeries.map((r) => [
        r.id, r.tag, r.totalEvents, ...seriesData.map((s) => r.per[s.slug]?.events ?? 0),
        r.totalWins, ...seriesData.map((s) => r.per[s.slug]?.wins ?? 0), r.names.join(' | '),
      ]),
    ]);
  }
  if (has('sides')) {
    writeData('standings-ultimate.json', ultStandings);
    writeData('side-winners.json', sideGroups.map((g) => ({
      group: g.label, events: g.rows.length,
      winners: winnersFromStandings(g.rows).map((w) => ({ tag: w.tag, aliases: w.names, wins: w.wins, top8: w.top8 })),
    })));
  }
  if (rivalries.length) {
    const metOn = (at) => (at ? dstr(at) : null);
    writeData('head-to-head.json', {
      note: 'all completed Ultimate Singles sets, excluding DQs and doubles. games come from set scores, so only scoredSets of them add games',
      sets: rivalSets,
      scoredSets: rivalScored,
      pairs: rivalries.map((r) => ({
        a: { id: r.a.id, tag: tagOf(r.a.id, r.a.tag) }, b: { id: r.b.id, tag: tagOf(r.b.id, r.b.tag) },
        sets: r.sets, aSets: r.aSets, bSets: r.bSets, aGames: r.aGames, bGames: r.bGames, scoredSets: r.scoredSets,
        first: metOn(r.first), last: metOn(r.last),
      })),
    });
    writeData('head-to-head.csv', [
      ['player_a_id', 'player_a', 'player_b_id', 'player_b', 'sets', 'a_sets', 'b_sets', 'a_games', 'b_games', 'scored_sets', 'first_met', 'last_met'],
      ...rivalries.map((r) => [
        r.a.id, tagOf(r.a.id, r.a.tag), r.b.id, tagOf(r.b.id, r.b.tag), r.sets, r.aSets, r.bSets,
        r.aGames, r.bGames, r.scoredSets, metOn(r.first) ?? '', metOn(r.last) ?? '',
      ]),
    ]);
  }
  // each player's events, top 8s and wins per year, for the trend
  const yearsOf = (id) => Object.fromEntries(Object.entries(trend.players.find((t) => t.id === id)?.per ?? {})
    .map(([k, v]) => [periodLabel(k), { entered: v.entered, top8: v.top8, wins: v.wins }]));
  writeData('top8-rates.json', {
    note: 'Ultimate Singles events with an entrant list. top8Rate is top 8s over events entered',
    players: top8Rows.map((p) => ({
      id: p.id, tag: tagOf(p.id, p.tag), entered: p.entered, top8: p.top8, wins: p.wins,
      top8Rate: tenths(p.top8Rate), winRate: tenths(p.winRate), byPeriod: yearsOf(p.id),
    })),
  });
  writeData('top8-rates.csv', [
    ['player_id', 'tag', 'events_entered', 'top8s', 'wins', 'top8_rate', 'win_rate'],
    ...top8Rows.map((p) => [p.id, tagOf(p.id, p.tag), p.entered, p.top8, p.wins, pct1(p.top8Rate), pct1(p.winRate)]),
  ]);
  writeData('favourites.json', {
    note: 'favourite: the entrant with the most tournament wins in the 365 days before that event, ties all count. outcome is favourite, upset, open (nobody had a recent tournament win) or unknown (no entrant list)',
    byPeriod: spread.map((r) => ({
      period: periodLabel(r.period), nights: r.nights, champions: r.champions, firstWinners: r.firstWins,
      mostWins: { tag: tagOf(r.top.id, r.top.tag), wins: r.top.wins }, topShare: tenths(r.topShare), favouriteWon: r.favourite, upsets: r.upset,
    })),
    nights: favResults.map((r) => ({
      date: dstr(r.startAt), tournament: tById.get(r.tournamentId)?.name ?? null, winner: tagOf(r.winner.id, r.winner.tag),
      winnerWinsPastYear: r.winnerWins, favourites: r.favourites.map((f) => tagOf(f.id, f.tag)), favouriteWinsPastYear: r.favouriteWins,
      favouritePlace: r.favouritePlace, outcome: r.outcome, firstWin: r.firstWin,
    })),
  });
  if (has('redemption')) {
    writeData('standings.json', allStandings);
    writeData('redemption-winners.json', redWinners.map((w) => ({ id: w.id, tag: w.tag, aliases: w.names, redemptionWins: w.wins, top8: w.top8, ultimateWins: w.ultWins })));
    writeData('redemption-winners.csv', [
      ['player_id', 'tag', 'redemption_wins', 'top8', 'ultimate_wins', 'aliases'],
      ...redWinners.map((w) => [w.id, w.tag, w.wins, w.top8, w.ultWins, w.names.join(' | ')]),
    ]);
  }

  // the cards, in the same order on every series
  const n = tournaments.length;
  // saved NASB side brackets, for the page that lists them
  const nasbResults = nasbOnly ? readJson('misc-standings.json', []) : [];
  const miscRows = nasbOnly ? miscBrackets([...['', 'pre-rebrand/', 'one-offs/'].flatMap((dir) => readJson(dir + 'tournaments-events.json', [])), ...readJson('misc-tournaments.json', [])], nasbResults) : [];
  const nasb = nasbOnly ? nasbStats(miscRows, nasbResults, foldId) : null;
  const allSeries = JSON.parse(readFileSync(path.join(ROOT, 'series', 'series.json'), 'utf8'));
  const switcher = seriesSwitcher(slug, allSeries, HUB);
  const builtDay = new Date().toISOString().slice(0, 10);
  const rangeText = nasbOnly ? `${miscRows.length} NASB brackets` : n ? `${count(shown.nights, 'event')}, ${dstr(countedNights[0].startAt)} → ${dstr(countedNights.at(-1).startAt)}` : count(shown.nights, 'event');
  const cards = [];
  const add = (id, label, html) => cards.push({ id, label, html });
  // the source and what this view includes
  if (cfg.about) {
    add('about', 'About', card('about', nasbOnly ? 'What is on this page' : 'Where the numbers come from',
      (view?.about ?? cfg.about).map((p) => `<p>${esc(p)}</p>`).join('')));
  }
  if (nasbOnly) {
    add('nasb-stats', 'The numbers', nasbCard(nasb));
    add('misc-brackets', 'Brackets', miscCard(miscRows));
  }
  if (shownDoubles.length) add('doubles', 'Doubles', doublesCard(shownDoubles));
  const yearsTable = (label, rows, prefix) => scrollTable(`<th>${label}</th><th>Events</th><th>Avg att.</th><th>Distinct champs</th><th class="wr">Most tournament wins</th>`,
    rows.map((r) => `<tr><td>${r.year}</td><td>${sourceButton(prefix + r.key, r.editions)}</td><td>${r.avgAtt}</td><td>${r.distinctChamps}</td><td>${esc(r.topChamp)}</td></tr>`).join('\n'));
  const toggle = (layer, label) => `<label><input type="checkbox" data-t="${layer}" checked> ${label}</label>`;
  const togglesHtml = `<div class="toggles">Show: ${[toggle('s-raw', 'attendance'), toggle('s-avg', 'average'), toggle('s-whole', 'whole trend'), toggle('s-year', 'yearly trends')].join(' ')}</div>`;
  // a school-year series reads by school year everywhere shown: calendar years stay off the page
  const avgNote = 'Click a bar for that year\'s mini attendance chart and every tournament in it.';
  // it shows the whole chart until someone presses Play
  const attPlay = (chartId) => attendancePlayer({ chartId, steps: [...att].sort((a, b) => a.startAt - b.startAt).map((t) => [t.startAt, t.date, t.attendees, t.name]) });
  const calendarYears = '<p><small>Click a dot to see its date (X) and attendees (Y). Hover right on a line and a marker snaps onto it with that point\'s X and Y beside it.</small></p>'
    + attPlay('attchart')
    + `<div class="scroll attchart" id="attchart">${lineCharts(attChart.svg, attChartNarrow.svg)}</div>`
    + '<h3>Events run per year</h3><p><small>Click a bar to see its year (X) and events (Y), and that year\'s tournaments.</small></p>'
    + `<div class="scroll">${editionsChart}</div>${yearsTable('Year', yearRows, 'y:')}`
    + `<h3>Average attendance per year</h3><p><small>${avgNote}</small></p><div class="scroll">${avgChart}</div>`;
  let attBody = togglesHtml + calendarYears;
  if (cfg.academic) {
    attBody = togglesHtml
      + '<p><small>Click a dot to see its date (X) and attendees (Y).</small></p>'
      + attPlay('attchart-acad')
      + `<div class="scroll attchart" id="attchart-acad">${lineCharts(attChartAcad.svg, attChartAcadNarrow.svg)}</div>`
      + '<h3>Events run per academic year</h3><p><small>Click a bar to see its academic year (X) and events (Y), and that year\'s tournaments.</small></p>'
      + `<div class="scroll">${editionsAcadChart}</div>${yearsTable('Academic year', acadRows, 'ya:')}`
      + `<h3>Average attendance per academic year</h3><p><small>${avgNote}</small></p><div class="scroll">${avgAcadChart}</div>`;
  }
  const sharedDates = crowds.length < n;
  add('att', 'Attendance', card('att', `Attendance over time (${count(crowds.length, 'event')}, avg ${avg})`,
    (sharedDates ? '<p><small>Two tournaments on the same date are one event here, and anyone at both counts once.</small></p>' : '') + attBody));
  const playedMonths = season.filter((r) => r.tournaments > 0);
  const bigMonth = playedMonths.reduce((a, b) => (!a || b.avgAttendees > a.avgAttendees ? b : a), null);
  const quietMonth = playedMonths.reduce((a, b) => (!a || b.avgAttendees < a.avgAttendees ? b : a), null);
  const darkMonths = season.filter((r) => r.tournaments === 0).map((r) => r.name);
  const seasonTbl = season.map((r) => `<tr><td>${r.name}</td><td>${r.tournaments}</td><td>${r.avgAttendees == null ? '—' : Math.round(r.avgAttendees)}</td><td>${r.tournaments ? r.totalAttendees : '—'}</td></tr>`).join('\n');
  if (bigMonth && quietMonth) add('season', 'Seasonality', card('season', 'Seasonality (average attendance by month of year)',
    `<p>Biggest month: <b>${esc(bigMonth.name)}</b>, ${Math.round(bigMonth.avgAttendees)} average over ${count(bigMonth.tournaments, 'event')}. `
    + `Quietest month with any: <b>${esc(quietMonth.name)}</b>, ${Math.round(quietMonth.avgAttendees)} over ${quietMonth.tournaments}.`
    + `${darkMonths.length ? ` No events at all in ${esc(darkMonths.join(', '))}.` : ''}</p>`
    + '<p><small>Click a bar to see every tournament that ran that month, across all years. Grey months never ran an event. Pooled over all years.</small></p>'
    + `<div class="scroll">${seasonChart}</div>${scrollTable('<th>Month</th><th>Events</th><th>Avg att.</th><th>Total att.</th>', seasonTbl)}`));
  const crowTop = top10.map((t, i) => `<tr><td>${i + 1}</td><td>${t.date}</td><td><a href="https://www.start.gg/${esc(t.slug)}">${esc(trunc(t.name, 55))}</a></td><td>${t.attendees}</td></tr>`).join('\n');
  if (top) add('crowds', 'Crowds', card('crowds', `Largest Attendance: ${top.attendees}`,
    `<p><a href="https://www.start.gg/${esc(top.slug)}">${esc(top.name)}</a> · ${top.date}</p><h3>Top 10 crowds</h3>${scrollTable('<th>#</th><th>Date</th><th class="tx">Tournament</th><th>Att.</th>', crowTop)}`));
  const latestRows = latest10.map((t) => `<tr><td>${dhtml(t.startAt)}</td><td><a href="https://www.start.gg/${esc(t.slug)}">${esc(trunc(t.name, 45))}</a></td><td>${t.numAttendees}</td><td>${t.entrants}</td><td>${t.winner ? (t.winner.id != null ? profileOf(t.winner.id, t.winner.tag) : esc(t.winner.tag)) : t.offweek ? '<i>off week</i>' : '<i>unknown</i>'}</td></tr>`).join('\n');
  add('recent', 'Recent', card('recent', 'Last 10 events', scrollTable(`<th>Date</th><th class="tx">Tournament</th><th>Att.</th><th class="lo">${gameTag} entrants</th><th class="tx">Winner</th>`, latestRows, false, 'class="wrap2"')));
  // the winner's name goes to start.gg: one link for one account, or a popup listing each account
  // when early start.gg days split them across several. slugs come from player-slugs.json, filled by
  // series/backfill-slugs.mjs; ids with no account behind them stay plain
  const wrows = winners.map((w, i) => {
    const gid = String(w.id);
    const ghosts = (ghostsOf.get(gid) ?? []).filter((id) => appearances.has(id) || winRows.has(id));
    let name = profileOf(gid, w.tag);
    if (ghosts.length) {
      const accts = [{ id: gid, tag: w.tag }, ...ghosts.map((id) => ({ id, tag: winRows.get(id)?.[0]?.tag ?? w.tag }))].filter((a) => appearances.has(a.id) || winRows.has(a.id));
      const rows = accts.map((a) => (winRows.get(a.id) ?? []).map((r) => ({ ...r, tag: a.tag })).flat()).flat();
      const items = accts.map((a) => {
        const mine = (winRows.get(a.id) ?? []).slice().sort((x, y) => x.startAt - y.startAt);
        const head = `${accountOf(a.id, a.tag)} · ${count(mine.length, 'tournament win')}`;
        const linked = mine.length ? mine : [...(appearances.get(a.id) ?? [])].map((id) => ({ tournamentId: id, startAt: tById.get(id)?.startAt })).sort((a, b) => a.startAt - b.startAt);
        return [head + (mine.length ? '' : ' · appearances below'), ...linked.map((r) => {
          const t = tById.get(r.tournamentId);
          return t ? `<div style="margin-left:14px"><a href="https://www.start.gg/${esc(t.slug)}">${esc(t.name)}</a> <small>${dhtml(r.startAt)}</small></div>` : null;
        }).filter(Boolean)];
      }).flat();
      winInfo['pa:' + gid] = { title: `${w.tag} · ${count(rows.length, 'tournament win')} across ${accts.length} accounts`, items };
      name = `<span class="clickable" style="cursor:pointer" data-k="pa:${gid}" title="several start.gg accounts, click to choose">${esc(w.tag)} <small>(${accts.length} accounts)</small></span>`;
    }
    return `<tr><td>${i + 1}</td><td>${name}</td>${placementCell(gid, 1, w.wins)}${placementCell(gid, 2, w.seconds)}${placementCell(gid, 3, w.thirds)}${placementCell(gid, 4, w.fourths)}${placementCell(gid, 5, w.fifths)}${placementCell(gid, 7, w.sevenths)}${top8Cell(gid, w.top8)}<td>${w.sig ? sourceButton('c:' + w.sig[0], w.sig[0] + ' (' + w.sig[1] + ')') + ' ' + charHead(game, w.sig[0]) : ''}</td><td>${esc(w.names.slice(0, 3).join(' / '))}${w.names.length > 3 ? '…' : ''}</td></tr>`;
  }).join('\n');
  // each date stays whole when the span wraps on a phone
  const streakTbl = streaks.map((r, i) => `<tr><td>${profileOf(r.pid, r.tag)}</td><td>${sourceButton('s:' + i, r.n)}</td><td><span class="nw">${dhtml(r.from)}</span> → <span class="nw">${dhtml(r.to)}</span></td></tr>`).join('\n');
  // closest without ever winning: the same data, just the winless end of it
  const chasing = bestWithoutWin(winners, 10);
  const chaseTbl = chasing.map((w, i) => `<tr><td>${i + 1}</td><td>${profileOf(w.id, w.tag)}</td>${top8Cell(w.id, w.top8)}</tr>`).join('\n');
  add('winners', 'Winners', card('winners', everyNight ? 'Most wins, on and off weeks (by start.gg player id, all aliases merged)' : `Most ${gameName} wins (by start.gg player id, all aliases merged)`,
    `<p><small>Singles results only. Doubles wins and team records are in their own section. Click a bar for the tournaments behind it.</small></p><div class="scroll">${winChart}</div><h3>Longest win streaks (consecutive tournaments)</h3><div class="scroll">${streakChart}</div>${scrollTable('<th class="tx">Player</th><th>Streak</th><th class="wr">Span</th>', streakTbl)}`
    + `${chaseTbl ? `<h3>Most top-8 finishes without a tournament win</h3>${scrollTable('<th>#</th><th class="tx">Player</th><th>Top 8s</th>', chaseTbl)}` : ''}`
    + `${filterInput('winners-q', 'winners-tbl', 'Search players…')}${scrollTable('<th>#</th><th class="tx">Player</th><th>1st</th><th>2nd</th><th>3rd</th><th>4th</th><th>5th</th><th>7th</th><th>Top 8s</th><th class="wr">Most used character</th><th class="lo">Aliases</th>', wrows, false, 'id="winners-tbl"')}`, '#4c78a8'));

  // consistency and form: top-8 rates over events entered
  const listedEvents = new Set(ratedRows.map((r) => r.eventId));
  const ratedNights = soloStandings.filter((s) => listedEvents.has(s.eventId) && hasTop8(s)).length;
  const rateCell = (f) => `<td data-v="${(f ?? 0).toFixed(4)}">${pct0(f)}</td>`;
  const steady = top8Rows.filter((p) => p.entered >= MIN_NIGHTS && p.top8 > 0);
  const steadyTbl = steady.map((p, i) => `<tr><td>${i + 1}</td><td>${profileOf(p.id, tagOf(p.id, p.tag))}</td><td>${scopedResults(p.id, p.entered, 'Singles events entered', soloStandings.filter(hasTop8))}</td>${top8Cell(p.id, p.top8)}`
    + `${rateCell(p.top8Rate)}${placementCell(p.id, 1, p.wins)}${rateCell(p.winRate)}</tr>`).join('\n');
  const trendTop = [...top8Rows].sort((a, b) => b.top8 - a.top8 || b.wins - a.wins).slice(0, 12);
  const trendById = Object.fromEntries(trend.players.map((t) => [t.id, t]));
  const trendTbl = trendTop.map((p) => `<tr><td>${profileOf(p.id, tagOf(p.id, p.tag))}</td>${trend.periods.map((k) => {
    const c = trendById[p.id]?.per[k];
    return c ? `<td data-v="${c.top8Rate.toFixed(4)}">${scopedResults(p.id, pct0(c.top8Rate) + ' · ' + c.top8 + '/' + c.entered, periodLabel(k) + ' singles results', soloStandings.filter((s) => periodOf(s.startAt) === k && hasTop8(s)))}</td>` : '<td data-v="">—</td>';
  }).join('')}${rateCell(p.top8Rate)}</tr>`).join('\n');
  const formTbl = form.map((p) => `<tr><td>${profileOf(p.id, tagOf(p.id, p.tag))}</td><td>${scopedResults(p.id, p.entered, 'Recent singles events', lastNights)}</td><td>${scopedResults(p.id, p.top8, 'Recent top 8s', lastNights, 8)}</td><td>${scopedResults(p.id, p.wins, 'Recent wins', lastNights, 1)}</td>${rateCell(top8ById[p.id]?.top8Rate)}</tr>`).join('\n');
  if (top8Rows.length) {
    add('form', 'Consistency', card('form', everyNight ? 'Consistency and form (top 8s per event entered, on and off weeks)' : `Consistency and form (${singlesName} top 8s per event entered)`,
      `<p><small>Top-8 rate is top 8s over events entered, from the ${ratedNights} events with both a reported top 8 and an entrant list. Standings go to 8th, so a top 8 is the finest placement the data has.${soloStandings.length < ultStandings.length ? ' Doubles events stay out, since those top 8s are teams.' : ''}</small></p>`
      + `<h3>Most consistent (${MIN_NIGHTS}+ events entered)</h3>${filterInput('form-q', 'form-tbl', 'Search players…')}`
      + scrollTable('<th>#</th><th class="tx">Player</th><th>Events</th><th>Top 8s</th><th>Top-8 rate</th><th>Wins</th><th class="lo">Win rate</th>', steadyTbl, false, 'id="form-tbl"')
      + `<h3>Top-8 rate by ${unit}</h3><p><small>The ${trendTop.length} players with the most top 8s. `
      + `Each cell is that ${unit}'s top-8 rate, then top 8s over events entered. A dash means they didn't enter that ${unit}.</small></p>`
      + scrollTable('<th class="tx">Player</th>' + trend.periods.map((k) => `<th class="wr">${periodLabel(k)}</th>`).join('') + '<th>All</th>', trendTbl)
      + `<h3>Form: the last ${lastNights.length} events</h3><p><small>`
      + `${lastNights.length ? `${dhtml(lastNights[0].startAt)} to ${dhtml(lastNights.at(-1).startAt)}. ` : ''}`
      + 'Everyone with a top 8 in that run, next to their top-8 rate over every event in this view.</small></p>'
      + scrollTable('<th class="tx">Player</th><th>Events</th><th>Top 8s</th><th>Wins</th><th>Top-8 rate here</th>', formTbl), '#54a24b'));
  }

  // favourites and upsets: who was expected to win each event
  const decided = favResults.filter((r) => r.outcome === 'favourite' || r.outcome === 'upset');
  const favWon = decided.filter((r) => r.outcome === 'favourite').length;
  const openNights = favResults.filter((r) => r.outcome === 'open').length;
  const firstWins = firstTournamentWins(soloStandings).map((r) => ({ ...soloStandings.find((s) => s.startAt === r.startAt && s.standings.some((p) => p.placement === 1 && p.players?.some((pl) => String(pl.id) === r.id))), ...r, winner: { id: r.id, tag: r.tag } }));
  const champCount = new Set(favResults.map((r) => r.winner.id)).size;
  const placeText = (p) => (p == null ? 'outside top 8' : ordinal(p));
  const favouriteCell = (r) => (r.favouriteRate == null
    ? '<td data-v="">—</td>'
    : `<td data-v="${r.favouriteRate.toFixed(4)}">${pct0(r.favouriteRate)} <small class="nw">${r.favourite}/${r.favourite + r.upset}</small></td>`);
  const spreadTbl = spread.map((r) => `<tr><td>${periodLabel(r.period)}</td><td>${r.nights}</td><td>${r.champions}</td><td>${r.firstWins}</td>`
    + `<td>${esc(tagOf(r.top.id, r.top.tag))} (${r.top.wins})</td>${rateCell(r.topShare)}${favouriteCell(r)}</tr>`).join('\n');
  const historyFile = path.join(ROOT, 'research_notes/global-player-history.json');
  const globalHistory = existsSync(historyFile) ? JSON.parse(readFileSync(historyFile, 'utf8')) : null;
  const globalUpsets = globalHistory && !slim ? rankGlobalUpsets(charRows, { ...globalHistory, aliases: Object.fromEntries(ghostFold), guessed: [...identities.guessed.keys()] }) : null;
  writeData('global-upsets.json', globalUpsets);
  const firstTbl = firstWins.map((r) => `<tr><td><a href="${esc(resultLink(r).u)}">${dhtml(r.startAt)}</a></td><td>${profileOf(r.winner.id, tagOf(r.winner.id, r.winner.tag))}</td>${placementCell(r.winner.id, 1, r.wins)}</tr>`).join('\n');
  if (favResults.length) {
    const newest = firstWins[0];
    const favouriteLine = decided.length ? `The favourite won <b>${favWon} of ${decided.length}</b> events (${pct0(favWon / decided.length)}). ` : '';
    const newestLine = newest ? `, the newest first-time champion being <b>${esc(tagOf(newest.winner.id, newest.winner.tag))}</b> on ${dhtml(newest.startAt)}` : '';
    const openLine = openNights ? `${count(openNights, 'event')} had nobody entered with a tournament win in the past 12 months and ${openNights === 1 ? 'isn\'t' : 'aren\'t'} counted. ` : '';
    add('upsets', 'Upsets', card('upsets', 'Favourites, upsets and new champions',
      `<p class="stat">${favouriteLine}<b>${champCount}</b> different players have won${newestLine}.</p>`
      + '<p><small>The favourite is whoever entered with the most tournament wins here in the 12 months before that event. '
      + `A tie makes each of them a favourite, so any of them winning counts. ${openLine}Numbers in brackets are tournament wins in the 12 months before.</small></p>`
      + `<h3>Tournament-win spread by ${unit}</h3><p><small>Top share is the most tournament wins one player took, over that ${unit}'s nights.</small></p>`
      + scrollTable('<th>Year</th><th class="lo">Events</th><th>Champs</th><th>First-time champs</th><th class="wr">Most tournament wins</th><th class="lo">Top share</th><th class="wr">Favourite won</th>', spreadTbl)
      + '<h3>Notable upsets</h3>' + upsetTable(globalUpsets, { game, setUrl, nameOf: (id, tag) => profileOf(id, tagOf(id, tag)) })
      + `<h3>First tournament wins</h3><p><small>Each player's first main-bracket win, newest first, with their total main-bracket wins here. Redemption brackets do not count in this table.</small></p>${scrollTable('<th>Date</th><th class="tx">Champion</th><th>Tournament wins</th>', firstTbl)}`, '#e45756'));
  }

  // rivalries: all sets by default, the character sample on the switch, off weeks as a layer on either
  if (rivalries.length) {
    // each view brings its own pair count, most played line, note and table, so the headline always matches
    // the table under it. the sample's games are its reported games, the all-sets games its set scores
    const pairName = (r) => `${esc(tagOf(r.a.id, r.a.tag))} vs ${esc(tagOf(r.b.id, r.b.tag))}`;
    const mostPlayedLine = (r, games) => {
      if (!r) return '';
      return `Most played: <b>${pairName(r)}</b>, ${r.sets} sets, ${r.aSets}–${r.bSets}${games ? ` in sets and ${r.aGames}–${r.bGames} in games` : ''}.`;
    };
    // the all-sets view only has games for sets the TO gave a score, so a pair with none shows a dash
    const gamesCell = (r) => (r.scoredSets === 0 ? '<td data-v="0">–</td>' : `<td data-v="${r.aGames - r.bGames}">${r.aGames}–${r.bGames}</td>`);
    // the sets behind a row, each linked to its bracket on start.gg. a table's list is only the sets it counted
    const setSources = (sourceRows, onlySets) => {
      const byPair = new Map();
      for (const r of sourceRows) for (const s of r.sets ?? []) {
        if (isDoubles(s) || s.dq || s.wPlayers?.length !== 1 || s.lPlayers?.length !== 1 || (onlySets && !onlySets.has(String(s.id)))) continue;
        if (s.wPlayers[0].id == null || s.lPlayers[0].id == null) continue;
        const key = [s.wPlayers[0].id, s.lPlayers[0].id].map(String).sort().join('|');
        const score = Number.isInteger(s.wScore) && Number.isInteger(s.lScore) && s.wScore >= 0 && s.lScore >= 0 ? ` ${s.wScore}–${s.lScore}` : '';
        const slug = eventSlugs.get(String(r.eventId)) ?? tById.get(r.tournamentId)?.slug;
        if (!byPair.has(key)) byPair.set(key, []);
        byPair.get(key).push({
          at: r.startAt, id: eventSlugs.has(String(r.eventId)) ? s.id : null,
          link: { n: esc(r.tournamentName ?? r.eventName), d: dhtml(r.startAt), u: 'https://www.start.gg/' + slug },
          text: esc(`${tagOf(s.wPlayers[0].id, s.wPlayers[0].tag)} won${score}`),
        });
      }
      return byPair;
    };
    const rows = (pairs, id, sources) => pairs.filter((r) => r.sets >= 2).map((r, i) => {
      const sets = sources.get([r.a.id, r.b.id].map(String).sort().join('|')) ?? [];
      const key = `h2h:${id}:${r.a.id}|${r.b.id}`;
      // newest first, the way a rivalry reads
      if (sets.length) winInfo[key] = { title: `${tagOf(r.a.id, r.a.tag)} vs ${tagOf(r.b.id, r.b.tag)} · ${count(sets.length, 'set')}`, sets: [...sets].sort((x, y) => y.at - x.at) };
      return `<tr><td>${i + 1}</td><td>${pairName(r)}</td><td>${sets.length ? sourceButton(key, r.sets) : r.sets}</td>`
        + `<td data-v="${r.aSets - r.bSets}">${r.aSets}–${r.bSets}${r.undecided ? ` <small>+${r.undecided} split</small>` : ''}</td>`
        + `${gamesCell(r)}<td>${r.last ? dhtml(r.last) : ''}</td></tr>`;
    }).join('\n');
    const table = (pairs, id, sources) => scrollTable('<th>#</th><th class="tx">Players</th><th>Sets</th><th>Sets won</th><th>Games won</th><th class="lo">Last met</th>', rows(pairs, id, sources), false, `id="${id}"`);
    // the character-reported view counts a set once any of its games has both characters
    const reportedSets = (sourceRows) => new Set(sourceRows.flatMap((r) => (r.games ?? []).filter((g) => g.setId != null && !g.dq).map((g) => String(g.setId))));
    const num = (x) => x.toLocaleString('en-US');
    const allNote = (v, extra = '') => `All ${num(v.sets)} completed ${singlesName} sets are counted${extra}. `
      + `Games won come from the ${num(v.scored)} with a score reported. DQs and doubles stay out.`;
    const sampleNote = (v, scope) => `Character coverage: ${(v.sampleSets / v.sets * 100).toFixed(1)}% of ${scope} (${num(v.sampleSets)} of ${num(v.sets)} sets) have at least one game with both characters reported. Only those sets count in this view.`;
    const view = (pairs, id, note, sources, games) => ({
      id, pairs, note, sources, count: pairs.filter((r) => r.sets >= 2).length, top: mostPlayedLine(pairs[0], games ?? pairs[0]?.scoredSets > 0),
    });
    const views = {
      all: view(mainRivals.all, 'rivals-tbl', allNote(mainRivals, everyNight ? ', off-week singles brackets included' : ''), setSources(charRows)),
      sample: view(mainRivals.sample, 'rivals-sample-tbl', sampleNote(mainRivals, 'all sets'), setSources(charRows, reportedSets(charRows)), true),
    };
    const client = Object.fromEntries(Object.entries(views).map(([key, v]) => [key, { table: v.id, count: v.count, top: v.top, note: v.note }]));
    const switches = '<div class="seg" role="group" aria-label="Which sets count" id="rivals-switch">'
      + '<button type="button" class="on" data-view="all" aria-pressed="true">All sets</button>'
      + '<button type="button" data-view="sample" aria-pressed="false">Character-reported only</button></div>';
    // the switch picks one of the views and swaps its headline, note and table in
    const script = `const V=${JSON.stringify(client).replace(/</g, '\\u003c')},w=document.getElementById('rivals-switch'),`
      + 'q=document.getElementById(\'rivals-q\'),n=document.getElementById(\'rivals-note\'),c=document.getElementById(\'rivals-count\'),t=document.getElementById(\'rivals-top\');'
      + 'const show=(k)=>{'
      + 'for(const key in V)document.getElementById(\'rivals-view-\'+key).style.display=key===k?\'\':\'none\';'
      + 'c.textContent=V[k].count;t.innerHTML=V[k].top;n.textContent=V[k].note;'
      + 'q.dataset.table=V[k].table;q.value=\'\';q.dispatchEvent(new Event(\'input\'));};'
      + 'w.addEventListener(\'click\',(e)=>{const b=e.target.closest(\'button\');if(!b)return;'
      + 'for(const x of w.querySelectorAll(\'button\')){const on=x===b;x.classList.toggle(\'on\',on);x.setAttribute(\'aria-pressed\',String(on));}show(b.dataset.view);});';
    add('rivals', 'Rivalries', card('rivals', `Rivalries (<span id="rivals-count">${views.all.count}</span> player pairs with 2+ sets)`,
      `<p class="stat" id="rivals-top">${views.all.top}</p>`
      // all sets on by default. the character sample is a scattered slice, not a lifetime record
      + `<div class="switches">${switches}</div>`
      + `<p><small><span id="rivals-note">${views.all.note}</span> Search a tag to see all of one player's rivalries. `
      + `Pairs with a single set are in <code>${dataPath}/head-to-head.json</code>.</small></p>`
      + filterInput('rivals-q', 'rivals-tbl', 'Search a player…')
      + Object.entries(views).map(([key, v]) => `<div id="rivals-view-${key}"${key === 'all' ? '' : ' style="display:none"'}>${table(v.pairs, v.id, v.sources)}</div>`).join('')
      + `<script>{${script}}</script>`, '#f28e2b'));
  }
  // up to three aliases, and an ellipsis when there are more
  const aliasText = (p) => esc((p.names ?? [p.tag]).slice(0, 3).join(' / ')) + ((p.names ?? []).length > 3 ? '…' : '');
  const enteredTbl = enteredList.map((p, i) => `<tr data-events="${p.events}"><td>${i + 1}</td><td>${profileOf(p.id, p.tag)}</td>${attendanceCell(p.id, p.events)}`
    + `${placementCell(p.id, 1, p.ultWins)}<td>${aliasText(p)}</td></tr>`).join('\n');
  const enteredFrom = melee ? 'Melee events' : folder ? 'Ultimate events' : offweekRows.length ? 'Ultimate and Melee events + off-week brackets' : 'Ultimate and Melee events';
  add('attended', 'Most events', card('attended', `Most events attended (${enteredFrom}, ${attendanceRows.length} events with entrant lists)`,
    '<p><small>Click a bar to see its player (X) and events attended (Y), and every tournament they came to. Entering more than one event on the same day counts once.</small></p>'
    + `<p><small>${esc(PLAYER_COUNT_NOTE)}</small></p>`
    + '<p><label><input type="checkbox" id="fewtoggle"> hide players with 1–2 events</label></p>'
    + `<div class="scroll" id="attp-all">${attPChart}</div><div class="scroll" id="attp-regular" style="display:none">${attPChartRegular}</div>`
    + filterInput('attended-q', 'attended-tbl', 'Search players…')
    + scrollTable(`<th>#</th><th class="tx">Player</th><th>Events</th><th>${gameTag} wins</th><th class="lo">Aliases</th>`, enteredTbl, false, 'id="attended-tbl"')));
  if (enteredList.length) {
    // as far as anyone has gone, however many events that is
    const funnelTbl = rates.stages.filter((s) => s.players > 0).map((s) => `<tr><td>${ordinal(s.stage)} event</td><td>${s.players}</td><td>${pct1(s.pctOfFirst)}</td><td>${s.conversion == null ? '—' : pct1(s.conversion)}</td></tr>`).join('\n');
    // each count next to its share of that year's entries
    const shareOf = (r, count) => `<td>${count}</td><td>${pct1(r.entrants ? count / r.entrants : 0)}</td>`;
    const flowYearTbl = yearRowsShown.map((r) => `<tr><td>${r.year}</td><td>${r.entrants}</td>${shareOf(r, r.first)}${shareOf(r, r.second)}${shareOf(r, r.returning)}</tr>`).join('\n');
    const secondRate = rates.stages.find((s) => s.stage === 2)?.conversion ?? 0;
    const thirdRate = rates.stages.find((s) => s.stage === 3)?.conversion ?? 0;
    add('returns', 'Return visits', card('returns', `Growth and return rates (${aboutCount(rates.distinct)} ${whole ? 'players at on-week and off-week events' : 'unique lifetime players'})`,
      `<p>First-time rate: <b>${pct1(rates.firstTimeRate)}</b> of all entries are a player's first event here. `
      + `Second-time rate: <b>${pct1(secondRate)}</b> of first-timers came back for a 2nd event. `
      + `Third-time rate: <b>${pct1(thirdRate)}</b> of those came back for a 3rd.</p>`
      + `<p><small>${esc(PLAYER_COUNT_NOTE)}</small></p>`
      + '<h3>Cumulative unique players (best guess)</h3><p><small>Click a dot to see its date (X) and distinct players ever (Y). Only goes up: each edition adds its first-timers.</small></p>'
      + `<div class="scroll">${lineCharts(growthChart, growthChartNarrow)}</div>`
      + `<h3>Newcomers per year</h3><p><small>First-time players per year. Click a bar to see who played their first event that year.</small></p><div class="scroll">${newcomersChart}</div>`
      + '<h3>Events attended</h3><p><small>How many people attended each number of events. Click a bar to see the entrants.</small></p>'
      + `<div class="scroll">${histChart}</div>`
      + '<h3>Return rates</h3><p><small>Conversion is the share of the previous row that reached this one: the 2nd-event row\'s conversion is the second-time rate, '
      + 'the 3rd-event row\'s is the third-time rate, and so on.</small></p>'
      + scrollTable('<th>Reached</th><th>Players</th><th>% of first-timers</th><th>Conversion</th>', funnelTbl)
      + '<h3>First-time and second-time entries by year</h3>'
      + scrollTable('<th>Year</th><th>Entries</th><th class="lo">First-time</th><th>First-time rate</th><th class="lo">Second-time</th><th>Second-time rate</th><th class="lo">3rd+</th><th>3rd+ rate</th>', flowYearTbl), '#9467bd'));

    // retention and churn: who stayed from one year to the next
    const nowPeriod = periodOf(Math.floor(Date.now() / 1000));
    const retentionCell = (r) => (r.retention == null ? '<td data-v="">—</td>' : `<td data-v="${r.retention.toFixed(4)}">${pct0(r.retention)}</td>`);
    const retTbl = retention.map((r) => `<tr><td>${periodLabel(r.period)}${r.period === nowPeriod ? ' <small>so far</small>' : ''}</td>`
      + `<td>${r.active}</td><td>${r.new}</td><td>${r.retained}</td><td>${r.back}</td><td>${r.lapsed}</td>${retentionCell(r)}</tr>`).join('\n');
    // the last year that's over, unless every year with a rate is the running one
    const withRate = [...retention].reverse().filter((r) => r.retention != null);
    const lastFull = withRate.find((r) => r.period !== nowPeriod) ?? withRate[0];
    const keptLine = lastFull ? `<p class="stat">Of the ${lastFull.prevActive} players in ${periodLabel(retention[retention.indexOf(lastFull) - 1].period)}, `
      + `<b>${lastFull.retained} (${pct0(lastFull.retention)})</b> played again in ${periodLabel(lastFull.period)}.</p>` : '';
    const runningLine = retention.some((r) => r.period === nowPeriod) ? ` The ${unit} marked so far is still running, so its lapsed count will shrink.` : '';
    add('churn', 'Retention', card('churn', `Retention and churn by ${unit}`,
      keptLine
      + `<p><small>Active is everyone who entered that ${unit}. New entered for the first time ever. Kept also played the ${unit} before. `
      + `Back played in an earlier ${unit} but skipped the one before. Lapsed played the ${unit} before and not this one. `
      + `Retention is kept over the ${unit} before's active players.${runningLine}</small></p>`
      + scrollTable('<th class="wr">Year</th><th>Active</th><th>New</th><th>Kept</th><th class="lo">Back</th><th>Lapsed</th><th>Retention</th>', retTbl), '#72b7b2'));
  }
  // a melee page counts melee people only, so it gets no both-series card, like UB's
  if (bothSeries.length && !melee) {
    const crossEventHeads = seriesData.map((s) => `<th>${esc(seriesLabel(s.slug))} events</th>`).join('');
    const crossWinHeads = seriesData.map((s) => `<th class="lo">${esc(seriesLabel(s.slug))} wins</th>`).join('');
    // this series' numbers open the lists it already has. the other series' lists get built here, only for these people
    const crossIds = new Set(bothSeries.map((r) => String(r.id)));
    const addCross = (key, pid, link) => { if (crossIds.has(pid)) (winInfo[`${key}:${pid}`] ??= { links: [] }).links.push(link); };
    for (const other of otherSeries) {
      const named = new Map(other.tournaments.map((t) => [String(t.id), t]));
      for (const row of other.entrantRows) {
        const t = named.get(String(row.tournamentId));
        if (t) for (const pid of entrantIds(row).keys()) addCross(`x:${other.slug}:events`, pid, tLink(t));
      }
      for (const s of other.standings) for (const p of s.standings) {
        if (p.placement < 1 || p.placement > 8) continue;
        const pid = standingId(p);
        const link = resultLink({ ...s, tournamentName: s.tournamentName ?? named.get(String(s.tournamentId))?.name }, p.placement);
        addCross(`x:${other.slug}:top8`, pid, link);
        if (p.placement === 1) addCross(`x:${other.slug}:wins`, pid, link);
      }
    }
    const keyFor = (s, kind, pid) => (s.slug === slug ? { events: 'e:', wins: 'p1:', top8: 'top8:' }[kind] + pid : `x:${s.slug}:${kind}:${pid}`);
    const crossWords = { events: 'event', wins: 'win', top8: 'top 8' };
    for (const r of bothSeries) for (const other of otherSeries) for (const [kind, word] of Object.entries(crossWords)) {
      const info = winInfo[keyFor(other, kind, r.id)];
      if (info) info.title = `${r.tag} · ${seriesLabel(other.slug)} · ${count(info.links.length, word)}`;
    }
    // a total reads the same lists as the series next to it, so its numbers can't disagree with theirs
    const crossTotal = (r, kind, value) => {
      if (!value) return '0';
      winInfo[`xt:${kind}:${r.id}`] = { title: `${r.tag} · both series · ${count(value, crossWords[kind])}`, from: seriesData.map((s) => keyFor(s, kind, r.id)) };
      return sourceButton(`xt:${kind}:${r.id}`, value);
    };
    const perSeriesCells = (r, key) => seriesData.map((s) => {
      const value = r.per[s.slug]?.[key] ?? 0;
      const sourceKey = keyFor(s, key, r.id);
      return `<td>${value && winInfo[sourceKey] ? sourceButton(sourceKey, value) : value}</td>`;
    }).join('');
    const crossTbl = bothSeries.map((r, i) => `<tr><td>${i + 1}</td><td>${profileOf(r.id, r.tag)}</td><td>${crossTotal(r, 'events', r.totalEvents)}</td>${perSeriesCells(r, 'events')}`
      + `<td>${crossTotal(r, 'wins', r.totalWins)}</td>${perSeriesCells(r, 'wins')}<td>${crossTotal(r, 'top8', r.totalTop8)}</td></tr>`).join('\n');
    const dualOnly = bothSeries.filter((r) => r.totalWins > 0).length;
    add('cross', 'Both series', card('cross', `Buffalo overall: plays both series (${bothSeries.length} players)`,
      `<p><small>Matched by start.gg player id across ${esc(BOTH_SERIES)}. Combined Ultimate Singles attendance and wins. All ${bothSeries.length}, by total events. `
      + `Also in <code>${dataPath}/cross-series.json</code>. ${dualOnly} of them have won in either series.</small></p>`
      + filterInput('cross-q', 'cross-tbl', 'Search players…')
      + scrollTable('<th>#</th><th class="tx">Player</th><th>Total events</th>' + crossEventHeads + '<th>Total wins</th>' + crossWinHeads + '<th class="lo">Total top 8s</th>', crossTbl, false, 'id="cross-tbl"'),
      '#e45756'));
  }
  // the long view, for movers and venues: what each year looked like, from full years only
  const nowYear = periodOf(Math.floor(Date.now() / 1000));
  const over = overTime({ tournaments: crowds, rows: attendanceRows, standings: soloStandings, charRows, periodOf, startAtOf: startAtOfRow, homeNames: cfg.homeNames, nowPeriod: nowYear });
  if (charList.length) {
    // the movers: characters that rose then fell, and ones that held steady, as a small chart instead of
    // the whole table. the full year-by-year table lives in History, further down
    const { upDown, steady } = movers(over.characters, over.counted);
    const moversChart = over.counted.length >= 2
      ? `<p><small>Share of reported character picks in each year. Choose any characters and set how many to show at once. A character with no reports shows zero.</small></p>${characterPicker({ roster: melee ? MELEE_ROSTER : ULTIMATE_ROSTER, characters: over.characters, periods: over.counted, labels: over.counted.map(periodLabel), selected: [...upDown, ...steady].map((c) => c.name) })}`
      : '';
    // the 95% range is a wilson interval: narrow on hundreds of games, wide on a handful
    const crows = charList.map((c, i) => {
      const r = wilson(c.wins, c.games);
      return `<tr${c.games < MIN_CHAR_GAMES ? ' class="few"' : ''}><td>${i + 1}</td><td>${sourceButton('c:' + c.name, c.name)} ${charHead(game, c.name)}</td><td>${c.games}</td><td>${sourceButton('c:' + c.name, users[c.name] ?? 0)}</td><td>${c.wins}</td><td>${(Math.round(c.winrate * 1000) / 10).toFixed(1)}%</td><td data-v="${r.low.toFixed(4)}"><span class="nw">${pct0(r.low)}–${pct0(r.high)}</span></td></tr>`;
    }).join('\n');
    add('characters', 'Characters', card('characters', `Characters (${gameName}) — ${coverageLabel}`,
      `${coverageNote(coverage)}<p><small>Click a bar for its games, players, winrate and 95% range.</small></p>${moversChart}<h3>Most games played</h3><div class="scroll">${charGamesChart}</div>`
      + `${charWinItems.length ? `<h3>Winrate (${MIN_CHAR_GAMES}+ games)</h3><p><small>Games in brackets after the winrate. Characters with fewer games are in the table only, greyed out.</small></p><div class="scroll">${charWinChart}</div>` : ''}`
      + `<p><small>Players is how many different players picked the character, so a character with one or two players mostly shows how those players do. The 95% range is where the winrate would likely land with many more games: wide on a small sample, narrow on a big one.</small></p>`
      + scrollTable('<th class="lo">#</th><th class="wr">Character</th><th>Games</th><th>Players</th><th class="lo">Game wins</th><th>Winrate</th><th>95% range</th>', crows)));
    const shade = (c) => {
      if (!c) return '';
      const alpha = c.games < 3 ? 0.06 : Math.min(0.45, Math.abs(c.winrate - 0.5) * 1.6 + 0.05);
      return `background:rgba(${c.winrate >= 0.5 ? '44,160,42' : '228,87,86'},${alpha.toFixed(2)})`;
    };
    const matrixHeads = '<th>vs</th>' + matchups.chars.map((c) => `<th title="${esc(c)}">${esc(trunc(c, 11))}</th>`).join('');
    const matrixRows = matchups.chars.map((a) => `<tr><th>${esc(a)} ${charHead(game, a)}</th>${matchups.chars.map((b) => {
      if (a === b) return '<td style="text-align:center">—</td>';
      const c = matchups.cells[a]?.[b];
      if (!c) return '<td style="text-align:center">·</td>';
      return `<td style="text-align:center;${shade(c)}" title="${esc(a)} vs ${esc(b)}: ${c.wins}–${c.games - c.wins} in ${c.games} games">${(c.winrate * 100).toFixed(0)}% <small>(${c.games})</small></td>`;
    }).join('')}</tr>`).join('\n');
    const lopsided = [];
    for (let i = 0; i < matchups.chars.length; i++) for (let j = i + 1; j < matchups.chars.length; j++) {
      const a = matchups.chars[i], b = matchups.chars[j], c = matchups.cells[a]?.[b];
      if (c && c.games >= 10) lopsided.push({ a, b, games: c.games, winrate: c.winrate, lean: Math.abs(c.winrate - 0.5) });
    }
    lopsided.sort((x, y) => y.lean - x.lean || y.games - x.games);
    const lopTbl = lopsided.slice(0, 8).map((r) => {
      const fav = r.winrate >= 0.5 ? r.a : r.b;
      const dog = r.winrate >= 0.5 ? r.b : r.a;
      const favRate = r.winrate >= 0.5 ? r.winrate : 1 - r.winrate;
      return `<tr><td>${esc(fav)} over ${esc(dog)}</td><td>${r.games}</td><td>${pct1(favRate)}</td></tr>`;
    }).join('\n');
    // full-roster view: every Smash Ultimate character, generated in the
    // browser on first click so the page doesn't ship two giant tables
    const fullChars = [...new Set([...(melee ? [] : ULTIMATE_ROSTER), ...matchupsFull.chars])].sort((a, b) => a.localeCompare(b));
    const rosterName = melee ? 'Melee' : 'Smash Ultimate roster';
    const fullCells = {};
    for (const [a, bs] of Object.entries(matchupsFull.cells)) {
      fullCells[a] = {};
      for (const [b, c] of Object.entries(bs)) if (a !== b) fullCells[a][b] = [c.games, c.wins];
    }
    const matrixScript = `<script>const FULLCHARS = ${JSON.stringify(fullChars).replace(/<\//g, '<\\/')};const FULLCELLS = ${JSON.stringify(fullCells).replace(/<\//g, '<\\/')};
const mbtn = document.getElementById('matrix-toggle');let mgenerated = false, mfull = false;
const mesc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const mtrunc = (s) => s.length > 11 ? s.slice(0, 10) + '…' : s;
mbtn.onclick = () => {
  if (!mgenerated) {
    let h = '<table data-full="1"><tr><th>vs</th>';
    for (const b of FULLCHARS) h += '<th title="' + mesc(b) + '">' + mesc(mtrunc(b)) + '</th>';
    h += '</tr>';
    for (const a of FULLCHARS) {
      h += '<tr><th>' + mesc(a) + '</th>';
      for (const b of FULLCHARS) {
        if (a === b) { h += '<td style="text-align:center">—</td>'; continue; }
        const c = FULLCELLS[a] && FULLCELLS[a][b];
        if (!c) { h += '<td style="text-align:center">·</td>'; continue; }
        const wr = c[1] / c[0];
        const alpha = c[0] < 3 ? 0.06 : Math.min(0.45, Math.abs(wr - 0.5) * 1.6 + 0.05);
        h += '<td style="text-align:center;background:rgba(' + (wr >= 0.5 ? '44,160,42' : '228,87,86') + ',' + alpha.toFixed(2) + ')" title="' + mesc(a) + ' vs ' + mesc(b) + ': ' + c[1] + '–' + (c[0] - c[1]) + ' in ' + c[0] + ' games">' + Math.round(wr * 100) + '% <small>(' + c[0] + ')</small></td>';
      }
      h += '</tr>';
    }
    document.getElementById('matrix-full-scroll').innerHTML = h + '</table>';
    mgenerated = true;
  }
  mfull = !mfull;
  document.getElementById('matrix-series').style.display = mfull ? 'none' : '';
  document.getElementById('matrix-full').style.display = mfull ? '' : 'none';
  mbtn.textContent = mfull ? 'Back to the ${matchups.chars.length} series characters' : 'Show the full ${rosterName} matrix (${fullChars.length} characters)';
};
// one character's matchups as a short list, the phone-sized way to read a row
const mpick = document.getElementById('mu-pick');
const mlist = document.getElementById('mu-list');
const showPick = () => {
  const row = FULLCELLS[mpick.value] || {};
  const opp = Object.keys(row).map((b) => ({ b: b, g: row[b][0], w: row[b][1] })).sort((x, y) => y.g - x.g || x.b.localeCompare(y.b));
  // data-full: a rebuilt list has no show-all button, so none of them collapse
  let h = '<table class="wr-1" data-full="1"><tr><th>Opponent</th><th>Games</th><th>Won–lost</th><th>Winrate</th></tr>';
  for (const o of opp) {
    const wr = o.w / o.g;
    const alpha = o.g < 3 ? 0.06 : Math.min(0.45, Math.abs(wr - 0.5) * 1.6 + 0.05);
    h += '<tr><td>' + mesc(o.b) + '</td><td>' + o.g + '</td><td data-v="' + (2 * o.w - o.g) + '">' + o.w + '–' + (o.g - o.w) + '</td><td style="background:rgba(' + (wr >= 0.5 ? '44,160,42' : '228,87,86') + ',' + alpha.toFixed(2) + ')">' + Math.round(wr * 100) + '%</td></tr>';
  }
  mlist.innerHTML = opp.length ? h + '</table>' : '<p><small>No reported games against another character.</small></p>';
  if (typeof makeSortable === 'function' && mlist.querySelector('table')) makeSortable(mlist.querySelector('table'));
};
mpick.onchange = showPick;
showPick();</script>`;
    const swatch = (v) => `<span style="display:inline-block;padding:0 6px;border:1px solid var(--line);${shade({ games: 99, winrate: v })}">${Math.round(v * 100)}%</span>`;
    const matrixKey = `<p><small>Shading key, row character's winrate: ${[0.1, 0.3, 0.4, 0.5, 0.6, 0.7, 0.9].map(swatch).join(' ')}<br>`
      + 'Red favours the column character, green the row; darker is further from 50%. Almost-white cells are under 3 games, so barely shaded whatever the winrate. '
      + '<b>—</b> mirror match, <b>·</b> no reported games. The number in brackets is games played. '
      + 'Click a cell to highlight its row and column so you can follow them across; click it again to clear.</small></p>';
    const matrixNote = '<p><small>The whole dataset: every character that appears in a counted game, most played first, and every pair that met, however few games they have. '
      + `Cell is the row character's winrate against the column character, games in brackets, from ${totalGames.toLocaleString('en-US')} games with both characters reported. `
      + 'Scroll sideways; the row character stays pinned. On a phone the one-character list reads easier. Small samples read with care: a cell can rest on a single game. '
      + 'Random Character is not in here: it\'s a random pick from the roster, not a character. '
      + 'Only games with both characters reported count; a game with just one side reported, or neither, is left out entirely. '
      + `The same pairs are in <code>${dataPath}/matchups.json</code>.</small></p>`;
    const picker = `<select id="mu-pick" class="picker">${matchups.chars.map((c) => `<option>${esc(c)}</option>`).join('')}</select>`;
    add('matchups', 'Matchups', card('matchups', `Matchup matrix (${matchups.chars.length} characters, every matchup in the data)`,
      coverageNote(coverage) + matrixNote
      + `<h3>One character's matchups</h3><p><label>Character: ${picker}</label></p><div class="scroll" id="mu-list"></div>`
      + `<h3>Full matrix</h3>${matrixKey}`
      + `<p><button id="matrix-toggle" type="button">Show the full ${rosterName} matrix (${fullChars.length} characters)</button></p>`
      + `<div class="matrix" id="matrix-series">${scrollTable(matrixHeads, matrixRows, true)}</div>`
      + '<div class="matrix" id="matrix-full" style="display:none"><div class="scroll" id="matrix-full-scroll"></div></div>'
      + matrixScript
      + (lopTbl ? `<h3>Most lopsided (10+ games)</h3>${scrollTable('<th class="wr">Matchup</th><th>Games</th><th>Favoured winrate</th>', lopTbl)}` : ''), '#4c78a8'));
  }
  // on a melee page the winners card already is the melee ranking, so the melee card stays on ultimate pages
  if (has('melee') && !melee) {
    const meleeResult = groupResults('melee', 'Melee', meleeStandings);
    const meleeTbl = meleeTop.map((w, i) => `<tr><td>${i + 1}</td><td>${profileOf(w.id, w.tag)}</td><td>${meleeResult(w, 'win')}</td><td>${meleeResult(w, 'top8')}</td></tr>`).join('\n');
    const meleeEvents = [...meleeStandings].sort((a, b) => a.startAt - b.startAt).map((s) => {
      const w = s.standings.find((x) => x.placement === 1);
      return `<tr><td>${dhtml(s.startAt)}</td><td><a href="https://www.start.gg/${esc(s.slug)}">${esc(trunc(s.tournamentName, 55))}</a></td><td>${s.numEntrants}</td><td>${w ? esc(w.players[0]?.tag ?? w.name) : '<i>unknown</i>'}</td></tr>`;
    }).join('\n');
    add('melee', 'Melee', card('melee', `Melee (${meleeStandings.length} events with reported top 8)`,
      `<p><small>${esc(cfg.meleeNote ?? '')}</small></p>`
      + scrollTable('<th>#</th><th class="tx">Player</th><th>1st</th><th>Top 8s</th>', meleeTbl)
      + `<h3>All ${meleeStandings.length} Melee brackets</h3>`
      + scrollTable('<th>Date</th><th class="tx">Tournament</th><th>Entrants</th><th class="tx">Winner</th>', meleeEvents, false, 'class="wrap2"'), '#2ca02a'));
  }
  if (has('redemption') && redStandings.length) {
    const redResult = groupResults('red', 'redemption', redStandings);
    const redTbl = redWinners.map((w, i) => `<tr><td>${i + 1}</td><td>${profileOf(w.id, w.tag)}</td><td>${redResult(w, 'win')}</td><td>${redResult(w, 'top8')}</td><td>${w.ultWins && winInfo['p1:' + w.id] ? sourceButton('p1:' + w.id, w.ultWins) : w.ultWins}</td></tr>`).join('\n');
    add('redemption', 'Redemption', card('redemption', `Redemption brackets (${redStandings.length} events with reported top 8)`,
      `<p><small>Redemption is another nickname for an amateur bracket. Click a bar for the linked redemption results.</small></p><div class="scroll">${redChart}</div>${scrollTable('<th>#</th><th class="tx">Player</th><th>Redemption wins</th><th>Top 8s</th><th>Ultimate wins</th>', redTbl)}`, '#8c564b'));
  }
  // side brackets are ultimate nights' extras, so a melee page leaves them out
  if (has('sides') && !melee && (sideGroups.length || sideOther.length)) {
    const sideCards = sideGroups.map((g, at) => {
      const sideResult = groupResults(`side${at}`, g.label, g.rows);
      const rows = winnersFromStandings(g.rows).map((p, i) => `<tr><td>${i + 1}</td><td>${profileOf(p.id, p.tag)}</td><td>${sideResult(p, 'win')}</td><td>${sideResult(p, 'top8')}</td></tr>`).join('\n');
      return `<h3>${pill(g.cls, g.label)} ${g.rows.length} events</h3>${scrollTable('<th>#</th><th class="tx">Player</th><th>Wins</th><th>Top 8s</th>', rows)}`;
    }).join('\n');
    const sideOtherRows = sideOther.map((s) => {
      const w = s.standings.find((x) => x.placement === 1);
      return `<tr><td>${dhtml(s.startAt)}</td><td>${esc(s.eventName)}</td><td>${s.numEntrants}</td><td>${w ? esc(w.players[0]?.tag ?? w.name) : '<i>unknown</i>'}</td></tr>`;
    }).join('\n');
    add('sides', 'Sides', card('sides', 'Side brackets',
      `<p><small>${esc(cfg.sidesNote ?? '')}</small></p>${sideCards}${sideOtherRows ? `<h3>Other side events</h3>${scrollTable('<th>Date</th><th class="tx">Event</th><th>Entrants</th><th class="tx">Winner</th>', sideOtherRows, false, 'class="wrap2"')}` : ''}`));
  }
  // what each year looked like next to the others is gone: the venue moves told that story better, so the
  // history here is where the club played. the full years alone decide a move, so a running year can't read as one
  const venueOf = (t) => {
    if (onlineNight(t)) return 'Online';
    const place = (t.venueAddress ?? '').split(',')[0].trim() || t.venueName || 'Unknown';
    return cfg.homeNames?.[place] ?? place;
  };
  if (over.years.length) {
    const venueNights = {};
    for (const t of crowds) { const v = venueOf(t); venueNights[v] = (venueNights[v] ?? 0) + 1; }
    // every venue opens the tournaments played there; a year cell opens that year's tournaments at that venue
    const atVenue = (venue, period = null) => crowds.filter((t) => venueOf(t) === venue && (period == null || periodOf(t.startAt) === period));
    for (const venue of Object.keys(venueNights)) {
      const links = atVenue(venue).map((t) => tLink(t));
      winInfo['v:' + venue] = { title: `${venue} · ${count(links.length, 'event')}`, links };
    }
    const venueRows = Object.entries(venueNights).sort((a, b) => b[1] - a[1])
      .map(([venue, nights]) => `<tr><td>${sourceButton('v:' + venue, venue)}</td><td>${nights}</td></tr>`).join('\n');
    // one home every year makes a year-by-year table one repeated row, so it stays off and the venue list speaks
    const homes = new Set(over.years.map((y) => y.home));
    const yearRows = over.years.map((y) => {
      const key = `vy:${y.period}:${y.home ?? ''}`;
      const links = y.home ? atVenue(y.home, y.period).map((t) => tLink(t)) : [];
      if (links.length) winInfo[key] = { title: `${y.home} · ${periodLabel(y.period)} · ${count(links.length, 'event')}`, links };
      return `<tr><td>${periodLabel(y.period)}${y.period === nowYear ? ' <small>so far</small>' : ''}</td>`
        + `<td>${y.nights}</td><td>${links.length ? sourceButton(key, y.home) : esc(y.home ?? '—')}</td><td>${Math.round(y.avgAttendance)}</td></tr>`;
    }).join('\n');
    const moveLine = over.first && over.last && over.first !== over.last
      ? (over.first.home !== over.last.home
        ? `The usual home moved from <b>${esc(over.first.home)}</b> to <b>${esc(over.last.home)}</b>.`
        : `<b>${esc(over.first.home)}</b> has been the usual home throughout.`)
      : '';
    add('location', 'Location', card('location', 'Where the club played',
      `<p class="stat">${moveLine}</p>`
      + (homes.size > 1 ? `<h3>Usual home by ${unit}</h3>${scrollTable('<th>Year</th><th class="lo">Events</th><th class="tx">Usual home</th><th>Avg att.</th>', yearRows)}` : '')
      + `<h3>Events per venue</h3><p><small>Two tournaments on one date count as one event here. Online events are grouped together.</small></p>`
      + scrollTable('<th class="tx">Venue</th><th>Events</th>', venueRows), '#72b7b2'));
  }

  // each numbered series the students have run, and the numbers going back to the start with each one.
  // all ult first, then all melee, each in chronology, so the two games read as two blocks
  // melee's own series stay on this chart as part of the history, and nowhere else on an ultimate page
  const meleeSeries = (everyEvent || offweeksOnly) && countOffweeks && place !== 'online' ? stripped(readJson('melee/tournaments-events.json', [])) : [];
  const runs = cfg.numberedSeries ? numberedRuns([...tournaments, ...meleeSeries], cfg.numberedSeries) : [];
  const meleeRun = (run) => /melee/i.test(run.name);
  runs.sort((a, b) => (meleeRun(a) - meleeRun(b)) || (a.from - b.from));
  if (runs.length >= 2) {
    const organizers = readJson('organizers.json', {});
    const runBy = (run) => {
      const counts = {};
      for (const night of run.nights) if (organizers[night.id]) counts[organizers[night.id]] = (counts[organizers[night.id]] ?? 0) + 1;
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([tag]) => tag).join(', ');
    };
    const { svg, nights } = numberChart(runs);
    // bigger dots on the phone one, since they get tapped
    const { svg: svgNarrow } = numberChart(runs, { width: 380, height: 300, dot: 5 });
    for (const night of nights) winInfo[`n:${night.id}`] = { title: `${night.series} #${night.number}`, links: [{ n: esc(night.name), d: dstr(night.startAt), u: 'https://www.start.gg/' + night.slug }] };
    // a new series is the first night of a run. series can overlap, so a lower number than the night before isn't one
    const steps = nights.map((night, i) => [night.series, night.number, dstr(night.startAt), night.attendees, i > 0 && night.id === runs[night.s].nights[0].id, runColor(night.s, night.series)]);
    const numbers = (run) => (run.lowest === run.highest ? `#${run.lowest}` : `#${run.lowest} to #${run.highest}`);
    const runRows = runs.map((run, s) => `<tr><td><span class="swatch ${meleeRun(run) ? 'square' : 'round'}" style="background:${runColor(s, run.name)}"></span> ${esc(run.name)}</td><td>${esc(run.season)}</td><td>${run.count}</td><td>${numbers(run)}</td>`
      + `<td>${Math.round(run.avgAttendance)}</td><td>${run.peak}</td><td>${dhtml(run.from)}</td><td>${esc(runBy(run))}</td></tr>`).join('\n');
    const extraStandings = meleeSeries.length ? readJson('melee/standings.json', []) : [];
    for (const s of extraStandings) for (const p of s.standings) for (const pl of p.players ?? []) pl.id = foldId(pl.id);
    // the chart's last step has all of the page's count, so the totals finish on the numbers at the top, even with a
    // night off the chart after it. melee's own nights on a narrower view's chart reach its winners and none of its counts
    const snapshots = cumulativeSnapshots({ ...counted, moments: nights.map((night, i) => (i === nights.length - 1 ? ALL_OF_IT : night.startAt)),
      standings: [...ultStandings, ...allStandings.filter((s) => s.game === 'Melee')], boardOnly: extraStandings });
    add('runs', 'The series', card('runs', `The series: ${runs.length} numbered runs as students came and went`,
      timelinePlayer({ nights, steps, snapshots })
      + `<div class="scroll" id="runs-chart">${lineCharts(svg, svgNarrow)}</div>`
      + scrollTable('<th class="tx">Series</th><th class="wr">Season</th><th class="lo">Events</th><th>Numbers</th><th>Avg att.</th><th class="lo">Peak</th><th class="lo">First event</th><th class="lo">Run on start.gg by</th>', runRows)
      + `<h3>Average attendance by series</h3><div class="scroll">${barList(runs.map((run, s) => ({ label: `${run.name}, ${run.season}`, value: Math.round(run.avgAttendance), color: runColor(s, run.name) })), { labelW: 260, valueFn: (it) => String(it.value) })}</div>`
      , '#f58518'));
  }
  // win and streak popups group their tournaments by numbered series, in the series colors, so a long
  // list reads as blocks. tournaments outside every run land under no header
  if (runs.length) {
    const seriesOf = new Map();
    runs.forEach((run, s) => { for (const night of run.nights) seriesOf.set(night.id, { name: esc(run.name), color: runColor(s, run.name) }); });
    const slugToId = new Map(tournaments.map((t) => [t.slug, t.id]));
    for (const [key, info] of Object.entries(winInfo)) {
      if ((!key.startsWith('p1:') && !key.startsWith('s:') && !key.startsWith('r:')) || !info.links) continue;
      for (const l of info.links) {
        const s = seriesOf.get(slugToId.get(l.u.replace('https://www.start.gg/', '')));
        if (s) { l.g = s.name; l.c = s.color; }
      }
    }
  }
  // every character's year-by-year shares, the full table behind the movers chart, further down the page
  if (over.counted.length >= 2) {
    const shareCell = (share) => `<td style="background:rgba(76,120,168,${Math.min(0.55, share * 3).toFixed(2)})" data-v="${share.toFixed(4)}">${(share * 100).toFixed(1)}%</td>`;
    add('charhistory', 'Characters over time', card('charhistory', 'Characters over time',
      coverageNote(coverage) + '<p><small>Character shares use reported picks only. Each year below has at least 100 character picks reported.</small></p>'
      + scrollTable(`<th class="wr">Character</th>${over.counted.map((k) => `<th>${periodLabel(k)}</th>`).join('')}`, over.characters.map((c) => `<tr><td>${esc(c.name)} ${charHead(game, c.name)}</td>${over.counted.map((k) => shareCell(c.shares[k] ?? 0)).join('')}</tr>`).join('\n'))));
  }

  // on a phone the all-tournaments table keeps the main winner only: melee and redemption have their own views and card
  const allHeads = { ultimate: `<th class="tx"><span class="pill u">${gameTag}</span> winner</th>`, redemption: `<th class="lo"><span class="pill r">Redemption</span> winner</th>`, melee: `<th class="lo"><span class="pill m">Melee</span> winner</th>` };
  const allCols = (melee ? ['ultimate'] : cfg.allWinners).filter((k) => (k !== 'redemption' || redStandings.length) && (k !== 'melee' || allStandings.some((s) => s.game === 'Melee')));
  // which games each tournament ran, for the banners
  const ultTids = new Set(), meleeTids = new Set();
  for (const s of allStandings) {
    if (MAIN_RE.test(s.eventName) || (folder && !/redemption/i.test(s.eventName))) ultTids.add(s.tournamentId);
    if (s.game === 'Melee') meleeTids.add(s.tournamentId);
  }
  // melee entrants per tournament, shown in the list when more than one entered. a series with a melee page of its own
  // keeps them there
  const meleeColumn = !melee && !cfg.meleePage;
  const meleeLists = melee ? bracketRows : meleeRows;
  const meleeCount = new Map();
  for (const r of meleeLists) {
    if (!meleeCount.has(r.tournamentId)) meleeCount.set(r.tournamentId, new Set());
    for (const pid of entrantIds(r).keys()) meleeCount.get(r.tournamentId).add(pid);
  }
  const weekLabels = view?.nights !== undefined || place === 'online';
  const trows = tournaments.map((t) => {
    const u = winnerTag(t.id, folder ? /./ : MAIN_RE);
    const night = ultWinnerOf[t.id];
    const marks = [
      // on and off weeks only mean something where a page has them: Misc, Melee and MNSB don't
      !weekLabels ? null : casualIds.has(t.id) ? pill('s', 'one-off') : offweekIds.has(t.id) ? pill('s', 'off week') : pill('onw', 'on week'),
      shownDoubles.some((r) => r.tournamentId === t.id) ? pill('d', 'Doubles') : null,
      // each game it ran gets its banner
      meleeTids.has(t.id) && pill('m', 'Melee'), ultTids.has(t.id) && pill('u', 'Ultimate'),
      everyEvent && place === 'both' ? (onlineNight(t) ? pill('r', 'online') : pill('off', 'Offline')) : null,
    ].flat().filter(Boolean);
    const meleeN = meleeCount.get(t.id)?.size > 1 ? `<td>${meleeCount.get(t.id).size}</td>` : '<td></td>';
    let row = `<tr><td>${dhtml(t.startAt)}</td><td><a href="https://www.start.gg/${esc(t.slug)}">${esc(t.name)}</a>${marks.map((mark) => ' ' + mark).join('')}</td><td>${t.numAttendees}</td><td>${entrantsOf.get(t.id) ?? u.entrants}</td>${meleeColumn ? meleeN : ''}`;
    for (const k of allCols) {
      const name = k === 'ultimate' ? night?.tag ?? u.tag : winnerTag(t.id, k === 'redemption' ? /redemption/i : /melee/i).tag;
      row += `<td>${name ? `<a href="https://www.start.gg/${esc(t.slug)}">${esc(name)}</a>` : ''}${k === 'ultimate' && night?.bracket ? ` <small>${esc(night.bracket)}</small>` : ''}</td>`;
    }
    return row + '</tr>';
  }).join('\n');
  add('all', `All ${crowds.length}`, card('all', `All ${count(crowds.length, 'event')}`,
    `<p><small>${esc(view?.listNote ?? cfg.allNote)}${sharedDates ? ' Two tournaments on one date are one event, and each has its own row.' : ''}</small></p>${filterInput('all-q', 'all-tbl', 'Search tournaments…')}${scrollTable(`<th>Date</th><th class="tx">Tournament</th><th>Att.</th><th class="lo">${gameTag} entrants</th>${meleeColumn ? '<th class="lo">Melee entrants</th>' : ''}` + allCols.map((k) => allHeads[k]).join(''), trows, true, 'class="wrap2" id="all-tbl"')}`));

  // the cards in their sections, for the page and the side menu. a card no section names goes in the last one.
  // a slim page only keeps its explainer, crowds and lists
  // the NASB page keeps only its numbers, explainer and bracket list, none of the other sections
  const NASB_KEEP = new Set(NASB_SECTIONS.flatMap(([, ids]) => ids));
  const tile = (label, value, key) => `<button type="button" class="viewtile clickable" data-k="${esc(key)}"><span>${esc(label)}</span><b>${esc(value)}</b></button>`;
  // how long the club's been at it, on the view with all of UB Smash in it
  if (whole) {
    const first = countedNights[0];
    const started = dstr(first.startAt);
    const years = new Map();
    for (const t of countedNights) {
      const year = academicStartYear(t.startAt);
      if (!years.has(year)) years.set(year, new Set());
      years.get(year).add(dayOf(t.startAt));
    }
    const number = (value) => value.toLocaleString('en-US');
    const bracketLinks = new Map();
    for (const t of countedNights) for (const e of t.events ?? []) bracketLinks.set(String(e.id), { n: esc(`${t.name} · ${e.name}`), d: dhtml(e.startAt ?? t.startAt), u: 'https://www.start.gg/' + (e.slug ?? t.slug) });
    const ran = [...new Map(counted.brackets.map((b) => [String(b.eventId), b])).values()].sort((a, b) => a.startAt - b.startAt);
    winInfo['numbers:brackets'] = { title: `${number(shown.brackets)} brackets run`,
      items: [`<small>Each game or format at an event is its own bracket, so brackets pass events. One with fewer than 2 entrants never ran and isn't counted. A bracket counts once, however many pages show it. ${addsUp('brackets')}</small>`],
      links: ran.map((b) => bracketLinks.get(String(b.eventId)) ?? resultLink(b)) };
    winInfo['numbers:games'] = { title: `${number(shown.games)} games played`,
      items: [`<small>Games from the set scores in saved singles brackets. A set with no reported score adds none, and doubles brackets save no game scores. ${addsUp('games')}</small>`],
      links: counted.charRows.filter((r) => r.gamesPlayed > 0).sort((a, b) => a.startAt - b.startAt).map((r) => resultLink(r)) };
    winInfo['numbers:years'] = { title: `${count(years.size, 'school year')}`,
      items: ['<small>A school year starts in August. June and July count toward the year just ended.</small>', ...[...years].map(([year, days]) => `${periodLabel(year)} · ${count(days.size, 'event')}`)] };
    winInfo['numbers:since'] = { title: `Running since ${started.slice(0, 4)}`,
      items: ["<small>The first UB tournament on start.gg. UB ran Smash events before that, going back to Smash 64 in 1999, and those aren't counted here.</small>"], links: [tLink(first)] };
    const tiles = [['Events held', shown.nights, 'metric:events'], ['Brackets run', number(shown.brackets), 'numbers:brackets'], ['Sets played', number(shown.sets), 'metric:sets'], ['Games played', number(shown.games), 'numbers:games'],
      ['Unique lifetime players', aboutCount(shown.uniqueEntrants), 'metric:players'], ['School years', years.size, 'numbers:years'], ['Running since', started.slice(0, 4), 'numbers:since']];
    add('numbers', 'By the numbers', card('numbers', `${esc(cfg.short)} by the numbers`,
      `<p class="stat"><b>${count(shown.nights, 'event')}</b> held and <b>${count(shown.brackets, 'bracket')}</b> run across <b>${years.size} school years</b>, since ${started}.</p>`
      + `<div class="viewtiles numbertiles">${tiles.map(([label, value, key]) => tile(label, value, key)).join('')}</div>`
      + `<p><small>Every UB event on start.gg: Ultimate, Melee, NASB and the casual events on the Misc. page. Each date, bracket, set and person counts once, so two tournaments on one date are one event. Each game or format at an event is its own bracket, so ${number(shown.brackets)} brackets pass ${number(shown.nights)} events. `
      + 'The numbers at the top of the page are this same count. The cards below count on and off weeks only, so theirs are lower. Click a number to see what it counts.</small></p>'));
  }
  const kept = nasbOnly ? cards.filter((c) => NASB_KEEP.has(c.id)) : slim ? cards.filter((c) => SLIM_KEEP.has(c.id)) : cards;
  const active = nasbOnly ? NASB_SECTIONS : slim ? SLIM_SECTIONS : SECTIONS;
  const named = new Set(active.flatMap(([, ids]) => ids));
  const sections = active.map(([name, ids], at) => [name, [
    ...ids.map((id) => kept.find((c) => c.id === id)), ...(at === active.length - 1 ? kept.filter((c) => !named.has(c.id)) : []),
  ].filter(Boolean)]).filter(([, list]) => list.length);
  const navSections = sections.map(([name, list]) => `<span class="navhead">${esc(name)}</span>\n${list.map((c) => `<a href="#${c.id}">${esc(c.label)}</a>`).join('\n')}`).join('\n');
  // inline the icon so saved pages keep it, including every view of a series
  const faviconPath = cfg.favicon ? path.join(OUT, cfg.favicon) : path.join(ROOT, 'series', 'shared', 'favicon.png');
  const faviconType = path.extname(faviconPath) === '.svg' ? 'image/svg+xml' : 'image/png';
  const favicon = existsSync(faviconPath) ? `<link rel="icon" type="${faviconType}" href="data:${faviconType};base64,${readFileSync(faviconPath).toString('base64')}">` : '';

  // the options at the top of a series with views, a row for each thing a view can change. a press changes that one
  // and keeps the others. a view without a row's setting, like melee, doesn't show that row
  const axes = cfg.viewAxes ?? {};
  const shownAxes = view ? Object.keys(axes).filter((key) => view[key] !== undefined) : [];
  // the selected pill is tinted by game, so the events row reads at a glance. other rows stay blue
  const ON_TINT = { all: '#1e40af', royale: '#0284c7', melee: '#7c3aed', oneoffs: '#b45309', nasb: '#c2410c' };
  const viewRow = (key) => {
    const buttons = Object.entries(axes[key].options).map(([value, option]) => {
      const text = `${esc(option.label)}${option.hint ? `<small>${esc(option.hint)}</small>` : ''}`;
      if (view[key] === value) {
        const tint = key === 'events' ? ON_TINT[value] : null;
        const style = tint ? ` style="background:${tint};border-color:${tint}"` : '';
        return `<span class="on"${style} aria-current="page">${text}</span>`;
      }
      const target = cfg.views.find((each) => each[key] === value && Object.keys(axes).every((other) => other === key || each[other] === undefined || view[other] === undefined || each[other] === view[other]));
      return `<a href="${esc(target.file)}">${text}</a>`;
    });
    return `<div class="viewrow"><span class="viewlabel">${esc(axes[key].label)}</span><div class="viewseg" role="group" aria-label="${esc(axes[key].label)}">${buttons.join('')}</div></div>`;
  };
  const topWinner = winners.find((w) => w.wins > 0);
  // one row per event. two tournaments on one date are one event, and each keeps its link
  const eventRows = new Map();
  for (const t of countedNights) {
    const day = dayOf(t.startAt);
    if (eventRows.has(day)) (eventRows.get(day).also ??= []).push({ n: esc(t.name), u: 'https://www.start.gg/' + t.slug });
    else eventRows.set(day, tLink(t));
  }
  winInfo['metric:events'] = { title: count(shown.nights, 'event'),
    ...(whole ? { items: [`<small>Two tournaments on one date are one event. ${addsUp('nights')}</small>`] } : {}),
    links: [...eventRows.values()] };
  // the view counting all of it has people its cards don't, so it keeps its own list of each one's events
  const people = whole?.everyone ?? enteredList;
  const eventsKey = whole ? 'all-e:' : 'e:';
  if (whole) {
    const entered = {};
    for (const r of counted.rows) {
      const t = nightOfRow(r);
      if (!t) continue;
      for (const pid of new Set((r.entrants ?? []).flatMap((e) => (e.players ?? []).map((p) => (p.id != null ? String(p.id) : 'name:' + (p.tag ?? e.name)))))) (entered[pid] ??= []).push(tLink(t));
    }
    for (const p of people) if (entered[p.id]) winInfo[eventsKey + p.id] = { title: `${p.tag} · entered ${count(entered[p.id].length, 'event')}`, links: entered[p.id] };
  }
  winInfo['metric:players'] = { title: `Unique lifetime players · ${aboutCount(shown.uniqueEntrants)}`, items: [`<small>${esc(PLAYER_COUNT_NOTE)}${whole ? ` A person counts once, whichever pages they're on. ${addsUp('uniqueEntrants')}` : ''}</small>`, ...people.map((p) => `${profileOf(p.id, p.tag)} · ${sourceButton(eventsKey + p.id, count(p.events, 'event'))}`)] };
  winInfo['metric:attendance'] = { title: `Largest Attendance${top ? ` · ${top.attendees}` : ''}`, links: top ? tournaments.filter((t) => dayOf(t.startAt) === dayOf(top.startAt)).map(tLink) : [] };
  // every set saved at these nights in any game, singles and doubles alike, so a doubles night moves the number too
  winInfo['metric:sets'] = { title: `${shown.sets.toLocaleString('en-US')} completed sets · source brackets`,
    ...(whole ? { items: [`<small>Completed sets saved from singles and doubles brackets. A DQ was never played, so it isn't counted. A side bracket with no saved sets adds none. ${addsUp('sets')}</small>`] } : {}),
    links: [...counted.charRows, ...counted.brackets.filter((r) => r.recordedSets)].map((r) => resultLink(r)) };
  const viewing = shownAxes.map((key) => axes[key].options[view[key]].label).join(' · ');
  // the NASB page has its own numbers: the night's other brackets say nothing about it
  if (nasb) {
    const bracketLink = (r) => ({ n: esc(r.eventName || r.tournamentName), d: dhtml(r.startAt), u: 'https://www.start.gg/' + (r.eventSlug ?? r.tournamentSlug) });
    winInfo['nasb:brackets'] = { title: `${count(nasb.played.length, 'NASB bracket')} played`, links: nasb.played.map(bracketLink) };
    winInfo['nasb:players'] = { title: `Unique players · ${aboutCount(nasb.board.length)}`, items: [`<small>${esc(PLAYER_COUNT_NOTE)} Only brackets with saved results name their players.</small>`, ...nasb.board.map((p) => `${esc(p.tag)} · ${count(p.brackets, 'bracket')} with results saved`)] };
    winInfo['nasb:wins'] = { title: nasb.leader ? `${nasb.leader.tag} · ${count(nasb.leader.wins, 'NASB win')}` : 'NASB wins', links: (nasb.leader?.won ?? []).map(bracketLink) };
    winInfo['nasb:biggest'] = { title: `Biggest bracket · ${nasb.biggest?.entrants ?? 0} entrants`, links: nasb.biggest ? [bracketLink(nasb.biggest)] : [] };
  }
  const bannerTiles = nasb
    ? tile('Brackets played', nasb.played.length, 'nasb:brackets') + tile('Unique players', aboutCount(nasb.board.length), 'nasb:players') + tile('Entries', nasb.entries, 'nasb:brackets')
      + tile('Most wins', nasb.leader ? `${nasb.leader.tag} (${nasb.leader.wins})` : '—', 'nasb:wins') + tile('Biggest bracket', nasb.biggest?.entrants ?? '—', 'nasb:biggest')
      + tile('Dates', nasb.played.length ? `${dstr(nasb.first).slice(0, 7)} to ${dstr(nasb.last).slice(0, 7)}` : '—', 'nasb:brackets')
    : tile('Events', shown.nights, 'metric:events') + tile('Unique lifetime players', aboutCount(shown.uniqueEntrants), 'metric:players') + tile('Sets', shown.sets.toLocaleString('en-US'), 'metric:sets')
      + tile('Most wins', topWinner ? `${topWinner.tag} (${topWinner.wins})` : '—', topWinner ? 'p1:' + topWinner.id : 'metric:events') + tile('Largest Attendance', top?.attendees ?? '—', 'metric:attendance')
      + tile('Dates', n ? `${dstr(countedNights[0].startAt).slice(0, 7)} to ${dstr(countedNights.at(-1).startAt).slice(0, 7)}` : '—', 'metric:events');
  // switching views always lands at the top of the next page, never mid-page
  const viewBox = `<div class="viewswitch" id="viewswitch">${shownAxes.map(viewRow).join('')}`
    + `<div class="viewtiles">${bannerTiles}</div>`
    + `${view ? `<p class="viewnote">${esc(view.note)}</p>` : ''}${!nasbOnly && cfg.viewHelp ? `<p><small>${esc(cfg.viewHelp)}</small></p>` : ''}</div>`;
  const headline = cfg.formalTitle ?? `${cfg.title} · Data Analysis`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(headline)}${viewing ? ` · ${esc(viewing)}` : ''} (${nasbOnly ? `${miscRows.length} NASB brackets` : count(shown.nights, 'event')})</title>${favicon}
<style>${CSS}${CSS_EXTRA}</style>
</head><body${view ? ` data-view="${view.events}"` : ''}>
<header class="pagehead"><h1>${esc(headline)}</h1>${cfg.lede ? `<p class="lede">${esc(cfg.lede)}</p>` : ''}${switcher}</header>
${viewBox}
<div id="toolbar"><button id="navtoggle" aria-label="toggle menu">Menu</button> <button id="darkbtn">Dark</button></div>
<nav class="side">${viewing ? `<a class="navnow" href="#viewswitch"><small>Viewing</small>${esc(viewing)}</a>\n<a class="navtop" href="#viewswitch">Options</a>\n` : ''}${navSections}</nav>
${sections.map(([name, list]) => `<div class="sectionhead">${esc(name)}</div>\n${list.map((c) => c.html).join('\n')}`).join('\n')}
${pageFooter(builtDay, rangeText, dataPath)}
</body>
<script>${CLIENT_JS_SORT}</script>
<script>${CLIENT_JS_UI}</script>
<script>${CLIENT_JS_NAV}</script>
${MODAL_HTML}
${clientModal(winInfo)}
</html>`;
  writeRetrying(path.join(OUT, htmlFile), html);
  // the newest night's number, which a new night moves, so nobody has to keep it up by hand
  const highest = (numberRe) => Math.max(0, ...tournaments.map((t) => Number(t.name.match(numberRe)?.[1] ?? 0)));
  writeOut(`${OUT}/README.md`, cfg.readme({ n, events: crowds.length, highest, numbered: numberedTournaments.length, offweeks: offweekTournaments.length, top: { ...top }, ultEvents: ultStandings.length, meleeEvents: meleeStandings.length, redemptionEvents: redStandings.length, totalSets, totalGames, charCount: charList.length, enteredCount: enteredList.length }));

  const checks = validateSeries({ standings: allStandings, attendanceRows: ratedRows, tournaments, entrantsOf, mainEventRe: MAIN_RE });
  if (checks.length) { console.log(`DATA CHECKS (${checks.length}):`); for (const c of checks.slice(0, 30)) console.log(' -', c); }
  else console.log('data checks clean');
  console.log('viewer built:', OUT);
  console.log('tournaments', n, '| ultimate events', ultStandings.length, '| melee events', meleeStandings.length, '| sets', totalSets, '| games w/ chars', totalGames, '| chars', charList.length);
  console.log('top winner:', winners[0]?.tag, winners[0]?.wins, '| top char:', charList[0]?.name, charList[0]?.games);
}
