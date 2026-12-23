// what the refresh's last runs did, kept in series/refresh-state.json, and when each series is due again
import { readJSON, writeJSON } from './files.mjs';

// the date a moment falls on in a time zone, as YYYY-MM-DD
const DATE = { year: 'numeric', month: '2-digit', day: '2-digit' };
const dateIn = (ms, timeZone) => new Intl.DateTimeFormat('en-CA', { ...DATE, timeZone }).format(ms);

// counts calendar days, not hours. a run that starts a few minutes later than the one two days before would be short of 48
// hours and slip a whole day. a failed run saves no lastRun, so the next tick tries it again
export function dueNow(cfg, lastRunMs, nowMs = Date.now()) {
  if (!lastRunMs) return { due: true, why: 'never ran' };
  const { everyDays, tz } = cfg.schedule;
  const last = dateIn(lastRunMs, tz);
  const days = Math.round((Date.parse(dateIn(nowMs, tz)) - Date.parse(last)) / 864e5);
  if (days >= everyDays) return { due: true, why: `last run ${last}, ${days} days ago` };
  return { due: false, why: `last run ${last}, every ${everyDays} days` };
}

// what the last runs did, by series. a broken file only costs a scrape that wasn't due, so it never stops a run
export function openState(file, dryRun) {
  let rows = {};
  try {
    rows = readJSON(file, {});
  } catch (err) {
    console.error('starting over on refresh-state.json:', err.message);
  }
  const save = (slug, row) => {
    rows[slug] = row;
    if (!dryRun) writeJSON(file, rows);
  };
  return {
    of: (slug) => rows[slug] ?? {},
    built: (slug, more) => save(slug, { ...rows[slug], ...more }),
    worked(slug, events) {
      const { failures, lastError, ...row } = rows[slug] ?? {};
      save(slug, { ...row, pendingDeploy: false, ...(events != null && { events }) });
    },
    failed(slug, err) {
      const failures = (rows[slug]?.failures ?? 0) + 1;
      save(slug, { ...rows[slug], failures, lastError: { at: Date.now(), message: err.message } });
      console.error(`[${slug}] failed, ${failures} in a row, trying again next tick:`, err);
    },
  };
}

export function printStatus(slugs, state) {
  const when = (ms) => (ms ? new Date(ms).toLocaleString('en-US', { timeZone: 'America/New_York' }) : 'never');
  for (const slug of slugs) {
    const { lastRun, events, pendingDeploy, failures, lastError } = state.of(slug);
    console.log(`${slug}: last run ${when(lastRun)}${events ? `, ${events} events live` : ''}${pendingDeploy ? ', DEPLOY PENDING' : ''}`);
    if (failures) console.log(`  ${failures} failed in a row, last at ${when(lastError?.at)}: ${lastError?.message}`);
  }
}
