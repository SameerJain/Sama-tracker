import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import '../helpers/startgg.js';
import { askSmash } from '../../src/ai/ask.js';
import { fitResult } from '../../src/ai/fit-result.js';
import { lookUp } from '../../src/ai/lookups.js';
import { HELPER_MODEL } from '../../src/fun/generated.js';
import { state } from '../../src/store.js';

// no key, so the helper answers from the committed buffalo file instead of calling claude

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
  const answer = await askSmash('Look up KingCoreyFTW', { client, lookUp: async (call) => {
    if (call.name === 'buffalo_stats') return lookUp(call);
    lookedUp = call.input.profile;
    return { tag: 'KingCoreyFTW' };
  } });
  assert.equal(lookedUp, 'user/deadbeef');
  assert.equal(answer, 'Here are the recorded results.', 'citation blocks join into one sentence, with no Sources list added');
  assert.match(requests[1].messages.at(-1).content[0].content, /setWins/);
  assert.equal(HELPER_MODEL, 'claude-haiku-5-5', 'the helper stays on haiku while fun posts moved to sonnet');
  assert.ok(requests.every((request) => request.model === HELPER_MODEL), 'every helper request, validator included, uses haiku');
  assert.equal(requests[0].tools[0].max_uses, 5);
  assert.deepEqual(requests.find((r) => r.system.startsWith('Check whether')).thinking, { type: 'disabled' }, 'between_tools is sonnet 5.5 only and 400s on haiku');
  assert.equal(requests[0].tools[0].allowed_domains, undefined, 'web search can reach any public page');
  assert.match(requests[0].system, /most likely person instead of asking/);
  assert.match(requests[0].system, /SMASH ROYALE/);
  assert.match(requests[0].system, /Never list their events one by one/);
  assert.match(requests[0].system, /A lookup, like a date, a result, a link or who someone is, gets just the answer and its link/);
  assert.match(requests[0].system, /none goes over 1500/);
  assert.match(requests[0].system, /not about Smash or this bot, reply with one short sentence/);
  assert.match(requests[0].system, /Nerves, tilt, losing streaks and confidence at tournaments are Smash questions/);
  assert.equal(requests[0].max_tokens, 16000, 'thinking shares the budget, so it needs room to answer');
  assert.match(requests[0].system, /not a watched video/);
  assert.match(requests[0].system, /Mention a video or VOD only with its link/);
  assert.match(requests[0].system, /Name only commands in the supplied commands list/);
  assert.match(requests[0].system, /who-registered/);
  assert.match(requests[0].system, /never attribute it in the text/);
  assert.match(requests[0].system, /Start with the answer itself, never a restatement of the question/);
  assert.match(requests[0].system, /If one line answers it, send only that line, and a fragment is fine/);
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
  assert.match(await askSmash('What can you do?', { client, lookUp: async () => { throw Error('fail'); } }), /couldn't finish that answer/);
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
  assert.equal(status.length, 0, 'an unqueued job sends no status while it stalls');
});

test('coaching drops trailing research notes before checking and remembering the reply', async () => {
  const seen = [];
  const tip = 'Bait the jump, then punish the landing.';
  const client = { messages: { create: async (request) => {
    seen.push(JSON.parse(request.messages[0].content));
    if (request.system.startsWith('Check whether')) return { content: [{ type: 'text', text: 'YES' }] };
    const tail = seen.length === 1 ? 'Missing: I only found a summary.' : "**What's missing:** No captions.";
    return { content: [{ type: 'text', text: tip + '\n\n' + tail }] };
  } } };
  for (const q of ['how can i beat palutena as joker', 'what about landing?']) {
    assert.equal(await askSmash(q, { client, contextKey: 'joker' }), tip);
  }
  assert.equal(seen[1].answer, tip);
  assert.equal(seen[2].previousHelperExchanges[0].answer, tip);
});

test('a server with the Buffalo commands off gets no Buffalo data, and is told not to assume it\'s there', async (t) => {
  t.after(() => { state.messages = {}; });
  const requests = [];
  const client = { messages: { create: async (request) => {
    requests.push(request);
    return { content: [{ type: 'text', text: request.system.startsWith('Check whether') ? 'YES' : 'An answer.' }] };
  } } };
  const ask = async () => {
    requests.length = 0;
    await askSmash('how often did KingCoreyFTW attend', { client });
    const [{ system, tools, messages }] = requests;
    return [/This server is not in Buffalo/.test(system), tools.some(({ name }) => name === 'buffalo_stats'), 'localPlayers' in JSON.parse(messages[0].content)];
  };
  assert.deepEqual(await ask(), [false, true, true]);
  state.messages = { commandsOff: ['data'] };
  assert.deepEqual(await ask(), [true, false, false]);
  assert.match((await lookUp({ name: 'upcoming_tournaments', input: {} }, 'any locals this week?')).error, /needs a tournament or series name here/);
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
  // the real reply on 2026-12-10 was a 400 with this message, not the documented 402
  const lowBalance = Object.assign(Error('400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}'), { status: 400 });
  for (const err of [lowBalance, Object.assign(Error('billing'), { status: 402 })]) {
    const broke = { messages: { create: async () => { throw err; } } };
    assert.equal(await askSmash('who is samatron', { client: broke, contextKey: 'out-of-credits' }), 'Error code 67.', 'no credits reads as a plain error, with no archive lines');
  }
  let remembered;
  await askSmash('who is samatron', { contextKey: 'out-of-credits', client: { messages: { create: async (request) => {
    remembered ??= JSON.parse(request.messages[0].content).previousHelperExchanges;
    return { content: [{ type: 'text', text: 'A direct answer.' }] };
  } } } });
  assert.deepEqual(remembered, [], 'the error is not remembered as an exchange');
  const checkDown = { messages: { create: async (request) => {
    if (request.system.startsWith('Check whether')) throw Error('validator down');
    return { content: [{ type: 'text', text: 'A direct answer.' }] };
  } } };
  assert.equal(await askSmash('help', { client: checkDown }), 'A direct answer.');
});

test('a retry only gets the web searches the first try did not use', async () => {
  const run = async (used) => {
    const seen = [];
    let answers = 0;
    const client = { messages: { create: async (request) => {
      if (request.system.startsWith('Check whether')) return { content: [{ type: 'text', text: seen.length < 2 ? 'NO' : 'YES' }] };
      seen.push(request);
      return { content: [{ type: 'text', text: `answer ${++answers}` }], usage: { server_tool_use: { web_search_requests: used } } };
    } } };
    const answer = await askSmash('How do I beat Fox?', { client });
    return [answer, seen.map((request) => request.tools.find(({ name }) => name === 'web_search')?.max_uses ?? null)];
  };
  assert.deepEqual(await run(3), ['answer 2', [5, 2]]);
  assert.deepEqual(await run(5), ['answer 2', [5, null]], 'none left means no web search on the retry');
  assert.deepEqual(await run(0), ['answer 2', [5, 5]]);
});

test('video questions can read transcripts rather than treating a title as evidence', async () => {
  let calls = 0, input;
  const client = { messages: { create: async (request) => {
    if (request.system.startsWith('Check whether')) return { content: [{ type: 'text', text: 'YES' }] };
    if (calls++ === 0) return { content: [{ type: 'tool_use', name: 'youtube_transcript', id: 'captions', input: { video: 'aaaaaaaaaaa', from: 8 } }] };
    assert.match(request.messages.at(-1).content[0].content, /Punish the landing/);
    return { content: [{ type: 'text', text: 'The caption at 8 seconds discusses punishing a landing: https://www.youtube.com/watch?v=aaaaaaaaaaa&t=8s' }] };
  } } };
  const answer = await askSmash('Read this guide', { client, lookUp: async (call) => {
    input = call.input;
    return { available: true, segments: [{ seconds: 8, text: 'Punish the landing.' }] };
  } });
  assert.deepEqual(input, { video: 'aaaaaaaaaaa', from: 8 });
  assert.match(answer, /&t=8s/);
});

test('an oversized tool result keeps whole records and says what was left out', async () => {
  let sent;
  let stage = 0;
  const client = { messages: { create: async (request) => {
    if (request.system.startsWith('Check whether')) return { content: [{ type: 'text', text: 'YES' }] };
    if (stage++ === 0) return { content: [{ type: 'tool_use', name: 'startgg_player', id: 'big', input: { profile: 'user/deadbeef' } }] };
    sent = request.messages.at(-1).content[0].content;
    return { content: [{ type: 'text', text: 'A useful answer.' }] };
  } } };
  await askSmash('How often did Big attend?', { client, lookUp: async () => ({ tag: 'Big', history: Array.from({ length: 2000 }, (_, i) => ({ set: i, note: 'x'.repeat(40) })) }) });
  assert.ok(sent.length <= 30000);
  const parsed = JSON.parse(sent);
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.tag, 'Big');
  assert.ok(parsed.history.length > 100 && parsed.history.length < 2000);
  assert.equal(typeof parsed.history.at(-1).set, 'number');

  // no list to shrink (one huge field) and a plain string both still come back as whole, bounded JSON
  const round = (result) => {
    sent = fitResult(result);
    return JSON.parse(sent);
  };
  const preview = round({ blob: 'x'.repeat(40000) });
  assert.equal(preview.truncated, true);
  assert.ok(sent.length <= 30000);
  const blobbed = round('y'.repeat(40000));
  assert.ok(sent.length <= 30000 && blobbed.endsWith('[truncated]'));
  const wrapped = round(Array.from({ length: 2000 }, (_, i) => ({ set: i, note: 'x'.repeat(40) })));
  assert.equal(wrapped.truncated, true);
  assert.ok(wrapped.results.length > 100 && wrapped.results.length < 2000);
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
    if (query.includes('participants(query:')) {
      data = { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: variables.id === 2 ? [] : [{ gamerTag: 'IcyYoYo', user: { id: 5, slug: 'user/abc', authorizations: [{ externalId: 'private-discord-id' }] } }] } } };
    } else if (query.includes('standings(query:')) {
      data = { e7: { state: 'COMPLETED', standings: { nodes: [{ placement: 1, isFinal: true, entrant: { name: 'IcyYoYo' } }] } } };
    } else if (query.includes('events(query:')) {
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
    } else if (query.includes('tournament(slug:')) {
      const kind = variables.slug.split('/')[1];
      data = { tournament: kind === 'missing' ? null : { id: { hidden: 2, big: 3 }[kind] ?? 1, name: 'Local', startAt: kind === 'big' ? 9e9 : 2000, isRegistrationOpen: true,
        numAttendees: { hidden: null, big: 500 }[kind] ?? 1, ...(kind === 'local' && { events: [{ id: 7, name: 'Melee', slug: 'tournament/local/event/melee' }] }) } };
    }
    else data = { user: variables.slug.endsWith('missing') ? null : user };
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  async function tool(name, input, question = 'lookup') {
    let result, turn = 0;
    const client = { messages: { create: async (req) => {
      if (turn++ === 0) return { content: [{ type: 'tool_use', id: 'tool', name, input }] };
      result = JSON.parse(req.messages.at(-1).content[0].content);
      return { content: [{ type: 'text', text: 'done' }] };
    } } };
    await askSmash(question, { client });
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
    assert.deepEqual(t.registered, ['IcyYoYo']);
    assert.deepEqual(t.events, [{ name: 'Melee', link: 'https://www.start.gg/tournament/local/event/melee', finished: true, top8: [{ placement: 1, tag: 'IcyYoYo' }] }]);
    assert.doesNotMatch(JSON.stringify(t), /private-discord-id/, 'registered tags only, never discord ids');
    assert.equal((await tool('startgg_tournament', { slug: 'tournament/hidden' })).registered, 'hidden by the organizer');
    const before = requests;
    const big = await tool('startgg_tournament', { slug: 'tournament/big' });
    assert.equal(big.registered, null);
    assert.deepEqual(big.events, []);
    assert.equal(requests - before, 1, 'a big upcoming tournament costs one request: no entrant list, no results');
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
    const upstate = 'when is next upstate ny major';
    const regional = await tool('upcoming_tournaments', { name: 'major' }, upstate);
    assert.equal(filters[2].addrState, 'NY');
    assert.equal(filters[2].name, undefined);
    assert.equal(filters[2].location, undefined);
    assert.match(regional.scope, /New York/);
    assert.match(regional.scope, /web_search/);
    await tool('upcoming_tournaments', {}, 'Next tournament in upstate New York?');
    assert.equal(filters[3].addrState, 'NY');
    await tool('upcoming_tournaments', { name: 'Metroplex Major' });
    assert.equal(filters[4].name, 'Metroplex Major');
    assert.ok(requests > 0);
  } finally {
    globalThis.fetch = real;
  }
});
