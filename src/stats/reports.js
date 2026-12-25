import { singles } from '../startgg/index.js';
import { DAY } from '../time.js';

export const DEFAULT_RECAP_SCHEDULE = { recapDay: 0, recapTime: '21:00', timezone: 'America/New_York' };
// Upcoming this week goes out on its own schedule, in the same timezone. by default when the recap does, like it used to
export const DEFAULT_UPCOMING_SCHEDULE = { upcomingDay: 0, upcomingTime: '21:00' };

// since counts and until doesn't, so a set right on the line lands in one period, not both
export function periodSummary(player, sets, events, since, until) {
  const inside = (at) => at >= since && at < until;
  const played = singles(sets.filter((set) => inside(set.completedAt)), player).filter(({ set }) => set.winnerId);
  const finishes = events.filter(({ event, dq }) => !dq && inside(event.startAt));
  const games = new Map();
  function gameFor(event) {
    const game = event.videogame?.displayName ?? 'Other';
    if (!games.has(game)) games.set(game, { game, wins: 0, losses: 0, played: [], events: [] });
    return games.get(game);
  }
  for (const result of played) {
    const game = gameFor(result.set.event);
    game[result.won ? 'wins' : 'losses']++;
    game.played.push(result);
  }
  for (const finish of finishes) gameFor(finish.event).events.push(finish);
  return { played, finishes, games: [...games.values()] };
}

// a timezone's clock: parts is what it reads at a unix time, and at is the unix time it reads wall, which is that
// reading as if it were UTC
function clock(timezone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
  });
  const parts = (at) => Object.fromEntries(formatter.formatToParts(at * 1000)
    .filter(({ type }) => type !== 'literal').map(({ type, value }) => [type, Number(value)]));
  const wallAt = (at) => {
    const p = parts(at);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000;
  };
  function at(wall) {
    const candidates = [wall - DAY, wall + DAY].map((sample) => wall - (wallAt(sample) - sample));
    const exact = candidates.filter((time) => wallAt(time) === wall);
    // a time that happens twice when the clocks go back uses the first one,
    // and one that gets skipped when they go forward moves up by the jump
    return exact.length ? Math.min(...exact) : Math.max(...candidates);
  }
  return { parts, at };
}

// what /wrapped can cover
export const PERIODS = { month: 'This month', 'last-month': 'Last month', year: 'This year', 'last-year': 'Last year' };

// one of those, or today, as unix seconds from midnight to midnight in the server's timezone
export function periodRange(period, timezone = DEFAULT_RECAP_SCHEDULE.timezone, now = Date.now() / 1000) {
  const { parts, at } = clock(timezone);
  const { year, month, day } = parts(now);
  const midnight = (...date) => at(Date.UTC(...date) / 1000);
  const [since, until] = {
    today: () => [midnight(year, month - 1, day), midnight(year, month - 1, day + 1)],
    month: () => [midnight(year, month - 1, 1), midnight(year, month, 1)],
    'last-month': () => [midnight(year, month - 2, 1), midnight(year, month - 1, 1)],
    year: () => [midnight(year, 0, 1), midnight(year + 1, 0, 1)],
    'last-year': () => [midnight(year - 1, 0, 1), midnight(year, 0, 1)],
  }[period]();
  return { since, until };
}

// the year /wrapped is wrapping up, as one of those periods, or null outside december 16 through january 31
export function wrappedYear(timezone, now = Date.now() / 1000) {
  const { month, day } = clock(timezone).parts(now);
  if (month === 1) return 'last-year';
  return month === 12 && day >= 16 ? 'year' : null;
}

// the week that ended at the latest recap time, going by the clock in the recap's timezone so
// daylight saving doesn't shift it. null if that was over a day ago, too late to send
export function weeklyPeriod(now = Date.now() / 1000, schedule = {}) {
  const { recapDay, recapTime, timezone } = { ...DEFAULT_RECAP_SCHEDULE, ...schedule };
  const { parts, at } = clock(timezone);
  const local = parts(now);
  const weekday = new Date(Date.UTC(local.year, local.month - 1, local.day)).getUTCDay();
  const [hour, minute] = recapTime.split(':').map(Number);
  function boundary(weeksAgo) {
    const daysAgo = (weekday - recapDay + 7) % 7 + weeksAgo * 7;
    return at(Date.UTC(local.year, local.month - 1, local.day - daysAgo, hour, minute) / 1000);
  }
  const weeksAgo = boundary(0) > now ? 1 : 0;
  const until = boundary(weeksAgo);
  if (now - until >= DAY) return null;
  return { since: boundary(weeksAgo + 1), until, next: boundary(weeksAgo - 1) };
}
