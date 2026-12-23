import * as startgg from '../startgg/index.js';
import { flag, parseSince } from './shared.js';

// the verbose, melee, since and venue options the reports share, and what they do to the lists a report reads

// each report runs after its command's checks and the defer, so a button can run it again with the same
// players. these are the options it takes from the command
export const reportOptions = (interaction) => ({ verbose: flag(interaction, 'verbose'), melee: flag(interaction, 'melee') });

// since is unix seconds, venue offline, online or null for both, and sinceText the YYYY-MM-DD for
// buttons. error answers with what to type instead, before anything gets deferred
export function filterOptions(interaction) {
  const text = interaction.options.getString('since');
  const { since, error } = parseSince(text);
  if (error) return { error };
  const venue = interaction.options.getString('venue');
  return { since, sinceText: text?.trim() || null, venue: venue === 'offline' || venue === 'online' ? venue : null };
}

// the melee option's filter, the same for sets, standings, events and character sets
export const onlyMelee = (melee) => (list) => (melee ? list.filter(startgg.isMelee) : list);

// melee:True, or everything the report found was melee anyway. those reports get a Slippi ranked field
export function allMelee(melee, ...lists) {
  if (melee) return true;
  const found = lists.filter((list) => list?.length);
  return found.length > 0 && found.every((list) => list.every(startgg.isMelee));
}

// a report's melee, since and venue options, as one filter per kind of list it reads. since is null from the
// command and missing from the Apps menu, and both mean everything
export function scoped({ melee, since, venue }) {
  const only = onlyMelee(melee);
  const recent = (at) => !since || (at ?? 0) >= since;
  // anything with no isOnline stays out once venue is on
  const there = (event) => !venue || (event?.tournament?.isOnline ?? null) === (venue === 'online');
  const anyGame = (list) => (list ?? []).filter((set) => recent(set.completedAt) && there(set.event));
  return {
    only,
    filters: { since, venue },
    sets: (list) => anyGame(only(list)),
    // null stays null, so a failed event lookup still reads seeding from the sets themselves
    events: (list) => only(list)?.filter(({ event }) => recent(event?.startAt) && there(event)) ?? list,
    // character sets have no tournament to go by, so venue leaves them alone
    characters: (list) => only(list)?.filter((set) => recent(set.completedAt)) ?? list,
    // the odds pick their own game out of a history, so since and venue narrow it but melee doesn't
    anyGame,
  };
}
