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
  assert.match(help, /couldn't finish that answer/);
  assert.match(help, /\/help/);
});

test('AI follows read-only tool requests without tacking a sources list onto every answer', async () => {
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
  assert.equal(answer, 'Here are the recorded results.', 'citation blocks join into one sentence, with no Sources list added');
  assert.match(requests[1].messages.at(-1).content[0].content, /setWins/);
  assert.equal(requests[0].tools[0].max_uses, 5);
  assert.equal(requests[0].tools[0].allowed_domains, undefined, 'web search can reach any public page');
  assert.match(requests[0].system, /most likely person instead of asking/);
  assert.match(requests[0].system, /SMASH ROYALE/);
  assert.equal(requests[0].max_tokens, 16000, 'thinking shares the budget, so it needs room to answer');
  assert.match(requests[0].system, /not a watched video/);
  assert.match(requests[0].system, /Current UTC time: \d{4}-\d\d-\d\dT/);
  assert.equal(requests[1].system, requests[0].system, 'thinking signatures require an unchanged system prompt across tool turns');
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
  assert.match(await askSmash('What can you do?', { client, lookup: async () => { throw Error('fail'); } }), /couldn't finish that answer/);
  assert.equal(n, 3);
  const loop = { messages: { create: async () => ({ content: [{ type: 'tool_use', name: 'unknown', id: 'loop', input: {} }] }) } };
  assert.match(await askSmash('help', { client: loop }), /couldn't finish that answer/);
  assert.match(await askSmash('help', { client: { messages: { create: async () => { throw Error('offline'); } } } }), /couldn't finish that answer/);
});

test('one person can ask several questions without a spending cooldown rejecting them', async () => {
  const client = { messages: { create: async () => ({ content: [{ type: 'text', text: 'answer' }] }) } };
  assert.equal(await askSmash('help', { client, scope: 'cooldown' }), 'answer');
  assert.equal(await askSmash('help', { client, scope: 'cooldown' }), 'answer');
});

test('a stalled model gets a deadline, an honest fallback, and frees its chat slot', async () => {
  let signal;
  const status = [];
  const client = { messages: { create: async (_request, options) => {
    signal = options.signal;
    return new Promise(() => {});
  } } };
  const result = await askSmash('How can I beat Palutena as Joker?', { client, timeoutMs: 10, onStatus: (text) => status.push(text) });
  assert.match(result, /couldn't finish that answer/);
  assert.doesNotMatch(result, /Buffalo file covers/);
  assert.equal(signal.aborted, true);
  assert.match(status[0], /Checking/);
});

test('the relevance failsafe repairs an unrelated reply once and rejects a second bad reply', async () => {
  let checks = 0, answers = 0;
  const client = { messages: { create: async (request) => {
    if (request.system.startsWith('Check whether')) return { content: [{ type: 'text', text: ++checks === 1 ? 'No.' : 'YES' }] };
    answers++;
    return { content: [{ type: 'text', text: answers === 1 ? 'The Buffalo archive covers many players.' : 'As Joker, bait Palutena into an unsafe approach.' }] };
  } } };
  assert.match(await askSmash('How can I beat Palutena as Joker?', { client }), /As Joker/);
  assert.equal(answers, 2);
  const wrong = { messages: { create: async (request) => ({ content: [{ type: 'text', text: request.system.startsWith('Check whether') ? 'NO' : 'Unrelated answer.' }] }) } };
  assert.match(await askSmash('How do I beat Fox in Melee?', { client: wrong }), /couldn't finish that answer/);
  const checkDown = { messages: { create: async (request) => {
    if (request.system.startsWith('Check whether')) throw Error('validator down');
    return { content: [{ type: 'text', text: 'A direct answer.' }] };
  } } };
  assert.equal(await askSmash('help', { client: checkDown }), 'A direct answer.');
});

test('video questions can read transcripts rather than treating a title as evidence', async () => {
  let calls = 0, input;
  const client = { messages: { create: async (request) => {
    if (request.system.startsWith('Check whether')) return { content: [{ type: 'text', text: 'YES' }] };
    if (calls++ === 0) return { content: [{ type: 'tool_use', name: 'youtube_transcript', id: 'captions', input: { video: 'aaaaaaaaaaa', from: 8 } }] };
    assert.match(request.messages.at(-1).content[0].content, /Punish the landing/);
    return { content: [{ type: 'text', text: 'The caption at 8 seconds discusses punishing a landing: https://www.youtube.com/watch?v=aaaaaaaaaaa&t=8s' }] };
  } } };
  const answer = await askSmash('Read this guide', { client, transcript: async (video, options) => {
    input = { video, from: options.from };
    return { available: true, segments: [{ seconds: 8, text: 'Punish the landing.' }] };
  } });
  assert.deepEqual(input, { video: 'aaaaaaaaaaa', from: 8 });
  assert.match(answer, /&t=8s/);
});

test('context stays within one persons channel, is bounded, and keeps only plain exchanges', async () => {
  const seen = [];
  const client = { messages: { create: async (request) => {
    if (request.system.startsWith('Check whether')) return { content: [{ type: 'text', text: 'YES' }] };
    seen.push(JSON.parse(request.messages[0].content));
    return { content: [{ type: 'text', text: 'A useful answer.' }] };
  } } };
  for (const q of ['I play Joker', 'What about landing?', 'And recovery?', 'What about grabs?']) {
    await askSmash(q, { client, contextKey: 'one-person-one-channel' });
  }
  assert.equal(seen[0].previousHelperExchanges.length, 0);
  assert.equal(seen[1].previousHelperExchanges[0].question, 'I play Joker');
  assert.equal(seen[3].previousHelperExchanges.length, 2);
  assert.equal(seen[3].previousHelperExchanges[0].question, 'What about landing?');
  await askSmash('Who am I?', { client, contextKey: 'someone-else-or-another-channel' });
  assert.equal(seen.at(-1).previousHelperExchanges.length, 0);
});

test('live tools validate input, call queued start.gg lookups, and omit Discord connections', async () => {
  const real = globalThis.fetch;
  let requests = 0;
  const filters = [];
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
    else if (query.includes('tournaments(query:')) {
      filters.push(variables.filter);
      data = { tournaments: { pageInfo: { totalPages: 1 }, nodes: [
        { name: 'Monday Night SmashBall 191', slug: 'tournament/mnsb-191', startAt: 3000, city: 'Buffalo', addrState: 'NY', isRegistrationOpen: true,
          owner: { player: { gamerTag: 'TO' } }, events: [{ name: 'Ultimate Singles', numEntrants: 20, videogame: { id: 1386, displayName: 'Ultimate' } }] },
        { name: 'No events yet', slug: 'tournament/empty', startAt: 4000, isOnline: true },
      ] } };
    } else if (query.includes('tournament(slug:')) data = { tournament: variables.slug.endsWith('missing') ? null : { name: 'Local', startAt: 2000, isRegistrationOpen: true, events: [{ name: 'Melee' }] } };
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
    assert.match(t.starts, /^Wednesday, December 31, 1969/, 'times come as Buffalo dates, not unix seconds');
    assert.equal(t.register, 'https://www.start.gg/tournament/local/register');
    assert.match((await tool('upcoming_tournaments', { name: '  ' })).error, /tournament name/);
    assert.match((await tool('upcoming_tournaments', { gameId: '1386' })).error, /game id/);
    assert.equal(filters.length, 0, 'bad input never reaches start.gg');
    const nearby = await tool('upcoming_tournaments', {});
    assert.match(nearby.scope, /60 miles of Buffalo/);
    assert.deepEqual(filters[0].location, { distanceFrom: '42.8864,-78.8784', distance: '60mi' });
    assert.ok(filters[0].upcoming && filters[0].videogameIds.includes(1386) && filters[0].videogameIds.includes(1), 'Smash games only by default');
    const { starts, ...first } = nearby.tournaments[0];
    assert.match(starts, /^Wednesday, December 31, 1969/);
    assert.deepEqual(first, {
      name: 'Monday Night SmashBall 191', slug: 'tournament/mnsb-191', city: 'Buffalo', state: 'NY', organizer: 'TO', registrationOpen: true,
      events: [{ name: 'Ultimate Singles', game: 'Ultimate', entrants: 20 }], link: 'https://www.start.gg/tournament/mnsb-191',
    });
    assert.deepEqual(nearby.tournaments[1].events, []);
    const named = await tool('upcoming_tournaments', { name: ' smashball ', gameId: 1386 });
    assert.match(named.scope, /name matches/);
    assert.equal(filters[1].name, 'smashball');
    assert.equal(filters[1].location, undefined, 'a name search is not limited to Buffalo');
    assert.deepEqual(filters[1].videogameIds, [1386]);
    assert.ok(requests > 0);
  } finally {
    globalThis.fetch = real;
  }
});
