import { buffaloContext, eastern } from '../buffalo/stats.js';
import { eventHistory } from '../commands/history.js';
import { commandsOn } from '../message-settings.js';
import {
  attendeesHidden, findUpcomingTournaments, getParticipants, getPlayer, getPlayerById, getRegistration, getSetHistory, getTopEight,
  startggUrl,
} from '../startgg/index.js';
import { youtubeTranscript } from './youtube-transcript.js';

// what the Smash helper can look up. all of it is read-only

// start.gg ids of the smash games the local archive has: ultimate, melee, project+, smash 4 on wii u and 3ds, 64,
// rivals and rivals ii. upcoming searches default to these so nearby fighting game events stay out
const SMASH_GAMES = [1386, 1, 33602, 3, 29, 4, 24, 53945];

async function tournament({ slug }) {
  if (typeof slug !== 'string' || !/^tournament\/[a-zA-Z0-9_-]{1,130}$/.test(slug)) {
    return { error: 'Use a tournament/slug from its official start.gg link.' };
  }
  const found = await getRegistration(slug);
  if (!found) return { found: false };
  const { id, name, startAt, numAttendees, events = [] } = found;
  // a big tournament's list is many requests and no use in an answer. tags only: participants carry discord ids
  const tags = numAttendees > 200 ? null : (await getParticipants(id)).map((participant) => participant.tag);
  const results = startAt <= Date.now() / 1000 && events.length ? await getTopEight(events.map((event) => event.id)) : new Map();
  const topEight = ({ done, standings }) => ({
    finished: done, top8: standings.map(({ placement, name: tag }) => ({ placement, tag })),
  });
  return {
    name, starts: eastern(startAt), ends: eastern(found.endAt), registrationCloses: eastern(found.registrationClosesAt),
    isRegistrationOpen: found.isRegistrationOpen, venueName: found.venueName, venueAddress: found.venueAddress, isOnline: found.isOnline,
    attendees: numAttendees, registered: tags && (attendeesHidden(found, tags) ? 'hidden by the organizer' : tags),
    events: events.map((event) => ({
      name: event.name, link: startggUrl(event.slug), ...(results.has(event.id) && topEight(results.get(event.id))),
    })),
    register: startggUrl(`${slug}/register`),
  };
}

async function upcomingTournaments({ name, gameId } = {}, question) {
  const badName = name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 80);
  if (badName || (gameId !== undefined && !Number.isInteger(gameId))) {
    return { error: 'Use a tournament name up to 80 characters and a numeric start.gg game id.' };
  }
  const upstate = /\bupstate\s+(?:ny|new york)\b/i.test(question);
  const title = /^(?:super\s*)?(?:majors?|regionals?)$/i.test(name?.trim()) ? undefined : name?.trim();
  if (!title && !upstate && !commandsOn('data')) return { error: 'This needs a tournament or series name here. For a city or a region, use web_search.' };
  const gameIds = gameId ? [gameId] : SMASH_GAMES;
  const found = await findUpcomingTournaments({ name: title, addrState: upstate ? 'NY' : undefined, gameIds });
  let scope = 'Upcoming Smash tournaments within 60 miles of Buffalo. Check other regions and tiers with web_search.';
  if (title) scope = 'Upcoming start.gg tournaments whose name matches, anywhere.';
  if (upstate) scope = 'First page for New York State. Check the city is upstate. Verify tournament tiers and dates with web_search.';
  return {
    scope,
    tournaments: found.map((each) => ({
      name: each.name, slug: each.slug, starts: eastern(each.startAt), city: each.city, state: each.addrState, venue: each.venueName,
      online: each.isOnline, organizer: each.owner?.player?.gamerTag, registrationOpen: each.isRegistrationOpen,
      registrationCloses: eastern(each.registrationClosesAt), attendees: each.numAttendees,
      events: (each.events ?? []).map((event) => ({ name: event.name, game: event.videogame?.displayName, entrants: event.numEntrants })),
      link: startggUrl(each.slug),
    })),
  };
}

// every singles event they finished that fits, counted by game
async function placementsOf(userId, { gameId, since, until }) {
  const events = (await eventHistory(userId)).filter(({ event }) => (!gameId || event.videogame?.id === gameId)
    && (!since || event.startAt >= since) && (!until || event.startAt < until));
  const byGame = [...Map.groupBy(events, ({ event }) => event.videogame?.id).values()].map((rows) => ({
    game: rows[0].event.videogame, events: rows.length, titles: rows.filter(({ dq, placement }) => !dq && placement === 1).length,
  }));
  return {
    total: events.length, byGame, latest: events.slice(0, 20),
    scope: 'All finished singles events returned by start.gg for this account; separate accounts and doubles are not included.',
  };
}

async function player({ profile, page = 1, event_history: withEvents, ...filters }) {
  if (typeof profile !== 'string' || !/^(?:user\/[a-zA-Z0-9_-]{1,80}|\d{1,15})$/.test(profile)) {
    return { error: 'Use a start.gg user/ profile slug or numeric player id.' };
  }
  if (!Number.isInteger(page) || page < 1 || page > 50) return { error: 'History page must be between 1 and 50.' };
  const found = /^\d+$/.test(profile) ? await getPlayerById(profile) : await getPlayer(profile);
  if (!found) return { found: false };
  const history = await getSetHistory(found.playerId, page);
  const placements = withEvents ? await placementsOf(found.userId, filters) : undefined;
  // Discord connections are used internally for linking, never supplied to the AI.
  return { tag: found.tag, playerId: found.playerId, url: startggUrl(found.slug), page, history, placements };
}

// each tool by the name claude calls it by: what it's told, what it can send, and the lookup itself
const LOOKUPS = {
  buffalo_stats: {
    description: 'Query recorded western NY brackets. Times are Unix seconds. Set player to a precise tag or numeric player id; omit for tournament totals. Partial records are labelled.',
    properties: {
      player: { type: 'string' }, opponent: { type: 'string' }, tournament: { type: 'string' },
      gameId: { type: 'integer' }, since: { type: 'integer' }, until: { type: 'integer' },
    },
    run: buffaloContext,
  },
  startgg_player: {
    description: 'Live public profile and a page of up to 40 singles sets across games; totalPages marks what remains. event_history adds all finished singles placements, grouped by game, with latest 20 matching events. No career-wide set record from one page.',
    properties: {
      profile: { type: 'string', maxLength: 100 }, page: { type: 'integer', minimum: 1, maximum: 50 },
      event_history: { type: 'boolean' }, gameId: { type: 'integer' }, since: { type: 'integer' }, until: { type: 'integer' },
    },
    required: ['profile'],
    run: player,
  },
  startgg_tournament: {
    description: 'Look up a tournament on start.gg: dates, venue, registration, who is registered, and each started bracket\'s top 8. Pass its tournament/slug, not a name.',
    properties: { slug: { type: 'string', maxLength: 150 } },
    required: ['slug'],
    run: tournament,
  },
  upcoming_tournaments: {
    description: 'Upcoming start.gg events by series name or near Buffalo. Use web_search for tournament tiers. Only pass a real title as name. gameId narrows to one game.',
    properties: { name: { type: 'string', maxLength: 80 }, gameId: { type: 'integer' } },
    run: upcomingTournaments,
  },
  youtube_transcript: {
    description: 'Read public YouTube captions with timestamp links. Search for a relevant guide first or use the supplied video link. from continues a long transcript at nextFrom. No transcript means no claim to having read it.',
    properties: {
      video: { type: 'string', maxLength: 2048 }, from: { type: 'number', minimum: 0, maximum: 86400 },
      lang: { type: 'string', maxLength: 30 },
    },
    required: ['video'],
    run: ({ video, ...options }) => youtubeTranscript(video, options),
  },
};

export const TOOLS = [
  { type: 'web_search_20250305', name: 'web_search', max_uses: 5 },
  ...Object.entries(LOOKUPS).map(([name, { description, properties, required }]) => ({
    name, description, input_schema: { type: 'object', properties, required, additionalProperties: false },
  })),
];

// question is what the person asked, for the lookups that go by its wording
export async function lookUp({ name, input }, question) {
  return Object.hasOwn(LOOKUPS, name) ? LOOKUPS[name].run(input, question) : { error: 'Unknown read-only tool' };
}
