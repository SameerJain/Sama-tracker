// keeps each series' scrape current on its own schedule, then rebuilds and deploys its page.
// Usage: node series/refresh.mjs [slug] [--now] [--dry-run] [--no-deploy] [--deploy-only]
//   no slug       -> every series whose schedule is due
//   --now         -> run regardless of schedule (optionally one slug)
//   --dry-run     -> print the plan, change nothing, fetch nothing
//   --no-deploy   -> refresh and rebuild, but skip the Vercel deploy
//   --deploy-only -> deploy the current build as-is (no scrape, no rebuild)
// schedules are in series.json as { everyDays, tz }. a Windows task ticks this every few hours and each series runs on
// the first tick once that many days have gone by, see "Series pages" in AGENTS.md. deploys upload the built folders
// straight to Vercel, so a new night reaches the pages with no commit or push
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { searchTournaments, getEvents, getTournament, getTop8, getEntrants, getSetResults, OFFWEEK_SINGLES_RE } from './shared/scrape.mjs';
import { charRow, dropNight, isSideBracket, offWeekMain, readNights, savesSideResults, saveNights, scrapeMeleeNight, scrapeOneOff, sideRow, standingsRow, scrapeExtraGame } from './shared/nights.mjs';
import { HUB } from './configs.mjs';
import { miscBrackets } from './shared/misc.mjs';
import { backfillDoubles } from './backfill-doubles.mjs';
import { backfillSlugs } from './backfill-slugs.mjs';
import { backfillLocations } from './backfill-locations.mjs';
import { backfillOrganizers } from './backfill-organizers.mjs';
import { backfillNoShows } from './backfill-no-shows.mjs';
import { LINK_PREVIEWS, renderPreviews } from './shared/preview.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const REG = JSON.parse(fs.readFileSync(path.join(ROOT, 'series', 'series.json'), 'utf8'));
const STATE_FILE = path.join(ROOT, 'series', 'refresh-state.json');
const readJSON = (f, fb) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fb; } };
const writeJSON = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2));
// one event per line, by date. a freshly scraped event replaces its old line
function mergeJsonl(file, rows) {
  const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const all = [...prev.filter((r) => !rows.some((n) => n.eventId === r.eventId)), ...rows].sort((a, b) => a.startAt - b.startAt || a.eventId - b.eventId);
  fs.writeFileSync(file, all.map((o) => JSON.stringify(o)).join('\n') + '\n');
}

// the date a moment falls on in a time zone, as YYYY-MM-DD
const dateIn = (ms, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
// upload the built viewer folder to its Vercel project
function deploy(slug, cfg, { dryRun = false, noDeploy = false } = {}) {
  if (dryRun) { console.log(`[${slug}] deploy: skipped (dry run), would run npx vercel --prod in ${cfg.outDir}`); return; }
  if (noDeploy) { console.log(`[${slug}] deploy: skipped (--no-deploy)`); return; }
  if (LINK_PREVIEWS) renderPreviews(slug, path.join(ROOT, cfg.outDir));
  console.log(`[${slug}] deploy: npx vercel --prod in ${cfg.outDir}`);
  const res = spawnSync('npx', ['-y', 'vercel', '--prod', '--yes'], { cwd: path.join(ROOT, cfg.outDir), stdio: 'inherit', shell: true });
  if (res.status !== 0) throw new Error(`deploy failed for ${slug}`);
}

// counts calendar days, not hours. a run that starts a few minutes later than the one two days before would be short
// of 48 hours and slip a whole day. a failed run saves no lastRun, so the next tick tries it again
export function dueNow(cfg, lastRunMs, nowMs = Date.now()) {
  if (!lastRunMs) return { due: true, why: 'never ran' };
  const { everyDays, tz } = cfg.schedule;
  const last = dateIn(lastRunMs, tz);
  const days = Math.round((Date.parse(dateIn(nowMs, tz)) - Date.parse(last)) / 864e5);
  if (days >= everyDays) return { due: true, why: `last run ${last}, ${days} days ago` };
  return { due: false, why: `last run ${last}, every ${everyDays} days` };
}

export function belongsToSeries(t, cfg) {
  const d = cfg.discover;
  const atVenue = d.venues.some((v) => (t.venueAddress ?? '').toLowerCase().includes(v.toLowerCase()));
  const named = [d.nameRe, cfg.offWeekNameRe, cfg.oneOffNameRe, cfg.meleeNameRe].filter(Boolean).some((re) => new RegExp(re, 'i').test(t.name));
  if (d.scope !== 'university-at-buffalo') return d.cityRe
    ? (atVenue && new RegExp(d.cityRe, 'i').test(t.venueAddress ?? '')) || Boolean(d.nameHereRe && new RegExp(d.nameHereRe, 'i').test(t.name))
    : atVenue && named;
  const city = /^(?:buffalo|amherst|williamsville)$/i;
  const state = t.addrState?.trim();
  if ((state && !/^(?:ny|new york)$/i.test(state)) || (t.city?.trim() && !city.test(t.city.trim()))) return false;
  const address = t.venueAddress ?? '';
  const inNewYork = /^(?:ny|new york)$/i.test(state ?? '') || /\b(?:NY|New York|14260|14261)\b/i.test(address);
  const inBuffalo = city.test(t.city?.trim() ?? '') || /\b(?:Buffalo|Amherst|Williamsville)\b/i.test(address);
  if (atVenue && inBuffalo && inNewYork) return true;
  // an acronym alone never proves which university it is
  if (/\buniversity (?:at|of) buffalo\b|\bubcon\b/i.test(t.name)) return true;
  return Boolean(t.isOnline && d.knownOnlineNameRe && new RegExp(d.knownOnlineNameRe, 'i').test(t.name));
}

// one series: discover new nights, recheck recent ones, save, rebuild and deploy. researchDir and build resolve from
// the repo root, so an absolute path works too
export async function runSeries(slug, cfg, { dryRun, noDeploy, lastRunMs = null }) {
  const dir = path.resolve(ROOT, cfg.researchDir);
  const tourEvents = readJSON(path.join(dir, 'tournaments-events.json'), []);
  // a series without tournaments.json gets its list from tournaments-events
  const tournaments = readJSON(path.join(dir, 'tournaments.json'), tourEvents.map(({ events, ...t }) => t));
  const standings = readJSON(path.join(dir, 'standings.json'), []);
  const attendance = readJSON(path.join(dir, 'attendance-ultimate.json'), []);
  const offweekTournaments = readJSON(path.join(dir, 'offweek-tournaments.json'), []);
  const offweekAttendance = readJSON(path.join(dir, 'attendance-offweek.json'), []);
  const haveT = new Set(tourEvents.map((t) => t.id));
  const haveOff = new Set(offweekTournaments.map((t) => t.id));
  const nowSec = Math.floor(Date.now() / 1000);
  const nameRe = new RegExp(cfg.discover.nameRe, 'i');
  const offWeekRe = cfg.offWeekNameRe ? new RegExp(cfg.offWeekNameRe, 'i') : null;
  // nights a series keeps apart, each in a folder of its own: casual one-offs, and nights of nothing but melee
  const oneOffRe = cfg.oneOffNameRe ? new RegExp(cfg.oneOffNameRe, 'i') : null;
  const meleeRe = cfg.meleeNameRe ? new RegExp(cfg.meleeNameRe, 'i') : null;
  const oneOffDir = path.join(dir, 'one-offs'), meleeDir = path.join(dir, 'melee');
  const oneOffs = oneOffRe ? readNights(oneOffDir) : null;
  const melees = meleeRe ? readNights(meleeDir) : null;
  const miscTournaments = oneOffs ? readJSON(path.join(dir, 'misc-tournaments.json'), []) : [];
  const miscStandings = oneOffs ? readJSON(path.join(dir, 'misc-standings.json'), []) : [];
  const miscOnly = (t) => !(t.events ?? []).some((e) => [1386, 1].includes(e.videogame?.id));
  const kept = new Set([...(oneOffs?.nights ?? []), ...(melees?.nights ?? []), ...miscTournaments.filter(miscOnly)].map((t) => t.id));
  const captureMisc = async (t) => {
    if (!oneOffs) return;
    const brackets = miscBrackets([t]);
    if (!brackets.length) return;
    const index = miscTournaments.findIndex((row) => row.id === t.id);
    if (index < 0) miscTournaments.push(t);
    else miscTournaments[index] = t;
    for (const bracket of brackets) {
      if (bracket.entrants < 2 || (t.endAt ?? t.startAt) > nowSec || miscStandings.some((s) => s.eventId === bracket.eventId && s.standings?.some((p) => p.placement === 1))) continue;
      const result = { eventId: bracket.eventId, eventName: bracket.eventName, startAt: bracket.startAt, standings: await getTop8(bracket.eventId) };
      const saved = miscStandings.findIndex((s) => s.eventId === bracket.eventId);
      if (saved < 0) miscStandings.push(result);
      else miscStandings[saved] = result;
    }
    writeJSON(path.join(dir, 'misc-tournaments.json'), miscTournaments);
    writeJSON(path.join(dir, 'misc-standings.json'), miscStandings);
  };

  // new tournaments at the series' venues. the scan reaches back to the last run, less a day, so a
  // long outage loses nothing
  const after = lastRunMs ? Math.min(nowSec - 21 * 86400, Math.floor(lastRunMs / 1000) - 86400) : nowSec - 21 * 86400;
  console.log(`[${slug}] discover: NY scan since ${new Date(after * 1000).toISOString().slice(0, 10)}`);
  let found = [];
  if (!dryRun) {
    // by name too, since an online event can be saved with no state
    const searches = [{ after, before: nowSec + 86400 }, ...(cfg.discover.names ?? []).map((name) => ({ state: null, name, after, before: nowSec + 86400 }))];
    const all = [];
    for (const search of searches) all.push(...await searchTournaments(search));
    // a series can take everything held at its venues or named for it, whoever ran it. the loop below sorts them. a
    // venue like Student Union is at other colleges too, so it has to be in the right town
    found = [...new Map(all.filter((t) => belongsToSeries(t, cfg) && !haveT.has(t.id) && !haveOff.has(t.id) && !kept.has(t.id)).map((t) => [t.id, t])).values()];
  }
  const mainFound = found.filter((t) => nameRe.test(t.name) && !oneOffRe?.test(t.name));
  console.log(`[${slug}] candidates: ${found.length}${dryRun ? ' (dry run, skipped scan)' : ''}`);
  let added = 0;
  const adding = (t, kind) => { added++; console.log('  +', new Date(t.startAt * 1000).toISOString().slice(0, 10), t.id, t.name, `(${kind})`); };

  const newTourEvents = [], newStandings = [], newAttendance = [], newMelee = [], newSide = [], newChars = [], newOffweekTournaments = [], newOffweekAttendance = [], newOffweekChars = [], newOffweekStandings = [];
  // everyone in a night's melee events, so melee players count toward attendance too. picked by game, not name,
  // since TOs call them Melee Singles, Melee, Melee Stampede or an amateur bracket
  const meleeAttendance = async (t, events) => {
    for (const e of events) {
      if (e.videogame?.id === 1 && (e.numEntrants ?? 0) > 0) newMelee.push({ eventId: e.id, tournamentId: t.id, entrants: await getEntrants(e.id) });
    }
  };
  const mainEventRe = new RegExp(cfg.mainEventRe, 'i');
  // a main night's standings, attendance and character games. a night just found and a recent one getting
  // rechecked both come here, so a night saved before it ran gets all of it again once it has
  const scrapeNight = async (t) => {
    await captureMisc(t);
    for (const e of t.events) {
      if (cfg.skipGames.includes(e.videogame?.displayName ?? '')) continue;
      if ((e.numEntrants ?? 0) >= (cfg.standingsMinEntrants ?? 0) || savesSideResults(e)) newStandings.push(standingsRow(t, e, await getTop8(e.id)));
    }
    const mainIds = new Set();
    for (const e of t.events) {
      if (mainEventRe.test(e.name) && cfg.entrantsEventsRes.some((re) => new RegExp(re, 'i').test(e.name))) {
        newAttendance.push({ eventId: e.id, tournamentId: t.id, entrants: await getEntrants(e.id) });
        mainIds.add(String(e.id));
      }
    }
    for (const e of t.events) if (isSideBracket(e, mainIds)) newSide.push(await sideRow(t, e));
    for (const e of t.events) {
      if (cfg.charEventsRes.some((re) => new RegExp(re, 'i').test(e.name))) newChars.push(await charRow(t, e));
    }
    await meleeAttendance(t, t.events);
  };
  // an off-week club night: attendance, never its brackets' standings or character stats. a redemption bracket
  // that reported standings is the one exception, so its winner can join the redemption ranking, and its real
  // singles bracket's sets go in their own file, for the off-weeks layer on rivalries. a night with no ultimate
  // gives null, since melee-only club nights stay out. meleeCheckedAt tells the backfill its melee is in
  const scrapeOffweek = async (t, events) => {
    await captureMisc({ ...t, events });
    const counted = events.filter((e) => e.videogame?.id === 1386 && (e.numEntrants ?? 0) > 0);
    if (!counted.length) return null;
    const entrants = [], eventIds = [], eventNames = [];
    for (const e of counted) {
      entrants.push(...await getEntrants(e.id));
      eventIds.push(e.id);
      eventNames.push(e.name);
      if (/redemption/i.test(e.name)) {
        const top = await getTop8(e.id);
        if (top.length) newStandings.push(standingsRow(t, e, top));
      }
      if (OFFWEEK_SINGLES_RE.test(e.name)) newOffweekChars.push(await charRow(t, e));
    }
    // what its winner goes by on a page that counts off weeks in every card
    const main = offWeekMain(events);
    if (main) newOffweekStandings.push(standingsRow(t, main, await getTop8(main.id)));
    await meleeAttendance(t, events);
    return { tournamentId: t.id, eventIds, events: eventNames, entrants, meleeCheckedAt: Math.floor(Date.now() / 1000) };
  };
  const classify = async (t, events) => {
    const hasGame = (id) => events.some((e) => e.videogame?.id === id && (e.numEntrants ?? 0) > 0);
    const main = nameRe.test(t.name);
    if (oneOffs && !hasGame(1386) && !hasGame(1) && miscBrackets([{ ...t, events }]).length) {
      await captureMisc({ ...t, events });
      adding(t, 'miscellaneous NASB');
      return;
    }
    // no supported game or no brackets yet, so the next run looks again
    if (!main && !hasGame(1386) && !hasGame(1)) {
      console.log('  skipped, no Ultimate or Melee:', t.name);
      return;
    }
    if (oneOffs && oneOffRe.test(t.name) && (hasGame(1386) || !melees)) {
      if (await scrapeOneOff({ ...t, events }, oneOffs)) adding(t, 'one-off');
      return;
    }
    if (melees && hasGame(1) && !hasGame(1386)) {
      await scrapeMeleeNight({ ...t, events }, melees);
      adding(t, 'melee');
      return;
    }
    if (!main) {
      // classify by the event's name, never by who happened to organize it
      if (oneOffs && !offWeekRe?.test(t.name)) {
        if (await scrapeOneOff({ ...t, events }, oneOffs)) adding(t, 'one-off');
        return;
      }
      const row = await scrapeOffweek(t, events);
      if (!row) return;
      newOffweekTournaments.push({ ...t, events });
      newOffweekAttendance.push(row);
      adding(t, 'off week');
      return;
    }
    const night = { ...t, events };
    newTourEvents.push(night);
    await scrapeNight(night);
    adding(t, 'on week');
  };
  for (const t of found) if (!dryRun) await classify(t, await getEvents(t.id));

  // TOs fix results after the night, and the scan reaches a day ahead, so it can save a night before it runs, with
  // the entrants registered by then. so recent nights get start.gg's counts and events again, then their standings,
  // attendance and character games
  const cutoff = nowSec - (cfg.recheckDays ?? 45) * 86400;
  const recent = tourEvents.filter((t) => t.startAt >= cutoff);
  console.log(`[${slug}] recheck: ${recent.length} tournaments in last ${cfg.recheckDays ?? 45}d`);
  let refreshed = 0;
  let offweekDirty = false;
  if (!dryRun) {
    for (const saved of miscTournaments.filter((t) => miscOnly(t) && t.startAt >= cutoff && !found.some((n) => n.id === t.id))) {
      const fresh = await getTournament(saved.id);
      if (fresh) {
        const night = { ...saved, ...fresh };
        await captureMisc(night);
        if (!miscOnly(night)) await classify(night, night.events ?? []);
      }
    }
    for (const saved of recent) {
      const fresh = await getTournament(saved.id);
      // gone from start.gg, so what was saved stays
      if (!fresh) continue;
      const night = { ...saved, ...fresh, id: saved.id, events: fresh.events ?? [] };
      newTourEvents.push(night);
      await scrapeNight(night);
      refreshed++;
    }
    // and the nights kept apart. gone from start.gg, what was saved stays
    for (const [out, scrape] of [[oneOffs, scrapeOneOff], [melees, scrapeMeleeNight]]) {
      for (const saved of (out?.nights ?? []).filter((t) => t.startAt >= cutoff)) {
        const fresh = await getTournament(saved.id);
        if (!fresh) continue;
        dropNight(out, saved.id);
        await scrape(fresh, out);
        refreshed++;
      }
    }
    // recent off weeks get the same TO-correction pass
    for (const t of offweekTournaments.filter((x) => x.startAt >= cutoff)) {
      const fresh = await getTournament(t.id);
      if (!fresh) continue;
      const night = { ...t, ...fresh, events: fresh.events ?? [] };
      const row = await scrapeOffweek(night, night.events);
      if (!row) continue;
      newOffweekTournaments.push(night);
      newOffweekAttendance.push(row);
      offweekDirty = true;
      refreshed++;
    }
  }

  if (dryRun) { console.log(`[${slug}] dry run: no writes`); deploy(slug, cfg, { dryRun, noDeploy }); return { newTournaments: 0, refreshed: 0 }; }

  // a freshly scraped row replaces the saved one
  const byId = (rows, key) => [...new Map(rows.map((r) => [r[key], r])).values()];
  // tournaments.json has no events, and keeps anything only its first scrape had, like owner
  const nights = new Map(newTourEvents.map(({ events, ...t }) => [t.id, t]));
  const mergedT = byId([...nights.values(), ...tournaments, ...mainFound], 'id').map((t) => ({ ...t, ...nights.get(t.id) })).sort((a, b) => a.startAt - b.startAt);
  const mergedTE = byId([...tourEvents, ...newTourEvents], 'id').sort((a, b) => a.startAt - b.startAt);
  const mergedS = byId([...standings, ...newStandings], 'eventId').sort((a, b) => a.startAt - b.startAt);
  writeJSON(path.join(dir, 'tournaments.json'), mergedT);
  writeJSON(path.join(dir, 'tournaments-events.json'), mergedTE);
  writeJSON(path.join(dir, 'standings.json'), mergedS);
  if (newAttendance.length) {
    const mergedA = byId([...attendance, ...newAttendance], 'eventId');
    writeJSON(path.join(dir, 'attendance-ultimate.json'), mergedA);
  }
  if (newMelee.length) {
    const meleeFile = path.join(dir, 'attendance-melee.json');
    writeJSON(meleeFile, byId([...readJSON(meleeFile, []), ...newMelee], 'eventId'));
  }
  if (newSide.length) {
    const sideFile = path.join(dir, 'attendance-side.json');
    writeJSON(sideFile, byId([...readJSON(sideFile, []), ...newSide], 'eventId'));
  }
  if (newOffweekTournaments.length || offweekDirty) {
    writeJSON(path.join(dir, 'offweek-tournaments.json'), byId([...offweekTournaments, ...newOffweekTournaments], 'id').sort((a, b) => a.startAt - b.startAt));
    writeJSON(path.join(dir, 'attendance-offweek.json'), byId([...offweekAttendance, ...newOffweekAttendance], 'tournamentId'));
  }
  if (newChars.length) {
    mergeJsonl(path.join(dir, 'chars-by-event.jsonl'), newChars);
    const prog = readJSON(path.join(dir, 'chars-progress.json'), {});
    for (const r of newChars) prog[String(r.eventId)] = true;
    writeJSON(path.join(dir, 'chars-progress.json'), prog);
  }
  if (newOffweekStandings.length) {
    const standingsFile = path.join(dir, 'offweek-standings.json');
    writeJSON(standingsFile, byId([...readJSON(standingsFile, []), ...newOffweekStandings], 'tournamentId').sort((a, b) => a.startAt - b.startAt));
  }
  if (oneOffs) saveNights(oneOffDir, oneOffs);
  if (melees) saveNights(meleeDir, melees);
  // off-week singles stay in a file of their own, so they reach the rivalries layer and never the character stats
  if (newOffweekChars.length) mergeJsonl(path.join(dir, 'offweek-chars-by-event.jsonl'), newOffweekChars);
  await backfillDoubles(dir, {
    api: { getEvents, getTop8, getSetResults, getEntrants },
    refreshIds: new Set([...newTourEvents, ...newOffweekTournaments, ...(oneOffs?.nights ?? []), ...(melees?.nights ?? [])].filter((t) => t.startAt >= cutoff).map((t) => String(t.id))),
  });

  for (const game of cfg.extraGames ?? []) {
    // a finished bracket doesn't change, so only the last week's nights get asked again, not the 45 days smash gets
    const { checked, brackets } = await scrapeExtraGame(dir, game, { recheckDays: 7 });
    console.log(`[${slug}] ${game.name}: ${checked} checked, ${brackets} saved`);
  }

  // the build runs the data checks too
  console.log(`[${slug}] rebuild: node ${cfg.build}`);
  const res = spawnSync(process.execPath, [path.resolve(ROOT, cfg.build)], { cwd: ROOT, stdio: 'inherit' });
  if (res.status !== 0) throw new Error(`build failed for ${slug}`);
  deploy(slug, cfg, { noDeploy });
  return { newTournaments: added, refreshed };
}

// run as a script. a test imports runSeries without running anything
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const slugArg = args.find((a) => !a.startsWith('--'));
  if (slugArg && !REG[slugArg]) { console.error(`unknown series "${slugArg}" (known: ${Object.keys(REG).join(', ')})`); process.exit(1); }
  const only = slugArg;
  const force = args.includes('--now');
  const dryRun = args.includes('--dry-run');
  const noDeploy = args.includes('--no-deploy');
  const deployOnly = args.includes('--deploy-only');
  const state = readJSON(STATE_FILE, {});
  const slugs = only ? [only] : Object.keys(REG);
  let ran = false;
  console.log(`--- ${new Date().toISOString()} refresh ${args.join(' ')}`);
  for (const slug of slugs) {
    const cfg = REG[slug];
    if (deployOnly) { deploy(slug, cfg, { dryRun, noDeploy }); ran = true; continue; }
    const lastRun = state[slug]?.lastRun ?? null;
    const { due, why } = force ? { due: true, why: '--now' } : dueNow(cfg, lastRun);
    console.log(`[${slug}] schedule: ${due ? 'DUE' : 'skip'} (${why})`);
    if (!due) continue;
    // one series failing leaves the other's page and the hub to go ahead, and the failed one tries again next tick.
    // the start time is what's saved, so a run going past midnight doesn't push the next one back a day
    const startedAt = Date.now();
    try {
      const stats = await runSeries(slug, cfg, { dryRun, noDeploy, lastRunMs: lastRun });
      ran = true;
      if (!dryRun) {
        state[slug] = { lastRun: startedAt, ...stats };
        writeJSON(STATE_FILE, state);
      }
    } catch (err) {
      console.error(`[${slug}] refresh failed, trying again next tick:`, err);
      process.exitCode = 1;
    }
  }
  // who's new since the last run. each only asks about what it doesn't know yet, or a location over a month old, so most
  // runs cost a few requests. a failure just leaves the merges and the map one run behind
  if (ran && !dryRun && !deployOnly) {
    try {
      await backfillSlugs();
      await backfillLocations();
      await backfillOrganizers();
      await backfillNoShows();
    } catch (err) {
      console.error('[players] lookups failed, trying again next run:', err);
    }
  }
  // the hub bundle reads the rebuilt series data, so it rebuilds with them, and deploys with the rest once
  // HUB.url names its Vercel project
  if (ran && !dryRun && !deployOnly) {
    console.log('[web-hub] rebuild: node web/build.mjs');
    const res = spawnSync(process.execPath, [path.join(ROOT, 'web', 'build.mjs')], { cwd: ROOT, stdio: 'inherit' });
    if (res.status !== 0) throw new Error('build failed for web-hub');
  }
  if (ran && HUB?.url) deploy('web-hub', HUB, { dryRun, noDeploy });
  else if (ran) console.log('[web-hub] deploy: skipped (no HUB.url yet. link the web/ Vercel project first, see web/README.md)');
  if (!ran && !process.exitCode) console.log('nothing due. use --now to force, --dry-run to preview.');
}
