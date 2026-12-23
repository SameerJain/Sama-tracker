import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { run as buildSaved } from '../../series/buffalo/build-stats.mjs';
import { collect, run } from '../../series/buffalo/collect.mjs';
import { inRegion } from '../../series/buffalo/region.mjs';
import { aggregate, summarize } from '../../series/buffalo/summary.mjs';
import { takeLock } from '../../series/shared/files.mjs';
import { entrant, wonSet } from '../helpers/series-startgg.js';
import { mockApi } from '../helpers/startgg.js';
import { putFiles, tempFolder } from '../helpers/temp-folder.js';

const tournament = {
  id: 1, name: 'Buffalo weekly', slug: 'tournament/weekly', startAt: 100, city: 'Buffalo', addrState: 'NY', lat: 42.8864, lng: -78.8784,
};
const event = { id: 10, name: 'Singles', numEntrants: 2, videogame: { id: 1386, displayName: 'Ultimate' } };
const person = (id, tag) => ({ id, tag });
const bracket = {
  entrants: [{ players: [person(1, 'A')] }, { players: [person(2, 'B')] }],
  standings: [{ placement: 1, players: [person(1, 'A')] }, { placement: 2, players: [person(2, 'B')] }],
  sets: [{ id: 's', wPlayers: [person(1, 'A')], lPlayers: [person(2, 'B')], wScore: 3, lScore: 1, dq: false }],
  games: [],
};

const readBracket = (root, id = 10) => JSON.parse(readFileSync(path.join(root, `src/buffalo/events/${id}.json`), 'utf8'));

test('county geometry rejects Rochester, Pennsylvania and false ZIP/name matches', () => {
  assert.equal(inRegion(tournament), 'Erie');
  assert.equal(inRegion({ ...tournament, lat: 43.0962, lng: -79.0377 }), 'Niagara');
  assert.equal(inRegion({ ...tournament, lat: 42.097, lng: -79.235 }), 'Chautauqua');
  assert.equal(inRegion({ ...tournament, lat: 42.0836, lng: -78.4299 }), 'Cattaraugus');
  assert.equal(inRegion({ ...tournament, lat: 43.1566, lng: -77.6088 }), null);
  assert.equal(inRegion({ ...tournament, lat: 42.1292, lng: -80.0851, addrState: 'PA' }), null);
  assert.equal(inRegion({ city: 'Buffalo', addrState: 'NY', lat: null, lng: null }), null);
});

test('live collection paginates profiles, standings and sets and verifies online ownership', async (t) => {
  const connection = (nodes, totalPages = 1) => ({ pageInfo: { totalPages }, nodes });
  const owned = (id, owner, more) => ({ ...tournament, id, owner: { id: owner }, ...more });
  const queries = [];
  mockApi(({ query, variables }) => {
    queries.push(query);
    if (query.includes('user(id:')) {
      return { user: { tournaments: connection([owned(5, 7, { isOnline: true }), owned(6, 9, { isOnline: true })]) } };
    }
    if (query.includes('tournaments(query:')) {
      return { tournaments: connection([owned(1, 7), owned(2, 7), owned(3, 7), owned(4, 8)]) };
    }
    if (query.includes('tournament(id:')) {
      return { tournament: { events: [{ ...event, videogame: { id: 999, displayName: 'Another game' } }] } };
    }
    if (query.includes('entrants(query:')) {
      const [participant] = entrant(1).participants;
      const profile = { ...participant, user: { slug: 'user/a' } };
      return { event: { entrants: connection([{ id: 1, name: String(variables.page), participants: [profile] }], 2) } };
    }
    if (query.includes('standings(query:')) return { event: { standings: connection([{ placement: 1, entrant: entrant(1) }]) } };
    return { event: { sets: connection([wonSet(1)]) } };
  });
  const root = tempFolder(t);
  const result = await collect(root, { seed: false, maxEvents: 1, log: () => {} });
  assert.equal(result.totals.events, 1);
  const saved = readBracket(root);
  assert.equal(saved.event.videogame.id, 999, 'new game ids are supported without a hard-coded list');
  assert.equal(saved.entrants.length, 2, 'all entrant pages are read');
  assert.equal(saved.entrants[0].players[0].slug, 'user/a');
  const catalog = JSON.parse(readFileSync(path.join(root, 'src/buffalo/tournaments.json'), 'utf8'));
  assert.ok(catalog.some((t) => t.id === 5));
  assert.ok(!catalog.some((t) => t.id === 6), 'helping admin another organizer is not ownership');
  assert.ok(queries.some((query) => query.includes('games {')));
  assert.ok(queries.every((query) => !query.includes('videogameIds:')), 'discovery covers all games');
});

test('seeding is offline, preserves completed archives, and reads each saved kind strictly', async (t) => {
  const row = { eventId: 10, tournamentId: 1, tournamentName: 'Saved local', startAt: 100, eventName: 'Singles', numEntrants: 2 };
  const { standings, entrants } = bracket;
  const root = tempFolder(t, {
    'series/series.json': { fixture: { researchDir: 'series/data/fixture' } },
    'series/data/fixture/tournaments.json': [tournament],
    'series/data/fixture/player-slugs.json': { 1: 'user/known' },
    'series/data/fixture/standings.json': [{}, { ...row, standings }, { ...row, eventId: 12, game: 'Rivals of Aether II', standings }],
    'series/data/fixture/attendance-ultimate.json': [{}, { ...row, entrants }],
    'series/data/fixture/attendance-melee.json': [{ ...row, eventId: 11, eventName: 'Melee' }],
    'series/data/fixture/chars-by-event.jsonl': `${JSON.stringify({ ...row, ...bracket })}\n\n`,
  });
  const result = await run(['--aggregate-only'], root);
  assert.equal(result.totals.events, 3);
  assert.equal(result.totals.completeEvents, 0);
  assert.equal(result.players.find((p) => p.id === '1').slug, 'user/known');
  putFiles(root, {
    'src/buffalo/events/10.json': { tournament, event, ...bracket, complete: true },
    'src/buffalo/events/12.json': {
      tournament, event: { ...event, id: 12 }, ...bracket, complete: false, source: 'research_notes/fixture',
    },
  });
  await run(['--aggregate-only'], root);
  assert.equal(readBracket(root).complete, true);
  assert.equal(readBracket(root, 12).event.videogame.id, null, 'an unknown game must not become Ultimate');
  assert.equal(readBracket(root, 12).sets.length, 1, 'a metadata repair preserves saved results');
  assert.equal(buildSaved(root).totals.events, 3);
  putFiles(root, { 'series/data/fixture/chars-by-event.jsonl': '{bad' });
  await assert.rejects(run(['--aggregate-only'], root), /not valid JSON/);
  await assert.rejects(run(['--max-events=0'], root), /1 to 1000/);
  assert.equal(aggregate(path.join(root, 'empty')).totals.events, 0);
});

test('failed metadata, empty replies and lost discovery never replace saved brackets', async (t) => {
  const offline = async () => { throw new Error('offline'); };
  const api = { discover: async () => [tournament], events: async () => [event], bracket: async () => bracket };
  const options = { seed: false, log: () => {}, now: 1000_000 };
  const root = tempFolder(t, { 'src/buffalo/tournaments.json': [] });
  const again = (changed, more = { redo: true }) => collect(root, { ...options, ...more, api: { ...api, ...changed } });
  const release = takeLock(path.join(root, 'src/buffalo/collection.lock'));
  await assert.rejects(again(), /already running/);
  release();
  await again({}, {});
  const unchanged = readBracket(root);
  let discoveries = 0;
  await again({ discover: async () => { discoveries++; return []; } }, { discoverOnly: true, now: options.now + 1 });
  assert.equal(discoveries, 0);
  await again({ discover: offline, events: async () => [] });
  await again({ bracket: async () => ({ ...bracket, standings: [] }) });
  assert.deepEqual(readBracket(root), unchanged);
  await again({ discover: async () => [{ ...tournament, id: 2 }], events: offline });
  await assert.rejects(collect(path.join(root, 'unavailable'), { ...options, api: { ...api, discover: offline } }), /offline/);
  // a broken file is nothing to go on from, so the run fails where someone sees it
  writeFileSync(path.join(root, 'src/buffalo/discovery.json'), '{"at":');
  await assert.rejects(again(), /discovery\.json is not valid JSON/);
});

test('summaries separate games, sets, titles and attendance; DQs are not wins', () => {
  const records = [{ tournament, event, ...bracket, complete: true }];
  const summary = summarize(records);
  assert.equal(summary.players[0].setWins, 1);
  assert.equal(summary.players[0].gameWins, 3);
  assert.equal(summary.players[0].titles, 1);
  assert.equal(summary.players[0].tournaments, 1);
  assert.equal(summary.totals.events, 1);
  assert.equal(summary.totals.games, 4);
  const dq = summarize([{ tournament, event, ...bracket, sets: [{ ...bracket.sets[0], dq: true }] }]);
  assert.equal(dq.players[0].setWins, 0);
});

test('collection resumes, only accepts game ids, and failed refresh keeps the saved bracket', async (t) => {
  const root = tempFolder(t);
  let requests = 0;
  const api = {
    discover: async () => [tournament, { ...tournament, id: 2, lat: 43.1566, lng: -77.6088 }],
    events: async () => [event, { ...event, id: 20, videogame: null }],
    bracket: async () => { requests++; return bracket; },
  };
  const first = await collect(root, { api, seed: false, now: 1000_000 });
  assert.equal(first.totals.events, 1);
  assert.equal(requests, 1);
  await collect(root, { api, seed: false, now: 20 * 86400_000 });
  assert.equal(requests, 1, 'finished old bracket is not fetched again');
  const failed = { ...api, bracket: async () => { throw new Error('offline'); } };
  await collect(root, { api: failed, seed: false, redo: true });
  const saved = readBracket(root);
  assert.equal(saved.sets[0].wScore, 3);
  assert.equal(saved.complete, true);
  assert.equal(saved.entrants.length, 2);
  putFiles(root, { 'src/buffalo/events/10.json': '{bad' });
  await assert.rejects(collect(root, { api, seed: false }), /valid JSON/);
});
