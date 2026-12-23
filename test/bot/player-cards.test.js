import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeInteraction, replies } from '../helpers/interaction.js';
import { DAY, crewPlayer, descriptions, node, result } from '../helpers/fixtures.js';
import { mockApi } from '../helpers/startgg.js';
import { state } from '../../src/store.js';
import { handleCommand } from '../../src/commands/index.js';
import { BOARDS, RATE_SETS, findTournaments, leaderboard, upsets } from '../../src/buffalo/boards.js';
import { periodRange } from '../../src/stats/reports.js';
import { MELEE, ULTIMATE } from '../../src/startgg/index.js';
import * as embeds from '../../src/embeds/index.js';

const now = Math.floor(Date.now() / 1000);
const me = { ...crewPlayer, tag: 'Crew' };
// a finished event the way getEventHistory hands it back. start.gg's tournament has a name there and no slug
const entered = (tournament, bracket, startAt, placement, numEntrants, extra = {}) => ({
  placement, seed: 5, dq: false, ...extra,
  event: { name: bracket, slug: `tournament/${tournament}/event/${bracket}`, startAt, numEntrants, videogame: { id: ULTIMATE, displayName: 'Ultimate' }, tournament: { name: tournament } },
});
const against = (id, name, won, at, seeds = [5, 5]) => result(`${name}-${at}`, at, [10, 'Crew', seeds[0]], [id, name, seeds[1]], won, won ? [2, 1] : [0, 2]);
const several = (id, name, wins, losses, from) => Array.from({ length: wins + losses }, (_, i) => against(id, name, i < wins, from + i));
// newest first, like start.gg's
const newest = (sets) => sets.toSorted((a, b) => b.completedAt - a.completedAt);

test('wrapped counts a tournament once however many of its brackets they entered', () => {
  const events = [entered('weekly-2', 'singles', 300, 3, 40), entered('weekly-1', 'squad-strike', 210, 1, 12), entered('weekly-1', 'singles', 200, 9, 40), entered('weekly-1', 'solo', 190, 1, 1), entered('skipped', 'singles', 100, 33, 40, { dq: true })];
  const sets = newest([...several(20, 'Rival', 2, 1, 200), ...several(30, 'Wall', 0, 3, 220), against(40, 'Topseed', true, 300, [20, 1])]);
  const [card] = embeds.wrapped(me, events, sets, { what: '2026', players: {} }).map((each) => each.toJSON());
  assert.equal(card.title, 'Crew\'s 2026 Wrapped');
  assert.match(card.description, /\*\*Tournaments:\*\* 2\n/);
  assert.match(card.description, /\*\*Brackets won:\*\* 1\n/);
  assert.match(card.description, /\*\*Sets:\*\* 3-4 \(43%\)/);
  assert.match(card.description, /\*\*Bracket demon:\*\* \*\*Wall\*\*, who won 3 of 3/);
  assert.match(card.description, /\*\*Biggest upset:\*\* beat \*\*Topseed\*\*/);

  assert.match(descriptions(embeds.wrapped(me, [], [], { what: '2026', players: {} })), /Nothing finished on start\.gg in that time/);
});

test('milestones start from the oldest result and skip a DQ, a tiny top 8 and a win over nobody', () => {
  const events = [
    entered('big', 'singles', 500, 5, 64), entered('solo', 'singles', 400, 1, 1), entered('small', 'singles', 300, 7, 8),
    entered('first', 'singles', 200, 25, 40), entered('dq', 'singles', 100, 33, 40, { dq: true }),
  ];
  const sets = newest(several(20, 'Rival', 104, 0, 1000));
  const text = descriptions(embeds.milestones(me, events, sets));
  assert.match(text, /\*\*First event:\*\* \*\*25th\*\* of 40.*first/);
  assert.match(text, /\*\*First set win:\*\*.*<t:1000:d>/);
  assert.match(text, /\*\*First top 8:\*\* \*\*5th\*\* of 64/);
  assert.doesNotMatch(text, /First bracket win/);
  assert.match(text, /\*\*100th set win:\*\*.*<t:1099:d>/);
  assert.match(text, /146 more set wins to 250/);
  assert.match(descriptions(embeds.milestones(me, [], [])), /Nothing on start\.gg yet/);
});

test('rivals ranks closest by distance from even, and only calls someone tough if they\'re ahead', () => {
  const sets = newest([...several(20, 'Often', 9, 3, 100), ...several(30, 'Even', 3, 3, 200), ...several(40, 'Wall', 0, 5, 300), ...several(50, 'Twice', 1, 1, 400)]);
  const text = descriptions(embeds.rivals(me, sets, {}));
  const [, most, closest, toughest] = text.split('### ').map((part) => [...part.matchAll(/\*\*(\w+)\*\* \d/g)].map(([, name]) => name));
  assert.deepEqual(most, ['Often', 'Even', 'Wall', 'Twice']);
  // Twice is even too, but 2 sets aren't a rivalry
  assert.deepEqual(closest, ['Even', 'Often', 'Wall']);
  assert.deepEqual(toughest, ['Wall']);
  assert.match(descriptions(embeds.rivals(me, [], {})), /No finished singles sets/);
});

async function run(commandName, values) {
  const interaction = fakeInteraction(commandName, { values, user: 'me' });
  await handleCommand(interaction);
  return replies(interaction);
}

test('my-stats only asks start.gg for the last 90 days, and asking again reuses the answer', async () => {
  state.links = { me: { ...me, discordId: 'me' } };
  const asked = [];
  mockApi(({ query, variables }) => {
    asked.push(variables);
    if (query.includes('events(query:')) return { user: { events: { pageInfo: { totalPages: 1 }, nodes: [] } } };
    // start.gg goes by when a set was last edited, so an old one can come along
    if (query.includes('sets(')) return { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [node('new', now - DAY), node('edited', now - 200 * DAY)] } } };
    return { u0: { id: 1, tournaments: { nodes: [] } }, user: { tournaments: { nodes: [] } } };
  });
  const text = () => run('my-stats').then((replies) => descriptions(replies.at(-1).embeds));
  assert.match(await text(), /### Last 90 days\n\*\*Sets:\*\* 1-0/);
  const history = JSON.stringify(asked).match(/"(?:updatedAfter|since)":(\d+)/);
  assert.ok(history && Number(history[1]) >= now - 92 * DAY, JSON.stringify(asked));

  const before = asked.length;
  await text();
  assert.ok(asked.length - before <= 1, 'only who\'s registered where gets asked again');

  mockApi(({ query }) => (query.includes('events(query:') ? { user: { events: { pageInfo: { totalPages: 1 }, nodes: [] } } }
    : query.includes('sets(') ? { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } } : { u0: { id: 3, tournaments: { nodes: [] } } }));
  state.links = { me: { ...me, userId: 3, playerId: 33, discordId: 'me' } };
  assert.match(await text(), /Nothing on start\.gg in the last 90 days/);

  state.links = {};
  assert.match(JSON.stringify(await run('my-stats')), /Connect Discord on start\.gg/);
});

test('compare looks at the same 12 months for both unless it\'s given a date', async () => {
  const other = { ...me, userId: 2, playerId: 20, tag: 'Other', slug: 'user/other' };
  state.players = { 1: me, 2: other };
  let asked = [];
  mockApi(({ query, variables }) => {
    asked.push(variables);
    if (query.includes('events(query:')) return { user: { events: { pageInfo: { totalPages: 1 }, nodes: [] } } };
    return { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [node(`s${variables.id}`, now - DAY, variables.id), node(`old${variables.id}`, now - 500 * DAY, variables.id)] } } };
  });
  const fields = async (values) => (await run('compare', { player: '1', opponent: '2', ...values })).at(-1).embeds[0].data;
  const year = await fields({});
  assert.match(year.description, /Since <t:\d+:D>/);
  assert.deepEqual(year.fields.slice(0, 2).map(({ name, value }) => [name, /\*\*Sets:\*\* 1-0/.test(value)]), [['Crew', true], ['Other', true]]);
  const [from] = [...new Set(asked.map(({ filters }) => filters?.updatedAfter).filter(Boolean))];
  assert.ok(Math.abs(from - (now - 365 * DAY)) <= DAY);

  asked = [];
  const all = await fields({ since: '2020-01-01' });
  assert.match(all.fields[0].value, /\*\*Sets:\*\* 2-0/);
  assert.ok(asked.some(({ filters }) => Math.abs(filters?.updatedAfter - Date.UTC(2020, 0, 1) / 1000) <= 1));
});

// these read the brackets that ship with the bot, so they check what has to hold for any of them
test('every leaderboard is in order, ranks ties the same and finds your own row', () => {
  for (const gameId of [ULTIMATE, MELEE]) {
    for (const [by, { value }] of Object.entries(BOARDS)) {
      const { top } = leaderboard({ by, gameId });
      assert.ok(top.length >= 10, by);
      for (const [i, row] of top.entries()) {
        if (!i) continue;
        assert.ok(value(top[i - 1]) >= value(row), `${by} is in order`);
        assert.equal(row.rank === top[i - 1].rank, value(row) === value(top[i - 1]), `${by} ties share a rank`);
      }
      if (by === 'rate') assert.ok(top.every(({ wins, losses }) => wins + losses >= RATE_SETS));
    }
  }
  const { top } = leaderboard({ by: 'wins', gameId: ULTIMATE });
  assert.equal(leaderboard({ by: 'wins', gameId: ULTIMATE, playerId: top[0].id }).own, null, 'already on it');
  const loser = leaderboard({ by: 'nights', gameId: ULTIMATE, playerId: upsets({ gameId: ULTIMATE }).at(-1).winner.id });
  assert.ok(loser.own ? loser.own.rank > loser.top.at(-1).rank : loser.top.length);
});

test('a period only counts brackets inside it, and one with none says so', async () => {
  const { brackets } = leaderboard({ by: 'wins', gameId: ULTIMATE });
  const middle = brackets[Math.floor(brackets.length / 2)].tournament.startAt;
  const older = leaderboard({ by: 'wins', gameId: ULTIMATE, until: middle }).brackets;
  const newer = leaderboard({ by: 'wins', gameId: ULTIMATE, since: middle }).brackets;
  assert.equal(older.length + newer.length, brackets.length);
  assert.ok(older.every(({ tournament }) => tournament.startAt < middle));
  const empty = leaderboard({ by: 'wins', gameId: ULTIMATE, since: 1, until: 2 });
  assert.match(descriptions(embeds.leaderboard(empty, { by: 'wins', game: 'Ultimate', period: 'This month' })), /Try a longer period/);
  assert.match(descriptions((await run('local-leaderboard', { by: 'rate', game: MELEE })).at(-1).embeds), /Takes 20 sets to be on it/);
});

test('upsets are all under 30%, least likely first, with each pair once per bracket', async () => {
  const all = upsets({ gameId: ULTIMATE });
  assert.ok(all.length > 10);
  assert.ok(all.every(({ chance }, i) => chance < 0.3 && (!i || chance >= all[i - 1].chance)));
  assert.equal(new Set(all.map(({ event, winner, loser }) => [event.id, winner.id, loser.id].join())).size, all.length);

  const { tournament } = all[0];
  const one = upsets({ gameId: ULTIMATE, tournamentId: String(tournament.id) });
  assert.ok(one.length && one.every((each) => each.tournament.id === tournament.id));
  // by the id autocomplete sends, by link and by name
  for (const typed of [String(tournament.id), `https://www.start.gg/${tournament.slug}/details`, tournament.name]) {
    assert.ok(findTournaments(typed).some(({ id }) => id === tournament.id), typed);
  }
  const [card] = (await run('upsets', { tournament: String(tournament.id) })).at(-1).embeds.map((each) => each.data);
  assert.ok(card.url.endsWith(tournament.slug));
  // a night with only melee shows melee without being asked, and a game that's picked stays picked
  const ultimate = new Set(leaderboard({ by: 'wins', gameId: ULTIMATE }).brackets.map((each) => each.tournament.id));
  const melee = String(upsets({ gameId: MELEE }).find((each) => !ultimate.has(each.tournament.id)).tournament.id);
  const shown = async (values) => (await run('upsets', { tournament: melee, ...values })).at(-1).embeds[0].data;
  assert.match((await shown({})).author.name, /Melee/);
  assert.match((await shown({})).description, /beat/);
  assert.match((await shown({ game: ULTIMATE })).description, /No big upsets saved/);
  assert.match(JSON.stringify(await run('upsets', { tournament: 'no such tournament' })), /No saved Buffalo tournament matches/);
  assert.match(descriptions(embeds.localUpsets([], { game: 'Melee', period: 'This month' })), /No big upsets saved/);
});

test('today puts each tournament in one section and leaves out archived ones', async () => {
  const { since } = periodRange('today', 'America/New_York', now);
  // start.gg's search doesn't say a tournament's id, so only its slug can match it to a saved one
  const coming = (id, startAt, extra = {}) => ({
    name: `T${id}`, slug: `tournament/t${id}`, startAt, isOnline: false, venueName: null, city: 'Buffalo', isRegistrationOpen: true, registrationClosesAt: startAt, ...extra,
  });
  state.tournaments = { 1: { ...coming(1, since + 3600), userIds: [] }, 5: { ...coming(5, since + 7200), archivedAt: now }, 6: coming(6, now + 5 * DAY) };
  mockApi(() => ({ tournaments: { pageInfo: { totalPages: 1 }, nodes: [
    coming(1, since + 3600), coming(2, now + 2 * DAY), coming(3, now + 6 * DAY), coming(4, now + 30 * DAY), coming(5, since + 7200),
    // the TO moved it up to this week, and the search still has the old date
    coming(6, now + 30 * DAY),
  ] } }));
  const text = descriptions((await run('today')).at(-1).embeds);
  const names = (heading) => [...(text.split('### ').find((part) => part.startsWith(heading)) ?? '').matchAll(/\[(T\d)\]/g)].map(([, name]) => name);
  assert.deepEqual(names('Today'), ['T1']);
  assert.deepEqual(names('Registration closing soon'), ['T2']);
  assert.deepEqual(names('Next 7 days'), ['T6', 'T3']);
  assert.doesNotMatch(text, /T4|T5/);
  assert.match(descriptions(embeds.today({ today: [], closing: [], week: [] })), /Nothing on start\.gg within 60 miles/);
});

test('periods start and end at midnight where the server is, across a clock change too', () => {
  const at = (text) => Date.parse(text) / 1000;
  const zone = 'America/New_York';
  // 2am utc on january 1st is still december 31st in buffalo
  const newYear = at('2027-01-01T02:00:00Z');
  assert.deepEqual(periodRange('year', zone, newYear), { since: at('2026-01-01T05:00:00Z'), until: at('2027-01-01T05:00:00Z') });
  assert.deepEqual(periodRange('last-year', zone, newYear), { since: at('2025-01-01T05:00:00Z'), until: at('2026-01-01T05:00:00Z') });
  assert.deepEqual(periodRange('last-month', zone, at('2027-01-15T12:00:00Z')), { since: at('2026-12-01T05:00:00Z'), until: at('2027-01-01T05:00:00Z') });
  // the clocks go forward on march 14th 2027, so that day is 23 hours and that month starts at 5 and ends at 4 utc
  assert.deepEqual(periodRange('today', zone, at('2027-03-14T12:00:00Z')), { since: at('2027-03-14T05:00:00Z'), until: at('2027-03-15T04:00:00Z') });
  assert.deepEqual(periodRange('month', zone, at('2027-03-20T12:00:00Z')), { since: at('2027-03-01T05:00:00Z'), until: at('2027-04-01T04:00:00Z') });
  assert.deepEqual(periodRange('all', zone), { since: 0, until: Infinity });
});
