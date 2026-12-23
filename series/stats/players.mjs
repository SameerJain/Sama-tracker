// who is who. account links and owner-confirmed guest ids are shared by every view and the hub
import path from 'node:path';
import { everySeries, readFolders, readJSON, ROOT } from '../shared/files.mjs';
import { listedPlayers } from './entrants.mjs';
import { ENTRANT_FILES, loadDqNights, STANDINGS_FILES } from './no-shows.mjs';

export const isProfileSlug = (slug) => typeof slug === 'string' && /^user\/[^/\s]+$/.test(slug);
const oldestFirst = (a, b) => Number(a) - Number(b);

// names aren't proof of identity. join ids only by the same profile or a confirmed group, with the oldest id as the stable
// key even when a view contains only one of its aliases
export function aliasMap(profiles, confirmed) {
  const linked = Object.entries(profiles).filter(([, slug]) => slug);
  const accounts = Map.groupBy(linked, ([, slug]) => slug).values().map((ids) => ids.map(([id]) => id));
  const parents = new Map();
  const root = (id) => {
    if (!parents.has(id)) parents.set(id, id);
    if (parents.get(id) !== id) parents.set(id, root(parents.get(id)));
    return parents.get(id);
  };
  for (const group of [...accounts, ...confirmed]) for (const id of group) {
    const [kept, joined] = [root(String(group[0])), root(String(id))].sort(oldestFirst);
    parents.set(joined, kept);
  }
  const merged = [...parents.keys()].sort(oldestFirst).filter((id) => root(id) !== id);
  return { folded: new Map(merged.map((id) => [id, root(id)])), ghostsOf: Map.groupBy(merged, root) };
}

// each saved player id's profile link, or null for a guest start.gg has no account for
function savedProfiles(root) {
  const profiles = {};
  for (const { dir } of everySeries(root)) for (const [id, slug] of Object.entries(readJSON(path.join(dir, 'player-slugs.json'), {}))) {
    if (!/^\d+$/.test(id) || (slug !== null && !isProfileSlug(slug))) continue;
    // an older guest lookup in another series must not erase a saved account
    if (slug || profiles[id] === undefined) profiles[id] = slug;
  }
  return profiles;
}

export function loadPlayerAliases(root = ROOT) {
  const profiles = savedProfiles(root);
  const confirmed = readJSON(path.join(root, 'series/player-aliases.json'));
  const merged = aliasMap(profiles, Object.values(confirmed));
  // start.gg only keeps an account's current tag, so a name someone went by for a while is only in the brackets they
  // entered under it. player-shown-aliases.json lists what their Aliases cell says, by the same name as their group
  const shown = readJSON(path.join(root, 'series/player-shown-aliases.json'), {});
  const shownAliases = new Map(Object.entries(shown).map(([name, names]) => {
    const first = String(confirmed[name][0]);
    return [merged.folded.get(first) ?? first, names];
  }));
  return { ...merged, profiles, shownAliases };
}

// start.gg's name for an account that's gone, and what TOs type when they don't know, say nothing about who it was
const PLACEHOLDER = /^(deleteduser|guest|anonymous|unknown|tbd|bye)$/;
const nameKey = (tag) => String(tag ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// everyone on a series' lists, with the names they went by and the brackets they were in
function peopleIn(rows, folded) {
  const people = new Map();
  for (const { row, entry, player } of listedPlayers(rows)) {
    const id = folded.get(String(player.id)) ?? String(player.id);
    if (!people.has(id)) people.set(id, { id, names: new Set(), brackets: new Set() });
    const person = people.get(id);
    // start.gg only keeps an account's current tag, so the names it entered brackets under say who it's been. a team's name
    // is both players', so it says nothing
    const typed = entry.players.length === 1 ? entry.name?.split('|').pop() : null;
    for (const name of [player.tag ?? entry.name, typed].map(nameKey)) if (name && !PLACEHOLDER.test(name)) person.names.add(name);
    // an off week's pooled list covers the whole night, so it can't say two ids were two people
    if (row.eventId != null) person.brackets.add(String(row.eventId));
  }
  return [...people.values()];
}

// a guest a TO typed in has no account and gets a new player id nearly every time, so one regular read as dozens of
// first-timers. the same name in the same series is almost always the same person, so guests fold together, or into the
// account with that name. it's a best guess, which is why the count shows a ~. two ids in one bracket are two people, and
// two real accounts with one name stay apart, since nothing says they're the same person
export function guessGuests(series, { folded = new Map(), ghostsOf = new Map(), profiles }) {
  const hasAccount = ({ id }) => [id, ...(ghostsOf.get(id) ?? [])].some((each) => profiles[each]);
  // a group the owner confirmed already has its people, so others can join it but it never moves
  const isAnchored = (person) => hasAccount(person) || ghostsOf.has(person.id);
  const isGuest = (person) => profiles[person.id] === null && !isAnchored(person);
  const guessed = new Map();
  for (const rows of series) {
    const named = peopleIn(rows, folded).flatMap((person) => [...person.names].map((name) => ({ name, person })));
    for (const sameName of Map.groupBy(named, (each) => each.name).values()) {
      const people = sameName.map((each) => each.person);
      // the account they played most on first, then oldest guest first, so a merged person keeps a stable id
      const homes = people.filter(isAnchored).sort((a, b) => b.brackets.size - a.brackets.size || oldestFirst(a.id, b.id))
        .map(({ id, brackets }) => ({ id, brackets: new Set(brackets) }));
      for (const guest of people.filter(isGuest).sort((a, b) => oldestFirst(a.id, b.id))) {
        if (guessed.has(guest.id)) continue;
        const home = homes.find((each) => each.brackets.isDisjointFrom(guest.brackets));
        if (home) {
          guessed.set(guest.id, home.id);
          for (const bracket of guest.brackets) home.brackets.add(bracket);
        } else homes.push({ id: guest.id, brackets: new Set(guest.brackets) });
      }
    }
  }
  return guessed;
}

// every saved list that names players, for one series
export const savedLists = (dir) => [
  ...readFolders(dir, [...ENTRANT_FILES, ...STANDINGS_FILES]),
  ...readJSON(path.join(dir, 'misc-standings.json'), []),
  ...readJSON(path.join(dir, 'doubles.json'), { events: [] }).events,
];

// the ids the pages count people by: the certain merges above plus the guesses. ghostsOf stays the certain ones, since it's
// what offers a choice of start.gg accounts, and a guest has no account to choose
export function loadPlayerIdentities(root = ROOT) {
  const aliases = loadPlayerAliases(root);
  const dirs = everySeries(root).map(({ dir }) => dir);
  const lists = dirs.map(savedLists);
  const guessed = guessGuests(lists, aliases);
  const folded = new Map([...aliases.folded, ...guessed]);
  return { ...aliases, guessed, mainProfiles: mainAccounts(lists, aliases), folded, dqNights: loadDqNights(root, dirs, folded) };
}

// a merge keeps the oldest id, which is often an account someone used once. their name links to the one they use most
function mainAccounts(series, { ghostsOf, profiles }) {
  const entries = new Map();
  for (const { player } of listedPlayers(series.flat())) entries.set(String(player.id), (entries.get(String(player.id)) ?? 0) + 1);
  const byUse = (a, b) => (entries.get(b) ?? 0) - (entries.get(a) ?? 0) || oldestFirst(a, b);
  const main = new Map();
  for (const [kept, ghosts] of ghostsOf) {
    const [best] = [kept, ...ghosts].filter((id) => profiles[id]).sort(byUse);
    if (best) main.set(kept, profiles[best]);
  }
  return main;
}
