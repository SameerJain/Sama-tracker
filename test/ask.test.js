import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// no key, so the helper answers from the committed buffalo file instead of calling claude
const directory = mkdtempSync(join(tmpdir(), 'sama-ask-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { askSmash } = await import('../src/ask.js');
const { setRequestGap } = await import('../src/startgg.js');
setRequestGap(0);
after(() => rmSync(directory, { recursive: true, force: true }));

test('empty questions get a pointer, made questions get refused', async () => {
  assert.match(await askSmash('  '), /Ask something/);
  assert.match(await askSmash('how were you made'), /don't answer that/);
  assert.match(await askSmash('who made you'), /don't answer that/);
});

test('a buffalo tag gets its attendance line, anything else gets the file plus live pointers', async () => {
  const line = await askSmash('how often did KingCoreyFTW attend');
  assert.match(line, /KingCoreyFTW/);
  assert.match(line, /recorded tournaments/);
  assert.ok(line.length <= 1900, `answer is ${line.length} chars`);

  const help = await askSmash('how do I use the bot');
  assert.match(help, /Buffalo file covers/);
  assert.match(help, /\/stats/);
});

test('AI follows read-only tool requests and preserves source citations', async () => {
  const requests = [];
  const client = { messages: { create: async (request) => {
    requests.push(structuredClone(request));
    if (requests.length === 1) return { content: [
      { type: 'tool_use', name: 'buffalo_stats', id: 'local', input: { player: 'KingCoreyFTW', gameId: 1386 } },
      { type: 'tool_use', name: 'startgg_player', id: 'live', input: { profile: 'user/deadbeef' } },
    ] };
    return { content: [
      { type: 'text', text: 'Here are the recorded ' },
      { type: 'text', text: 'results.', citations: [{ url: 'https://www.supermajor.gg/ultimate/player/test' }] },
    ] };
  } } };
  let lookedUp;
  const answer = await askSmash('Look up KingCoreyFTW', { client, lookup: async (profile) => { lookedUp = profile; return { tag: 'KingCoreyFTW' }; } });
  assert.equal(lookedUp, 'user/deadbeef');
  assert.match(answer, /https:\/\/www.supermajor.gg\/ultimate\/player\/test/);
  assert.match(answer, /^Here are the recorded results\./, 'citation blocks do not split a sentence over new lines');
  assert.match(requests[1].messages.at(-1).content[0].content, /setWins/);
  assert.equal(requests[0].tools[0].max_uses, 3);
  assert.match(requests[0].system, /not a watched video/);
  assert.match(requests[0].system, /Current UTC time: \d{4}-\d\d-\d\dT/);
  assert.doesNotMatch(JSON.stringify(requests), /discordId/);
});

test('failed sources, paused search, empty answers, and tool budgets never invent a result', async () => {
  let n = 0;
  const client = { messages: { create: async () => {
    n++;
    if (n === 1) return { stop_reason: 'pause_turn', content: [] };
    if (n === 2) return { content: [
      { type: 'tool_use', name: 'startgg_player', id: 'bad', input: { profile: 'user/nope' } },
      ...Array.from({ length: 5 }, (_, i) => ({ type: 'tool_use', name: 'unknown', id: `u${i}`, input: {} })),
    ] };
    return { content: [] };
  } } };
  assert.match(await askSmash('What can you do?', { client, lookup: async () => { throw Error('fail'); } }), /Buffalo file covers/);
  assert.equal(n, 3);
  const loop = { messages: { create: async () => ({ content: [{ type: 'tool_use', name: 'unknown', id: 'loop', input: {} }] }) } };
  assert.match(await askSmash('help', { client: loop }), /Buffalo file covers/);
  assert.match(await askSmash('help', { client: { messages: { create: async () => { throw Error('offline'); } } } }), /Buffalo file covers/);
});

test('slash and mention calls share a per-person AI spending cooldown', async () => {
  const client = { messages: { create: async () => ({ content: [{ type: 'text', text: 'answer' }] }) } };
  assert.equal(await askSmash('help', { client, scope: 'cooldown' }), 'answer');
  assert.match(await askSmash('help', { client, scope: 'cooldown' }), /Wait 30 seconds/);
});

test('live tools validate input, call queued start.gg lookups, and omit Discord connections', async () => {
  const real = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async (_url, options) => {
    requests++;
    const { query, variables } = JSON.parse(options.body);
    let data;
    const user = { id: 1, slug: 'user/deadbeef', player: { id: 10, gamerTag: 'Player' }, images: [], authorizations: [{ externalId: 'private-discord-id' }] };
    if (query.includes('events(query:')) {
      data = { user: { events: { pageInfo: { totalPages: 1 }, nodes: [
        { name: 'Melee', slug: 'tournament/local/event/melee', startAt: 100, state: 'COMPLETED', videogame: { id: 1, displayName: 'Melee' }, tournament: { name: 'Local' }, userEntrant: { standing: { placement: 1 } } },
        { name: 'Ultimate', startAt: 200, state: 'COMPLETED', videogame: { id: 1386 }, tournament: { name: 'Local' }, userEntrant: { standing: { placement: 2 } } },
      ] } } };
    } else if (query.includes('sets(')) data = { player: { sets: { pageInfo: { totalPages: 2 }, nodes: [] } } };
    else if (query.includes('player(id:')) data = { player: { id: 10, gamerTag: 'Player', user } };
    else if (query.includes('tournament(slug:')) data = { tournament: variables.slug.endsWith('missing') ? null : { name: 'Local', startAt: 2000, isRegistrationOpen: true, events: [{ name: 'Melee' }] } };
    else data = { user: variables.slug.endsWith('missing') ? null : user };
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  async function tool(name, input) {
    let result, turn = 0;
    const client = { messages: { create: async (req) => {
      if (turn++ === 0) return { content: [{ type: 'tool_use', id: 'tool', name, input }] };
      result = JSON.parse(req.messages.at(-1).content[0].content);
      return { content: [{ type: 'text', text: 'done' }] };
    } } };
    await askSmash('lookup', { client });
    return result;
  }
  try {
    assert.match((await tool('startgg_player', { profile: 'http://localhost/.env' })).error, /profile slug/);
    assert.match((await tool('startgg_player', { profile: 'user/deadbeef', page: 0 })).error, /page/);
    assert.deepEqual(await tool('startgg_player', { profile: 'user/missing' }), { found: false });
    const p = await tool('startgg_player', { profile: 'user/deadbeef', page: 2 });
    assert.equal(p.page, 2);
    assert.equal(p.history.totalPages, 2);
    assert.doesNotMatch(JSON.stringify(p), /private-discord-id/);
    assert.equal((await tool('startgg_player', { profile: '10' })).tag, 'Player');
    const lifetime = await tool('startgg_player', { profile: '10', event_history: true });
    assert.equal(lifetime.placements.total, 2);
    assert.equal(lifetime.placements.byGame.find((g) => g.game.id === 1).titles, 1);
    const filtered = await tool('startgg_player', { profile: '10', event_history: true, gameId: 1, since: 50, until: 150 });
    assert.equal(filtered.placements.total, 1);
    const outside = await tool('startgg_player', { profile: '10', event_history: true, since: 300 });
    assert.equal(outside.placements.total, 0);
    assert.match((await tool('startgg_tournament', { slug: 'http://localhost' })).error, /slug/);
    assert.deepEqual(await tool('startgg_tournament', { slug: 'tournament/missing' }), { found: false });
    const t = await tool('startgg_tournament', { slug: 'tournament/local' });
    assert.equal(t.isRegistrationOpen, true);
    assert.equal(t.register, 'https://www.start.gg/tournament/local/register');
    assert.ok(requests > 0);
  } finally {
    globalThis.fetch = real;
  }
});
