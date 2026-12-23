// how a night gets scraped into the files it's saved as. the refresh and the UB backfill both go through here, so a night saves
// the same whichever found it. each of these takes a night with its events and the lists to add to, and is false when the night
// has nothing to save
import { MELEE, ULTIMATE } from '../../src/startgg/queue.js';
import { MAIN_BRACKET_RE, OFFWEEK_SINGLES_RE } from '../shared/brackets.mjs';
import {
  biggest, charRow, entrantsRow, inGame, isRedemption, isSideBracket, offWeekMain, savesSideResults, sideRow, standingsRow,
} from './rows.mjs';
import { getEntrants, getTop8 } from './scrape.mjs';

// everyone in a night's melee events, so melee players count toward attendance too. picked by game, not name, since TOs call
// them Melee Singles, Melee, Melee Stampede or an amateur bracket
async function addMelee(night, out) {
  for (const event of night.events) if (inGame(event, MELEE)) out.melee.push(await entrantsRow(night, event));
}

async function addSideBrackets(night, mainIds, out) {
  for (const event of night.events) if (isSideBracket(event, mainIds)) out.side.push(await sideRow(night, event));
}

const addStandings = async (night, event, rows) => rows.push(standingsRow(night, event, await getTop8(event.id)));

async function scrapeMainBracket(night, main, out) {
  out.nights.push(night);
  // side brackets of the time, like the Bull Pen, aren't shown. a night's main bracket always counts, since the online nights
  // of 2021 could be 4 people and still crowned someone
  for (const event of night.events) if (event === main || savesSideResults(event)) await addStandings(night, event, out.standings);
  out.attendance.push(await entrantsRow(night, main));
  out.chars.push(await charRow(night, main));
  await addMelee(night, out);
  await addSideBrackets(night, new Set([String(main.id)]), out);
}

const namedMain = (night) => night.events.find((event) => inGame(event, ULTIMATE) && MAIN_BRACKET_RE.test(event.name));

export async function scrapeOnWeek(night, out) {
  const main = namedMain(night);
  if (main) await scrapeMainBracket(night, main, out);
  return Boolean(main);
}

// another group's event at UB, saved like a night of the club's. they call their brackets all sorts of things
export async function scrapeOneOff(night, out) {
  const main = namedMain(night) ?? offWeekMain(night.events);
  if (main) await scrapeMainBracket(night, main, out);
  return Boolean(main);
}

// a numbered night as the series' own settings in series.json split it up
export async function scrapeSeriesNight(night, cfg, out) {
  const named = (patterns) => (event) => patterns.some((pattern) => new RegExp(pattern, 'i').test(event.name));
  const isMain = named([cfg.mainEventRe]), savesEntrants = named(cfg.entrantsEventsRes);
  out.nights.push(night);
  for (const event of night.events) {
    if (cfg.skipGames.includes(event.videogame?.displayName ?? '')) continue;
    const bigEnough = (event.numEntrants ?? 0) >= cfg.standingsMinEntrants;
    if (bigEnough || savesSideResults(event)) await addStandings(night, event, out.standings);
  }
  const mains = night.events.filter((event) => isMain(event) && savesEntrants(event));
  for (const event of mains) out.attendance.push(await entrantsRow(night, event));
  await addSideBrackets(night, new Set(mains.map((event) => String(event.id))), out);
  for (const event of night.events.filter(named(cfg.charEventsRes))) out.chars.push(await charRow(night, event));
  await addMelee(night, out);
}

// an off week keeps who was there, never its brackets' standings or character stats. a redemption bracket that reported results
// is the one exception, so its winner can join the redemption ranking, and its singles bracket's sets go in a file of their own
// for the rivalries. a night with no ultimate isn't one, since melee-only club nights stay out
export async function addOffWeek(night, out, isSingles) {
  const counted = night.events.filter((event) => inGame(event, ULTIMATE));
  if (!counted.length) return false;
  const entrants = [];
  for (const event of counted) {
    entrants.push(...await getEntrants(event.id));
    if (isRedemption(event)) {
      const top = await getTop8(event.id);
      if (top.length) out.standings.push(standingsRow(night, event, top));
    }
    if (isSingles(event)) out.offChars.push(await charRow(night, event));
  }
  // what its winner goes by on a page that counts off weeks in every card
  const main = offWeekMain(night.events);
  if (main) await addStandings(night, main, out.offStandings);
  await addMelee(night, out);
  out.offAttendance.push({
    tournamentId: night.id,
    eventIds: counted.map((event) => event.id),
    events: counted.map((event) => event.name),
    entrants,
    // tells the set backfill this night's melee is in
    meleeCheckedAt: Math.floor(Date.now() / 1000),
  });
  return true;
}

// a house-rule bracket can keep singles in its name, and stays out of the rivalries like the ones that don't
const isRealSingles = (event) => OFFWEEK_SINGLES_RE.test(event.name) && !/gentleman|anything/i.test(event.name);

export async function scrapeOffWeek({ events, ...night }, out) {
  const counted = await addOffWeek({ ...night, events }, out, isRealSingles);
  if (counted) out.offNights.push(night);
  return counted;
}

// a night of melee and nothing else. every bracket's top 8 and entrants, and the biggest one's sets
export async function scrapeMeleeNight(night, out) {
  const brackets = night.events.filter((event) => inGame(event, MELEE));
  if (!brackets.length) return false;
  out.nights.push(night);
  for (const event of brackets) {
    await addStandings(night, event, out.standings);
    out.melee.push(await entrantsRow(night, event));
  }
  out.chars.push(await charRow(night, biggest(brackets)));
  return true;
}
