// what a build warns about in the saved data, for every series
import { entrantIds, standingId, standingTag, winnerOf } from './entrants.mjs';

// tags too short to say anything, like "AJ", are left alone
const isTelling = (tag) => tag.replace(/[^a-z0-9]/g, '').length > 2;

// the ids each tag was entered under, from [tag, id] pairs
function idsByTag(pairs) {
  const ids = {};
  for (const [tag, id] of pairs) if (tag) (ids[tag.toLowerCase()] ??= new Set()).add(id);
  return ids;
}
const sharedTags = (ids) => Object.entries(ids).filter(([tag, each]) => each.size > 1 && isTelling(tag))
  .map(([tag, each]) => ({ tag, on: `on ${each.size} ids (${[...each].join(', ')})` }));

function checkEvent(row, list) {
  const event = `event ${row.eventId} ${row.eventName}`;
  const winner = winnerOf(row);
  if (!winner) return [`${event}: no winner`];
  if (!list) return [];
  const checks = [];
  const entered = entrantIds(list);
  if (entered.size && !entered.has(standingId(winner))) checks.push(`winner ${standingTag(winner)} not in entrants (${event})`);
  if (list.entrants.length !== row.numEntrants) {
    checks.push(`event ${row.eventId}: entrant list ${list.entrants.length} vs reported ${row.numEntrants}`);
  }
  return checks;
}

// entrantsOf is how many entered an ultimate bracket at each tournament, by id
export function validateSeries({ standings, attendanceRows, tournaments, entrantsOf, mainEventRe }) {
  const placed = idsByTag(standings.flatMap((row) => row.standings.map((each) => [each.name || standingTag(each), standingId(each)])));
  const entered = idsByTag(attendanceRows.flatMap((row) => [...entrantIds(row)].map(([id, tag]) => [tag, id])));
  const listOf = new Map(attendanceRows.map((row) => [row.eventId, row]));
  return [
    ...sharedTags(placed).map(({ tag, on }) => `tag "${tag}" ${on}, maybe one person on two accounts`),
    ...sharedTags(entered).filter(({ tag }) => !placed[tag]).map(({ tag, on }) => `attendance tag "${tag}" ${on}`),
    ...standings.filter((row) => mainEventRe.test(row.eventName)).flatMap((row) => checkEvent(row, listOf.get(row.eventId))),
    ...tournaments.filter((t) => entrantsOf.get(t.id) > t.numAttendees)
      .map((t) => `tournament ${t.id} ${t.name}: ${entrantsOf.get(t.id)} ult entrants > ${t.numAttendees} attendees`),
  ];
}
