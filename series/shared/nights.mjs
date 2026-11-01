// the files one set of nights is saved as, and how a night gets scraped into them. the refresh and the UB backfill
// both go through here, so a night saves the same whichever found it
import fs from 'node:fs';
import path from 'node:path';
import { getCharGames, getEntrants, getTop4, OFFWEEK_SINGLES_RE } from './scrape.mjs';

const ULTIMATE = 1386;
const MELEE = 1;
// the same minimum the refresh uses for a series' side brackets
const STANDINGS_MIN_ENTRANTS = 8;
// TOs of the time also wrote it Ultimate: Singles. the page builder goes by the same words
export const MAIN_BRACKET_RE = /ultimate:? singles|^smash ultimate$/i;
// a house-rule bracket that kept singles in its name, which stays out of the rivalries like the ones that don't
const HOUSE_RULES_RE = /gentleman|anything/i;

const inGame = (event, game) => event.videogame?.id === game && (event.numEntrants ?? 0) > 0;
const biggest = (events) => events.reduce((best, event) => (!best || event.numEntrants > best.numEntrants ? event : best), null);

// the row shapes of standings.json and of chars-by-event.jsonl and offweek-chars-by-event.jsonl
export const standingsRow = (t, e, top) => ({
  tournamentId: t.id, tournamentName: t.name, slug: t.slug, startAt: t.startAt, numAttendees: t.numAttendees,
  eventId: e.id, eventName: e.name, numEntrants: e.numEntrants, game: e.videogame?.displayName ?? '', eventSlug: e.slug,
  standings: top.map((n) => ({ placement: n.placement, name: n.name, players: n.players })),
});
export const charRow = async (t, e) => {
  const { totalSets, sets, games, gamesTotal, setsWithChars, gamesPlayed } = await getCharGames(e.id);
  return {
    eventId: e.id, tournamentId: t.id, tournamentName: t.name, startAt: t.startAt, game: e.videogame?.id === MELEE ? 'Melee' : 'Ultimate',
    eventName: e.name, numEntrants: e.numEntrants, totalSets, gamesReported: games.length, gamesTotal, setsWithChars, gamesPlayed, sets, games,
  };
};

// what an off week's winner goes by: its biggest ultimate bracket, whatever the format, that isn't redemption
export function offWeekMain(events) {
  return biggest(events.filter((event) => inGame(event, ULTIMATE) && !/redemption/i.test(event.name)));
}

const FILES = {
  nights: 'tournaments-events.json', standings: 'standings.json', attendance: 'attendance-ultimate.json', melee: 'attendance-melee.json',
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
    const rows = ['melee', 'attendance', 'offAttendance'].includes(key) ? out[key] : out[key].sort(byDate);
    fs.writeFileSync(path.join(dir, name), JSON.stringify(rows, null, 2));
  }
  for (const [key, name] of Object.entries(LINES)) {
    if (!out[key]?.length && !fs.existsSync(path.join(dir, name))) continue;
    fs.writeFileSync(path.join(dir, name), out[key].sort(byDate).map((row) => JSON.stringify(row)).join('\n') + '\n');
  }
}

// everything saved for one night, so a rescrape replaces it
export function dropNight(out, id) {
  for (const key of ['nights', 'offNights']) out[key] = out[key].filter((t) => t.id !== id);
  for (const key of ['standings', 'attendance', 'melee', 'offAttendance', 'offStandings', 'chars', 'offChars']) {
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
    const side = (inGame(event, ULTIMATE) && /redemption/i.test(event.name)) || inGame(event, MELEE);
    if (event === main || (side && event.numEntrants >= STANDINGS_MIN_ENTRANTS)) out.standings.push(standingsRow(t, event, await getTop4(event.id)));
  }
  out.attendance.push({ eventId: main.id, tournamentId: t.id, entrants: await getEntrants(main.id) });
  out.chars.push(await charRow(t, main));
  await addMelee(t, t.events, out);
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
      const top = await getTop4(event.id);
      if (top.length) out.standings.push(standingsRow(t, event, top));
    }
    if (OFFWEEK_SINGLES_RE.test(event.name) && !HOUSE_RULES_RE.test(event.name)) out.offChars.push(await charRow(t, event));
  }
  const main = offWeekMain(events);
  if (main) out.offStandings.push(standingsRow(t, main, await getTop4(main.id)));
  out.offNights.push(night);
  out.offAttendance.push({ tournamentId: t.id, eventIds: counted.map((event) => event.id), events: counted.map((event) => event.name), entrants, meleeCheckedAt: Math.floor(Date.now() / 1000) });
  await addMelee(t, events, out);
  return true;
}

// a night of melee and nothing else. every bracket's top 4 and entrants, and the biggest one's sets
export async function scrapeMeleeNight(t, out) {
  const brackets = t.events.filter((event) => inGame(event, MELEE));
  if (!brackets.length) return false;
  out.nights.push(t);
  for (const event of brackets) {
    out.standings.push(standingsRow(t, event, await getTop4(event.id)));
    out.melee.push({ eventId: event.id, tournamentId: t.id, entrants: await getEntrants(event.id) });
  }
  out.chars.push(await charRow(t, biggest(brackets)));
  return true;
}
