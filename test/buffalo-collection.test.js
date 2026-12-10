import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { inRegion, collect, summarize, aggregate, run } = await import('../series/build-716.mjs');
const { takeLock } = await import('../series/shared/files.mjs');
const { run: buildSaved } = await import('../series/build-buffalo-stats.mjs');
const tournament = { id: 1, name: 'Buffalo weekly', slug: 'tournament/weekly', startAt: 100, addrState: 'NY', lat: 42.8864, lng: -78.8784, city: 'Buffalo' };
const event = { id: 10, name: 'Singles', numEntrants: 2, videogame: { id: 1386, displayName: 'Ultimate' } };
const person = (id, tag) => ({ id, tag });
const bracket = {
  entrants: [{ players: [person(1, 'A')] }, { players: [person(2, 'B')] }],
  standings: [{ placement: 1, players: [person(1, 'A')] }, { placement: 2, players: [person(2, 'B')] }],
  sets: [{ id: 's', wPlayers: [person(1, 'A')], lPlayers: [person(2, 'B')], wScore: 3, lScore: 1, dq: false }],
  games: [],
};

test('county geometry rejects Rochester, Pennsylvania and false ZIP/name matches', () => {
  assert.equal(inRegion(tournament), 'Erie');
  assert.equal(inRegion({ ...tournament, lat: 43.0962, lng: -79.0377 }), 'Niagara');
  assert.equal(inRegion({ ...tournament, lat: 42.097, lng: -79.235 }), 'Chautauqua');
  assert.equal(inRegion({ ...tournament, lat: 42.0836, lng: -78.4299 }), 'Cattaraugus');
  assert.equal(inRegion({ ...tournament, lat: 43.1566, lng: -77.6088 }), null);
  assert.equal(inRegion({ ...tournament, lat: 42.1292, lng: -80.0851, addrState: 'PA' }), null);
  assert.equal(inRegion({ city: 'Buffalo', addrState: 'NY', lat: null, lng: null }), null);
});

test('live collection paginates profiles, standings and sets and verifies online ownership', async () => {
  const root = mkdtempSync(path.join(tmpdir(), '716-live-'));
  const original = globalThis.fetch;
  const token = process.env.STARTGG_TOKEN;
  process.env.STARTGG_TOKEN = 'test-token';
  const { setRequestGap } = await import('../src/startgg/queue.js');
  setRequestGap(0);
  const queries = [];
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    queries.push({ query, variables });
    let data;
    const player = { id: 1, gamerTag: 'A' };
    const entrant = { id: 1, name: 'A', participants: [{ player, user: { slug: 'user/a' } }] };
    const connection = (nodes) => ({ pageInfo: { totalPages: 1 }, nodes });
    if (query.includes('tournaments(query:') && !query.includes('user(id:')) {
      data = { tournaments: connection([1, 2, 3, 4].map((id) => ({ ...tournament, id, owner: { id: id === 4 ? 8 : 7 } }))) };
    } else if (query.includes('user(id:')) {
      data = { user: { tournaments: connection([
        { ...tournament, id: 5, isOnline: true, owner: { id: 7 } },
        { ...tournament, id: 6, isOnline: true, owner: { id: 9 } },
      ]) } };
    } else if (query.includes('tournament(id:')) {
      data = { tournament: { events: [{ ...event, videogame: { id: 999, displayName: 'Another game' } }] } };
    } else if (query.includes('entrants(query:')) {
      data = { event: { entrants: { pageInfo: { totalPages: 2 }, nodes: [{ ...entrant, name: String(variables.page) }] } } };
    } else if (query.includes('standings(query:')) {
      data = { event: { standings: connection([{ placement: 1, entrant }]) } };
    } else {
      const slot = (id, score) => ({ entrant: { ...entrant, id }, standing: { stats: { score: { value: score } } } });
      data = { event: { sets: connection([{ id: 1, winnerId: 1, slots: [slot(1, 2), slot(2, 0)], games: [] }]) } };
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  try {
    const result = await collect(root, { seed: false, maxEvents: 1, log: () => {} });
    assert.equal(result.totals.events, 1);
    const saved = JSON.parse(readFileSync(path.join(root, 'src/buffalo/events/10.json')));
    assert.equal(saved.event.videogame.id, 999, 'new game ids are supported without a hard-coded list');
    assert.equal(saved.entrants.length, 2, 'all entrant pages are read');
    assert.equal(saved.entrants[0].players[0].slug, 'user/a');
    const catalog = JSON.parse(readFileSync(path.join(root, 'src/buffalo/tournaments.json')));
    assert.ok(catalog.some((t) => t.id === 5));
    assert.ok(!catalog.some((t) => t.id === 6), 'helping admin another organizer is not ownership');
    assert.ok(queries.some(({ query }) => query.includes('games {')));
    assert.ok(queries.every(({ query }) => !query.includes('videogameIds:')), 'discovery covers all games');
  } finally {
    globalThis.fetch = original;
    if (token === undefined) delete process.env.STARTGG_TOKEN;
    else process.env.STARTGG_TOKEN = token;
    rmSync(root, { recursive: true, force: true });
  }
});

test('seeding is offline, preserves completed archives, and reads each saved kind strictly', async () => {
  const root = mkdtempSync(path.join(tmpdir(), '716-seed-'));
  const dir = path.join(root, 'research_notes/fixture');
  mkdirSync(dir, { recursive: true });
  mkdirSync(path.join(root, 'series'));
  const write = (file, data) => writeFileSync(file, JSON.stringify(data));
  write(path.join(root, 'series/series.json'), { fixture: { researchDir: 'research_notes/fixture' } });
  write(path.join(dir, 'tournaments.json'), [tournament]);
  write(path.join(dir, 'player-slugs.json'), { 1: 'user/known' });
  const row = { eventId: 10, tournamentId: 1, tournamentName: 'Saved local', startAt: 100, eventName: 'Singles', numEntrants: 2 };
  write(path.join(dir, 'standings.json'), [{}, { ...row, standings: bracket.standings },
    { ...row, eventId: 12, game: 'Rivals of Aether II', standings: bracket.standings }]);
  write(path.join(dir, 'attendance-ultimate.json'), [{}, { ...row, entrants: bracket.entrants }]);
  write(path.join(dir, 'attendance-melee.json'), [{ ...row, eventId: 11, eventName: 'Melee' }]);
  writeFileSync(path.join(dir, 'chars-by-event.jsonl'), `${JSON.stringify({ ...row, ...bracket })}\n\n`);
  try {
    const result = await run(root, ['--aggregate-only']);
    assert.equal(result.totals.events, 3);
    assert.equal(result.totals.completeEvents, 0);
    assert.equal(result.players.find((p) => p.id === '1').slug, 'user/known');
    const existing = path.join(root, 'src/buffalo/events/10.json');
    const other = path.join(root, 'src/buffalo/events/12.json');
    write(other, { tournament, event: { ...event, id: 12 }, ...bracket, complete: false, source: 'research_notes/fixture' });
    write(existing, { tournament, event, ...bracket, complete: true });
    await run(root, ['--aggregate-only']);
    assert.equal(JSON.parse(readFileSync(existing)).complete, true);
    assert.equal(JSON.parse(readFileSync(other)).event.videogame.id, null, 'an unknown game must not become Ultimate');
    assert.equal(JSON.parse(readFileSync(other)).sets.length, 1, 'a metadata repair preserves saved results');
    assert.equal(buildSaved(root).totals.events, 3);
    writeFileSync(path.join(dir, 'chars-by-event.jsonl'), '{bad');
    await assert.rejects(run(root, ['--aggregate-only']), SyntaxError);
    await assert.rejects(run(root, ['--max-events=0']), /1 to 1000/);
    assert.equal(aggregate(path.join(root, 'empty')).totals.events, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('failed metadata, empty replies and lost discovery never replace saved brackets', async () => {
  const root = mkdtempSync(path.join(tmpdir(), '716-failures-'));
  const api = { discover: async () => [tournament], events: async () => [event], bracket: async () => bracket };
  const options = { seed: false, log: () => {}, now: 1000_000 };
  try {
    const release = takeLock(path.join(root, 'held.lock'));
    mkdirSync(path.join(root, 'src/buffalo'), { recursive: true });
    const held = takeLock(path.join(root, 'src/buffalo/collection.lock'));
    await assert.rejects(collect(root, { api, ...options }), /already running/);
    held();
    release();
    await collect(root, { api, ...options });
    const unchanged = readFileSync(path.join(root, 'src/buffalo/events/10.json'), 'utf8');
    let discoveries = 0;
    const cached = { ...api, discover: async () => { discoveries++; return []; } };
    await collect(root, { ...options, api: cached, discoverOnly: true, now: options.now + 1 });
    assert.equal(discoveries, 0);
    await collect(root, { ...options, api: { ...api, discover: async () => { throw Error('offline'); }, events: async () => [] }, redo: true });
    await collect(root, { ...options, api: { ...api, bracket: async () => ({ ...bracket, standings: [] }) }, redo: true });
    assert.equal(readFileSync(path.join(root, 'src/buffalo/events/10.json'), 'utf8'), unchanged);
    const noEvents = { ...api, discover: async () => [{ ...tournament, id: 2 }], events: async () => { throw Error('offline'); } };
    await collect(root, { ...options, api: noEvents, redo: true });
    const empty = path.join(root, 'unavailable');
    await assert.rejects(collect(empty, { ...options, api: { ...api, discover: async () => { throw Error('offline'); } } }), /offline/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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

test('collection resumes, only accepts game ids, and failed refresh keeps the saved bracket', async () => {
  const root = mkdtempSync(path.join(tmpdir(), '716-'));
  try {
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
    const saved = JSON.parse(readFileSync(path.join(root, 'src/buffalo/events/10.json')));
    assert.equal(saved.sets[0].wScore, 3);
    assert.equal(saved.complete, true);
    assert.equal(saved.entrants.length, 2);
    const file = path.join(root, 'src/buffalo/events/10.json');
    writeFileSync(file, '{bad');
    await assert.rejects(collect(root, { api, seed: false }), /valid JSON/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
