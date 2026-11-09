// builds a series page from its scrape. every series goes through here, with its folders from
// series.json and its page settings from configs.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hbars, barList, line, growthLine, academicStartYear } from './charts.mjs';
import { overTime, numberedRuns, numberChart, runColor, movers, tosSentence } from './history.mjs';
import { LINK_PREVIEWS, previewPage, previewTags, savePreview } from './preview.mjs';
import {
  winnersFromStandings, streaksFromStandings, attendanceRanking, charStats, mostUsedChars, validateSeries,
  attendanceHistogram, attendanceFlow, returnRates, matchupMatrix, cumulativePlayers, crossSeries,
  seasonality, ROSTERS, ULTIMATE_ROSTER, wilson, charUsers, headToHead, headToHeadSets, hasTop8, top8Rates, top8Trend,
  periodRetention, retentionLists, favourites, winSpread, attendanceNights, entrantIds, standingId, firstTournamentWins, characterCoverage, isDoubles, monthOf, yearOf,
} from './compute.mjs';
import { count, ordinal, tiedNames, topOf, topWithTies } from '../../src/format.js';
import { CSS, CSS_EXTRA, esc, scriptJson, TRUSTED, dstr, trunc, csv, pill, fold, card, scrollTable, seriesSwitcher, filterInput, coverageNote, charHead, aboutCount, PLAYER_COUNT_NOTE, CLIENT_JS_SORT, CLIENT_JS_UI, CLIENT_JS_NAV, MODAL_HTML, clientModal, nextEventCard } from './page.mjs';
import { IMAGES_POLICY, SERIES_HEADER_POLICY, withPolicy, writeDeployFiles } from './security.mjs';
import { VIEWER, HUB, BOTH_SERIES } from '../configs.mjs';
import { MAIN_BRACKET_RE } from './nights.mjs';
import { loadPlayerIdentities } from './players.mjs';
import { characterPicker } from './character-picker.mjs';
import { seriesPlaces } from './locations.mjs';
import { playerMap } from './player-map.mjs';
import { miscBrackets, miscCard, nasbStats, nasbCard } from './misc.mjs';
import { cumulativeSnapshots, timelinePlayer, attendancePlayer } from './timeline.mjs';
import { ALL_OF_IT, peopleSums, playedBrackets, totalsOf, wholeSeries } from './totals.mjs';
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
  ['History', ['runs']],
  ['Attendance', ['att', 'map', 'crowds', 'returns', 'churn', 'recent', 'location', 'season']],
  ['Winners', ['winners']],
  ['Characters', ['characters']],
  ['Competition', ['rivals', 'form', 'upsets', 'doubles', 'melee', 'redemption', 'sides']],
  ['Community', ['attended', 'cross']],
  ['Full List', ['all']],
  ['About', ['about']],
];
// the one-offs page stays short: 8 casual tournaments carry no rates, trends, winner rankings or
// character stats worth reading, so it keeps its explainer and lists
const SLIM_SECTIONS = [
  ['Tournaments', ['doubles', 'recent', 'all']],
  ['Attendance', ['map']],
  ['About', ['about']],
];
const SLIM_KEEP = new Set(SLIM_SECTIONS.flatMap(([, ids]) => ids));
// the NASB page is slimmer still: its few numbers, bracket list and explainer
const NASB_SECTIONS = [
  ['NASB brackets', ['nasb-stats', 'misc-brackets']],
  ['Attendance', ['map']],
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
  // melee's page and any other game's go the same way: its own people, its own brackets, no ultimate
  const otherGame = game !== 'Ultimate';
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
  const meleeAtNights = game === 'Melee' ? readJson('tournaments-events.json', []).flatMap((t) => {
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
  const meleeNights = otherGame && !folder ? new Set(readJson('attendance-melee.json', []).map((r) => r.tournamentId)) : null;
  const tournaments = [...numberedTournaments, ...offweekTournaments].filter((t) => !meleeNights || meleeNights.has(t.id)).sort((a, b) => a.startAt - b.startAt);
  // start.gg's api only gives some nights a zip; the room is on the night's own page
  for (const t of tournaments) if (cfg.venues?.[t.id]) t.venueAddress = cfg.venues[t.id];
  // a melee view without its own folder reads the series' own files, which already hold every game
  const savedStandings = otherGame && folder ? [...readBoth('standings.json'), ...readJson('standings.json', []).filter((s) => s.game === game)] : readBoth('standings.json');
  const allStandings = [...savedStandings.filter((s) => countOffweeks || !allOffweekIds.has(s.tournamentId)), ...offMain];
  // a separate set of nights calls its main bracket all sorts of things, so it's whatever isn't redemption.
  // a melee view without its own folder counts the series' own melee singles brackets as its main events
  const mainStandings = folder ? allStandings.filter((s) => !/redemption/i.test(s.eventName))
    : otherGame ? allStandings.filter((s) => s.game === 'Melee' && /singles|stampede|^melee$/i.test(s.eventName))
    : allStandings.filter((s) => MAIN_RE.test(s.eventName) || offMainIds.has(s.eventId));
  const ultStandings = mainStandings.filter((s) => !isDoubles(s));
  // a team can't have a top-8 rate or be the favourite, so doubles events only count toward wins
  const soloStandings = ultStandings.filter((s) => s.standings.every((p) => (p.players?.length ?? 1) <= 1));
  const offweekRows = countOffweeks ? readBoth('attendance-offweek.json') : [];
  // the bracket lists, for what people did in a main bracket: top-8 rates, favourites and the data checks.
  // without its own folder the series' own melee list is already the whole of it
  const bracketRows = otherGame
    ? folder ? [...readBoth('attendance-melee.json'), ...(game === 'Melee' ? readJson('attendance-melee.json', []) : [])] : readBoth('attendance-melee.json')
    : [...readBoth('attendance-ultimate.json'), ...offweekRows];
  // the same, with an off week's list under each of its brackets, since it's one list for the whole night
  const ratedRows = bracketRows.filter((r) => r.eventId != null && !isDoubles(r));
  // who came each night, melee included, for attendance, return visits, newcomers and retention. a person counts once a
  // night, however many brackets or tournaments they entered that evening
  const meleeRows = otherGame ? [] : readBoth('attendance-melee.json');
  // the night's other ultimate brackets, like redemption. they only say who was there
  const sideRows = otherGame ? [] : readBoth('attendance-side.json');
  // a melee page counts melee people only: each night's crowd is its melee brackets' entrants, not the whole
  // tournament, so ult players next door never inflate it. nights with no saved list keep start.gg's number
  const appearances = new Map();
  for (const r of [...bracketRows, ...meleeRows, ...sideRows]) {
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
  const doubleRows = loadSeriesDoubles(SRC, { folded: ghostFold }).filter((r) => tournamentIds.has(r.tournamentId) && (!otherGame || r.game === game));
  // attendance keeps both games, since someone there for melee doubles was still there. what a page shows is its own game
  const shownDoubles = doubleRows.filter((r) => r.game === game);
  const dayOf = (startAt) => new Date(startAt * 1000).toLocaleDateString('en-CA', { timeZone: reg.schedule?.tz ?? 'America/New_York' });
  const startOf = new Map(tournaments.map((t) => [t.id, t.startAt]));
  // how this view's player count adds up, from the ids as they were saved, so this has to come before they get merged
  const viewSums = peopleSums([
    ...[...bracketRows.map((r) => ({ ...r, game })), ...meleeRows.map((r) => ({ ...r, game: 'Melee' })), ...sideRows.map((r) => ({ ...r, game }))].map((r) => ({ ...r, startAt: startOf.get(r.tournamentId) })),
    ...loadSeriesDoubles(SRC).filter((r) => r.entrants?.length && tournamentIds.has(r.tournamentId) && (!otherGame || r.game === game)),
  ], { ...identities, dayOf });
  for (const r of [...bracketRows, ...meleeRows, ...sideRows]) {
    for (const e of r.entrants) for (const p of e.players ?? []) p.id = foldId(p.id);
  }
  if (otherGame) {
    const meleeIds = new Map();
    for (const r of bracketRows) {
      if (!meleeIds.has(r.tournamentId)) meleeIds.set(r.tournamentId, new Set());
      for (const pid of entrantIds(r).keys()) meleeIds.get(r.tournamentId).add(pid);
    }
    for (const t of tournaments) if (meleeIds.has(t.id)) t.numAttendees = meleeIds.get(t.id).size;
  }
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
  const attendanceRows = doublesAttendance(doubleRows, [...bracketRows, ...meleeRows, ...sideRows].map((r) => ({ ...r, startAt: startOf.get(r.tournamentId) })), { folded: ghostFold, dayOf, leaveOut: identities.dqNights });
  const crowds = attendanceNights(tournaments, [...bracketRows, ...meleeRows, ...sideRows, ...doubleRows], dayOf);
  // off-week singles brackets, the real ones. every card has them on a page counting every night, and otherwise
  // they're a layer the rivalries card can add. never in the on-weeks views
  const offSingles = countOffweeks ? readBothLines('offweek-chars-by-event.jsonl').filter((r) => r.sets?.length) : [];
  const charRows = [
    // without its own folder the series' own file already holds the melee rows
    ...readBothLines('chars-by-event.jsonl'), ...((otherGame && folder) ? readJsonl('chars-by-event.jsonl') : []), ...(everyNight ? offSingles : []),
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
  // a date someone only got DQed on isn't one of their events here either, or a top-8 rate could count more than Most events does
  const playedRows = ratedRows.map((r) => {
    const at = startOf.get(r.tournamentId);
    return at == null ? r : { ...r, entrants: r.entrants.map((e) => ({ ...e, players: (e.players ?? []).filter((p) => !identities.dqNights.get(String(p.id))?.has(dayOf(at))) })).filter((e) => e.players.length) };
  });
  const games = charRows.flatMap((r) => r.games);
  const entrantsOf = new Map();
  // a page for another game goes by that game's own brackets, never the ultimate one next door
  if (!otherGame) for (const t of tourEvents) for (const e of t.events ?? []) {
    if (MAIN_RE.test(e.name) && !entrantsOf.has(t.id)) entrantsOf.set(t.id, e.numEntrants);
  }
  for (const s of [...offMain, ...(folder || otherGame ? ultStandings : [])]) if (!entrantsOf.has(s.tournamentId)) entrantsOf.set(s.tournamentId, s.numEntrants);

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
  const att = crowds.map((t) => ({ date: dstr(t.startAt), startAt: t.startAt, name: t.name, slug: t.slug, id: t.id, attendees: t.numAttendees, online: onlineNight(t) }));
  const tops = topOf(att, (t) => t.attendees);
  const top = tops[0];
  // a record set online isn't a full room, so a view with both kinds names the in-person one too and marks the online ones
  const bothPlaces = att.some((t) => t.online) && att.some((t) => !t.online);
  const inPersonTops = tops.length && tops.every((t) => t.online) ? topOf(att.filter((t) => !t.online), (t) => t.attendees) : [];
  const inPersonRecord = inPersonTops[0] ?? null;
  const onlineMark = (t) => (bothPlaces && t.online ? ` ${pill('r', 'online')}` : '');
  const avg = att.length ? Math.round(att.reduce((s, t) => s + t.attendees, 0) / att.length) : 0;
  const top10 = topWithTies([...att].sort((a, b) => b.attendees - a.attendees), 10, (t) => t.attendees);
  // the same words for one or a few
  const inWords = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
  const attendanceLink = (t) => `<a href="https://www.start.gg/${esc(t.slug)}">${esc(t.name)}</a>`;
  const nightsOfDates = (list) => tournaments.filter((t) => list.some((each) => dayOf(t.startAt) === dayOf(each.startAt))).map(tLink);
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
  const latest10 = [...byDate].reverse().slice(0, 10).map((t) => ({ ...t, winner: ultWinnerOf[t.id], entrants: entrantsOf.get(t.id) ?? (otherGame ? '' : winnerTag(t.id, MAIN_RE).entrants), offweek: offweekIds.has(t.id) }));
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
      const topChamps = topOf(Object.entries(v.champWins), ([, wins]) => wins);
      return { key: y, year: labelOf(y), editions: v.editions, avgAtt: Math.round(v.att / v.editions), distinctChamps: v.champs.size, topChamp: topChamps.length ? `${tiedNames(topChamps.map(([k]) => v.champTags[k]))} (${topChamps[0][1]})` : '' };
    });
  };
  const yearRows = rowsForPeriod(yearOf, (y) => String(y));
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
  const periodOf = cfg.academic ? academicStartYear : yearOf;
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
  // top-8 rates overall and by period for player details
  const MIN_NIGHTS = 10;
  const FEW_NIGHTS = 3;
  const top8Rows = top8Rates(soloStandings, playedRows);
  const trend = top8Trend(soloStandings, playedRows, periodOf);
  const favResults = favourites(soloStandings, playedRows);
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
    const other = loadSeriesPlayers(otherDir, { folded: ghostFold, dqNights: identities.dqNights });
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
  const whole = view?.numbers ? wholeSeries(SRC, { folded: ghostFold, guessed: identities.guessed, profiles, dqNights: identities.dqNights, dayOf }) : null;
  // what a page's numbers count: its own nights, everyone at them, and every bracket and set there in any game.
  // the numbers at the top and the running totals both read this, so they finish on the same numbers
  const counted = whole?.sources ?? {
    tournaments, rows: attendanceRows,
    brackets: [...tourEvents.flatMap(playedBrackets), ...allStandings.filter((s) => s.standings?.length), ...doubleRows.filter((r) => r.entrants?.length || r.standings?.length)],
    charRows: otherGame ? charRows : [...readBothLines('chars-by-event.jsonl'), ...(everyNight ? offSingles : [])],
    startAtOf: (r) => r.startAt ?? startOf.get(r.tournamentId), dayOf,
  };
  const shown = totalsOf(counted);
  const countedNights = [...counted.tournaments].sort((a, b) => a.startAt - b.startAt);
  // how the whole breaks down, each part only what the ones before it didn't have
  const addsUp = (key) => `${whole.parts[0][key].toLocaleString('en-US')} from ${whole.parts[0].label}, ${whole.parts.slice(1).map((part) => `${part[key].toLocaleString('en-US')} more from ${part.label}`).join(' and ')}.`;
  const gameName = game;
  const gameTag = game;
  const singlesName = otherGame ? game : 'Ultimate Singles';
  const meleeStandings = allStandings.filter((s) => s.game === 'Melee' && (s.numEntrants ?? 0) > 0 && !isDoubles(s) && /singles|stampede|^melee$/i.test(s.eventName));
  // start.gg holds brackets nobody finished, so a saved one doesn't always have a result
  const withWinner = (rows) => rows.filter((s) => s.standings?.some((p) => p.placement === 1)).length;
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
  // an event is a date, so two tournaments on one date share a row and neither loses its link
  const eventLinks = (list) => {
    const rows = new Map();
    for (const t of list) {
      const day = dayOf(t.startAt);
      if (rows.has(day)) (rows.get(day).also ??= []).push({ n: esc(t.name), u: 'https://www.start.gg/' + t.slug });
      else rows.set(day, tLink(t));
    }
    return [...rows.values()];
  };
  const anyNight = new Map(counted.tournaments.map((t) => [String(t.id), t]));
  const nightOfRow = (s) => tById.get(s.tournamentId) ?? anyNight.get(String(s.tournamentId));
  const resultLink = (s, place) => ({ n: esc(`${s.tournamentName ?? nightOfRow(s)?.name ?? s.eventName} · ${s.eventName}${place ? ' · ' + ordinal(place) : ''}`), d: dhtml(s.startAt), u: 'https://www.start.gg/' + (s.eventSlug ?? s.slug ?? eventSlugs.get(String(s.eventId)) ?? nightOfRow(s)?.slug) });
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
      ? playedRows.some((r) => r.eventId === s.eventId && entrantIds(r).has(String(pid)))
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
    const links = eventLinks(byDate.filter((t) => yearOf(t.startAt) === Number(r.key)));
    if (links.length) winInfo['y:' + r.key] = { title: `${r.year} · ${count(r.editions, 'event')}`, html: minisvg(byDate.filter((t) => yearOf(t.startAt) === Number(r.key))), links };
  }
  if (acadRows) for (const r of acadRows) {
    const links = eventLinks(byDate.filter((t) => academicStartYear(t.startAt) === Number(r.key)));
    if (links.length) winInfo['ya:' + r.key] = { title: `${r.year} academic year · ${count(r.editions, 'event')}`, html: minisvg(byDate.filter((t) => academicStartYear(t.startAt) === Number(r.key))), links };
  }
  // a year's champion cells open who won that year and which tournaments, counted the way the table's own numbers are
  const champPopups = (rows, prefix, keyOf) => {
    for (const r of rows) {
      const champs = new Map();
      for (const t of tournaments) {
        const w = ultWinnerOf[t.id];
        if (!w || String(keyOf(t.startAt)) !== r.key) continue;
        const k = w.id != null ? String(w.id) : w.tag;
        if (!champs.has(k)) champs.set(k, { tag: w.tag, won: [] });
        const champ = champs.get(k);
        champ.tag = w.tag;
        champ.won.push(t);
      }
      if (!champs.size) continue;
      const ranked = [...champs.values()].sort((a, b) => b.won.length - a.won.length);
      const best = topOf(ranked, (c) => c.won.length);
      const most = count(best[0].won.length, 'tournament win');
      winInfo[`champs:${prefix}${r.key}`] = { title: `${r.year} · ${count(ranked.length, 'distinct champ')}`, links: ranked.flatMap((c) => c.won.map((t) => ({ ...tLink(t), g: `${esc(c.tag)} · ${count(c.won.length, 'win')}`, c: '#4c78a8' }))) };
      winInfo[`top:${prefix}${r.key}`] = best.length === 1
        ? { title: `${best[0].tag} · ${most} in ${r.year}`, links: best[0].won.map((t) => tLink(t)) }
        : { title: `${count(best.length, 'player')} tied · ${most} each in ${r.year}`, links: best.flatMap((c) => c.won.map((t) => ({ ...tLink(t), g: esc(c.tag), c: '#4c78a8' }))) };
    }
  };
  champPopups(yearRows, 'y:', yearOf);
  if (acadRows) champPopups(acadRows, 'ya:', academicStartYear);
  // a number that stands for a list of people opens it. names only, since these lists add up across a page
  const nameOfId = (id) => (String(id).startsWith('name:') ? String(id).slice(5) : String(tagOf(id)));
  const peopleCell = (key, value, title, ids, note) => {
    if (!value || !ids?.length) return `<td>${value}</td>`;
    const ordered = [...ids].sort((a, b) => (eventsOf.get(String(b)) ?? 0) - (eventsOf.get(String(a)) ?? 0) || nameOfId(a).localeCompare(nameOfId(b)));
    winInfo[key] = { title, items: [...(note ? [`<small>${esc(note)}</small>`] : []), ...ordered.map((id) => esc(nameOfId(id)))] };
    return `<td>${sourceButton(key, value)}</td>`;
  };
  // who was there on a date. start.gg's attendee count can differ from the saved bracket lists, and the popup says so
  const listOfDate = new Map(attendanceRows.map((r) => [r.date, r]));
  const attendeesCell = (t, value) => {
    const date = dayOf(t.startAt);
    const ids = [...(listOfDate.get(date) ? entrantIds(listOfDate.get(date)).keys() : [])];
    const note = ids.length !== Number(value) ? `The number in the table is ${value}, from start.gg. These are the ${ids.length} people on this date's saved bracket lists, without anyone who only got DQed that night.` : null;
    return peopleCell(`att:${date}:${value}`, value, `${date} · ${count(ids.length, 'player')}`, ids, note);
  };
  const reachedCell = (s) => {
    const who = Object.entries(flow.counts).filter(([, events]) => events >= s.stage).sort((a, b) => b[1] - a[1] || nameOfId(a[0]).localeCompare(nameOfId(b[0])));
    if (!who.length) return `<td>${s.players}</td>`;
    winInfo[`reached:${s.stage}`] = { title: `Reached a ${ordinal(s.stage)} event · ${count(who.length, 'player')}`, items: who.map(([id, events]) => `${esc(nameOfId(id))} · ${count(events, 'event')}`) };
    return `<td>${sourceButton(`reached:${s.stage}`, s.players)}</td>`;
  };
  const retentionPeople = new Map(retentionLists(attendanceRows, startAtOfRow, periodOf).map((r) => [r.period, r]));
  const retentionCell2 = (r, field, label) => peopleCell(`ret:${field}:${r.period}`, r[field], `${periodLabel(r.period)} · ${label} · ${count(r[field], 'player')}`, retentionPeople.get(r.period)?.[field]);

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
    const links = eventLinks(byDate.filter((t) => monthOf(t.startAt) === r.month));
    if (links.length) winInfo['m:' + r.month] = { title: `${r.name} · ${count(r.tournaments, 'event')}, avg ${r.avgAttendees.toFixed(1)}`, links };
  }
  const seasonItems = season.map((r) => ({ label: r.short, value: r.avgAttendees ?? 0, color: r.tournaments ? '#4c78a8' : '#cccccc', key: r.month }));
  const monthValue = (it) => (it.value ? it.value.toFixed(1) : '—');
  writeOut(`${OUT}/images/seasonality.svg`, hbars(seasonItems, { labelW: 50, valueFn: monthValue }));
  const seasonChart = barList(seasonItems, { labelW: 40, valueFn: monthValue, keyFn: (it) => 'm:' + it.key });
  const winItems = winners.filter((w) => w.wins > 0).map((w) => ({ label: w.tag, value: w.wins, color: '#54a24b', pid: w.id }));
  writeOut(`${OUT}/images/winners.svg`, hbars(winItems, { labelW: 190 }));
  const winChart = foldedBars(winItems, { labelW: 170, keyFn: (it) => 'p1:' + it.pid });
  const streakItems = streaks.map((r, i) => ({ label: r.tag, value: r.n, color: '#54a24b', idx: i }));
  const streakChart = barList(streakItems, { labelW: 170, keyFn: (it) => 's:' + it.idx });
  const attPItems = enteredList.map((p) => ({ label: p.tag, value: p.events, color: '#e377c2', pid: p.id }));
  writeOut(`${OUT}/images/attendance-players.svg`, hbars(attPItems, { labelW: 190 }));
  const attPChart = foldedBars(attPItems, { labelW: 170, keyFn: (it) => 'e:' + it.pid });
  const attPChartRegular = foldedBars(attPItems.filter((it) => it.value >= 3), { labelW: 170, keyFn: (it) => 'e:' + it.pid });
  const histItems = histogram.map((b, i) => ({ label: b.label === '1' ? '1 event' : b.label + ' events', value: b.players, color: '#4c78a8', bucket: i }));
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
    const year = cfg.academic ? `${academicStartYear(at)}–${String(academicStartYear(at) + 1).slice(2)}` : String(yearOf(at));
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
  const cards = [];
  const add = (id, label, html) => cards.push({ id, label, html });
  // the source, what this view includes and who ran it
  const organizers = readJson('organizers.json', {});
  const organizerProfiles = readJson('organizer-profiles.json', {});
  const toLink = (tag) => linked(organizerProfiles[tag], tag);
  const tosLine = tosSentence(nasb ? nasb.played.map((r) => r.tournamentId) : countedNights.map((t) => t.id), organizers, toLink);
  if (cfg.about) {
    add('about', 'About', card('about', nasbOnly ? 'What is on this page' : 'Where the numbers come from',
      [...(view?.about ?? cfg.about).map(esc), ...(tosLine ? [tosLine] : [])].map((p) => `<p>${p}</p>`).join('')));
  }
  if (nasbOnly) {
    add('nasb-stats', 'The numbers', nasbCard(nasb));
    add('misc-brackets', 'Brackets', miscCard(miscRows));
  }
  if (shownDoubles.length) add('doubles', 'Doubles', doublesCard(shownDoubles));
  const yearsTable = (label, rows, prefix) => scrollTable(`<th>${label}</th><th>Events</th><th>Avg att.</th><th>Distinct champs</th><th class="wr">Most tournament wins</th>`,
    rows.map((r) => `<tr><td>${r.year}</td><td>${sourceButton(prefix + r.key, r.editions)}</td><td>${r.avgAtt}</td><td>${r.distinctChamps ? sourceButton(`champs:${prefix}${r.key}`, r.distinctChamps) : 0}</td><td>${r.topChamp ? sourceButton(`top:${prefix}${r.key}`, r.topChamp) : ''}</td></tr>`).join('\n'));
  const toggle = (layer, label) => `<label><input type="checkbox" data-t="${layer}" checked> ${label}</label>`;
  const togglesHtml = `<div class="toggles">Show: ${[toggle('s-raw', 'attendance'), toggle('s-avg', 'average'), toggle('s-whole', 'whole trend'), toggle('s-year', 'yearly trends')].join(' ')}</div>`;
  // a school-year series reads by school year everywhere shown: calendar years stay off the page
  const avgNote = 'Click a bar for that year\'s mini attendance chart and every tournament in it.';
  // it shows the whole chart until someone presses Play
  const attPlay = (chartId) => {
    const rowsByDate = [...attendanceRows].filter((r) => r.date).sort((a, b) => a.date.localeCompare(b.date));
    const seen = new Set();
    let at = 0;
    const steps = [...att].sort((a, b) => a.startAt - b.startAt).map((t) => {
      const day = dayOf(t.startAt);
      for (; at < rowsByDate.length && rowsByDate[at].date <= day; at++) for (const id of entrantIds(rowsByDate[at]).keys()) seen.add(id);
      return [t.startAt, t.date, t.attendees, t.name, seen.size];
    });
    return attendancePlayer({ chartId, steps });
  };
  const calendarYears = '<p><small>Click a dot for its date and attendance. Hover over the line to see any point.</small></p>'
    + attPlay('attchart')
    + `<div class="scroll attchart" id="attchart">${lineCharts(attChart.svg, attChartNarrow.svg)}</div>`
    + '<h3>Events run per year</h3><p><small>Click a bar to see that year\'s tournaments.</small></p>'
    + `<div class="scroll">${editionsChart}</div>${yearsTable('Year', yearRows, 'y:')}`
    + `<h3>Average attendance per year</h3><p><small>${avgNote}</small></p><div class="scroll">${avgChart}</div>`;
  let attBody = togglesHtml + calendarYears;
  if (cfg.academic) {
    attBody = togglesHtml
      + '<p><small>Click a dot for its date and attendance.</small></p>'
      + attPlay('attchart-acad')
      + `<div class="scroll attchart" id="attchart-acad">${lineCharts(attChartAcad.svg, attChartAcadNarrow.svg)}</div>`
      + '<h3>Events run per academic year</h3><p><small>Click a bar to see that year\'s tournaments.</small></p>'
      + `<div class="scroll">${editionsAcadChart}</div>${yearsTable('Academic year', acadRows, 'ya:')}`
      + `<h3>Average attendance per academic year</h3><p><small>${avgNote}</small></p><div class="scroll">${avgAcadChart}</div>`;
  }
  const sharedDates = crowds.length < n;
  add('att', 'Attendance', card('att', `Attendance over time (${count(crowds.length, 'event')}, avg ${avg})`,
    attBody));
  const playedMonths = season.filter((r) => r.tournaments > 0);
  // only months exactly level are tied, so this goes by the real average and not the rounded one on the page
  const bigMonths = topOf(playedMonths, (r) => r.totalAttendees / r.tournaments);
  const quietMonths = topOf(playedMonths, (r) => -r.totalAttendees / r.tournaments);
  const darkMonths = season.filter((r) => r.tournaments === 0).map((r) => r.name);
  const seasonTbl = season.map((r) => `<tr><td>${r.name}</td><td>${winInfo['m:' + r.month] ? sourceButton('m:' + r.month, r.tournaments) : r.tournaments}</td><td>${r.avgAttendees == null ? '—' : r.avgAttendees.toFixed(1)}</td><td>${r.tournaments ? r.totalAttendees : '—'}</td></tr>`).join('\n');
  if (playedMonths.length) add('season', 'Seasonality', card('season', 'Seasonality (average attendance by month of year)',
    `<p>Biggest ${bigMonths.length > 1 ? 'months' : 'month'}: <b>${esc(inWords(bigMonths.map((r) => r.name)))}</b>, ${bigMonths[0].avgAttendees.toFixed(1)} average over ${inWords(bigMonths.map((r) => r.tournaments))} ${bigMonths.length === 1 && bigMonths[0].tournaments === 1 ? 'event' : 'events'}. `
    + `Quietest ${quietMonths.length > 1 ? 'months' : 'month'} with an event: <b>${esc(inWords(quietMonths.map((r) => r.name)))}</b>, ${quietMonths[0].avgAttendees.toFixed(1)} over ${inWords(quietMonths.map((r) => r.tournaments))}.`
    + `${darkMonths.length ? ` No events at all in ${esc(darkMonths.join(', '))}.` : ''}</p>`
    + `<div class="scroll">${seasonChart}</div>${scrollTable('<th>Month</th><th>Events</th><th>Avg att.</th><th class="lo">Total att.</th>', seasonTbl)}`));
  const crowTop = top10.map((t, i) => `<tr><td>${i + 1}</td><td>${t.date}</td><td><a href="https://www.start.gg/${esc(t.slug)}">${esc(trunc(t.name, 55))}</a>${onlineMark(t)}</td>${attendeesCell(t, t.attendees)}</tr>`).join('\n');
  if (top) add('crowds', 'Crowds', card('crowds', `Largest Attendance: ${top.attendees}`,
    tops.map((t) => `<p>${attendanceLink(t)}${onlineMark(t)} · ${t.date}</p>`).join('')
    + (inPersonRecord ? `<p>Largest in person: <b>${inPersonRecord.attendees}</b>, ${inPersonTops.map((t) => `${attendanceLink(t)} · ${t.date}`).join(' and ')}</p>` : '')
    + `<h3>Top 10 crowds${top10.length > 10 ? ', with ties' : ''}</h3>${scrollTable('<th>#</th><th>Date</th><th class="tx">Tournament</th><th>Att.</th>', crowTop)}`));
  const latestRows = latest10.map((t) => `<tr><td>${dhtml(t.startAt)}</td><td><a href="https://www.start.gg/${esc(t.slug)}">${esc(trunc(t.name, 45))}</a></td>${attendeesCell(t, t.numAttendees)}<td>${t.entrants}</td><td>${t.winner ? (t.winner.id != null ? profileOf(t.winner.id, t.winner.tag) : esc(t.winner.tag)) : t.offweek ? '<i>off week</i>' : '<i>unknown</i>'}</td></tr>`).join('\n');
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
    return `<tr><td>${i + 1}</td><td>${name}</td>${placementCell(gid, 1, w.wins)}${placementCell(gid, 2, w.seconds)}${placementCell(gid, 3, w.thirds)}${placementCell(gid, 4, w.fourths)}${placementCell(gid, 5, w.fifths)}${placementCell(gid, 7, w.sevenths)}${top8Cell(gid, w.top8)}<td>${w.sig ? sourceButton('c:' + w.sig[0], w.sig[0] + ' (' + w.sig[1] + ')') + ' ' + charHead(game, w.sig[0]) : ''}</td></tr>`;
  }).join('\n');
  // each date stays whole when the span wraps on a phone
  const streakTbl = streaks.map((r, i) => `<tr><td>${profileOf(r.pid, r.tag)}</td><td>${sourceButton('s:' + i, r.n)}</td><td><span class="nw">${dhtml(r.from)}</span> → <span class="nw">${dhtml(r.to)}</span></td></tr>`).join('\n');
  add('winners', 'Winners', card('winners', everyNight ? 'Most wins, on and off weeks (by start.gg player id, all aliases merged)' : `Most ${gameName} wins (by start.gg player id, all aliases merged)`,
    `<p><small>${shownDoubles.length ? 'Singles only. Doubles wins and team records have their own section. ' : ''}Click a bar to see the tournaments. Top 8s can be more than the columns add up to, since a bracket can end with a 6th or 8th place.</small></p><div class="scroll">${winChart}</div><h3>Longest win streaks (consecutive tournaments)</h3><div class="scroll">${streakChart}</div>${scrollTable('<th class="tx">Player</th><th>Streak</th><th class="wr">Span</th>', streakTbl)}`
    + `${filterInput('winners-q', 'winners-tbl', 'Search players…')}${scrollTable('<th>#</th><th class="tx">Player</th><th>1st</th><th class="lo">2nd</th><th class="lo">3rd</th><th class="lo">4th</th><th class="lo">5th</th><th class="lo">7th</th><th>Top 8s</th><th class="wr">Most used character</th>', wrows, false, 'id="winners-tbl"')}`, '#4c78a8'));

  // consistency: top-8 rates over events entered
  const rateCell = (f) => `<td data-v="${(f ?? 0).toFixed(4)}">${pct0(f)}</td>`;
  // a game with few events can have nobody at the usual minimum, and a table of nobody says nothing
  const steadyAt = (least) => top8Rows.filter((p) => p.entered >= least && p.top8 > 0);
  const minEvents = steadyAt(MIN_NIGHTS).length ? MIN_NIGHTS : FEW_NIGHTS;
  const steady = steadyAt(minEvents);
  const steadyTbl = steady.map((p, i) => `<tr><td>${i + 1}</td><td>${profileOf(p.id, tagOf(p.id, p.tag))}</td><td>${scopedResults(p.id, p.entered, 'Singles events entered', soloStandings.filter(hasTop8))}</td>${top8Cell(p.id, p.top8)}`
    + `${rateCell(p.top8Rate)}</tr>`).join('\n');
  if (steady.length) {
    add('form', 'Consistency', card('form', everyNight ? 'Consistency (top 8s per event entered, on and off weeks)' : `Consistency (${singlesName} top 8s per event entered)`,
      `<h3>Most consistent (${minEvents}+ events entered)</h3>${filterInput('form-q', 'form-tbl', 'Search players…')}`
      + scrollTable('<th>#</th><th class="tx">Player</th><th>Events</th><th>Top 8s</th><th>Top-8 rate</th>', steadyTbl, false, 'id="form-tbl"'), '#54a24b'));
  }

  const firstWins = firstTournamentWins(soloStandings).map((r) => ({ ...soloStandings.find((s) => s.startAt === r.startAt && s.standings.some((p) => p.placement === 1 && p.players?.some((pl) => String(pl.id) === r.id))), ...r, winner: { id: r.id, tag: r.tag } }));
  const placeText = (p) => (p == null ? 'outside top 8' : ordinal(p));
  const historyFile = path.join(ROOT, 'research_notes/global-player-history.json');
  const globalHistory = existsSync(historyFile) ? JSON.parse(readFileSync(historyFile, 'utf8')) : null;
  const globalUpsets = globalHistory && !slim ? rankGlobalUpsets(charRows, { ...globalHistory, aliases: Object.fromEntries(ghostFold), guessed: [...identities.guessed.keys()] }) : null;
  writeData('global-upsets.json', globalUpsets);
  const firstTbl = firstWins.map((r) => `<tr><td><a href="${esc(resultLink(r).u)}">${dhtml(r.startAt)}</a></td><td>${profileOf(r.winner.id, tagOf(r.winner.id, r.winner.tag))}</td></tr>`).join('\n');
  if (favResults.length) {
    add('upsets', 'Upsets', card('upsets', 'Upsets and new champions',
      '<h3>Notable upsets</h3>' + upsetTable(globalUpsets, { game, setUrl, nameOf: (id, tag) => profileOf(id, tagOf(id, tag)) })
      + `<h3>First tournament wins</h3>${scrollTable('<th>Date</th><th class="tx">Champion</th>', firstTbl)}`, '#e45756'));
  }

  // rivalries: the ten pairs with the highest total of completed 1v1 singles sets between them
  if (rivalries.length) {
    const pairName = (r) => `${esc(tagOf(r.a.id, r.a.tag))} vs ${esc(tagOf(r.b.id, r.b.tag))}`;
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
    // ranked by the total 1v1 sets the two played against each other, most first
    const topPairs = [...mainRivals.all].filter((r) => r.sets >= 2)
      .sort((a, b) => b.sets - a.sets || (b.aGames + b.bGames) - (a.aGames + a.bGames) || (b.last ?? 0) - (a.last ?? 0)).slice(0, 10);
    const sources = setSources(charRows);
    const rows = topPairs.map((r, i) => {
      const sets = sources.get([r.a.id, r.b.id].map(String).sort().join('|')) ?? [];
      const key = `h2h:rivals-tbl:${r.a.id}|${r.b.id}`;
      // newest first, the way a rivalry reads
      if (sets.length) winInfo[key] = { title: `${tagOf(r.a.id, r.a.tag)} vs ${tagOf(r.b.id, r.b.tag)} · ${count(sets.length, 'set')}`, sets: [...sets].sort((x, y) => y.at - x.at) };
      return `<tr><td>${i + 1}</td><td>${pairName(r)}</td><td>${sets.length ? sourceButton(key, r.sets) : r.sets}</td>`
        + `<td data-v="${r.aSets - r.bSets}">${r.aSets}–${r.bSets}${r.undecided ? ` <small>+${r.undecided} split</small>` : ''}</td>`
        + `${gamesCell(r)}<td>${r.last ? dhtml(r.last) : ''}</td></tr>`;
    }).join('\n');
    add('rivals', 'Most played H2Hs', card('rivals', `Top ${topPairs.length} most played Head-to-Heads`,
      scrollTable('<th>#</th><th class="tx">Players</th><th>Sets</th><th>Sets won</th><th>Games won</th><th class="lo">Last met</th>', rows, true, 'id="rivals-tbl"'), '#f28e2b'));
  }
  // up to three aliases, and an ellipsis when there are more
  const aliasText = (p) => {
    const names = identities.shownAliases.get(p.id) ?? p.names ?? [p.tag];
    return esc(names.slice(0, 3).join(' / ')) + (names.length > 3 ? '…' : '');
  };
  const enteredTbl = enteredList.map((p, i) => `<tr data-events="${p.events}"><td>${i + 1}</td><td>${profileOf(p.id, p.tag)}</td>${attendanceCell(p.id, p.events)}`
    + `<td>${aliasText(p)}</td></tr>`).join('\n');
  const enteredFrom = otherGame ? `${game} events` : folder ? 'Ultimate events' : offweekRows.length ? 'Ultimate and Melee events + off-week brackets' : 'Ultimate and Melee events';
  add('attended', 'Most events', card('attended', `Most events attended (${enteredFrom}, ${attendanceRows.length} events with entrant lists)`,
    '<p><small>Click a bar to see every tournament that person came to. Playing more than one bracket on the same day counts once.</small></p>'
    + '<p><label><input type="checkbox" id="fewtoggle"> hide players with 1–2 events</label></p>'
    + `<div class="scroll" id="attp-all">${attPChart}</div><div class="scroll" id="attp-regular" style="display:none">${attPChartRegular}</div>`
    + filterInput('attended-q', 'attended-tbl', 'Search players…')
    + scrollTable('<th>#</th><th class="tx">Player</th><th>Events</th><th class="lo">Aliases</th>', enteredTbl, false, 'id="attended-tbl"')));
  if (enteredList.length) {
    // as far as anyone has gone, however many events that is
    const funnelTbl = rates.stages.filter((s) => s.players > 0).map((s) => `<tr><td>${ordinal(s.stage)} event</td>${reachedCell(s)}<td>${pct1(s.pctOfFirst)}</td><td>${s.conversion == null ? '—' : pct1(s.conversion)}</td></tr>`).join('\n');
    // each count next to its share of that year's entries
    const shareOf = (r, count, key) => `<td>${key && winInfo[key] ? sourceButton(key, count) : count}</td><td>${pct1(r.entrants ? count / r.entrants : 0)}</td>`;
    const flowYearTbl = yearRowsShown.map((r) => `<tr><td>${r.year}</td><td>${r.entrants}</td>${shareOf(r, r.first, 'nw:' + r.year)}${shareOf(r, r.second)}${shareOf(r, r.returning)}</tr>`).join('\n');
    const secondRate = rates.stages.find((s) => s.stage === 2)?.conversion ?? 0;
    const thirdRate = rates.stages.find((s) => s.stage === 3)?.conversion ?? 0;
    add('returns', 'Return visits', card('returns', `Growth and return rates (${aboutCount(rates.distinct)} ${whole ? 'players at on-week and off-week events' : 'unique lifetime players'})`,
      `<p><b>${pct1(secondRate)}</b> of first-timers came back for a 2nd event, and <b>${pct1(thirdRate)}</b> of those came back for a 3rd.</p>`
      + '<h3>Cumulative unique players</h3><p><small>Click a dot for its date and how many different people had played by then. It only goes up, since each event adds its first-timers.</small></p>'
      + `<div class="scroll">${lineCharts(growthChart, growthChartNarrow)}</div>`
      + `<h3>Newcomers per year</h3><p><small>Click a bar to see who played their first event that year.</small></p><div class="scroll">${newcomersChart}</div>`
      + '<h3>Events attended</h3><p><small>How many people came to each number of events. Click a bar to see who.</small></p>'
      + `<div class="scroll">${histChart}</div>`
      + fold('Show the return rate tables', '<h3>Return rates</h3><p><small>Conversion is how many from the row above made it to this row.</small></p>'
        + scrollTable('<th>Reached</th><th>Players</th><th>% of first-timers</th><th>Conversion</th>', funnelTbl)
        + '<h3>First-time and second-time entries by year</h3>'
        + scrollTable('<th>Year</th><th>Entries</th><th class="lo">First-time</th><th>First-time rate</th><th class="lo">Second-time</th><th>Second-time rate</th><th class="lo">3rd+</th><th>3rd+ rate</th>', flowYearTbl)), '#9467bd'));

    // retention and churn: who stayed from one year to the next
    const nowPeriod = periodOf(Math.floor(Date.now() / 1000));
    const retentionCell = (r) => (r.retention == null ? '<td data-v="">—</td>' : `<td data-v="${r.retention.toFixed(4)}">${pct0(r.retention)}</td>`);
    const retTbl = retention.map((r) => `<tr><td>${periodLabel(r.period)}${r.period === nowPeriod ? ' <small>so far</small>' : ''}</td>`
      + `${retentionCell2(r, 'active', 'Active')}${retentionCell2(r, 'new', 'New')}${retentionCell2(r, 'retained', 'Kept')}${retentionCell2(r, 'back', 'Back')}${retentionCell2(r, 'lapsed', 'Lapsed')}${retentionCell(r)}</tr>`).join('\n');
    // the last year that's over, unless every year with a rate is the running one
    const withRate = [...retention].reverse().filter((r) => r.retention != null);
    const lastFull = withRate.find((r) => r.period !== nowPeriod) ?? withRate[0];
    const keptLine = lastFull ? `<p class="stat">Of the ${lastFull.prevActive} players in ${periodLabel(retention[retention.indexOf(lastFull) - 1].period)}, `
      + `<b>${lastFull.retained} (${pct0(lastFull.retention)})</b> played again in ${periodLabel(lastFull.period)}.</p>` : '';
    add('churn', 'Retention', card('churn', `Retention and churn by ${unit}`,
      keptLine
      + fold('Show every year', scrollTable('<th class="wr">Year</th><th>Active</th><th>New</th><th>Kept</th><th class="lo">Back</th><th>Lapsed</th><th>Retention</th>', retTbl)), '#72b7b2'));
  }
  // a melee page counts melee people only, so it gets no both-series card, like UB's
  if (bothSeries.length && !otherGame) {
    const crossEventHeads = seriesData.map((s) => `<th>${esc(seriesLabel(s.slug))} events</th>`).join('');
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
      + `<td>${crossTotal(r, 'wins', r.totalWins)}</td><td>${crossTotal(r, 'top8', r.totalTop8)}</td></tr>`).join('\n');
    add('cross', 'Both series', card('cross', `Buffalo overall: plays both series (${bothSeries.length} players)`,
      `<p><small>Everyone who's played both ${esc(BOTH_SERIES)}, matched by start.gg account.</small></p>`
      + filterInput('cross-q', 'cross-tbl', 'Search players…')
      + scrollTable('<th>#</th><th class="tx">Player</th><th>Total events</th>' + crossEventHeads + '<th>Total wins</th><th class="lo">Total top 8s</th>', crossTbl, false, 'id="cross-tbl"'),
      '#e45756'));
  }
  // the long view, for movers and venues: what each year looked like, from full years only
  const nowYear = periodOf(Math.floor(Date.now() / 1000));
  // nobody has reported a character for this game on start.gg, so the roster stands in until someone does
  if (!charList.length && reg.extraGames?.some((each) => each.name === game)) {
    add('characters', 'Characters', card('characters', 'Characters',
      '<p><small>Nobody has reported characters for these brackets on start.gg, so there\'s nothing to count yet.</small></p>'
      + `<div class="rostergrid">${[...ROSTERS[game]].sort((a, b) => a.localeCompare(b)).map((name) => `<span>${charHead(game, name)} ${esc(name)}</span>`).join('')}</div>`));
  }
  const over = overTime({ tournaments: crowds, rows: attendanceRows, standings: soloStandings, charRows, periodOf, startAtOf: startAtOfRow, homeNames: cfg.homeNames, nowPeriod: nowYear });
  if (charList.length) {
    // the movers: characters that rose then fell, and ones that held steady, as a small chart instead of
    // the whole table. the full year-by-year table lives in History, further down
    const { upDown, steady } = movers(over.characters, over.counted);
    const moversChart = over.counted.length >= 2
      ? `${characterPicker({ roster: ROSTERS[game], characters: over.characters, periods: over.counted, labels: over.counted.map(periodLabel), selected: [...upDown, ...steady].map((c) => c.name) })}`
      : '';
    // the 95% range is a wilson interval: narrow on hundreds of games, wide on a handful
    const crows = charList.map((c, i) => {
      const r = wilson(c.wins, c.games);
      return `<tr${c.games < MIN_CHAR_GAMES ? ' class="few"' : ''}><td>${i + 1}</td><td>${sourceButton('c:' + c.name, c.name)} ${charHead(game, c.name)}</td><td>${c.games}</td><td>${sourceButton('c:' + c.name, users[c.name] ?? 0)}</td><td>${c.wins}</td><td>${(Math.round(c.winrate * 1000) / 10).toFixed(1)}%</td><td data-v="${r.low.toFixed(4)}"><span class="nw">${pct0(r.low)}–${pct0(r.high)}</span></td></tr>`;
    }).join('\n');
    const characterStats = `${moversChart}<h3>Most games played</h3><div class="scroll">${charGamesChart}</div>`
      + `${charWinItems.length ? `<h3>Winrate (${MIN_CHAR_GAMES}+ games)</h3><p><small>The number in brackets is games played. Characters with fewer games only show up in the table, greyed out.</small></p><div class="scroll">${charWinChart}</div>` : ''}`
      + `<p><small>Players is how many different people picked the character, so if only one or two people play it, the numbers are mostly about them. The 95% range is where the winrate would probably end up with a lot more games. Fewer games means a wider range.</small></p>`
      + scrollTable('<th class="lo">#</th><th class="wr">Character</th><th>Games</th><th>Players</th><th class="lo">Game wins</th><th>Winrate</th><th>95% range</th>', crows);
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
    const fullCells = {};
    for (const [a, bs] of Object.entries(matchupsFull.cells)) {
      fullCells[a] = {};
      for (const [b, c] of Object.entries(bs)) if (a !== b) fullCells[a][b] = [c.games, c.wins];
    }
    const matrixScript = `<script>${TRUSTED}const FULLCELLS =${scriptJson(fullCells)};
const mesc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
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
    const matrixKey = `<p><small>Color is the row character's winrate: ${[0.1, 0.3, 0.4, 0.5, 0.6, 0.7, 0.9].map(swatch).join(' ')}</small></p>`;
    const picker = `<select id="mu-pick" class="picker">${matchups.chars.map((c) => `<option>${esc(c)}</option>`).join('')}</select>`;
    const matchupStats = `<h3>Matchup matrix (${matchups.chars.length} characters, every matchup in the data)</h3>`
      + `<h4>One character's matchups</h4><p><label>Character: ${picker}</label></p><div class="scroll" id="mu-list"></div>`
      + `<h4>Full matrix</h4>${matrixKey}<div class="matrix" id="matrix-series">${scrollTable(matrixHeads, matrixRows, true)}</div>${matrixScript}`;
    const shareCell = (share) => `<td style="background:rgba(76,120,168,${Math.min(0.55, share * 3).toFixed(2)})" data-v="${share.toFixed(4)}">${(share * 100).toFixed(1)}%</td>`;
    const characterHistory = over.counted.length < 2 ? '' : `<h3>Characters over time</h3>`
      + scrollTable(`<th class="wr">Character</th>${over.counted.map((k) => `<th>${periodLabel(k)}</th>`).join('')}`, over.characters.map((c) => `<tr><td>${esc(c.name)} ${charHead(game, c.name)}</td>${over.counted.map((k) => shareCell(c.shares[k] ?? 0)).join('')}</tr>`).join('\n'));
    add('characters', 'Characters', card('characters', `Characters (${gameName}) — ${coverageLabel}`,
      coverageNote(coverage) + characterStats + matchupStats + characterHistory, '#4c78a8'));
  }
  // on a melee page the winners card already is the melee ranking, so the melee card stays on ultimate pages
  if (has('melee') && !otherGame) {
    const meleeResult = groupResults('melee', 'Melee', meleeStandings);
    const meleeTbl = meleeTop.map((w, i) => `<tr><td>${i + 1}</td><td>${profileOf(w.id, w.tag)}</td><td>${meleeResult(w, 'win')}</td><td>${meleeResult(w, 'top8')}</td></tr>`).join('\n');
    const meleeEvents = [...meleeStandings].sort((a, b) => a.startAt - b.startAt).map((s) => {
      const w = s.standings.find((x) => x.placement === 1);
      return `<tr><td>${dhtml(s.startAt)}</td><td><a href="https://www.start.gg/${esc(s.slug)}">${esc(trunc(s.tournamentName, 55))}</a></td><td>${s.numEntrants}</td><td>${w ? esc(w.players[0]?.tag ?? w.name) : '<i>unknown</i>'}</td></tr>`;
    }).join('\n');
    add('melee', 'Melee', card('melee', `Melee (${count(meleeStandings.length, 'bracket')}, ${withWinner(meleeStandings)} with a reported winner)`,
      `<p><small>${esc(cfg.meleeNote ?? '')}</small></p>`
      + scrollTable('<th>#</th><th class="tx">Player</th><th>1st</th><th>Top 8s</th>', meleeTbl)
      + `<h3>All ${meleeStandings.length} Melee brackets</h3>`
      + scrollTable('<th>Date</th><th class="tx">Tournament</th><th>Entrants</th><th class="tx">Winner</th>', meleeEvents, false, 'class="wrap2"'), '#2ca02a'));
  }
  if (has('redemption') && redStandings.length) {
    const redResult = groupResults('red', 'redemption', redStandings);
    const redTbl = redWinners.map((w, i) => `<tr><td>${i + 1}</td><td>${profileOf(w.id, w.tag)}</td><td>${redResult(w, 'win')}</td><td>${redResult(w, 'top8')}</td></tr>`).join('\n');
    add('redemption', 'Redemption', card('redemption', `Redemption brackets (${count(withWinner(redStandings), 'event')} with a reported winner)`,
      `<p><small>Redemption is another name for an amateur bracket. Click a bar for the results.</small></p><div class="scroll">${redChart}</div>${scrollTable('<th>#</th><th class="tx">Player</th><th>Redemption wins</th><th>Top 8s</th>', redTbl)}`, '#8c564b'));
  }
  // side brackets are ultimate nights' extras, so a melee page leaves them out
  if (has('sides') && !otherGame && (sideGroups.length || sideOther.length)) {
    const sideCards = sideGroups.map((g, at) => {
      const sideResult = groupResults(`side${at}`, g.label, g.rows);
      const rows = winnersFromStandings(g.rows).map((p, i) => `<tr><td>${i + 1}</td><td>${profileOf(p.id, p.tag)}</td><td>${sideResult(p, 'win')}</td><td>${sideResult(p, 'top8')}</td></tr>`).join('\n');
      return `<h3>${pill(g.cls, g.label)} ${count(g.rows.length, 'event')}</h3>${scrollTable('<th>#</th><th class="tx">Player</th><th>Wins</th><th>Top 8s</th>', rows)}`;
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
      .map(([venue, nights]) => `<tr><td>${sourceButton('v:' + venue, venue)}</td><td>${sourceButton('v:' + venue, nights)}</td></tr>`).join('\n');
    // one home every year makes a year-by-year table one repeated row, so it stays off and the venue list speaks
    const homes = new Set(over.years.map((y) => y.home));
    const yearKey = cfg.academic ? 'ya:' : 'y:';
    const yearRows = over.years.map((y) => {
      const key = `vy:${y.period}:${y.home ?? ''}`;
      const links = y.home ? atVenue(y.home, y.period).map((t) => tLink(t)) : [];
      if (links.length) winInfo[key] = { title: `${y.home} · ${periodLabel(y.period)} · ${count(links.length, 'event')}`, links };
      return `<tr><td>${periodLabel(y.period)}${y.period === nowYear ? ' <small>so far</small>' : ''}</td>`
        + `<td>${winInfo[yearKey + y.period] ? sourceButton(yearKey + y.period, y.nights) : y.nights}</td><td>${links.length ? sourceButton(key, y.home) : esc(y.home ?? '—')}</td><td>${Math.round(y.avgAttendance)}</td></tr>`;
    }).join('\n');
    add('location', 'Venues', card('location', '',
      (homes.size > 1 ? `<h3>Usual home by ${unit}</h3>${scrollTable('<th>Year</th><th class="lo">Events</th><th class="tx">Usual home</th><th>Avg att.</th>', yearRows)}` : '')
      + `<h3>Events per venue</h3><p><small>Two tournaments on one date count as one event here. Online events are grouped together.</small></p>`
      + scrollTable('<th class="tx">Venue</th><th>Events</th>', venueRows), '#72b7b2'));
  }

  // each numbered series the students have run, and the numbers going back to the start with each one.
  // all ult first, then all melee, each in chronology, so the two games read as two blocks
  // melee's own series stay on this chart as part of the history, and nowhere else on an ultimate page
  const meleeSeries = (everyEvent || offweeksOnly) && countOffweeks && place !== 'online' ? stripped(readJson('melee/tournaments-events.json', [])) : [];
  // a series with one long run shows it only on the view that has the numbers card
  const runs = cfg.numberedSeries && (cfg.academic || view?.totals) ? numberedRuns([...tournaments, ...meleeSeries], cfg.numberedSeries) : [];
  const meleeRun = (run) => /melee/i.test(run.name);
  runs.sort((a, b) => (meleeRun(a) - meleeRun(b)) || (a.from - b.from));
  if (runs.length >= (view?.totals ? 1 : 2)) {
    const runBy = (run) => {
      const counts = {};
      for (const night of run.nights) if (organizers[night.id]) counts[organizers[night.id]] = (counts[organizers[night.id]] ?? 0) + 1;
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([tag]) => toLink(tag)).join(', ');
    };
    const { svg, nights } = numberChart(runs);
    // bigger dots on the phone one, since they get tapped
    const { svg: svgNarrow } = numberChart(runs, { width: 380, height: 300, dot: 5 });
    for (const night of nights) winInfo[`n:${night.id}`] = { title: `${night.series} #${night.number}`, links: [{ n: esc(night.name), d: dstr(night.startAt), u: 'https://www.start.gg/' + night.slug }] };
    // a new series is the first night of a run. series can overlap, so a lower number than the night before isn't one
    const steps = nights.map((night, i) => [night.series, night.number, dstr(night.startAt), night.attendees, i > 0 && night.id === runs[night.s].nights[0].id, runColor(night.s, night.series)]);
    const numbers = (run) => (run.lowest === run.highest ? `#${run.lowest}` : `#${run.lowest} to #${run.highest}`);
    runs.forEach((run, s) => { winInfo[`run:${s}`] = { title: `${run.name}, ${run.season} · ${count(run.nights.length, 'event')}`, links: run.nights.map((night) => ({ n: esc(night.name), d: dhtml(night.startAt), u: 'https://www.start.gg/' + night.slug })) }; });
    const runRows = runs.map((run, s) => `<tr><td><span class="swatch ${meleeRun(run) ? 'square' : 'round'}" style="background:${runColor(s, run.name)}"></span> ${esc(run.name)}</td><td>${esc(run.season)}</td><td>${sourceButton(`run:${s}`, run.count)}</td><td>${numbers(run)}</td>`
      + `<td>${Math.round(run.avgAttendance)}</td><td>${run.peak}</td><td>${dhtml(run.from)}</td><td>${runBy(run)}</td></tr>`).join('\n');
    const extraStandings = meleeSeries.length ? readJson('melee/standings.json', []) : [];
    for (const s of extraStandings) for (const p of s.standings) for (const pl of p.players ?? []) pl.id = foldId(pl.id);
    // the chart's last step has all of the page's count, so the totals finish on the numbers at the top, even with a
    // night off the chart after it. melee's own nights on a narrower view's chart reach its winners and none of its counts
    const snapshots = cumulativeSnapshots({ ...counted, moments: nights.map((night, i) => (i === nights.length - 1 ? ALL_OF_IT : night.startAt)),
      standings: [...ultStandings, ...allStandings.filter((s) => s.game === 'Melee')], boardOnly: extraStandings });
    add('runs', 'The series', card('runs', runs.length > 1 ? `The series: ${runs.length} numbered runs as students came and went` : `The series: ${numbers(runs[0])}`,
      timelinePlayer({ nights, steps, snapshots })
      + `<div class="scroll" id="runs-chart">${lineCharts(svg, svgNarrow)}</div>`
      + scrollTable('<th class="tx">Series</th><th class="wr">Season</th><th class="lo">Events</th><th>Numbers</th><th>Avg att.</th><th class="lo">Peak</th><th class="lo">First event</th><th class="lo">Run on start.gg by</th>', runRows)
      + (runs.length > 1 ? `<h3>Average attendance by series</h3><div class="scroll">${barList(runs.map((run, s) => ({ label: `${run.name}, ${run.season}`, value: Math.round(run.avgAttendance), color: runColor(s, run.name) })), { labelW: 260, valueFn: (it) => String(it.value) })}</div>` : '')
      , '#f58518'));
  }
  // win and streak popups group their tournaments by numbered series, in the series colors, so a long
  // list reads as blocks. tournaments outside every run land under no header, and one run has no blocks to tell apart
  if (runs.length && !view?.totals) {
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
  // on a phone the all-tournaments table keeps the main winner only: melee and redemption have their own views and card
  const allHeads = { ultimate: `<th class="tx"><span class="pill u">${gameTag}</span> winner</th>`, redemption: `<th class="lo"><span class="pill r">Redemption</span> winner</th>`, melee: `<th class="lo"><span class="pill m">Melee</span> winner</th>` };
  const allCols = (otherGame ? ['ultimate'] : cfg.allWinners).filter((k) => (k !== 'redemption' || redStandings.length) && (k !== 'melee' || allStandings.some((s) => s.game === 'Melee')));
  // which games each tournament ran, for the banners
  const ultTids = new Set(), meleeTids = new Set();
  for (const s of allStandings) {
    if (MAIN_RE.test(s.eventName) || (folder && !/redemption/i.test(s.eventName))) ultTids.add(s.tournamentId);
    if (s.game === 'Melee') meleeTids.add(s.tournamentId);
  }
  // melee entrants per tournament, shown in the list when more than one entered. a series with a melee page of its own
  // keeps them there
  const meleeColumn = !otherGame && !cfg.meleePage;
  const meleeLists = otherGame ? bracketRows : meleeRows;
  const meleeCount = new Map();
  for (const r of meleeLists) {
    if (!meleeCount.has(r.tournamentId)) meleeCount.set(r.tournamentId, new Set());
    for (const pid of entrantIds(r).keys()) meleeCount.get(r.tournamentId).add(pid);
  }
  const weekLabels = view?.nights !== undefined || place === 'online';
  const trows = tournaments.map((t) => {
    // a melee night with no result stays blank, instead of naming the night's ultimate winner
    const u = otherGame && !folder ? { tag: '', entrants: '' } : winnerTag(t.id, folder ? /./ : MAIN_RE);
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
    let row = `<tr><td>${dhtml(t.startAt)}</td><td><a href="https://www.start.gg/${esc(t.slug)}">${esc(t.name)}</a>${marks.map((mark) => ' ' + mark).join('')}</td>${attendeesCell(t, t.numAttendees)}<td>${entrantsOf.get(t.id) ?? u.entrants}</td>${meleeColumn ? meleeN : ''}`;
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
  // how long the series has been at it, on the view that has the numbers card
  const hasNumbers = Boolean(whole || view?.totals);
  if (hasNumbers) {
    const first = countedNights[0];
    const started = dstr(first.startAt);
    const years = new Map();
    for (const t of countedNights) {
      const year = periodOf(t.startAt);
      if (!years.has(year)) years.set(year, new Set());
      years.get(year).add(dayOf(t.startAt));
    }
    const number = (value) => value.toLocaleString('en-US');
    // only the view counting several folders has parts to add up
    const partsOf = (key) => (whole ? ` ${addsUp(key)}` : '');
    const bracketLinks = new Map();
    for (const t of whole ? countedNights : tourEvents) for (const e of t.events ?? []) bracketLinks.set(String(e.id), { n: esc(`${t.name} · ${e.name}`), d: dhtml(e.startAt ?? t.startAt), u: 'https://www.start.gg/' + (e.slug ?? t.slug) });
    const ran = [...new Map(counted.brackets.map((b) => [String(b.eventId), b])).values()].sort((a, b) => a.startAt - b.startAt);
    winInfo['numbers:brackets'] = { title: `${number(shown.brackets)} brackets run`,
      items: [`<small>Each game or format at an event is its own bracket, so brackets pass events. One with fewer than 2 entrants never ran and isn't counted. A bracket counts once, however many pages show it.${partsOf('brackets')}</small>`],
      links: ran.map((b) => bracketLinks.get(String(b.eventId)) ?? resultLink(b)) };
    winInfo['numbers:games'] = { title: `${number(shown.games)} games played`,
      items: [`<small>Games from the set scores in saved singles brackets. A set with no reported score adds none, and doubles brackets save no game scores.${partsOf('games')}</small>`],
      links: counted.charRows.filter((r) => r.gamesPlayed > 0).sort((a, b) => a.startAt - b.startAt).map((r) => resultLink(r)) };
    winInfo['numbers:years'] = { title: `${count(years.size, cfg.academic ? 'school year' : 'year')}`,
      items: [...(cfg.academic ? ['<small>A school year starts in August. June and July count toward the year just ended.</small>'] : []), ...[...years].map(([year, days]) => `${periodLabel(year)} · ${count(days.size, 'event')}`)] };
    winInfo['numbers:since'] = { title: `Running since ${started.slice(0, 4)}`,
      items: [`<small>${esc(cfg.sinceNote)}</small>`], links: [tLink(first)] };
    const tiles = [['Events held', shown.nights, 'metric:events'], ['Brackets run', number(shown.brackets), 'numbers:brackets'], ['Sets played', number(shown.sets), 'metric:sets'], ['Games played', number(shown.games), 'numbers:games'],
      ['Unique lifetime players', aboutCount(shown.uniqueEntrants), 'metric:players'], [cfg.academic ? 'School years' : 'Years', years.size, 'numbers:years'], ['Running since', started.slice(0, 4), 'numbers:since']];
    add('numbers', 'By the numbers', card('numbers', `${esc(cfg.short)} by the numbers`,
      `<div class="viewtiles numbertiles">${tiles.map(([label, value, key]) => tile(label, value, key)).join('')}</div>`
      + `<p><small>${esc(cfg.numbersNote)}</small></p>`));
  }
  // the people these options count, each view its own. the map's minimum holds on every one of them
  const mapPeople = nasb ? nasb.board : whole ? whole.everyone : enteredList;
  const places = seriesPlaces(SRC, { root: ROOT, people: identities, only: mapPeople.map((p) => p.id) });
  if (places) {
    const { html, info } = playerMap(places);
    Object.assign(winInfo, info);
    add('map', 'Player map', card('map', 'Where players are from', html));
  }
  const kept = nasbOnly ? cards.filter((c) => NASB_KEEP.has(c.id)) : slim ? cards.filter((c) => SLIM_KEEP.has(c.id)) : cards;
  const active = nasbOnly ? NASB_SECTIONS : slim ? SLIM_SECTIONS : SECTIONS;
  const named = new Set(active.flatMap(([, ids]) => ids));
  const sections = active.map(([name, ids], at) => [name, [
    ...ids.map((id) => kept.find((c) => c.id === id)), ...(at === active.length - 1 ? kept.filter((c) => !named.has(c.id)) : []),
  ].filter(Boolean)]).filter(([, list]) => list.length);
  const navSections = sections.map(([name, list]) => `<span class="navhead">${esc(name)}</span>\n${list.map((c) => `<a href="#${c.id}">${esc(c.label)}</a>`).join('\n')}`).join('\n');
  // the whole-history totals read before the view options that narrow them,
  // so the numbers card sits above the controls, not in the sections below.
  // the menu keeps its link, which lands on the card up top
  let numbersTop = '';
  if (hasNumbers) {
    const at = sections.findIndex(([name]) => name === 'By the numbers');
    if (at >= 0 && sections[at][1].length === 1 && sections[at][1][0].id === 'numbers') {
      numbersTop = sections[at][1][0].html;
      sections.splice(at, 1);
    }
  }
  // inline the icon so saved pages keep it, including every view of a series
  const faviconPath = cfg.favicon ? path.join(OUT, cfg.favicon) : path.join(ROOT, 'series', 'shared', 'favicon.png');
  const faviconType = path.extname(faviconPath) === '.svg' ? 'image/svg+xml' : 'image/png';
  const icon = existsSync(faviconPath) ? `data:${faviconType};base64,${readFileSync(faviconPath).toString('base64')}` : null;
  const favicon = icon ? `<link rel="icon" type="${faviconType}" href="${icon}">` : '';

  // the options at the top of a series with views, a row for each thing a view can change. a press changes that one
  // and keeps the others. a view without a row's setting, like melee, doesn't show that row
  const axes = cfg.viewAxes ?? {};
  const shownAxes = view ? Object.keys(axes).filter((key) => view[key] !== undefined) : [];
  // the selected pill is tinted by game, so the events row reads at a glance. other rows stay blue
  const ON_TINT = { all: '#1e40af', royale: '#0284c7', ultimate: '#166534', melee: '#7c3aed', sf6: '#b0185c', rivals: '#a8560a', oneoffs: '#b45309', nasb: '#c2410c' };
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
  const topWinners = topOf(winners.filter((w) => w.wins > 0), (w) => w.wins);
  const topWinner = topWinners[0];
  // tied, the tile's popup has all of them, each over their own wins
  if (topWinners.length > 1) winInfo['metric:wins'] = { title: `${count(topWinners.length, 'player')} tied · ${count(topWinner.wins, 'win')} each`, links: topWinners.flatMap((w) => (winInfo['p1:' + w.id]?.links ?? []).map((link) => ({ ...link, g: esc(w.tag), c: '#4c78a8' }))) };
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
  // the sums behind the count, so anyone can see how it gets there
  const sums = whole?.sums ?? viewSums;
  const sumList = (heading, rows) => `<b>${esc(heading)}</b><table class="sumlist">${rows.map(([label, value], i) => `<tr${i === rows.length - 1 ? ' class="sumtotal"' : ''}><td>${esc(label)}</td><td>${value}</td></tr>`).join('')}</table>`;
  const sumNumber = (value) => value.toLocaleString('en-US');
  const totalRow = ['Unique lifetime players', aboutCount(sums.total)];
  const sumLists = [
    ...(sums.byGame.length > 1 ? [sumList('By game', [
      ...sums.byGame.map((g, i) => (i === 0 ? [g.game, sumNumber(g.adds)] : [`+ ${g.game}, ${g.people - g.adds} of its ${g.people} already counted`, sumNumber(g.adds)])),
      totalRow,
    ])] : []),
    ...(whole ? [sumList('By where they played', [
      ...whole.parts.map((part, i) => [i ? `+ ${part.label}` : part.label[0].toUpperCase() + part.label.slice(1), sumNumber(part.uniqueEntrants)]),
      totalRow,
    ])] : []),
    sumList('From start.gg ids to people', [
      ['Player ids on the saved lists', sumNumber(sums.ids)],
      ['− extra accounts of the same person', sumNumber(sums.sameAccount)],
      ['− guests typed in under a name already counted', sumNumber(sums.guessedGuests)],
      ...(sums.dqOnly ? [['− signed up but only ever got DQed', sumNumber(sums.dqOnly)]] : []),
      totalRow,
    ]),
    `<small>${sumNumber(sums.withAccount)} have a start.gg account and ${sumNumber(sums.total - sums.withAccount)} were only ever typed in as guests.</small>`,
  ];
  winInfo['metric:players'] = { title: `Unique lifetime players · ${aboutCount(shown.uniqueEntrants)}`, items: [`<small>${esc(PLAYER_COUNT_NOTE)}${whole ? " A person counts once, whichever pages they're on." : ''}</small>`, ...sumLists, '<b>Everyone</b>', ...people.map((p) => `${profileOf(p.id, p.tag)} · ${sourceButton(eventsKey + p.id, count(p.events, 'event'))}`)] };
  winInfo['metric:attendance'] = { title: `Largest Attendance${top ? ` · ${top.attendees}` : ''}`, links: nightsOfDates(tops) };
  if (inPersonRecord) winInfo['metric:inperson'] = { title: `Largest in person · ${inPersonRecord.attendees}`, links: nightsOfDates(inPersonTops) };
  // every set saved at these nights in any game, singles and doubles alike, so a doubles night moves the number too
  winInfo['metric:sets'] = { title: `${shown.sets.toLocaleString('en-US')} completed sets · source brackets`,
    ...(whole ? { items: [`<small>Completed sets saved from singles and doubles brackets. A DQ was never played, so it isn't counted. A side bracket with no saved sets adds none. ${addsUp('sets')}</small>`] } : {}),
    // a bracket with nobody in it has no sets to open, and no page either
    links: [...counted.charRows.filter((r) => r.sets?.length), ...counted.brackets.filter((r) => r.recordedSets)].map((r) => resultLink(r)) };
  const viewing = shownAxes.map((key) => axes[key].options[view[key]].label).join(' · ');
  // the NASB page has its own numbers: the night's other brackets say nothing about it
  if (nasb) {
    const bracketLink = (r) => ({ n: esc(r.eventName || r.tournamentName), d: dhtml(r.startAt), u: 'https://www.start.gg/' + (r.eventSlug ?? r.tournamentSlug) });
    winInfo['nasb:brackets'] = { title: `${count(nasb.played.length, 'NASB bracket')} played`, links: nasb.played.map(bracketLink) };
    winInfo['nasb:players'] = { title: `Unique players · ${aboutCount(nasb.board.length)}`, items: [`<small>${esc(PLAYER_COUNT_NOTE)} Only brackets with saved results name their players.</small>`, ...nasb.board.map((p) => `${esc(p.tag)} · ${count(p.brackets, 'bracket')} with results saved`)] };
    const nasbMost = nasb.leaders[0];
    winInfo['nasb:wins'] = !nasbMost ? { title: 'NASB wins', links: [] } : nasb.leaders.length === 1
      ? { title: `${nasbMost.tag} · ${count(nasbMost.wins, 'NASB win')}`, links: nasbMost.won.map(bracketLink) }
      : { title: `${count(nasb.leaders.length, 'player')} tied · ${count(nasbMost.wins, 'NASB win')} each`, links: nasb.leaders.flatMap((p) => p.won.map((won) => ({ ...bracketLink(won), g: esc(p.tag), c: '#4c78a8' }))) };
    winInfo['nasb:biggest'] = { title: `Biggest bracket · ${nasb.biggest?.entrants ?? 0} entrants`, links: nasb.biggestTied.map(bracketLink) };
  }
  const bannerTiles = nasb
    ? tile('Brackets played', nasb.played.length, 'nasb:brackets') + tile('Unique players', aboutCount(nasb.board.length), 'nasb:players') + tile('Entries', nasb.entries, 'nasb:brackets')
      + tile('Most wins', nasb.leaders.length ? `${tiedNames(nasb.leaders.map((p) => p.tag))} (${nasb.leaders[0].wins})` : '—', 'nasb:wins') + tile('Biggest bracket', nasb.biggest?.entrants ?? '—', 'nasb:biggest')
      + tile('Dates', nasb.played.length ? `${dstr(nasb.first).slice(0, 7)} to ${dstr(nasb.last).slice(0, 7)}` : '—', 'nasb:brackets')
    // the numbers card right above already says the first three, on the view that has one
    : (hasNumbers ? '' : tile('Events', shown.nights, 'metric:events') + tile('Unique lifetime players', aboutCount(shown.uniqueEntrants), 'metric:players') + tile('Sets', shown.sets.toLocaleString('en-US'), 'metric:sets'))
      + tile('Most wins', topWinner ? `${tiedNames(topWinners.map((w) => w.tag))} (${topWinner.wins})` : '—', topWinners.length > 1 ? 'metric:wins' : topWinner ? 'p1:' + topWinner.id : 'metric:events') + tile('Largest Attendance', top?.attendees ?? '—', 'metric:attendance')
      + (inPersonRecord ? tile('Largest in person', inPersonRecord.attendees, 'metric:inperson') : '')
      + tile('Dates', n ? `${dstr(countedNights[0].startAt).slice(0, 7)} to ${dstr(countedNights.at(-1).startAt).slice(0, 7)}` : '—', 'metric:events');
  // switching views always lands at the top of the next page, never mid-page
  const viewBox = `<div class="viewswitch" id="viewswitch">${shownAxes.map(viewRow).join('')}`
    + `<div class="viewtiles">${bannerTiles}</div>`
    + `${view ? `<p class="viewnote">${esc(view.note)}</p>` : ''}${!nasbOnly && cfg.viewHelp ? `<p><small>${esc(cfg.viewHelp)}</small></p>` : ''}</div>`;
  const headline = cfg.formalTitle ?? `${cfg.title} · Data Analysis`;
  // what a shared link and a browser tab say: the series, what this view narrows it to and its numbers. the tags go
  // before the css, since a link preview can stop reading a page this long
  const narrowed = shownAxes.filter((key) => view[key] !== Object.keys(axes[key].options)[0]).map((key) => axes[key].options[view[key]].label);
  const sinceAt = nasb ? nasb.first : countedNights[0]?.startAt;
  const since = sinceAt ? `since ${dstr(sinceAt).slice(0, 4)}` : '';
  const shareName = [cfg.title, ...narrowed].join(' · ');
  const shareAmount = nasb ? count(nasb.played.length, 'bracket') : count(shown.nights, 'event');
  const shareTitle = `${shareName}: ${[shareAmount, since].filter(Boolean).join(' ')}`;
  const sharePlayers = aboutCount(nasb ? nasb.board.length : shown.uniqueEntrants);
  const shareRest = nasb ? `${count(nasb.entries, 'entry', 'entries')}` : `${shown.sets.toLocaleString('en-US')} sets`;
  const shareTags = !LINK_PREVIEWS ? '' : previewTags({ title: shareTitle, description: `${[`${shareAmount}, ${sharePlayers} players and ${shareRest}`, since].filter(Boolean).join(' ')}. Every number comes from start.gg.`,
    siteName: reg.name, siteUrl: reg.url, file: htmlFile, version: shareAmount.replace(/\D/g, '') });
  const crowd = inPersonRecord ?? top;
  const shareSub = [...narrowed, since].filter(Boolean).join(' · ');
  if (LINK_PREVIEWS) savePreview(slug, htmlFile, previewPage({ name: cfg.title, sub: shareSub.charAt(0).toUpperCase() + shareSub.slice(1), icon, color: ON_TINT[view?.events] ?? ON_TINT.all, host: reg.url ? new URL(reg.url).host : reg.name,
    tiles: nasb
      ? [['Brackets', nasb.played.length], ['Players', sharePlayers], ['Entries', nasb.entries], ['Biggest bracket', nasb.biggest?.entrants ?? '—']]
      : [['Events', shown.nights], ['Players', sharePlayers], ['Sets', shown.sets.toLocaleString('en-US')], [inPersonRecord ? 'Biggest in-person crowd' : 'Biggest crowd', crowd?.attendees ?? '—']] }));
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${ON_TINT[view?.events] ? `<meta name="theme-color" content="${ON_TINT[view.events]}">` : ''}
<title>${esc(shareTitle)}</title>${shareTags}${favicon}
<style>${CSS}${CSS_EXTRA}</style>
</head><body${view ? ` data-view="${view.events}"` : ''}>
<header class="pagehead"><h1>${esc(headline)}</h1>${cfg.lede ? `<p class="lede">${esc(cfg.lede)}</p>` : ''}${switcher}</header>
${nextEventCard(readJson('next-event.json', null))}${numbersTop}${viewBox}
<div id="toolbar"><button id="navtoggle" aria-label="toggle menu">Menu</button> <button id="darkbtn">Dark</button></div>
<nav class="side">${viewing ? `<a class="navnow" href="#viewswitch"><small>Viewing</small>${esc(viewing)}</a>\n<a class="navtop" href="#viewswitch">Options</a>\n` : ''}${navSections}</nav>
${sections.map(([name, list]) => `<div class="sectionhead">${esc(name)}</div>\n${list.map((c) => c.html).join('\n')}`).join('\n')}
</body>
<script>${TRUSTED}${CLIENT_JS_SORT}</script>
<script>${TRUSTED}${CLIENT_JS_UI}</script>
<script>${TRUSTED}${CLIENT_JS_NAV}</script>
${MODAL_HTML}
${clientModal(winInfo)}
</html>`;
  writeRetrying(path.join(OUT, htmlFile), withPolicy(html));
  writeDeployFiles(OUT, SERIES_HEADER_POLICY, IMAGES_POLICY);
  // the newest night's number, which a new night moves, so nobody has to keep it up by hand
  const highest = (numberRe) => Math.max(0, ...tournaments.map((t) => Number(t.name.match(numberRe)?.[1] ?? 0)));
  writeOut(`${OUT}/README.md`, cfg.readme({ n, events: crowds.length, highest, numbered: numberedTournaments.length, offweeks: offweekTournaments.length, top: { ...top, name: tops.map((t) => t.name).join(' and '), date: tops.map((t) => t.date).join(' and ') }, ultEvents: ultStandings.length, meleeEvents: meleeStandings.length, redemptionEvents: withWinner(redStandings), totalSets, totalGames, charCount: charList.length, enteredCount: enteredList.length }));

  const checks = validateSeries({ standings: allStandings, attendanceRows: ratedRows, tournaments, entrantsOf, mainEventRe: MAIN_RE });
  if (sums.total !== shown.uniqueEntrants) checks.push(`the player sums add to ${sums.total} but the page shows ${shown.uniqueEntrants}`);
  if (checks.length) { console.log(`DATA CHECKS (${checks.length}):`); for (const c of checks.slice(0, 30)) console.log(' -', c); }
  else console.log('data checks clean');
  console.log('viewer built:', OUT);
  console.log('tournaments', n, '| ultimate events', ultStandings.length, '| melee events', meleeStandings.length, '| sets', totalSets, '| games w/ chars', totalGames, '| chars', charList.length);
  console.log('top winner:', winners[0]?.tag, winners[0]?.wins, '| top char:', charList[0]?.name, charList[0]?.games);
}
