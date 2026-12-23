// a fake start.gg for the series scripts, answering by what a request asks for
import { mockApi } from './startgg.js';
// this sets its own wait between requests as it loads, so it has to be here before that goes back to none
import '../../series/scrape/scrape.mjs';
import { setRequestGap } from '../../src/startgg/queue.js';

process.env.STARTGG_TOKEN = 'test-token';
setRequestGap(0);

export const ULT = { id: 1386, displayName: 'Ultimate' };
export const MELEE = { id: 1, displayName: 'Melee' };
export const NASB = { id: 39281, displayName: 'Nickelodeon All-Star Brawl' };

export const event = (id, name = 'Ultimate Singles', numEntrants = 12, videogame = ULT) => ({
  id, name, slug: `event/${id}`, numEntrants, videogame,
});
export const night = (id, startAt, events, more = {}) => ({
  id, name: `Night ${id}`, slug: `tournament/${id}`, startAt, numAttendees: 10, events, ...more,
});

// a solo entrant, or a team of these players
export const entrant = (...ids) => ({
  id: ids[0], name: `P${ids.join(' / ')}`, participants: ids.map((id) => ({ player: { id, gamerTag: `P${id}` } })),
});
export const placed = (...ids) => ids.map((id, i) => ({ placement: i + 1, entrant: entrant(id) }));
const slot = (id, value) => ({ entrant: entrant(id), standing: { stats: { score: { value } } } });
export const wonSet = (id, winner = 1, loser = 2) => ({ id, winnerId: winner, slots: [slot(winner, 2), slot(loser, 0)], games: [] });

const page = (nodes) => ({ pageInfo: { totalPages: 1 }, nodes });
// each kind of request, by text only it has, and the shape its answer comes back in
const KINDS = {
  found: ['tournaments(query', (nodes) => ({ tournaments: page(nodes) })],
  tournament: ['numAttendees', (tournament) => ({ tournament })],
  events: ['tournament(id', (events) => ({ tournament: { events } })],
  standings: ['standings(', (nodes) => ({ event: { standings: { nodes } } })],
  entrants: ['entrants(', (nodes) => ({ event: { entrants: page(nodes) } })],
  sets: ['sets(', (nodes) => ({ event: { sets: page(nodes) } })],
  characters: ['videogame(id', (characters) => ({ videogame: { characters } })],
};

// answers has a function for each kind of request a test expects, given the id asked about and every variable, and any other
// kind fails. gives back what was asked, like 'standings 12'
export function fakeSeries(answers) {
  const asked = [];
  mockApi(({ query, variables }) => {
    const [kind, [, reply]] = Object.entries(KINDS).find(([, [text]]) => query.includes(text)) ?? ['other', []];
    asked.push(variables?.id === undefined ? kind : `${kind} ${variables.id}`);
    if (!answers[kind]) throw new Error(`no fake for ${query.slice(0, 70)}`);
    return reply(answers[kind](variables?.id, variables));
  });
  return asked;
}

// keeps a script's log out of the test's own, and gives back what it said
export function quiet(t) {
  const said = [];
  const say = (...line) => said.push(line.map((each) => each?.message ?? each).join(' '));
  t.mock.method(console, 'log', say);
  t.mock.method(console, 'error', say);
  return said;
}
