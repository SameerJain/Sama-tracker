// someone DQed in one bracket may have played another that night whose sets nobody saved, like squad strike, a side bracket
// or another game, so this asks start.gg about those once each, and the refresh runs it for new nights. it only keeps who
// played and whether it was a DQ
// usage: node --env-file=.env series/backfill/no-shows.mjs
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DAY, secondsNow } from '../../src/time.js';
import { workThrough } from '../scrape/lookups.mjs';
import { getSetResults } from '../scrape/scrape.mjs';
import { everySeries, ROOT, writeAtomic } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { NO_SHOW_CHECKS, readChecks, savedActivity } from '../stats/no-shows.mjs';

// a night this recent can still be changing, so it waits
const SETTLED_SECONDS = 3 * DAY;
const SAVE_EVERY = 10;

// each bracket nobody has the sets of. an off week's list names its brackets, since those nights save no events list
function unsavedBrackets(activity, checks, now) {
  const startOf = new Map(activity.flatMap((each) => each.nights).map((t) => [String(t.id), t.startAt]));
  const known = new Set([...activity.flatMap((each) => each.setRows).map((row) => row.eventId), ...checks.checkedEvents].map(String));
  const todo = new Map();
  const add = (eventId, tournamentId) => {
    const at = startOf.get(String(tournamentId));
    if (eventId == null || at == null || at > now - SETTLED_SECONDS || known.has(String(eventId))) return;
    todo.set(String(eventId), { eventId, tournamentId });
  };
  for (const { nights, lists } of activity) {
    for (const t of nights) for (const e of t.events ?? []) if (e.numEntrants >= 2) add(e.id, t.id);
    for (const row of lists) for (const eventId of [row.eventId, ...(row.eventIds ?? [])]) add(eventId, row.tournamentId);
  }
  return [...todo.values()];
}

const idsOnly = (players = []) => players.map((p) => ({ id: p.id }));

export async function backfillNoShows(root = ROOT, { api = { getSetResults }, now = secondsNow() } = {}) {
  const activity = everySeries(root).map(({ dir }) => savedActivity(dir));
  const checks = readChecks(root);
  const brackets = unsavedBrackets(activity, checks, now);
  const file = path.join(root, NO_SHOW_CHECKS);
  mkdirSync(path.dirname(file), { recursive: true });
  const save = () => writeAtomic(file, JSON.stringify(checks));
  await workThrough(brackets, SAVE_EVERY, save, async ({ eventId, tournamentId }, count) => {
    const sets = (await api.getSetResults(eventId))
      .map((set) => ({ wPlayers: idsOnly(set.wPlayers), lPlayers: idsOnly(set.lPlayers), dq: Boolean(set.dq) }));
    if (sets.length) checks.setRows.push({ eventId, tournamentId, sets });
    checks.checkedEvents.push(eventId);
    if (count % SAVE_EVERY === 0) console.log(`no-show checks: ${count} of ${brackets.length} brackets`);
  });
  console.log(`no-show checks: ${brackets.length} brackets asked about, ${checks.checkedEvents.length} checked so far`);
  return brackets.length;
}

asScript(import.meta.url, () => backfillNoShows());
