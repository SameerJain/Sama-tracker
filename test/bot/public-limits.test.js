import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { OWNER, asOwner, fakeServer, roster, signIn } from '../helpers/website.js';
import { OverBudget, claudeClient, overBudget } from '../../src/ai/claude.js';
import { askSmash } from '../../src/ai/ask.js';
import { countQuestion, countSamAiQuestion } from '../../src/ai/daily-limit.js';
import { handleMention } from '../../src/ai/mentions.js';
import { askSamAi } from '../../src/ai/samai.js';
import { handleButton } from '../../src/commands/buttons.js';
import { handleCommand } from '../../src/commands/index.js';
import { makeFun } from '../../src/fun/generated.js';
import { post } from '../../src/fun/index.js';
import { readiness } from '../../src/master/readiness.js';
import { leaveBlocked } from '../../src/master/server-data.js';
import { countAnswer } from '../../src/master/usage.js';
import { inGuildContext, state } from '../../src/store.js';
import { autoTrack, postMatchCalls, postNewSets, postNextOpponents, refreshCrew } from '../../src/tracker/index.js';
import { postRollCall } from '../../src/tracker/starting.js';
import { updateTournaments } from '../../src/tracker/tournaments.js';
import { answer, fakeInteraction } from '../helpers/interaction.js';
import { mockApi } from '../helpers/startgg.js';

// what keeps a bot open to strangers' servers from costing too much: the AI budget, each person's AI questions, and how
// much one server can track

const settle = async () => { for (let i = 0; i < 100; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

beforeEach(() => {
  delete process.env.MULTI_GUILD;
  state.channelId = 'posts';
});

// two dollars of sonnet's million tokens
const spendTwoDollars = (at) => countAnswer('claude-sonnet-5-5', { input_tokens: 90_000, output_tokens: 182_000 }, at);

test('claude isn\'t called once the day\'s budget is spent, whatever it\'s for, and is again the next day', async (t) => {
  t.after(() => { delete process.env.ANTHROPIC_API_KEY; });
  process.env.ANTHROPIC_API_KEY = 'fake';
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json({ content: [{ type: 'text', text: 'hi' }], usage: { input_tokens: 1, output_tokens: 1 } });
  };
  const ask = (kind) => claudeClient(1000, kind).messages.create({ model: 'claude-haiku-5-5', max_tokens: 10, messages: [] });
  state.aiLimits = { dollars: 2, questions: 25 };
  await ask();
  assert.equal(calls, 1);
  spendTwoDollars();
  await assert.rejects(ask(), OverBudget);
  await assert.rejects(ask('fun'), OverBudget);
  assert.equal(calls, 1);

  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 86_400_000 });
  await ask();
  assert.equal(calls, 2);

  state.aiLimits = { dollars: 0, questions: 25 };
  await assert.rejects(ask(), OverBudget);
});

const broke = { messages: { create: async () => { throw new OverBudget(); } } };

test('the helper says the budget is gone, and doesn\'t take that for an answer to build on', async (t) => {
  const said = t.mock.method(console, 'error', () => {});
  assert.match(await askSmash('how do I beat Snake', { client: broke, contextKey: 'broke' }), /^The bot has used up its AI budget for today\. Try again tomorrow\.$/);
  assert.equal(said.mock.callCount(), 0);
  const asked = [];
  const client = { messages: { create: async (request) => {
    asked.push(request.messages[0].content);
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'YES shield more' }] };
  } } };
  await askSmash('and Fox?', { client, contextKey: 'broke' });
  assert.deepEqual(JSON.parse(asked[0]).previousHelperExchanges, []);
});

test('a spanish server gets sam.ai\'s english answer with a note once the budget is gone', async (t) => {
  t.mock.method(console, 'error', () => {});
  state.messages = { language: 'es' };
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => 'i just press A' });
  assert.match(await askSamAi('hola', '1', broke), /^i just press A\n\n-# El bot ya gastó su presupuesto de IA de hoy/);
});

test('fun posts made already still go out with the budget gone, then the line, and more get made the next day', async (t) => {
  const failed = t.mock.method(console, 'error', () => {});
  globalThis.fetch = async (url) => ({
    ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(4),
    json: async () => ({ query: { pages: [{ title: 'File:Fox.png', imageinfo: [{ url: 'https://images.example/fox.png', descriptionurl: 'https://www.ssbwiki.com/File:Fox.png' }] }] } }),
  });
  let written = 0;
  const client = { messages: { create: async () => {
    written += 1;
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'made ahead' }] };
  } } };
  const fun = makeFun({ name: 'budget', line: 'BUDGET', category: 'Screenshots', prompt: 'p', styles: ['a rant'], points: ['one', 'two', 'three'] }, client);
  await settle();
  const waiting = () => state.funQueue.budget.length;
  assert.equal(waiting(), 5);
  spendTwoDollars();
  state.aiLimits = { dollars: 2, questions: 25 };
  assert.equal(overBudget(), true);
  const paidFor = written;

  // nothing gets rewritten or made while it's gone
  fun.useLanguage('es');
  for (let left = 4; left >= 0; left -= 1) {
    assert.equal((await fun.takePost()).text, 'made ahead');
    assert.equal(waiting(), left);
  }
  const run = fakeInteraction('budget', { user: 'fan', guildId: 'home' });
  await post(run, fun);
  await settle();
  assert.equal(answer(run), 'BUDGET');
  assert.deepEqual(failed.mock.calls.map((call) => call.arguments.join(' ')).filter((line) => line.startsWith('budget')),
    ['budget failed: today\'s AI budget is spent'], 'one line in the logs for the command, and none for the queue');
  assert.equal(written, paidFor);

  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 86_400_000 });
  assert.equal((await fun.takePost()).text, 'made ahead');
  await settle();
  assert.equal(waiting(), 5);
});

test('everyone gets so many AI questions a day, every server and every way to ask together', async (t) => {
  state.aiLimits = { dollars: 5, questions: 3 };
  const client = { user: { id: 'bot-id' }, application: { owner: { id: OWNER } } };
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => 'i just press A' });
  const ask = async (command, values, rest) => {
    const run = fakeInteraction(command, { values, user: 'curious', guildId: 'home', channelId: 'posts', client, ...rest });
    await handleCommand(run);
    return JSON.stringify(answer(run));
  };
  const mention = async (id) => {
    const sent = [];
    const reply = async ({ content }) => { sent.push(content); };
    await handleMention({
      content: '<@1> how often did Tea attend', guildId: 'home', channelId: 'posts', author: { id }, reply,
      mentions: { has: () => true }, channel: { sendTyping: async () => {} },
    }, client);
    return sent.join('\n');
  };
  const out = /You've used up your AI questions for today\. Try again tomorrow\./;

  // the link and a question with nothing in it aren't questions
  await ask('samai', { link: true });
  await ask('samai', {});
  assert.doesNotMatch(await ask('ask-me', { prompt: 'how often did Tea attend' }), out);
  assert.match(await ask('samai', { prompt: 'whats your main' }), /i just press A/);
  assert.doesNotMatch(await mention('curious'), out);

  assert.match(await mention('curious'), out);
  assert.match(await ask('ask-me', { prompt: 'how often did Tea attend' }), out);
  assert.match(await ask('samai', { prompt: 'whats your main' }), out);
  // someone else has their own, and whoever runs the bot has no limit
  assert.doesNotMatch(await mention('someone-else'), out);
  state.aiLimits.questions = 0;
  assert.match(await mention('someone-new'), out);
  assert.doesNotMatch(await mention(OWNER), out);
  assert.equal(countQuestion({ user: { id: 'an-admin' }, client, master: true }), null);

  state.aiLimits.questions = 3;
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 86_400_000 });
  assert.doesNotMatch(await mention('curious'), out);
});

test('sam.ai questions through the bot stop at a set number a day, everyone together', (t) => {
  const client = { user: { id: 'bot-id' }, application: { owner: { id: OWNER } } };
  const ask = () => countSamAiQuestion({ user: { id: 'curious' }, client });
  // a fresh day, so questions counted by earlier tests don't count here
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 86_400_000 });
  for (let i = 0; i < 100; i++) assert.equal(ask(), null);
  assert.match(ask(), /sam\.ai questions through the bot are used up for today\. Try again tomorrow\./);
  assert.equal(countSamAiQuestion({ user: { id: OWNER }, client }), null, 'whoever runs the bot never runs out');
  assert.equal(countSamAiQuestion({ user: { id: 'curious' }, client, master: true }), null, 'neither does the website');
  // someone else is still out today, and tomorrow starts over
  assert.match(ask(), /used up for today/);
  t.mock.timers.tick(86_400_000);
  assert.equal(ask(), null);
});

test('the ready check looks for Create Events once Discord events are on', () => {
  const line = (...permissions) => {
    const server = fakeServer();
    server.members.me = { permissions: new PermissionsBitField(permissions.map((name) => PermissionFlagsBits[name])) };
    return readiness(server).find(({ label }) => label === 'Can make Discord events');
  };
  assert.equal(line('ManageEvents'), undefined);
  state.messages = { events: true };
  assert.deepEqual(line('ManageEvents'), { label: 'Can make Discord events', ok: false, say: 'No. Give its role Create Events.' });
  assert.equal(line('CreateEvents').ok, true);
});

// everything below is one server of many, with this much tracked already
const startAt = Math.floor(Date.now() / 1000) + 864_000;
const players = (count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, { userId: i + 1, playerId: i + 1, tag: `P${i + 1}`, slug: `user/${i + 1}` }]));
const tournaments = (count) => Object.fromEntries(Array.from({ length: count }, (_, i) => {
  const id = i + 1;
  return [id, { id, name: `Weekly ${id}`, slug: `tournament/weekly-${id}`, startAt, endAt: startAt, entries: [], userIds: [], tracked: { by: 'manual', at: 0 } }];
}));
const register = (id) => ({ gamerTag: `P${id}`, player: { id, gamerTag: `P${id}` }, user: { id, slug: `user/${id}` } });

function inBusyServer(saved, run) {
  process.env.MULTI_GUILD = 'true';
  return inGuildContext('busy', async () => {
    Object.assign(state, { players: {}, tournaments: {}, messages: {}, perks: null, channelId: 'posts' }, saved);
    await run();
  });
}

async function ask(command, values) {
  const run = fakeInteraction(command, { values, guildId: 'busy', channelId: 'posts', guild: fakeServer({ id: 'busy' }) });
  await handleCommand(run);
  return run.calls.filter(([what]) => what !== 'defer').at(-1)[1];
}

// presses a button on something the bot said
async function press(message, label) {
  const { custom_id: customId } = message.components[0].toJSON().components.find((button) => button.label === label);
  const calls = [];
  await handleButton({
    customId, guildId: 'busy', channelId: 'posts', user: { id: 'crew-discord' }, isButton: () => true, memberPermissions: { has: () => true },
    update: async (payload) => { calls.push(payload); }, reply: async (payload) => { calls.push(payload); }, editReply: async () => {},
  });
  return calls[0];
}

const full = /^This server already tracks 100 players, the most one server can\. Stop tracking someone first, or ask for more in the support server: https:\/\/discord\.gg\/\w+$/;
const profile = (id) => ({ id, slug: `user/${id}`, images: [], player: { id, gamerTag: `P${id}` }, authorizations: [] });
const answerProfiles = ({ query }) => {
  if (query.includes('participants(')) return roster([register(100), register(101), register(102)]);
  if (/tournament\((slug|id):/.test(query)) return { tournament: { id: 900, name: 'Big One', slug: 'tournament/big-one', startAt, endAt: startAt, numAttendees: 3, images: [], isRegistrationOpen: true, registrationClosesAt: startAt, events: [] } };
  if (query.includes('user(slug:')) return { user: profile(101) };
  return Object.fromEntries([...query.matchAll(/u(\d+): user/g)].map(([, id]) => [`u${id}`, profile(Number(id))]));
};

test('a server stops at 100 tracked players, unless the bot\'s owner lifted it or it\'s the bot\'s only one', async () => {
  mockApi(answerProfiles);
  await inBusyServer({ players: players(99) }, async () => {
    await ask('player-track add', { profile: 'start.gg/user/101' });
    assert.equal(state.players[101].tag, 'P101');
    assert.equal((await ask('player-track add', { profile: 'start.gg/user/101' })).content, 'Already tracking P101.');
    delete state.players[1];
    state.players[500] = { userId: 500, tag: 'P500' };
    delete state.players[101];
    state.players[501] = { userId: 501, tag: 'P501' };
    assert.match((await ask('player-track add', { profile: 'start.gg/user/101' })).content, full);
    assert.equal(state.players[101], undefined);
    state.perks = { ai: false, unlimited: true };
    await ask('player-track add', { profile: 'start.gg/user/101' });
    assert.equal(Object.keys(state.players).length, 101);
  });
  delete process.env.MULTI_GUILD;
  state.players = players(100);
  await ask('player-track add', { profile: 'start.gg/user/101' });
  assert.equal(Object.keys(state.players).length, 101);
});

test('Undo can\'t go past the limit, but a server that was already past it gets everyone back', async () => {
  await inBusyServer({ players: players(100) }, async () => {
    const removed = await press(await ask('player-track remove', { player: '1' }), 'Stop tracking');
    state.players[200] = { userId: 200, tag: 'P200' };
    assert.match((await press(removed, 'Undo')).content, full);
    assert.equal(state.players[1], undefined);

    state.players = players(130);
    const gone = await press(await ask('player-track remove', { player: '1' }), 'Stop tracking');
    assert.equal((await press(gone, 'Undo')).content, 'Tracking P1 again, with the same settings as before.');
    assert.equal(Object.keys(state.players).length, 130);

    // everyone, since nobody here has a discord on start.gg
    const cleaned = await press(await ask('t-o cleanup', { no_discord: true }), 'Untrack them');
    state.players = { 200: { userId: 200, tag: 'P200' } };
    assert.equal((await press(cleaned, 'Undo')).content, 'Tracking 129 players again, with the same settings as before.');
    assert.equal(Object.keys(state.players).length, 130);
  });
});

test('tracking in bulk says how many fit and stops at the limit', async () => {
  signIn(fakeServer({ id: 'busy' }));
  mockApi(answerProfiles);
  await inBusyServer({ players: players(99) }, async () => {
    const preview = await asOwner('busy', 'preview-tracking', { source: 'tournament', tournament: 'big-one' });
    assert.deepEqual([preview.matched, preview.adding, preview.fits], [3, 3, 1]);
    assert.deepEqual(await asOwner('busy', 'track-players', { token: preview.token }), { added: 1 });
    assert.equal(Object.keys(state.players).length, 100);
  });
});

test('a tournament with more than 256 people isn\'t tracked or read, unless the owner lifted the limit', async () => {
  signIn(fakeServer({ id: 'busy' }));
  const huge = (events, numAttendees) => (sent) => {
    const data = answerProfiles(sent);
    if (data.tournament?.name) Object.assign(data.tournament, { events, numAttendees });
    return data;
  };
  mockApi(huge([{ id: 1, name: 'Singles', numEntrants: 257 }], 300));
  await inBusyServer({}, async () => {
    const big = { tournament: 'start.gg/tournament/big-one' };
    assert.match((await ask('t-o tournament add', big)).content, /^Big One has an event with more than 256 people in it/);
    assert.equal(state.tournaments[900], undefined);
    const preview = () => asOwner('busy', 'preview-tracking', { source: 'tournament', tournament: 'huge-one' });
    assert.match((await preview()).error, /more than 256 people/);
    state.perks = { ai: false, unlimited: true };
    assert.match((await ask('t-o tournament add', big)).content, /^Tracking Big One\./);
  });
});

test('one that got too big after it was tracked only has its smaller events read', async () => {
  const live = {
    ...tournaments(1)[1], startAt: startAt - 864_000, endAt: startAt, lastCheck: startAt,
    events: [{ id: 41, slug: 'a', numEntrants: 257, state: 'ACTIVE' }, { id: 42, slug: 'b', numEntrants: 256, state: 'ACTIVE' }],
  };
  await inBusyServer({ tournaments: { 1: live }, messages: { calls: true, next: true, sets: true } }, async () => {
    const read = async () => {
      const asked = new Set();
      mockApi(({ query }) => {
        for (const [, id] of query.matchAll(/event\(id: (\d+)\)/g)) asked.add(id);
        if (query.includes('participants(')) asked.add('people');
        return {};
      });
      for (const check of [postNewSets, postMatchCalls, postNextOpponents]) await check({});
      await refreshCrew(live, null);
      return [...asked].sort();
    };
    assert.deepEqual(await read(), ['42']);
    state.perks = { ai: false, unlimited: true };
    assert.deepEqual(await read(), ['41', '42', 'people']);
  });
});

test('a tournament nobody here is in costs no requests, and stays for Undo and auto-track', async () => {
  const [stopped, theirs] = Object.values(tournaments(2));
  delete stopped.tracked;
  delete theirs.tracked;
  await inBusyServer({ tournaments: { 1: { ...stopped, autoSkip: true, userIds: [5] }, 2: { ...theirs, userIds: [6] } }, players: { 6: { userId: 6, tag: 'P6' } } }, async () => {
    const asked = [];
    mockApi(({ query, variables }) => {
      if (/tournament\(id:/.test(query)) asked.push(variables.id);
      return {};
    });
    await updateTournaments();
    assert.deepEqual([asked.map(Number), state.tournaments[1]?.autoSkip], [[2], true]);
  });
});

test('one nobody here is in goes once it\'s over, so tracking someone who was there never posts its old placements', async () => {
  const yesterday = Math.floor(Date.now() / 1000) - 86_400;
  const [gone, parked, theirs] = Object.values(tournaments(3)).map(({ tracked: _, ...tournament }) => ({
    ...tournament, userIds: [5], startAt: yesterday, endAt: yesterday,
  }));
  await inBusyServer({ tournaments: { 1: gone, 2: { ...parked, archivedAt: 1 }, 3: { ...theirs, userIds: [6] } }, players: { 6: { userId: 6, tag: 'P6' } } }, async () => {
    mockApi(() => { throw new Error('start.gg is out'); });
    await updateTournaments();
    assert.deepEqual(Object.keys(state.tournaments), ['2', '3']);
  });
});

test('a Tournament starting post for everyone never reads a list that\'s too big for the server', async () => {
  const soon = Math.floor(Date.now() / 1000) + 1800;
  const big = { ...tournaments(1)[1], startAt: soon, endAt: soon + 3600, entries: [], events: [{ id: 41, slug: 'a', numEntrants: 257 }] };
  await inBusyServer({ messages: { starting: true, startingList: 'everyone' } }, async () => {
    const asked = [];
    mockApi(({ query }) => {
      asked.push(query);
      return roster([]);
    });
    await postRollCall(big, {});
    assert.equal(asked.length, 0);
    state.perks = { ai: false, unlimited: true };
    await postRollCall(big, {});
    assert.equal(asked.length, 1);
  });
});

test('/socials stops at 50 links, by hand and by Undo, but only where there are limits', async () => {
  const links = (count) => Array.from({ length: count }, (_, i) => ({ name: `Link ${i}`, url: `https://example.com/${i}` }));
  const add = async (link) => (await ask('t-o socials add', { name: 'More', link })).content;
  const tooMany = /can have 50 links\. Remove one first/;
  await inBusyServer({ socials: links(49) }, async () => {
    assert.match(await add('example.com/fifty'), /^Added/);
    assert.match(await add('example.com/more'), tooMany);
    const removed = await ask('t-o socials remove', { link: 'https://example.com/1' });
    assert.match(await add('example.com/more'), /^Added/);
    assert.match((await press(removed, 'Undo')).content, tooMany);
    assert.equal(state.socials.length, 50);
    // past it already, so everything can still go back
    state.socials = links(60);
    assert.match((await press(await ask('t-o socials remove', { link: 'https://example.com/1' }), 'Undo')).content, /^Put /);
    state.perks = { ai: false, unlimited: true };
    assert.match(await add('example.com/another'), /^Added/);
  });
  delete process.env.MULTI_GUILD;
  state.socials = links(50);
  assert.match(await add('example.com/fifty'), /^Added/);
});

test('a server\'s own preview checks 2,000 people at most, its own first', async () => {
  const asked = [];
  const busy = fakeServer({ id: 'busy' });
  busy.members.fetch = async ({ user }) => { if (Array.isArray(user)) asked.push(...user); return new Map(); };
  signIn(busy);
  process.env.MULTI_GUILD = 'true';
  state.guilds.calm = { accounts: Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`calm-${i}`, i + 1])) };
  await inGuildContext('busy', async () => { state.links = { mine: { userId: 9, tag: 'Mine' } }; });
  await asOwner('busy', 'preview-tracking', { source: 'server' });
  assert.deepEqual([asked.length, asked[0]], [2000, 'mine']);
  delete state.guilds.calm;
});

test('/who-registered and /registration-warn turn down a tournament with more than 256 people', async () => {
  let lists = 0;
  let people = 257;
  mockApi((sent) => {
    if (sent.query.includes('participants(')) lists += 1;
    const answered = answerProfiles(sent);
    if (answered.tournament?.numAttendees) answered.tournament.numAttendees = people;
    return answered;
  });
  await inBusyServer({}, async () => {
    const turnedDown = 'Big One has more than 256 people, the most this server can look up. Ask for more in the support server: https://discord.gg/DZr28HYrWM';
    assert.equal((await ask('who-registered', { tournament: 'big-one' })).content, turnedDown);
    assert.equal((await ask('registration-warn', { tournament: 'big-one', user: { id: 'someone', displayName: 'Someone' } })).content, turnedDown);
    assert.equal(lists, 0);
    people = 256;
    await ask('who-registered', { tournament: 'big-one' });
    assert.equal(lists, 1);
  });
});

test('a server stops at 20 upcoming Discord events, and one that started frees a spot', async () => {
  mockApi(answerProfiles);
  const events = (count, at) => Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, { eventId: `e${i}`, slug: `tournament/w${i}`, startAt: at }]));
  await inBusyServer({ discordEvents: events(20, startAt) }, async () => {
    assert.match((await ask('t-o tournament event', { tournament: 'big-one' })).content, /^This server already has 20 upcoming Discord events from me/);
    state.discordEvents[1].startAt = 1;
    assert.doesNotMatch((await ask('t-o tournament event', { tournament: 'big-one' })).content, /already has/);
  });
});

test('the bot won\'t join a server whose owner has a blocked account, and stays where it already was', () => {
  const left = [];
  const server = { id: 'theirs', name: 'Theirs', ownerId: 'troll', leave: async () => { left.push('theirs'); } };
  state.users.troll = { name: 'Troll', blocked: { at: 1, by: 'Sammy', reason: null } };
  assert.deepEqual([leaveBlocked(server), leaveBlocked(server, { joining: true })], [false, true]);
  state.users.troll.blocked = null;
  assert.equal(leaveBlocked(server, { joining: true }), false);
  assert.deepEqual(left, ['theirs']);
  delete state.users.troll;
});

test('a server gets one preview at a time, however many tabs ask', async () => {
  signIn(fakeServer({ id: 'busy' }), fakeServer({ id: 'calm' }));
  let answerNow;
  const holding = new Promise((resolve) => { answerNow = resolve; });
  mockApi(async (sent) => {
    await holding;
    return answerProfiles(sent);
  });
  process.env.MULTI_GUILD = 'true';
  const preview = (server, tournament) => asOwner(server, 'preview-tracking', { source: 'tournament', tournament });
  const first = [preview('busy', 'one-tab'), preview('busy', 'one-tab'), preview('calm', 'one-tab')];
  await settle();
  assert.match((await preview('busy', 'other-tab')).error, /last preview is still loading/);
  answerNow();
  assert.deepEqual((await Promise.all(first)).map(({ matched }) => matched), [3, 3, 3]);
  assert.equal((await preview('busy', 'other-tab')).matched, 3);
});

test('a server stops at 10 tournaments that aren\'t over, by hand, by name and by Undo', async () => {
  mockApi(answerProfiles);
  const tooMany = /^This server already tracks 10 tournaments that aren't over, the most one server can\./;
  await inBusyServer({ tournaments: tournaments(10) }, async () => {
    const big = { tournament: 'start.gg/tournament/big-one' };
    assert.match((await ask('t-o tournament add', { ...big, add_event: 'on' })).content, tooMany);
    assert.equal(state.tournaments[900], undefined);

    state.messages = { autoTrackNames: ['weekly'] };
    const found = { id: 11, name: 'Weekly 11', slug: 'tournament/weekly-11', startAt, endAt: startAt, userIds: [], events: [] };
    assert.equal(autoTrack(found), false);
    // one that's over makes room
    state.tournaments[1].resultsPosted = true;
    assert.equal(autoTrack(found), true);
    state.tournaments[11] = found;

    const removed = await press(await ask('t-o tournament remove', { tournament: 'weekly-2' }), 'Stop tracking');
    state.tournaments[12] = { ...tournaments(12)[12] };
    assert.match((await press(removed, 'Undo')).content, tooMany);
    delete state.tournaments[12];
    assert.match((await ask('t-o tournament add', big)).content, /^Tracking Big One\./);
  });
});
