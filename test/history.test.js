import assert from 'node:assert/strict';
import test, { after, mock } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { settle } from './fixtures.js';

// the history cache every set and character lookup goes through, by way of the commands that use it
const directory = mkdtempSync(join(tmpdir(), 'sama-history-'));
process.env.STATE_DIR = directory;
// the fun posts would call Claude on import
delete process.env.ANTHROPIC_API_KEY;
// start.gg requests go out 800ms apart, a fake clock gets through minutes of them right away
mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
const { state } = await import('../src/store.js');
const { handleCommand } = await import('../src/commands/index.js');
const { setHistory, h2hHistory, statsHistory, warmHistory, eventHistory, characterHistory } = await import('../src/commands/history.js');
const startgg = await import('../src/startgg.js');
const { openHistory, closeHistory, readHistory, writeHistory } = await import('../src/commands/history-store.js');

async function drain() {
  while (startgg.queueLength()) {
    mock.timers.tick(1000);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

const originalFetch = globalThis.fetch;
after(() => { mock.timers.reset(); globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });

// a start.gg where player id has pages[id] pages of history, a set each against player 5 or opponentId. fail says which
// requests start.gg turns down, with a 400 since a 5xx gets retried. asked lists 'sets 99 3' for the set history page 3
// of player 99, and the like
function fakeStartgg(pages, { fail = () => false, newest = () => 0 } = {}) {
  const asked = [];
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    const kind = query.includes('selections') ? 'characters' : 'sets';
    let data;
    if (query.includes('user(id:') && query.includes('authorizations')) data = { u1: { id: 1, slug: 'user/me', player: { id: 10, gamerTag: 'Me' }, authorizations: [{ externalId: 'me' }] } };
    else if (query.includes('user(slug:')) data = { user: { id: 2, slug: 'user/them', player: { id: 99, gamerTag: 'Them' } } };
    else if (query.includes('events(query:')) data = { user: { events: { pageInfo: { totalPages: 1 }, nodes: [] } } };
    else if (query.includes('recentStandings')) {
      const request = `stats ${variables.id} ${variables.videogameId ?? ''} ${variables.page}`;
      asked.push(request);
      if (fail(request)) return { ok: false, status: 400, json: async () => ({}) };
      const node = (id) => ({
        id, completedAt: 100_000, winnerId: variables.id,
        event: { slug: 'tournament/t/event/e', videogame: { id: 1386, displayName: 'Ultimate' }, tournament: { name: 'T' } },
        slots: [variables.id, 5].map((player) => ({ entrant: { id: player, name: `P${player}`, initialSeedNum: 1, participants: [{ player: { id: player } }] }, standing: { stats: { score: { value: 1 } } } })),
      });
      data = { player: { recentStandings: [], sets: { pageInfo: { totalPages: 1 }, nodes: [node(`${variables.id}-stats-${variables.page}`)] } } };
    }
    else {
      const request = `${kind} ${variables.id} ${variables.page}`;
      asked.push(request);
      if (fail(request)) return { ok: false, status: 400, json: async () => ({}) };
      // sets played since push every page down by that many
      const index = (variables.page - 1) * 40 - newest(variables.id);
      const node = (id) => ({
        id, completedAt: 100_000 - index, fullRoundText: 'Winners Round 1', winnerId: variables.id,
        event: { slug: 'tournament/t/event/e', videogame: { id: 1386, displayName: 'Ultimate' }, tournament: { name: 'T' } },
        slots: [variables.id, variables.opponentId ?? 5].map((player) => ({ entrant: { id: player, name: `P${player}`, initialSeedNum: 1, participants: [{ player: { id: player } }] }, standing: { stats: { score: { value: 1 } } } })),
        games: [],
      });
      const nodes = [node(`${variables.id}-${variables.page}`)];
      if (variables.page === 1 && newest(variables.id)) nodes.unshift(node(`${variables.id}-new`));
      data = { player: { sets: { pageInfo: { totalPages: pages[variables.id] ?? 1 }, nodes } } };
    }
    return { ok: true, json: async () => ({ data }) };
  };
  return asked;
}

// runs a command as discord would, with its options. resolves to everything it replied
async function command(commandName, values = {}) {
  const replies = [];
  const interaction = {
    commandName, user: { id: 'me' },
    options: { getSubcommand: () => null, getString: (name) => values[name] ?? null, getBoolean: (name) => values[name] ?? null, getInteger: () => null },
    deferReply: async () => Object.assign(interaction, { deferred: true }),
    reply: async (result) => replies.push(result),
    editReply: async (result) => replies.push(result),
    followUp: async (result) => replies.push(result),
  };
  await settle(startgg.asCommand(() => handleCommand(interaction)));
  return replies;
}

const sets = (asked, player) => asked.filter((each) => each.startsWith(`sets ${player} `)).map((each) => Number(each.split(' ')[2]));

test('/h2h reads all opponent pages plus both histories for its predicted odds', async () => {
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Me', slug: 'user/me', discordId: 'me' }, 3: { userId: 3, playerId: 30, tag: 'Busy', slug: 'user/busy' } };
  const asked = fakeStartgg({ 10: 3, 30: 40 });
  const replies = await command('h2h', { opponent: '3', verbose: true });
  // opponent-filtered meetings and the full history share the same request shape here, so page 1
  // shows up twice for player 10: once for the meetings, once for the odds
  assert.deepEqual(sets(asked, 10).toSorted(), [1, 1, 2, 2, 3, 3]);
  // the other player's history is only for the odds, 15 pages like /predict
  assert.deepEqual(sets(asked, 30), Array.from({ length: 15 }, (_, i) => i + 1));
  const card = replies.at(-1).embeds[0].toJSON();
  assert.equal(card.title, 'Me 3-0 Busy');
  assert.match(card.description, /\*\*Predicted:\*\*/);
});

test('meetings between two players are asked for once, at the same time or for the full report', async () => {
  const asked = fakeStartgg({ 10: 2 });
  // either order is the same meetings, so lookups at once share them
  const [a, b] = await settle(Promise.all([h2hHistory(10, 5), h2hHistory(5, 10)]));
  assert.deepEqual(a.map((set) => set.id), b.map((set) => set.id));
  assert.deepEqual(sets(asked, 10), [1, 2]);
  // the full report press asks nothing again
  const before = asked.length;
  await settle(h2hHistory(10, 5));
  assert.equal(asked.length, before);
  // 10 minutes later it looks again
  mock.timers.tick(11 * 60 * 1000);
  await settle(h2hHistory(10, 5));
  await drain();
  assert.deepEqual(sets(asked.slice(before), 10), [1, 2]);
});

test('h2h lookups send the opponent along, keep pairs apart, and forget failures', async () => {
  // fresh ids: the meetings cache outlives the test, and earlier runs already cached 10 and 5
  const opponents = [];
  let failed = false;
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    if (query.includes('events(query:')) return { ok: true, json: async () => ({ data: { user: { events: { pageInfo: { totalPages: 1 }, nodes: [] } } } }) };
    opponents.push(variables.opponentId);
    if (variables.id === 12 && variables.page === 1 && !failed) {
      failed = true;
      return { ok: false, status: 400, json: async () => ({}) };
    }
    const node = (id) => ({
      id, completedAt: 100_000, fullRoundText: 'Winners Round 1', winnerId: 12,
      event: { slug: 'tournament/t/event/e', videogame: { id: 1386, displayName: 'Ultimate' }, tournament: { name: 'T' } },
      slots: [12, variables.opponentId].map((player) => ({ entrant: { id: player, name: `P${player}`, initialSeedNum: 1, participants: [{ player: { id: player } }] }, standing: { stats: { score: { value: 1 } } } })),
      games: [],
    });
    return { ok: true, json: async () => ({ data: { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [node(`12-${variables.opponentId}`)] } } } }) };
  };
  // the failed lookup isn't kept, so trying again asks start.gg again and gets the meetings
  await assert.rejects(settle(h2hHistory(12, 7)), /HTTP 400/);
  const against7 = await settle(h2hHistory(12, 7));
  assert.deepEqual(against7.map((set) => set.id), ['12-7']);
  assert.ok(opponents.includes(7), 'opponent 7 reaches start.gg');
  // another pair is another lookup, not the first pair's meetings
  const against8 = await settle(h2hHistory(12, 8));
  assert.deepEqual(against8.map((set) => set.id), ['12-8']);
  assert.ok(opponents.includes(8), 'opponent 8 reaches start.gg');
});

test('/scout verbose builds on the pages /scout already has, without asking for any again', async () => {
  const asked = fakeStartgg({ 99: 40 });
  await command('scout', { opponent: 'start.gg/user/them' });
  assert.deepEqual(sets(asked, 99), Array.from({ length: 15 }, (_, i) => i + 1));
  const before = asked.length;
  await command('scout', { opponent: 'start.gg/user/them', verbose: true });
  assert.deepEqual(sets(asked.slice(before), 99), Array.from({ length: 15 }, (_, i) => i + 16));
  assert.equal(new Set(asked).size, asked.length, 'nothing asked for twice');
});

test('more pages failing keeps the copy it was adding to', async () => {
  // Them has 30 pages cached from /scout verbose. /stats verbose wants all 60, and page 40 fails
  state.players[2] = { userId: 2, playerId: 99, tag: 'Them', slug: 'user/them' };
  fakeStartgg({ 99: 60 }, { fail: (request) => request === 'sets 99 40' });
  // deferReply marks it like discord does, so the report edits the thinking reply
  const interaction = {
    commandName: 'stats', user: { id: 'me' }, deferred: false,
    options: { getSubcommand: () => null, getString: (name) => (name === 'player' ? '2' : null), getBoolean: (name) => name === 'verbose' },
    deferReply: async () => { interaction.deferred = true; }, editReply: async () => {},
  };
  await assert.rejects(settle(startgg.asCommand(() => handleCommand(interaction))), /HTTP 400/);
  // the 30 pages are still there, so /scout verbose needs none of them again
  const asked = fakeStartgg({ 99: 60 });
  await command('scout', { opponent: 'start.gg/user/them', verbose: true });
  assert.deepEqual(sets(asked, 99), []);
});

test('a first fetch that failed is not kept, so the next try asks again', async () => {
  let failed = false;
  const asked = fakeStartgg({ 40: 1 }, { fail: (request) => request === 'sets 40 1' && !failed && (failed = true) });
  await assert.rejects(settle(setHistory(40)), /HTTP 400/);
  const history = await settle(setHistory(40));
  assert.deepEqual(sets(asked, 40), [1, 1]);
  assert.deepEqual(history.map(({ id }) => id), ['40-1']);
});

test('after 10 minutes only their newest page gets asked for, and new sets show up', async () => {
  const asked = fakeStartgg({ 99: 60 }, { newest: (player) => (player === 99 ? 1 : 0) });
  mock.timers.tick(11 * 60 * 1000);
  const cached = await command('scout', { opponent: 'start.gg/user/them' });
  assert.doesNotMatch(JSON.stringify(cached.at(-1).embeds), /99-new/);
  await drain();
  const replies = await command('scout', { opponent: 'start.gg/user/them' });
  assert.deepEqual(sets(asked, 99), [1]);
  assert.match(JSON.stringify(replies.at(-1).embeds.map((embed) => embed.toJSON())), /set\/99-new/);
});

test('/predict counts every meeting, not just the ones still in the histories', async () => {
  // fresh ids so nothing is cached. every history set here is against player 5, so the only
  // meetings are the two the opponent-filtered lookup finds, like ones older than either history
  state.players = { 7: { userId: 7, playerId: 70, tag: 'Old', slug: 'user/old' }, 8: { userId: 8, playerId: 80, tag: 'Rival', slug: 'user/rival' } };
  const asked = fakeStartgg({ 70: 2, 80: 2 });
  const replies = await command('predict', { player: '7', opponent: '8' });
  // pages 1 and 2 twice for player 70: once for the meetings, once for the history
  assert.deepEqual(sets(asked, 70).toSorted(), [1, 1, 2, 2]);
  assert.deepEqual(sets(asked, 80), [1, 2]);
  assert.match(replies.at(-1).embeds[0].toJSON().description, /\*\*Head-to-head:\*\* \*\*Old\*\* leads 2-0/);
});

test('short /stats lookups with the same filters share one fetch, at the same time or within 3 minutes', async () => {
  // fresh id so nothing is cached
  const asked = fakeStartgg({});
  const stats = (player) => asked.filter((each) => each.startsWith(`stats ${player} `));
  const [a, b] = await settle(Promise.all([statsHistory(101, {}), statsHistory(101, {})]));
  assert.deepEqual(a.sets.map((set) => set.id), b.sets.map((set) => set.id));
  assert.deepEqual(stats(101), ['stats 101  1']);
  // the repeat press asks nothing again
  const before = asked.length;
  await settle(statsHistory(101, {}));
  assert.equal(asked.length, before);
  // different filters are a different window, so they ask again
  await settle(statsHistory(101, { venue: 'online' }));
  assert.deepEqual(stats(101).slice(before), ['stats 101  1']);
  await settle(statsHistory(101, { videogameId: 1 }));
  assert.equal(stats(101).length, 3);
  // 3 minutes later it looks again
  mock.timers.tick(4 * 60 * 1000);
  await settle(statsHistory(101, {}));
  await drain();
  assert.equal(stats(101).length, 4);
});

test('a failed /stats lookup is not kept, so the next try asks again', async () => {
  let failed = false;
  const asked = fakeStartgg({}, { fail: (request) => request === 'stats 102  1' && !failed && (failed = true) });
  await assert.rejects(settle(statsHistory(102, {})), /HTTP 400/);
  const { sets } = await settle(statsHistory(102, {}));
  assert.deepEqual(asked.filter((each) => each.startsWith('stats 102 ')), ['stats 102  1', 'stats 102  1']);
  assert.deepEqual(sets.map((set) => set.id), ['102-stats-1']);
});

test('a restart reads SQLite without a request, but a different filter or expired copy needs a lookup', async () => {
  const asked = fakeStartgg({ 301: 2 });
  openHistory(directory);
  try {
    const first = await settle(setHistory(301));
    closeHistory();
    openHistory(directory);
    const restarted = await import('../src/commands/history.js?restart');
    assert.deepEqual(await restarted.setHistory(301), first);
    assert.deepEqual(sets(asked, 301), [1, 2]);
    await settle(restarted.setHistory(301, 100));
    assert.deepEqual(sets(asked, 301), [1, 2, 1, 2]);
    mock.timers.tick(31 * 60_000);
    await settle(restarted.setHistory(301));
    assert.equal(asked.length, 5);
  } finally {
    closeHistory();
  }
  openHistory(join(directory, 'history.sqlite'));
  assert.deepEqual(await settle(setHistory(302)).then(list => list.map(set => set.id)), ['302-1']);
});

test('idle time refreshes a recurring player once, skips one-offs and stops after inactivity', async () => {
  const asked = fakeStartgg({ 310: 2, 311: 1 });
  await settle(setHistory(310));
  await setHistory(310);
  await settle(setHistory(311));
  mock.timers.tick(9 * 60_000);
  const busy = startgg.getSetHistory(312, 1);
  assert.equal(warmHistory(), undefined);
  await settle(busy);
  await settle(warmHistory());
  assert.equal(warmHistory(), undefined);
  assert.deepEqual(sets(asked, 310), [1, 2, 1]);
  assert.deepEqual(sets(asked, 311), [1]);
  mock.timers.tick(31 * 60_000);
  assert.equal(warmHistory(), undefined);
});

test('dated reports narrow requests and keep undated history separate', async () => {
  const calls = [];
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    const { page, filters } = variables;
    calls.push(filters?.updatedAfter);
    const events = { pageInfo: { totalPages: 6 }, nodes: [{ startAt: page === 1 ? 500 : 499 }] };
    const sets = { pageInfo: { totalPages: 1 }, nodes: [] };
    const data = query.includes('events(query:') ? { user: { events } } : { player: { sets } };
    return { ok: true, json: async () => ({ data }) };
  };
  await settle(setHistory(320, 500));
  await settle(characterHistory(320, 500));
  await settle(h2hHistory(320, 321, 500));
  await settle(statsHistory(320, { since: 500 }));
  assert.deepEqual(calls, [499, 499, 499, 499]);
  await settle(eventHistory(320, 500));
  assert.equal(calls.length, 6);
  await settle(setHistory(320));
  assert.equal(calls.length, 7);
  assert.equal(calls.at(-1), undefined);
});

test('a failed refresh keeps the old answer and a page of all new sets only fetches page one once', async () => {
  fakeStartgg({ 330: 2 });
  const original = await settle(setHistory(330));
  mock.timers.tick(11 * 60_000);
  const failed = fakeStartgg({}, { fail: () => true });
  assert.deepEqual(await setHistory(330), original);
  await drain();
  assert.deepEqual(sets(failed, 330), [1]);

  const asked = fakeStartgg({ 330: 2 });
  const reply = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    const response = await reply(...args);
    const result = await response.json();
    result.data.player.sets.nodes[0].id += '-changed';
    return { ...response, json: async () => result };
  };
  const both = await Promise.all([setHistory(330), setHistory(330)]);
  assert.deepEqual(both, [original, original]);
  await drain();
  assert.deepEqual((await setHistory(330)).map(set => set.id), ['330-1-changed', '330-2-changed']);
  assert.deepEqual(sets(asked, 330), [1, 2]);
});

test('a copy from hours before a restart only costs its newest page', async () => {
  const asked = fakeStartgg({ 340: 3 });
  openHistory(directory);
  try {
    await settle(setHistory(340));
    closeHistory();
    mock.timers.tick(5 * 60 * 60_000);
    openHistory(directory);
    const restarted = await import('../src/commands/history.js?hours-later');
    assert.equal((await settle(restarted.setHistory(340))).length, 3);
    assert.deepEqual(sets(asked, 340), [1, 2, 3, 1]);
  } finally {
    closeHistory();
  }
});

test('start.gg failing still answers from an old copy, until it is due a full read', async () => {
  fakeStartgg({ 350: 2 });
  const original = await settle(setHistory(350));
  fakeStartgg({}, { fail: () => true });
  mock.timers.tick(60 * 60_000);
  assert.deepEqual(await settle(setHistory(350)), original);
  mock.timers.tick(6 * 60 * 60_000);
  await assert.rejects(settle(setHistory(350)), /HTTP 400/);
});

test('a report from a saved copy says how old it is, and a fresh one says nothing', async () => {
  fakeStartgg({});
  const report = async () => (await command('stats', { player: 'user/them' })).at(-1);
  assert.equal((await report()).content, null);
  const lookedUp = Math.floor(Date.now() / 1000);
  mock.timers.tick(5 * 60_000);
  const saved = (await report()).content;
  assert.match(saved, /^-# Results from <t:\d+:R>\. Run it again for anything newer\.$/);
  assert.ok(Math.abs(Number(saved.match(/\d+/)[0]) - lookedUp) < 60, 'the time of the lookup, not of the answer');
  // that report refreshed the copy behind its reply
  await drain();
  assert.equal((await report()).content, null);
  // a background check has no reply to put it on
  mock.timers.tick(5 * 60_000);
  await settle(startgg.inBackground(async () => { await statsHistory(99); assert.equal(startgg.savedAt(), undefined); }));
  await drain();
});

test('a command waiting its turn never holds up the one ahead of it', async () => {
  fakeStartgg({ 360: 1 });
  let finish;
  const first = new Promise((resolve) => { finish = resolve; });
  // the second command gets to the player before the one it's waiting behind does
  const second = startgg.asCommand(() => setHistory(360), () => first);
  let answered = false;
  const ahead = startgg.asCommand(() => setHistory(360)).then(() => { answered = true; });
  for (let i = 0; i < 10 && !answered; i++) {
    mock.timers.tick(1000);
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.ok(answered, 'the first command answered while the second waited');
  finish();
  await settle(Promise.all([ahead, second]));
});

test('saved history drops the oldest copies once it passes its size', () => {
  openHistory(directory);
  try {
    const value = Buffer.alloc(40 * 1024 * 1024);
    for (const key of ['a', 'b', 'c']) {
      mock.timers.tick(1000);
      writeHistory(key, { value, at: Date.now() });
    }
    assert.equal(readHistory('a'), undefined);
    assert.equal(readHistory('b').value.length, value.length);
    assert.equal(readHistory('c').value.length, value.length);
  } finally {
    closeHistory();
  }
});
