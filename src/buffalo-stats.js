// public, per-bracket snapshots ship with the bot. no home addresses or Discord ids.
import { readFileSync, readdirSync } from 'node:fs';
import { escapeMarkdown } from 'discord.js';
import { t } from './i18n.js';

let records, known, active;
function load() {
  records ??= readdirSync(new URL('./buffalo/events/', import.meta.url)).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(`./buffalo/events/${f}`, import.meta.url), 'utf8')));
  return records;
}

const key = (text) => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function people() {
  if (known) return known;
  const all = new Map();
  for (const r of load()) for (const row of [...r.entrants, ...r.standings]) for (const p of row.players ?? []) {
    if (p.id != null) all.set(String(p.id), { ...p, id: String(p.id) });
  }
  known = [...all.values()];
  return known;
}

export function matchBuffaloPlayers(question, limit = 3) {
  const q = ` ${key(question)} `;
  const stats = /buffalo|716|record|attend|tournament|stats?|placement|nights?|titles?|look ?up|how (?:often|many)|won|who is|tell me about/i.test(question);
  return people().filter((p) => key(p.tag).length >= 3 && q.includes(` ${key(p.tag)} `))
    .filter((p) => stats || key(question) === key(p.tag))
    .filter((p) => key(p.tag).length >= 5 || /attend|often|won|win|record|stat|night|placement|rank|play|title/i.test(question))
    .sort((a, b) => b.tag.length - a.tag.length).slice(0, limit);
}

// recorded tournaments per player id, which ranks who a tag most likely means
function nightsById() {
  if (active) return active;
  active = new Map();
  for (const r of load()) for (const row of r.entrants) for (const p of row.players ?? []) {
    const id = String(p.id);
    if (!active.has(id)) active.set(id, new Set());
    active.get(id).add(String(r.tournament.id));
  }
  return active;
}

// a typo or two apart. short tags need an exact match, since two edits make anything a match
function near(a, b) {
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 2) return false;
  let prev = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1]));
    prev = row;
  }
  return prev[b.length] <= 2;
}

// saved tags people likely meant: the whole tag, part of it, a typo off, or inside what they typed, most active first
export function closestBuffaloPlayers(name, limit = 5) {
  const want = key(name).replaceAll(' ', '');
  if (want.length < 3) return [];
  const nights = nightsById();
  return people().map((p) => {
    const tag = key(p.tag).replaceAll(' ', '');
    const match = tag === want ? 0 : tag.includes(want) ? 1 : near(tag, want) ? 2 : tag.length >= 3 && want.includes(tag) ? 3 : null;
    return { p, match, nights: nights.get(p.id)?.size ?? 0 };
  }).filter((c) => c.match !== null)
    .sort((a, b) => a.match - b.match || b.nights - a.nights).slice(0, limit).map(({ p }) => playerStats(p));
}

export function buffaloTotals() {
  return { tournaments: new Set(load().map((r) => String(r.tournament.id))).size, players: people().length, events: load().length };
}

export function playerStats(player, archive = load()) {
  const nights = new Set(), titles = new Set();
  const games = new Set();
  let setWins = 0, setLosses = 0, gameWins = 0, gameLosses = 0, best = null, lastAt = 0;
  const is = (p) => String(p.id) === String(player.id);
  for (const r of archive) {
    if (!r.entrants.some((e) => e.players?.some(is)) && !r.standings.some((s) => s.players?.some(is))) continue;
    nights.add(String(r.tournament.id));
    if (r.event.videogame?.displayName) games.add(r.event.videogame.displayName);
    lastAt = Math.max(lastAt, r.tournament.startAt ?? 0);
    for (const s of r.standings.filter((s) => s.players?.some(is))) {
      if (s.placement > 0) best = Math.min(best ?? Infinity, s.placement);
      if (s.placement === 1 && r.sets.some((s) => !s.dq)) titles.add(String(r.event.id));
    }
    for (const s of r.sets) {
      if (s.dq) continue;
      const won = s.wPlayers.some(is), lost = s.lPlayers.some(is);
      if (!won && !lost) continue;
      if (won) setWins++;
      else setLosses++;
      if (s.wScore != null && s.lScore != null && s.wScore >= 0 && s.lScore >= 0) {
        gameWins += won ? s.wScore : s.lScore;
        gameLosses += won ? s.lScore : s.wScore;
      }
    }
  }
  return { ...player, nights: nights.size, titles: titles.size, best, setWins, setLosses, gameWins, gameLosses, lastAt, games: [...games] };
}

// a start.gg time as buffalo reads it, so nobody has to convert unix seconds
export const eastern = (seconds) => (seconds ? new Date(seconds * 1000).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'full', timeStyle: 'short' }) : undefined);

export function buffaloPlayerLine(player) {
  const p = playerStats(player);
  const url = p.slug ? ` https://www.start.gg/${p.slug}` : '';
  return t`${escapeMarkdown(p.tag ?? '?')}${url}: ${p.nights} recorded tournaments, ${p.titles} bracket wins, best placement ${p.best ?? '?'}; sets ${p.setWins}-${p.setLosses}; scored games ${p.gameWins}-${p.gameLosses}.`;
}

export function recentBuffaloTournaments(limit = 5) {
  const all = new Map(load().map((r) => [String(r.tournament.id), r.tournament]));
  return [...all.values()].sort((a, b) => b.startAt - a.startAt).slice(0, limit);
}

export function topBuffaloPlayers(limit = 5) {
  const nights = nightsById();
  return [...people()].sort((a, b) => (nights.get(b.id)?.size ?? 0) - (nights.get(a.id)?.size ?? 0))
    .slice(0, limit).map((p) => playerStats(p));
}

// the model can ask for a bounded, exact slice rather than guessing from a handful of totals.
export function buffaloContext({ player, gameId, since, until, tournament, opponent } = {}) {
  const rows = load().filter((r) => (!gameId || r.event.videogame?.id === gameId)
    && (!since || r.tournament.startAt >= since) && (!until || r.tournament.startAt < until)
    && (!tournament || key(r.tournament.name).includes(key(tournament))));
  const matches = player ? people().filter((p) => key(p.tag) === key(player) || p.id === String(player)) : [];
  if (player && !matches.length) {
    return { found: false, candidates: closestBuffaloPlayers(player), note: 'No exact saved tag. Candidates are the closest saved tags, most active first. Pick the likely person by game, activity and recency and say so, or search start.gg and the web for the tag.' };
  }
  const totals = { tournaments: new Set(rows.map((r) => String(r.tournament.id))).size, events: rows.length, completeEvents: rows.filter((r) => r.complete).length };
  if (!player) return { totals, recent: [...rows].sort((a, b) => b.tournament.startAt - a.tournament.startAt).slice(0, 10).map((r) => ({ tournament: r.tournament.name, event: r.event.name, entrants: r.event.numEntrants ?? r.entrants.length, date: r.tournament.startAt, day: eastern(r.tournament.startAt), source: `https://www.start.gg/${r.event.slug ?? r.tournament.slug}` })) };
  return {
    totals,
    players: matches.map((p) => {
      const stats = playerStats(p, rows);
      const sets = rows.flatMap((r) => r.sets.filter((s) => !s.dq && [...s.wPlayers, ...s.lPlayers].some((who) => String(who.id) === p.id)
        && (!opponent || [...s.wPlayers, ...s.lPlayers].some((who) => key(who.tag) === key(opponent))))
        .map((s) => ({ ...s, tournament: r.tournament.name, game: r.event.videogame, source: `https://www.start.gg/set/${s.id}` })));
      return { stats, sets: sets.slice(-20), matchingSets: sets.length };
    }),
    note: 'Recorded tournaments are appearances in saved entrant/standing lists, not proof of physical attendance. Partial brackets, guests and separate accounts may undercount people or results. No career-wide claims.',
  };
}
