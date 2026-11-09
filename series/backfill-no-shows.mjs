// someone DQed in one bracket may have played another that night whose sets nobody saved, like squad strike, a side bracket
// or another game, so this asks start.gg about those once each, and the refresh runs it for new nights. it only keeps who
// played and whether it was a DQ
// usage: node --env-file=.env series/backfill-no-shows.mjs
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getSetResults } from './shared/scrape.mjs';
import { NO_SHOW_CHECKS, readChecks, savedActivity } from './shared/no-shows.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
// a night this recent can still be changing, so it waits
const SETTLED_SECONDS = 3 * 86400;
const SAVE_EVERY = 10;
const idsOnly = (players = []) => players.map((p) => ({ id: p.id }));

// each bracket nobody has the sets of. an off week's list names its brackets, since those nights save no events list
export function unsavedBrackets(activity, checks, now) {
  const startOf = new Map(activity.flatMap((each) => each.nights).map((t) => [String(t.id), t.startAt]));
  const known = new Set([...activity.flatMap((each) => each.setRows).map((row) => String(row.eventId)), ...checks.checkedEvents.map(String)]);
  const todo = new Map();
  const add = (eventId, tournamentId) => {
    const at = startOf.get(String(tournamentId));
    if (eventId == null || at == null || at > now - SETTLED_SECONDS || known.has(String(eventId))) return;
    todo.set(String(eventId), { eventId, tournamentId });
  };
  for (const each of activity) {
    for (const t of each.nights) for (const e of t.events ?? []) if ((e.numEntrants ?? 0) >= 2) add(e.id, t.id);
    for (const row of each.lists) for (const eventId of [row.eventId, ...(row.eventIds ?? [])]) add(eventId, row.tournamentId);
  }
  return [...todo.values()];
}

export async function backfillNoShows(root = ROOT, { api = { getSetResults }, now = Math.floor(Date.now() / 1000), saveEvery = SAVE_EVERY } = {}) {
  const registry = JSON.parse(readFileSync(path.join(root, 'series/series.json'), 'utf8'));
  const activity = Object.values(registry).map((series) => savedActivity(path.join(root, series.researchDir)));
  const checks = readChecks(root);
  const brackets = unsavedBrackets(activity, checks, now);
  const file = path.join(root, NO_SHOW_CHECKS);
  const save = () => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(checks));
    renameSync(`${file}.tmp`, file);
  };
  for (const [i, { eventId, tournamentId }] of brackets.entries()) {
    const sets = await api.getSetResults(eventId);
    if (sets.length) checks.setRows.push({ eventId, tournamentId, sets: sets.map((set) => ({ wPlayers: idsOnly(set.wPlayers), lPlayers: idsOnly(set.lPlayers), dq: Boolean(set.dq) })) });
    checks.checkedEvents.push(eventId);
    if ((i + 1) % saveEvery === 0) {
      save();
      console.log(`no-show checks: ${i + 1} of ${brackets.length} brackets`);
    }
  }
  if (brackets.length) save();
  console.log(`no-show checks: ${brackets.length} brackets asked about, ${checks.checkedEvents.length} checked so far`);
  return brackets.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await backfillNoShows();
