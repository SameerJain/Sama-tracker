// the files one set of nights is saved as, and how a night gets scraped into them. the refresh and the UB backfill
// both go through here, so a night saves the same whichever found it
import fs from 'node:fs';
import path from 'node:path';
import { getCharGames, getEntrants, getTop8, OFFWEEK_SINGLES_RE } from './scrape.mjs';
import { writeAtomic } from './files.mjs';

const ULTIMATE = 1386;
const MELEE = 1;
// TOs of the time also wrote it Ultimate: Singles. the page builder goes by the same words
export const MAIN_BRACKET_RE = /ultimate:? singles|^smash ultimate$/i;
// a house-rule bracket that kept singles in its name, which stays out of the rivalries like the ones that don't
const HOUSE_RULES_RE = /gentleman|anything/i;

const inGame = (event, game) => event.videogame?.id === game && (event.numEntrants ?? 0) > 0;
const biggest = (events) => events.reduce((best, event) => (!best || event.numEntrants > best.numEntrants ? event : best), null);
// entries a TO adds so a bracket will run. they aren't anybody
const FILLER_RE = /^filler\s*\d*$/i;

// everyone in one of a night's other ultimate brackets, like redemption or randoms. someone who only played that one was
// still there, so it counts toward who came and nothing else
export const isSideBracket = (event, mainIds) => inGame(event, ULTIMATE) && !mainIds.has(String(event.id));
export const sideRow = async (t, event) => ({
  eventId: event.id, tournamentId: t.id, eventName: event.name,
  entrants: (await getEntrants(event.id)).filter((entrant) => !(entrant.players ?? []).every((p) => FILLER_RE.test(p.tag ?? entrant.name ?? ''))),
});
// a redemption or melee bracket's results are worth keeping however few played, as long as somebody could win it
export const savesSideResults = (event) => (inGame(event, ULTIMATE) && /redemption/i.test(event.name) || inGame(event, MELEE)) && event.numEntrants >= 2;

// the row shapes of standings.json and of chars-by-event.jsonl and offweek-chars-by-event.jsonl
export const standingsRow = (t, e, top) => ({
  tournamentId: t.id, tournamentName: t.name, slug: t.slug, startAt: t.startAt, numAttendees: t.numAttendees,
  eventId: e.id, eventName: e.name, numEntrants: e.numEntrants, game: e.videogame?.displayName ?? '', eventSlug: e.slug,
  standings: top.map((n) => ({ placement: n.placement, name: n.name, players: n.players })),
});
// an event saved without its game is an old ultimate one
const gameOfEvent = (e) => (e.videogame?.id === MELEE ? 'Melee' : e.videogame?.id && e.videogame.id !== ULTIMATE ? e.videogame.displayName : 'Ultimate');
export const charRow = async (t, e) => {
  const { totalSets, sets, games, gamesTotal, setsWithChars, gamesPlayed } = await getCharGames(e.id);
  return {
    eventId: e.id, tournamentId: t.id, tournamentName: t.name, startAt: t.startAt, game: gameOfEvent(e),
    eventName: e.name, numEntrants: e.numEntrants, totalSets, gamesReported: games.length, gamesTotal, setsWithChars, gamesPlayed, sets, games,
  };
};

// what an off week's winner goes by: its biggest ultimate bracket, whatever the format, that isn't redemption
export function offWeekMain(events) {
  return biggest(events.filter((event) => inGame(event, ULTIMATE) && !/redemption/i.test(event.name)));
}

const FILES = {
  nights: 'tournaments-events.json', standings: 'standings.json', attendance: 'attendance-ultimate.json', melee: 'attendance-melee.json', side: 'attendance-side.json',
  offNights: 'offweek-tournaments.json', offAttendance: 'attendance-offweek.json', offStandings: 'offweek-standings.json',
};
const LINES = { chars: 'chars-by-event.jsonl', offChars: 'offweek-chars-by-event.jsonl' };
const byDate = (a, b) => a.startAt - b.startAt || (a.id ?? a.eventId) - (b.id ?? b.eventId);

export function readNights(dir) {
  const out = {};
  for (const [key, name] of Object.entries(FILES)) {
    const file = path.join(dir, name);
    out[key] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  }
  for (const [key, name] of Object.entries(LINES)) {
    const file = path.join(dir, name);
    out[key] = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  }
  return out;
}

// a file with nothing in it isn't written, so a folder only has the files its nights use
export function saveNights(dir, out) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [key, name] of Object.entries(FILES)) {
    if (!out[key]?.length && !fs.existsSync(path.join(dir, name))) continue;
    const rows = ['melee', 'attendance', 'side', 'offAttendance'].includes(key) ? out[key] : out[key].sort(byDate);
    writeAtomic(path.join(dir, name), JSON.stringify(rows, null, 2));
  }
  for (const [key, name] of Object.entries(LINES)) {
    if (!out[key]?.length && !fs.existsSync(path.join(dir, name))) continue;
    writeAtomic(path.join(dir, name), out[key].sort(byDate).map((row) => JSON.stringify(row)).join('\n') + '\n');
  }
}

// everything saved for one night, so a rescrape replaces it
export function dropNight(out, id) {
  for (const key of ['nights', 'offNights']) out[key] = out[key].filter((t) => t.id !== id);
  for (const key of ['standings', 'attendance', 'melee', 'side', 'offAttendance', 'offStandings', 'chars', 'offChars']) {
    out[key] = out[key].filter((row) => row.tournamentId !== id);
  }
}

async function addMelee(t, events, out) {
  for (const event of events) {
    if (inGame(event, MELEE)) out.melee.push({ eventId: event.id, tournamentId: t.id, entrants: await getEntrants(event.id) });
  }
}

// standings are for winners, redemption and melee. side brackets of the time, like the Bull Pen, aren't shown. a night's
// main bracket always counts, since the online nights of 2021 could be 4 people and still crowned someone
export async function scrapeOnWeek(t, out, { anyBracket = false } = {}) {
  const main = t.events.find((event) => inGame(event, ULTIMATE) && MAIN_BRACKET_RE.test(event.name)) ?? (anyBracket ? offWeekMain(t.events) : null);
  if (!main) return false;
  out.nights.push(t);
  for (const event of t.events) {
    if (event === main || savesSideResults(event)) out.standings.push(standingsRow(t, event, await getTop8(event.id)));
  }
  out.attendance.push({ eventId: main.id, tournamentId: t.id, entrants: await getEntrants(main.id) });
  out.chars.push(await charRow(t, main));
  await addMelee(t, t.events, out);
  for (const event of t.events) if (isSideBracket(event, new Set([String(main.id)]))) (out.side ??= []).push(await sideRow(t, event));
  return true;
}

// another group's event at UB, saved like a night of the club's. they call their brackets all sorts of things
export const scrapeOneOff = (t, out) => scrapeOnWeek(t, out, { anyBracket: true });

// the shape scrapeOffweek in refresh.mjs saves: everyone in its ultimate brackets for attendance, a redemption
// bracket's standings, its real singles bracket's sets for the rivalries layer, and its main bracket's top 4
export async function scrapeOffWeek(t, out) {
  const counted = t.events.filter((event) => inGame(event, ULTIMATE));
  if (!counted.length) return false;
  const { events, ...night } = t;
  const entrants = [];
  for (const event of counted) {
    entrants.push(...await getEntrants(event.id));
    if (/redemption/i.test(event.name)) {
      const top = await getTop8(event.id);
      if (top.length) out.standings.push(standingsRow(t, event, top));
    }
    if (OFFWEEK_SINGLES_RE.test(event.name) && !HOUSE_RULES_RE.test(event.name)) out.offChars.push(await charRow(t, event));
  }
  const main = offWeekMain(events);
  if (main) out.offStandings.push(standingsRow(t, main, await getTop8(main.id)));
  out.offNights.push(night);
  out.offAttendance.push({ tournamentId: t.id, eventIds: counted.map((event) => event.id), events: counted.map((event) => event.name), entrants, meleeCheckedAt: Math.floor(Date.now() / 1000) });
  await addMelee(t, events, out);
  return true;
}

// a game a series runs next to smash keeps a folder of its own, so no smash view ever reads it. attendance-melee.json in a
// folder is that folder's game. a bracket counts once somebody played a real set in it, since plenty list a lone entrant or
// never ran. only what isn't saved yet gets asked about, plus the nights recent enough to still be changing
export async function scrapeExtraGame(dir, { id, folder }, { recheckDays = 0, now = Math.floor(Date.now() / 1000), onEvent = () => {} } = {}) {
  const gameDir = path.join(dir, folder);
  const nights = JSON.parse(fs.readFileSync(path.join(dir, FILES.nights), 'utf8'));
  const out = readNights(gameDir);
  const doneFile = path.join(gameDir, 'done.json');
  const done = fs.existsSync(doneFile) ? JSON.parse(fs.readFileSync(doneFile, 'utf8')) : {};
  const todo = nights.filter((t) => t.startAt <= now).flatMap((t) => (t.events ?? []).filter((e) => e.videogame?.id === id && (e.numEntrants ?? 0) >= 2).map((e) => [t, e]))
    .filter(([t, e]) => !done[e.id] || t.startAt >= now - recheckDays * 86400);
  const drop = (rows, eventId) => rows.filter((row) => String(row.eventId) !== String(eventId));
  for (const [t, e] of todo) {
    const chars = await charRow(t, e);
    const played = chars.sets.some((set) => !set.dq);
    // start.gg can answer short, and a bracket that was played can't stop having been
    if (!played && done[e.id] === 'played') continue;
    out.standings = drop(out.standings, e.id);
    out.melee = drop(out.melee, e.id);
    out.chars = drop(out.chars, e.id);
    if (played) {
      // start.gg ties everyone at last place in a bracket nobody finished, so those placements say nothing
      const top = await getTop8(e.id);
      out.standings.push(standingsRow(t, e, top.some((row) => row.placement === 1) ? top : []));
      out.melee.push({ eventId: e.id, tournamentId: t.id, entrants: await getEntrants(e.id) });
      out.chars.push(chars);
    }
    done[e.id] = played ? 'played' : 'no sets played';
    onEvent({ name: t.name, event: e.name, played });
  }
  // each night's crowd here is its bracket's entrants, not the smash players next door
  const kept = new Set(out.standings.map((row) => String(row.eventId)));
  out.nights = nights.flatMap((t) => {
    const events = (t.events ?? []).filter((e) => kept.has(String(e.id)));
    return events.length ? [{ ...t, numAttendees: Math.max(...events.map((e) => e.numEntrants)), events }] : [];
  });
  saveNights(gameDir, out);
  writeAtomic(doneFile, JSON.stringify(done, null, 2));
  return { checked: todo.length, brackets: out.standings.length };
}

// a night of melee and nothing else. every bracket's top 4 and entrants, and the biggest one's sets
export async function scrapeMeleeNight(t, out) {
  const brackets = t.events.filter((event) => inGame(event, MELEE));
  if (!brackets.length) return false;
  out.nights.push(t);
  for (const event of brackets) {
    out.standings.push(standingsRow(t, event, await getTop8(event.id)));
    out.melee.push({ eventId: event.id, tournamentId: t.id, entrants: await getEntrants(event.id) });
  }
  out.chars.push(await charRow(t, biggest(brackets)));
  return true;
}
