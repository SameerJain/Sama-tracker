// one series' scrape for the refresh: finds what's new, sorts each night into where it's kept, does the recent ones again and
// saves it all
import path from 'node:path';
import { DAY } from '../../src/time.js';
import { OFFWEEK_SINGLES_RE } from '../shared/brackets.mjs';
import { utcDay } from '../stats/dates.mjs';
import { isNamed, kindOf, searchSeries } from './discover.mjs';
import { openMisc } from './misc-brackets.mjs';
import { addNights, dropNight, noNights, readNights, saveNights } from './night-files.mjs';
import { addOffWeek, scrapeMeleeNight, scrapeOneOff, scrapeSeriesNight } from './nights.mjs';
import { isSmash } from './rows.mjs';
import { getEvents, getTournament } from './scrape.mjs';

const SCAN_DAYS = 21;

const hasSmash = (night) => (night.events ?? []).some(isSmash);
// start.gg's answer now over what was saved, which stands where the answer has no brackets
const latest = (saved, answer) => ({ ...saved, ...answer, events: answer.events?.length ? answer.events : saved.events ?? [] });

// where a series' nights are kept. fresh holds this run's on and off weeks until they're added to the saved ones. casual
// one-offs, nights of nothing but melee and side brackets of other games stay apart, for a series that has them
function openSeries(dir, cfg, nowSec) {
  const fresh = noNights();
  const oneOffs = cfg.oneOffNameRe ? readNights(path.join(dir, 'one-offs')) : noNights();
  const melees = cfg.meleeNameRe ? readNights(path.join(dir, 'melee')) : noNights();
  const misc = cfg.oneOffNameRe ? openMisc(dir, nowSec) : { nights: [], capture: async () => {} };

  // each is false when a night of that kind had nothing to save
  const scrape = {
    'on week': async (night) => {
      await misc.capture(night);
      await scrapeSeriesNight(night, cfg, fresh);
      return true;
    },
    'off week': async (night) => {
      await misc.capture(night);
      const counted = await addOffWeek(night, fresh, (event) => OFFWEEK_SINGLES_RE.test(event.name));
      if (counted) fresh.offNights.push(night);
      return counted;
    },
    'one-off': (night) => scrapeOneOff(night, oneOffs),
    melee: (night) => scrapeMeleeNight(night, melees),
    'miscellaneous NASB': async (night) => {
      await misc.capture(night);
      return true;
    },
  };

  function save(found) {
    addNights(dir, fresh, found);
    if (cfg.oneOffNameRe) saveNights(path.join(dir, 'one-offs'), oneOffs);
    if (cfg.meleeNameRe) saveNights(path.join(dir, 'melee'), melees);
  }
  return { saved: readNights(dir), fresh, oneOffs, melees, misc, scrape, save };
}

// TOs fix results after the night, and the scan reaches a day ahead, so it can save a night before it runs, with the entrants
// registered by then. so recent nights get everything about them again. one that's gone from start.gg keeps what was saved
async function recheck({ saved, oneOffs, melees, scrape }, isRecent) {
  let refreshed = 0;
  for (const [kind, nights] of [['on week', saved.nights], ['off week', saved.offNights]]) {
    for (const night of nights.filter(isRecent)) {
      const answer = await getTournament(night.id);
      if (answer && await scrape[kind](latest(night, answer))) refreshed++;
    }
  }
  for (const [kind, apart] of [['one-off', oneOffs], ['melee', melees]]) {
    for (const { id } of apart.nights.filter(isRecent)) {
      const answer = await getTournament(id);
      // no brackets in the answer would drop the night and put nothing back
      if (!answer?.events?.length) continue;
      dropNight(apart, id);
      await scrape[kind](answer);
      refreshed++;
    }
  }
  return refreshed;
}

export async function scrapeSeries(slug, dir, cfg, { dryRun, lastRunMs, nowSec }) {
  const series = openSeries(dir, cfg, nowSec);
  const { saved, fresh, oneOffs, melees, misc, scrape } = series;
  // back to the last run, less a day, so a long outage loses nothing
  const after = Math.min(nowSec - SCAN_DAYS * DAY, lastRunMs ? Math.floor(lastRunMs / 1000) - DAY : Infinity);
  const isRecent = (night) => night.startAt >= nowSec - cfg.recheckDays * DAY;
  const logRecheck = () => {
    console.log(`[${slug}] recheck: ${saved.nights.filter(isRecent).length} tournaments in last ${cfg.recheckDays}d`);
  };

  console.log(`[${slug}] discover: NY scan since ${utcDay(after)}`);
  if (dryRun) {
    console.log(`[${slug}] candidates: 0 (dry run, skipped scan)`);
    logRecheck();
    return { newTournaments: 0, refreshed: 0 };
  }

  let newTournaments = 0;
  const sortNight = async (night) => {
    const kind = kindOf(night, cfg);
    if (!kind) console.log('  skipped, no Ultimate or Melee:', night.name);
    else if (await scrape[kind](night)) {
      newTournaments++;
      console.log('  +', utcDay(night.startAt), night.id, night.name, `(${kind})`);
    }
  };

  // a night saved for another game's side bracket alone gets looked at again, in case it has a Smash one now
  const miscOnly = misc.nights.filter((night) => !hasSmash(night));
  const known = new Set([...saved.nights, ...saved.offNights, ...oneOffs.nights, ...melees.nights, ...miscOnly].map(({ id }) => id));
  const found = (await searchSeries(cfg, after, nowSec + DAY)).filter((tournament) => !known.has(tournament.id));
  console.log(`[${slug}] candidates: ${found.length}`);
  for (const tournament of found) await sortNight({ ...tournament, events: await getEvents(tournament.id) });

  logRecheck();
  for (const night of miscOnly.filter(isRecent)) {
    const answer = await getTournament(night.id);
    if (!answer) continue;
    const now = { ...night, ...answer };
    await misc.capture(now);
    if (hasSmash(now)) await sortNight(now);
  }
  const refreshed = await recheck(series, isRecent);

  series.save(found.filter((tournament) => isNamed(tournament, cfg.discover.nameRe) && !isNamed(tournament, cfg.oneOffNameRe)));

  const scraped = [...fresh.nights, ...fresh.offNights, ...oneOffs.nights, ...melees.nights];
  return { newTournaments, refreshed, recentIds: new Set(scraped.filter(isRecent).map(({ id }) => String(id))) };
}
