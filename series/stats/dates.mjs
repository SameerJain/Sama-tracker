// a night's date where it happened. a 7pm start is already the next day in utc, which showed 63 UB nights a day late
const BUFFALO_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

export const dstr = (ts) => BUFFALO_DATE.format(ts * 1000);
// start.gg's own date for a moment, which the scrapes' logs go by
export const utcDay = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
export const yearOf = (ts) => Number(dstr(ts).slice(0, 4));
export const monthOf = (ts) => Number(dstr(ts).slice(5, 7)) - 1;

// oldest first, and two on one date go by id
export const byStart = (a, b) => a.startAt - b.startAt;
export const byDate = (a, b) => byStart(a, b) || (a.id ?? a.eventId) - (b.id ?? b.eventId);

// rows as [period, rows] pairs, oldest first. periodOf says each row's year, semester or whatever a page splits by
export const byPeriod = (rows, periodOf) => [...Map.groupBy(rows, periodOf)].sort(([a], [b]) => (a < b ? -1 : 1));
