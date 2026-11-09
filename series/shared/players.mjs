// account links and owner-confirmed guest ids are shared by every view and the hub
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aliasMap } from './compute.mjs';
import { loadDqNights } from './no-shows.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export function loadPlayerAliases(root = ROOT) {
  const registry = JSON.parse(readFileSync(path.join(root, 'series/series.json'), 'utf8'));
  const profiles = {};
  for (const series of Object.values(registry)) {
    const file = path.join(root, series.researchDir, 'player-slugs.json');
    if (!existsSync(file)) continue;
    for (const [id, slug] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) {
      // an older guest lookup in another series must not erase a saved account
      if (/^\d+$/.test(id) && (slug === null || (typeof slug === 'string' && /^user\/[^/\s]+$/.test(slug)))) {
        if (slug || profiles[id] === undefined) profiles[id] = slug;
      }
    }
  }
  const confirmed = JSON.parse(readFileSync(path.join(root, 'series/player-aliases.json'), 'utf8'));
  const merged = aliasMap(profiles, Object.values(confirmed));
  // start.gg only keeps an account's current tag, so a name someone went by for a while is only in the brackets they
  // entered under it. player-shown-aliases.json lists what their Aliases cell says, by the same name as their group
  const shownFile = path.join(root, 'series/player-shown-aliases.json');
  const shown = existsSync(shownFile) ? JSON.parse(readFileSync(shownFile, 'utf8')) : {};
  const shownAliases = new Map(Object.entries(shown).map(([name, names]) => {
    const first = String(confirmed[name][0]);
    return [merged.folded.get(first) ?? first, names];
  }));
  return { ...merged, profiles, shownAliases };
}

// start.gg's name for an account that's gone, and what TOs type when they don't know, say nothing about who it was
const PLACEHOLDER = /^(deleteduser|guest|anonymous|unknown|tbd|bye)$/;
const nameKey = (tag) => String(tag ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// a guest a TO typed in has no account and gets a new player id nearly every time, so one regular read as dozens of
// first-timers. the same name in the same series is almost always the same person, so guests fold together, or into
// the account with that name. it's a best guess, which is why the count shows a ~. two ids in one bracket are two
// people, and two real accounts with one name stay apart, since nothing says they're the same person
export function guessGuests(series, { folded = new Map(), ghostsOf = new Map(), profiles = {} } = {}) {
  const rootOf = (id) => folded.get(String(id)) ?? String(id);
  const hasAccount = (id) => Boolean(profiles[id]) || (ghostsOf.get(id) ?? []).some((ghost) => profiles[ghost]);
  // a group the owner confirmed already has its people, so others can join it but it never moves
  const anchored = (person) => hasAccount(person.id) || ghostsOf.has(person.id);
  const isGuest = (person) => profiles[person.id] === null && !anchored(person);
  const guessed = new Map();
  for (const rows of series) {
    const people = new Map();
    for (const row of rows) for (const entry of row.entrants ?? row.standings ?? []) for (const p of entry.players ?? []) {
      if (p.id == null) continue;
      const id = rootOf(p.id);
      if (!people.has(id)) people.set(id, { id, names: new Set(), brackets: new Set() });
      const person = people.get(id);
      // start.gg only keeps an account's current tag, so the names it entered brackets under say who it's been.
      // a team's name is both players', so it says nothing
      const typed = entry.players.length === 1 ? entry.name?.split('|').pop() : null;
      for (const name of [p.tag ?? entry.name, typed]) {
        const key = nameKey(name);
        if (key && !PLACEHOLDER.test(key)) person.names.add(key);
      }
      // an off week's pooled list covers the whole night, so it can't say two ids were two people
      if (row.eventId != null) person.brackets.add(String(row.eventId));
    }
    const sharing = new Map();
    for (const person of people.values()) for (const key of person.names) {
      if (!sharing.has(key)) sharing.set(key, []);
      sharing.get(key).push(person);
    }
    for (const group of sharing.values()) {
      if (group.length < 2) continue;
      // the account they played most on first, then oldest guest first, so a merged person keeps a stable id
      const homes = group.filter(anchored).sort((a, b) => b.brackets.size - a.brackets.size || Number(a.id) - Number(b.id))
        .map((person) => ({ id: person.id, brackets: new Set(person.brackets) }));
      for (const guest of group.filter(isGuest).sort((a, b) => Number(a.id) - Number(b.id))) {
        if (guessed.has(guest.id)) continue;
        const home = homes.find((each) => ![...guest.brackets].some((bracket) => each.brackets.has(bracket)));
        if (!home) homes.push({ id: guest.id, brackets: new Set(guest.brackets) });
        else {
          guessed.set(guest.id, home.id);
          for (const bracket of guest.brackets) home.brackets.add(bracket);
        }
      }
    }
  }
  return guessed;
}

// every saved list that names players, for one series
export function savedLists(dir) {
  const read = (file) => {
    if (!existsSync(file)) return [];
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(saved) ? saved : saved.events ?? [];
  };
  const lists = ['attendance-ultimate.json', 'attendance-melee.json', 'attendance-offweek.json', 'attendance-side.json', 'standings.json', 'offweek-standings.json'];
  return [
    ...['', 'pre-rebrand', 'melee', 'one-offs', 'sf6', 'rivals'].flatMap((folder) => lists.flatMap((file) => read(path.join(dir, folder, file)))),
    ...read(path.join(dir, 'misc-standings.json')), ...read(path.join(dir, 'doubles.json')),
  ];
}

// the ids the pages count people by: the certain merges above plus the guesses. ghostsOf stays the certain ones, since
// it's what offers a choice of start.gg accounts, and a guest has no account to choose
export function loadPlayerIdentities(root = ROOT) {
  const aliases = loadPlayerAliases(root);
  const registry = JSON.parse(readFileSync(path.join(root, 'series/series.json'), 'utf8'));
  const lists = Object.values(registry).map((series) => savedLists(path.join(root, series.researchDir)));
  const guessed = guessGuests(lists, aliases);
  const folded = new Map([...aliases.folded, ...guessed]);
  const dqNights = loadDqNights(root, Object.values(registry).map((series) => path.join(root, series.researchDir)), folded);
  return { ...aliases, guessed, mainProfiles: mainAccounts(lists, aliases), folded, dqNights };
}

// a merge keeps the oldest id, which is often an account someone used once. their name links to the one they use most
function mainAccounts(series, { ghostsOf = new Map(), profiles = {} }) {
  const entries = new Map();
  for (const rows of series) for (const row of rows) for (const entry of row.entrants ?? row.standings ?? []) for (const p of entry.players ?? []) {
    if (p.id != null) entries.set(String(p.id), (entries.get(String(p.id)) ?? 0) + 1);
  }
  const main = new Map();
  for (const [kept, ghosts] of ghostsOf) {
    const [best] = [kept, ...ghosts].filter((id) => profiles[id]).sort((a, b) => (entries.get(b) ?? 0) - (entries.get(a) ?? 0) || Number(a) - Number(b));
    if (best) main.set(kept, profiles[best]);
  }
  return main;
}
