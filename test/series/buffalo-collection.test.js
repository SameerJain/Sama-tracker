import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collect, run } from '../../series/buffalo/collect.mjs';
import { inRegion } from '../../series/buffalo/region.mjs';
import { LIVE } from '../../series/buffalo/requests.mjs';
import { aggregate, summarize } from '../../series/buffalo/summary.mjs';
import { takeLock } from '../../series/shared/files.mjs';
import { setRequestGap } from '../../src/startgg/queue.js';
import { mockApi } from '../helpers/startgg.js';
import { putFiles, tempFolder } from '../helpers/temp-folder.js';

process.env.STARTGG_TOKEN = 'test-token';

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

// a solo entrant and a finished set, the way start.gg sends them
const entrant = (id) => ({ id, name: `P${id}`, participants: [{ player: { id, gamerTag: `P${id}` } }] });
const wonSet = (id) => ({
  id, winnerId: 1, slots: [[1, 2], [2, 0]].map(([who, value]) => ({ entrant: entrant(who), standing: { stats: { score: { value } } } })),
});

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
  const result = await collect(root, { maxEvents: 1, log: () => {} });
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

test('a set saves as its winner, loser and score with its games, over smaller pages when start.gg says one is too complex', async () => {
  const pick = (id, name) => ({ entrant: { id }, character: name && { name } });
  const played = { games: [{ winnerId: 1, selections: [pick(1, 'Fox'), pick(2, 'Falco')] }, { winnerId: 1, selections: [pick(1, 'Fox'), pick(2, null)] }] };
  const slot = (id, value) => ({ entrant: entrant(id), standing: { stats: { score: { value } } } });
  const odd = [
    { id: 'dq', winnerId: 7, slots: [slot(6, -1), slot(7, 0)] }, { id: 'unscored', winnerId: 7, slots: [slot(7, null), slot(6, null)] },
    { id: 'one side', winnerId: 7, slots: [slot(7, 2), null] }, { id: 'no slots', winnerId: 7 },
  ];
  const nodes = [...Array.from({ length: 21 }, (_, i) => ({ ...wonSet(i + 1), ...played })), ...odd];
  const asked = [];
  mockApi(({ query, variables: { page, perPage } }) => {
    if (!query.includes('sets(')) return { event: null };
    asked.push(`${page}x${perPage}`);
    if (perPage === 10 && page === 2) throw new Error('Your query complexity is too high.');
    return { event: { sets: { pageInfo: { totalPages: Math.ceil(nodes.length / perPage) }, nodes: nodes.slice((page - 1) * perPage, page * perPage) } } };
  });
  const { entrants, standings, sets, games } = await LIVE.bracket(77);
  assert.deepEqual([entrants, standings], [[], []]);
  assert.deepEqual(asked.toSorted(), ['1x10', '2x10', '3x10', '3x5', '4x5']);
  const p = (id) => [{ id, tag: `P${id}` }];
  assert.deepEqual(sets[0], { id: '1', wPlayers: p(1), lPlayers: p(2), wScore: 2, lScore: 0, dq: false });
  assert.deepEqual(sets.slice(21), [
    { id: 'dq', wPlayers: p(7), lPlayers: p(6), wScore: 0, lScore: -1, dq: true },
    { id: 'unscored', wPlayers: p(7), lPlayers: p(6), wScore: null, lScore: null, dq: false },
  ]);
  // a game without both characters says nothing about either
  assert.equal(games.length, 21);
  assert.deepEqual(games[0], { wChar: 'Fox', lChar: 'Falco', wEntrant: '1', lEntrant: '2', wPlayers: p(1), lPlayers: p(2), setId: '1' });
});

test('a missing token is said out loud instead of sent to start.gg', async (t) => {
  delete process.env.STARTGG_TOKEN;
  t.after(() => { process.env.STARTGG_TOKEN = 'test-token'; });
  mockApi(() => assert.fail('nothing should be asked'));
  await assert.rejects(LIVE.events(1), /missing STARTGG_TOKEN/);
  await assert.rejects(LIVE.discover(), /missing STARTGG_TOKEN/);
});

test('--aggregate-only adds up what is saved without asking start.gg, and a broken bracket or a bad --max-events stops it', async (t) => {
  t.after(() => setRequestGap(0));
  mockApi(() => assert.fail('nothing should be asked'));
  const root = tempFolder(t, { 'src/buffalo/events/10.json': { tournament, event, ...bracket, complete: true } });
  const result = await run(['--aggregate-only'], root);
  assert.deepEqual([result.totals.events, result.totals.completeEvents], [1, 1]);
  assert.equal(existsSync(path.join(root, 'src/buffalo/summary.json')), false, 'nothing reads the old summary file, so it is not written');
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, 'src/buffalo/archive.json'), 'utf8')), [{ tournament, event, ...bracket, complete: true }], 'the same brackets in one combined file');
  putFiles(root, { 'src/buffalo/events/11.json': '{bad' });
  await assert.rejects(run(['--aggregate-only'], root), /not valid JSON/);
  await assert.rejects(run(['--max-events=0'], root), /1 to 1000/);
  assert.equal(aggregate(path.join(root, 'empty')).totals.events, 0);
});

test('failed metadata, empty replies and lost discovery never replace saved brackets', async (t) => {
  const offline = async () => { throw new Error('offline'); };
  const api = { discover: async () => [tournament], events: async () => [event], bracket: async () => bracket };
  const options = { log: () => {}, now: 1000_000 };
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

test('someone who asked to be out of the archive leaves every bracket, and a new one never brings them back', async (t) => {
  t.after(() => setRequestGap(0));
  const root = tempFolder(t);
  const a = { ...person(1, 'A'), slug: 'user/aaaa1111' };
  const withNames = {
    ...bracket,
    entrants: [{ name: 'Team | A', players: [a] }, { name: 'B', players: [person(2, 'B')] }],
    games: [{ wChar: 'Fox', lChar: 'Marth', wPlayers: [a], lPlayers: [person(2, 'B')], setId: 's' }],
  };
  const api = { discover: async () => [tournament], events: async () => [event], bracket: async () => withNames };
  await assert.rejects(run(['--remove=user/aaaa1111'], root), /nobody in the archive/);
  await collect(root, { api, now: 1000_000 });
  await assert.rejects(run(['--remove=user/bbbb2222'], root), /nobody in the archive has the start\.gg profile user\/bbbb2222/);
  // a name left off is never a whole refresh
  await assert.rejects(run(['--remove='], root), /nobody in the archive/);
  const result = await run(['--remove=user/aaaa1111'], root);
  assert.deepEqual(result.players.map(({ tag, setLosses }) => [tag, setLosses]), [['B', 1]]);
  const isClean = () => assert.doesNotMatch(JSON.stringify(readBracket(root)), /"A"|Team|aaaa1111/);
  isClean();
  assert.equal(readBracket(root).games[0].wChar, 'Fox');
  await collect(root, { api, redo: true, now: 1000_000 });
  isClean();
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, 'src/buffalo/removed.json'), 'utf8')), ['1']);
});

test('collection resumes, only accepts game ids, and failed refresh keeps the saved bracket', async (t) => {
  const root = tempFolder(t);
  let requests = 0;
  const api = {
    discover: async () => [tournament, { ...tournament, id: 2, lat: 43.1566, lng: -77.6088 }],
    events: async () => [event, { ...event, id: 20, videogame: null }],
    bracket: async () => { requests++; return bracket; },
  };
  const first = await collect(root, { api, now: 1000_000 });
  assert.equal(first.totals.events, 1);
  assert.equal(requests, 1);
  await collect(root, { api, now: 20 * 86400_000 });
  assert.equal(requests, 1, 'finished old bracket is not fetched again');
  const failed = { ...api, bracket: async () => { throw new Error('offline'); } };
  await collect(root, { api: failed, redo: true });
  const saved = readBracket(root);
  assert.equal(saved.sets[0].wScore, 3);
  assert.equal(saved.complete, true);
  assert.equal(saved.entrants.length, 2);
  putFiles(root, { 'src/buffalo/events/10.json': '{bad' });
  await assert.rejects(collect(root, { api }), /valid JSON/);
});
