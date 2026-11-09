// bundles saved series research into the one file the web hub reads.
// the hub needs no token and works as a plain static page
// usage: node web/build.mjs (series/build-all.mjs runs it too)
import { copyFileSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { topOf, topWithTies } from '../src/format.js';
import { charCounts, crossSeries, dstr, headToHeadSets, isDoubles } from '../series/shared/compute.mjs';
import { loadPlayerIdentities } from '../series/shared/players.mjs';
import { loadSeriesPlayers } from '../series/shared/player-data.mjs';
import { loadSeriesDoubles, doublesCard } from '../series/shared/doubles.mjs';
import { rankGlobalUpsets } from '../series/shared/global-upsets.mjs';
import { upsetTable } from '../series/shared/upset-card.mjs';
import { wholeSeries } from '../series/shared/totals.mjs';
import { LINK_PREVIEWS, previewPage, savePreview } from '../series/shared/preview.mjs';
import { HUB_HEADER_POLICY, writeDeployFiles } from '../series/shared/security.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const REG = JSON.parse(readFileSync(path.join(ROOT, 'series', 'series.json'), 'utf8'));

// union of every player id across every series, with per-series events + wins.
// winners carry aliases, attendance carries nights entered; longest tag wins
export function unifyPlayers(seriesData) {
  const byId = {};
  for (const s of seriesData) {
    const wins = Object.fromEntries((s.winners ?? []).map((w) => [w.id, w]));
    for (const p of s.entered ?? []) {
      if (String(p.id).startsWith('name:')) continue;
      byId[p.id] ??= { id: p.id, tag: p.tag, per: {}, totalEvents: 0, totalWins: 0, totalTop8: 0 };
      const row = byId[p.id];
      const w = wins[p.id];
      const tag = [p.tag, w?.tag].filter(Boolean).sort((a, b) => b.length - a.length)[0];
      if (tag && tag.length > row.tag.length) row.tag = tag;
      row.per[s.slug] = { events: p.events, wins: w?.wins ?? 0, top8: w?.top8 ?? 0 };
      row.totalEvents += p.events;
      row.totalWins += w?.wins ?? 0;
      row.totalTop8 += w?.top8 ?? 0;
    }
    // winners who never appear in an entrant list still join the index
    for (const w of s.winners ?? []) {
      if (String(w.id).startsWith('name:') || byId[w.id]?.per[s.slug]) continue;
      const row = byId[w.id] ??= { id: w.id, tag: w.tag, per: {}, totalEvents: 0, totalWins: 0, totalTop8: 0 };
      row.per[s.slug] = { events: 0, wins: w.wins, top8: w.top8 ?? 0 };
      row.totalWins += w.wins;
      row.totalTop8 += w.top8 ?? 0;
    }
  }
  return Object.values(byId).sort((a, b) => b.totalEvents - a.totalEvents || b.totalWins - a.totalWins || a.tag.localeCompare(b.tag));
}

// the bot's own files the page imports, so the page and the bot can't disagree on a rank, a connect code or a
// plural. copied rather than linked, since Vercel only uploads web/
function copyFromBot() {
  const lib = path.join(ROOT, 'web', 'lib');
  mkdirSync(path.join(lib, 'ranks'), { recursive: true });
  copyFileSync(path.join(ROOT, 'src', 'format.js'), path.join(lib, 'format.js'));
  copyFileSync(path.join(ROOT, 'src', 'slippi', 'shared.js'), path.join(lib, 'slippi.js'));
  copyFileSync(path.join(ROOT, 'series/shared/browser-links.mjs'), path.join(lib, 'browser-links.js'));
  const ranks = path.join(ROOT, 'src', 'assets', 'ranks');
  for (const file of readdirSync(ranks)) copyFileSync(path.join(ranks, file), path.join(lib, 'ranks', file));
  copyFileSync(path.join(ROOT, 'src', 'assets', 'slippi.png'), path.join(lib, 'slippi.png'));
  // the tab icon is UB Smash's, so the two can't drift apart
  copyFileSync(path.join(ROOT, 'ub-smash-royale', 'favicon.svg'), path.join(lib, 'favicon.svg'));
}

// pure assembly lets tests exercise the real bundle without writing a build
export function hubBundle(entries, { folded = new Map(), profiles = {}, built = new Date().toISOString().slice(0, 10) } = {}) {
  const foldId = (id) => (id == null ? id : folded.get(String(id)) ?? id);
  const series = [];
  const seriesData = [];
  const tids = {}; // player id -> set of tournament ids they entered
  const meta = {}; // player id -> placements, dates, aliases, signature character
  const charGames = []; // every reported game with player ids, for top characters
  const setRows = []; // every finished ultimate singles set, all series, for head-to-head records
  const finals = []; // ultimate finals { t, w, r }, all series, oldest first
  const tmap = {}; // tournament id -> compact { d, n, u }
  const dateOf = {};
  const placements = {}, charPlayers = {}, charSources = {};
  const eventSlugs = {}; // event id -> [event slug, tournament id], for set links
  const track = (pid, tid) => {
    if (String(pid).startsWith('name:') || tid == null) return;
    (tids[pid] ??= new Set()).add(String(tid));
  };
  for (const { slug, reg, data } of entries) {
    const { tournaments, winners, attendance, retention, tournamentRows, standings, charRows, whole } = data;
    // the headline numbers say what the series' own page says: all of it, each tournament and person once. results stay
    // with the competitive nights that loaded them
    const nights = whole ? whole.nights.map((t) => ({ ...t, date: whole.sources.dayOf(t.startAt), url: 'https://www.start.gg/' + t.slug })) : tournaments;
    const entered = whole ? whole.everyone.map((p) => ({ id: p.id, tag: p.tag, eventsEntered: p.events })) : attendance;
    for (const t of nights) {
      tmap[t.id] = { d: t.date, n: t.name, u: t.url };
      dateOf[t.id] = t.startAt ?? 0;
    }
    Object.assign(eventSlugs, data.eventSlugs);
    for (const row of [...tournamentRows, ...(whole?.sources.rows ?? [])]) {
      for (const e of row.entrants) for (const p of e.players ?? []) {
        const pid = p.id != null ? String(p.id) : 'name:' + (e.name ?? p.tag);
        track(pid, row.tournamentId);
        const m = meta[pid] ??= { seconds: 0, thirds: 0, fourths: 0, fifths: 0, sevenths: 0, first: null, last: null, aliases: [] };
        m.aliases = [...new Set([...m.aliases, ...[p.tag, e.players.length === 1 ? e.name : null].filter(Boolean)])];
      }
    }
    // singles finals only, including an off week's actual singles bracket
    for (const s of standings) {
      if (isDoubles(s)) continue;
      for (const p of s.standings) for (const player of p.players ?? []) {
        if (player.id == null || p.placement > 8) continue;
        const pid = String(foldId(player.id));
        (placements[pid] ??= []).push({ t: s.tournamentId, e: s.eventId, p: p.placement, u: s.eventSlug ? 'https://www.start.gg/' + s.eventSlug : tmap[s.tournamentId]?.u, d: tmap[s.tournamentId]?.d, n: s.eventName, s: slug });
      }
      if (isDoubles(s) || !/ultimate:? singles|off week singles|^smash ultimate$/i.test(s.eventName ?? '')) continue;
      const at = (place) => {
        const row = s.standings.find((x) => x.placement === place);
        const id = row?.players[0]?.id;
        return id != null ? foldId(String(id)) : null;
      };
      finals.push({ t: s.tournamentId, w: at(1), r: at(2) });
    }
    for (const r of charRows) {
      if (isDoubles(r)) continue;
      charGames.push(...r.games);
      setRows.push(...r.sets.map((s) => ({ ...s, startAt: r.startAt, tournamentId: r.tournamentId, eventId: r.eventId })));
      for (const g of r.games) {
        if (!g.wChar || !g.lChar) continue;
        for (const [name, players] of [[g.wChar, g.wPlayers], [g.lChar, g.lPlayers]]) {
          for (const p of players ?? []) (charPlayers[name] ??= new Set()).add(String(foldId(p.id)));
          (charSources[name] ??= new Set()).add(String(r.tournamentId));
        }
      }
    }
    for (const w of winners) {
      const m = meta[String(w.id)] ??= { seconds: 0, thirds: 0, fourths: 0, fifths: 0, sevenths: 0, first: null, last: null, aliases: [] };
      m.seconds += w.seconds ?? 0;
      m.thirds += w.thirds ?? 0;
      m.fourths += w.fourths ?? 0;
      m.fifths += w.fifths ?? 0;
      m.sevenths += w.sevenths ?? 0;
      if (w.first && (!m.first || w.first < m.first)) m.first = w.first;
      if (w.last && (!m.last || w.last > m.last)) m.last = w.last;
      m.aliases = [...new Set([...m.aliases, ...(w.aliases ?? [w.tag])])];
    }
    // the viewer already counted each canonical id once per night
    seriesData.push({
      slug,
      entered: entered.map((p) => ({ id: String(p.id), tag: p.tag, events: p.eventsEntered, names: [p.tag] })),
      winners: winners.map((w) => ({ id: String(w.id), tag: w.tag, wins: w.wins, top8: w.top8, names: w.aliases ?? [w.tag] })),
    });
    const largestOf = topOf(data.crowds ?? tournaments, (t) => t.numAttendees ?? t.attendees);
    series.push({
      slug, name: reg.name, short: reg.short ?? reg.name, url: reg.url ?? null,
      tournaments: nights.length,
      distinctPlayers: whole ? entered.length : retention.distinctPlayers ?? null,
      playerIds: entered.map((p) => String(p.id)), tids: nights.map((t) => String(t.id)),
      nights: whole?.totals.nights ?? data.crowds?.length ?? tournaments.length,
      largest: largestOf[0] ?? null,
      largestDates: largestOf.map((t) => dstr(t.startAt)),
      topWinners: topWithTies(winners, 10, (w) => w.wins).map((w) => ({ id: w.id, tag: w.tag, wins: w.wins, top8: w.top8, seconds: w.seconds, thirds: w.thirds, fourths: w.fourths, fifths: w.fifths, sevenths: w.sevenths })),
      doubles: data.doubles ?? null, upsets: data.upsets ?? null,
      recent: [...tournaments].slice(-8).reverse().map((t) => ({
        date: t.date, name: t.name, url: t.url, attendees: t.attendees,
        winner: t.winner?.tag ?? t.ultimateWinner?.tag ?? null,
      })),
    });
  }
  // each player's top three, where the series pages only show one
  const charUse = charCounts(charGames);
  const reports = new Map();
  for (const g of charGames) {
    if (g.dq || !g.wChar || !g.lChar || g.setId == null) continue;
    if (!reports.has(String(g.setId))) reports.set(String(g.setId), new Map());
    const byPlayer = reports.get(String(g.setId));
    for (const id of new Set([...(g.wPlayers ?? []), ...(g.lPlayers ?? [])].map((p) => String(p.id)))) byPlayer.set(id, (byPlayer.get(id) ?? 0) + 1);
  }
  const playerCoverage = new Map(), seenSets = new Set();
  for (const s of setRows) {
    if (s.dq || isDoubles(s) || seenSets.has(String(s.id))) continue;
    seenSets.add(String(s.id));
    const scored = Number.isInteger(s.wScore) && Number.isInteger(s.lScore) && s.wScore >= 0 && s.lScore >= 0;
    for (const id of new Set([...(s.wPlayers ?? []), ...(s.lPlayers ?? [])].map((p) => String(p.id)))) {
      const c = playerCoverage.get(id) ?? { sets: 0, fullSets: 0, games: 0, reportedGames: 0, sampleGames: 0 };
      c.sets++;
      const reported = reports.get(String(s.id))?.get(id) ?? 0;
      c.sampleGames += reported;
      if (scored) { c.games += s.wScore + s.lScore; c.reportedGames += Math.min(reported, s.wScore + s.lScore); }
      if (scored && s.wScore + s.lScore && reported >= s.wScore + s.lScore) c.fullSets++;
      playerCoverage.set(id, c);
    }
  }
  const topCharsOf = (pid) => Object.entries(charUse[pid] ?? {})
    .map(([name, games]) => ({ n: name, g: games }))
    .sort((a, b) => b.g - a.g || a.n.localeCompare(b.n)).slice(0, 3);
  const players = unifyPlayers(seriesData).map((p) => {
    const m = meta[p.id] ?? {};
    const myTids = [...(tids[p.id] ?? [])].sort((a, b) => (dateOf[a] ?? 0) - (dateOf[b] ?? 0));
    return {
      id: p.id, tag: p.tag, aliases: m.aliases ?? [p.tag], per: p.per,
      totalEvents: p.totalEvents, totalWins: p.totalWins, totalTop8: p.totalTop8,
      seconds: m.seconds ?? 0, thirds: m.thirds ?? 0, fourths: m.fourths ?? 0, fifths: m.fifths ?? 0, sevenths: m.sevenths ?? 0,
      first: tmap[myTids[0]]?.d ?? m.first ?? null, last: tmap[myTids.at(-1)]?.d ?? m.last ?? null, sig: topCharsOf(p.id)[0]?.n ?? null,
      topChars: topCharsOf(p.id), characterCoverage: playerCoverage.get(p.id) ?? null, tids: myTids,
      profile: profiles[p.id] ?? Object.keys(profiles).filter((id) => String(foldId(id)) === String(p.id)).map((id) => profiles[id]).find(Boolean) ?? null,
      placements: placements[p.id] ?? [],
    };
  });
  finals.sort((a, b) => (dateOf[a.t] ?? 0) - (dateOf[b.t] ?? 0));
  const both = seriesData.length > 1 ? crossSeries(seriesData) : [];
  // keyed by both ids, lower first, as [lower's sets, higher's sets, lower's games, higher's games,
  // sets with a score, last met]. compact, since every pair that ever played is in it
  const h2h = {};
  const h2hSources = {};
  for (const s of setRows) {
    if (s.dq || isDoubles(s) || s.wPlayers?.length !== 1 || s.lPlayers?.length !== 1) continue;
    const ids = [s.wPlayers[0].id, s.lPlayers[0].id].map(String).sort();
    (h2hSources[ids.join('|')] ??= new Map()).set(String(s.id), s.eventId);
  }
  for (const r of headToHeadSets(setRows)) {
    const flip = r.b.id < r.a.id;
    const [lo, hi] = flip ? [r.b, r.a] : [r.a, r.b];
    const [loSets, hiSets, loGames, hiGames] = flip ? [r.bSets, r.aSets, r.bGames, r.aGames] : [r.aSets, r.bSets, r.aGames, r.bGames];
    h2h[`${lo.id}|${hi.id}`] = [loSets, hiSets, loGames, hiGames, r.scoredSets, r.last ? dstr(r.last) : null];
  }
  const bundle = {
    built,
    series,
    players,
    bothSeries: both.slice(0, 50).map((r) => ({ id: r.id, tag: r.tag, totalEvents: r.totalEvents, totalWins: r.totalWins })),
    events: finals,
    tmap,
    h2h,
    // [set id, event id] per set. a set's page only opens under its event's path, so eventSlugs has those
    h2hSources: Object.fromEntries(Object.entries(h2hSources).map(([key, sets]) => [key, [...sets]])),
    eventSlugs,
    aliases: Object.fromEntries(folded),
    characterPlayers: Object.fromEntries(Object.entries(charPlayers).map(([name, ids]) => [name, [...ids]])),
    characterSources: Object.fromEntries(Object.entries(charSources).map(([name, ids]) => [name, [...ids]])),
  };
  return bundle;
}

export function buildHub() {
  const { folded, guessed, dqNights, profiles: everyProfile, mainProfiles } = loadPlayerIdentities();
  // a merged person links to the account they use most, like on the series pages
  const profiles = { ...everyProfile, ...Object.fromEntries(mainProfiles) };
  const historyFile = path.join(ROOT, 'research_notes/global-player-history.json');
  const history = (() => { try { return JSON.parse(readFileSync(historyFile, 'utf8')); } catch (err) { if (err.code === 'ENOENT') return null; throw err; } })();
  const entries = Object.entries(REG).map(([slug, reg]) => {
    const dir = path.join(ROOT, reg.researchDir);
    const data = loadSeriesPlayers(dir, { folded, dqNights });
    data.whole = wholeSeries(dir, { folded, dqNights, dayOf: (ts) => new Date(ts * 1000).toLocaleDateString('en-CA', { timeZone: reg.schedule?.tz ?? 'America/New_York' }) });
    data.doubles =doublesCard(loadSeriesDoubles(dir, { folded })).replace('id="doubles"', `id="doubles-${slug}"`);
    const profileLink = (id, tag) => {
      const safe = String(tag ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
      return profiles[id] ? `<a href="https://www.start.gg/${profiles[id]}">${safe}</a>` : safe;
    };
    const setUrl = (eventId, setId) => (data.eventSlugs[eventId] ? `https://www.start.gg/${data.eventSlugs[eventId][0]}/set/${setId}` : null);
    data.upsets = upsetTable(history ? rankGlobalUpsets(data.charRows, { ...history, aliases: Object.fromEntries(folded), guessed: [...guessed.keys()] }) : null, { nameOf: profileLink, setUrl });
    return { slug, reg, data };
  });
  const bundle = hubBundle(entries, { folded, profiles });
  copyFromBot();
  const out = path.join(ROOT, 'web', 'data');
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'buffalo.json'), JSON.stringify(bundle));
  writeDeployFiles(path.join(ROOT, 'web'), HUB_HEADER_POLICY);
  const icon = `data:image/svg+xml;base64,${readFileSync(path.join(ROOT, 'ub-smash-royale', 'favicon.svg')).toString('base64')}`;
  const number = (value) => value.toLocaleString('en-US');
  if (LINK_PREVIEWS) savePreview('web-hub', 'index.html', previewPage({ name: 'Samatracker', sub: 'Buffalo Smash player lookup, results and Slippi ranks', color: '#1e40af', icon, host: 'samatracker.vercel.app', source: 'From start.gg and slippi.gg', tiles: [
    ['Players', `~${number(bundle.players.length)}`], ['Events', number(bundle.series.reduce((sum, s) => sum + s.nights, 0))], ['Head-to-heads', number(Object.keys(bundle.h2h).length)], ['Series', bundle.series.length],
  ] }));
  console.log('hub bundle built:', path.join('web', 'data', 'buffalo.json'));
  console.log('series', bundle.series.map((s) => `${s.slug}:${s.tournaments}`).join(' '), '| players', bundle.players.length, '| finals', bundle.events.length);
  return bundle;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildHub();
