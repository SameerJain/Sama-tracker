import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// the corners of /slippi and the slippi checks: what they say when there's nothing to find, and failures
const directory = mkdtempSync(join(tmpdir(), 'sama-slippi-edges-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { state } = await import('../src/store.js');
const slippi = await import('../src/slippi.js');
slippi.setRequestGap(0);
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);
const { postRankChanges, findSlippiCodes, health } = await import('../src/tracker.js');
const { postSeasonWrapUp } = await import('../src/tracker/slippi.js');
const { slippiAdd, slippiRank, slippiChoices, slippiLeaderboard } = await import('../src/commands/slippi.js');
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });

const now = () => Math.floor(Date.now() / 1000);

let users = {};
let startggAnswer = () => ({});

function user({ uid, code, rating = 1500, updates = 20, wins = 10, losses = 5, history = [] }) {
  return {
    fbUid: uid, displayName: code.split('#')[0], connectCode: { code },
    rankedNetplayProfile: {
      id: `RANKED_SINGLES-${uid}-season-5`, ratingOrdinal: rating, ratingUpdateCount: updates, wins, losses,
      dailyGlobalPlacement: null, dailyRegionalPlacement: null, continent: 'EUROPE', characters: [],
    },
    rankedNetplayProfileHistory: history,
  };
}

function answerAll() {
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('images.example')) return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) };
    const { query, variables } = JSON.parse(options.body);
    if (String(url).includes('internal.slippi.gg')) {
      const all = Object.values(users);
      const found = (value) => all.find((each) => each.fbUid === value || each.connectCode.code === value) ?? null;
      return { ok: true, json: async () => ({ data: Object.fromEntries(Object.entries(variables).map(([name, value]) => [name.replace('v', 'u'), found(value)])) }) };
    }
    if (query.includes('videogame(id:')) return { ok: true, json: async () => ({ data: { videogame: { characters: [] } } }) };
    try {
      const data = startggAnswer(query);
      return { ok: true, json: async () => ({ data }) };
    } catch (err) {
      return { ok: true, json: async () => ({ errors: [{ message: err.message }] }) };
    }
  };
}

// a command run, with what it answered kept to read back. to says whether they count as a TO
function command({ id = 'me', values = {}, to = false, picked = null } = {}) {
  const said = [];
  const interaction = {
    user: { id }, guild: null, deferred: false, replied: false,
    memberPermissions: { has: () => to },
    options: { getBoolean: (name) => values[name] ?? null, getString: (name) => values[name] ?? null, getUser: () => picked, getMember: () => null },
    reply: async (body) => { said.push(body); interaction.replied = true; },
    deferReply: async () => { interaction.deferred = true; },
    deleteReply: async () => {},
    editReply: async (body) => { said.push(body); },
    followUp: async (body) => { said.push(body); },
  };
  return { interaction, said };
}
const reading = (said) => said.map((body) => body.content ?? '').join('\n');
const linkMe = () => { state.links.me = { userId: 1, playerId: 10, tag: 'Me', slug: 'user/me' }; };

beforeEach(() => {
  users = {};
  startggAnswer = () => ({ p10: { sets: { nodes: [] } } });
  Object.assign(state, { slippi: {}, slippiSkipped: [], slippiWrapped: [], players: {}, links: {}, messages: {} });
  answerAll();
});

test('/slippi add with no code says what it needs, for yourself and for someone else', async () => {
  const self = command();
  await slippiAdd(self.interaction);
  assert.match(reading(self.said), /Add a connect code.*connect Discord on start\.gg/);

  const other = command({ to: true, picked: { id: 'them', displayName: 'Them' } });
  await slippiAdd(other.interaction);
  assert.match(reading(other.said), /Them isn't tracked or linked/);
});

test('/slippi add with no code and none on start.gg points at typing one', async () => {
  linkMe();
  const { interaction, said } = command();
  await slippiAdd(interaction);
  assert.match(reading(said), /Couldn't find a connect code on Me's start\.gg.*code:/);
  assert.deepEqual(state.slippi, {});
});

test('a TO already on the watchlist under another code is told how to change it', async () => {
  state.slippi.old = { uid: 'old', code: 'OLD#1', name: 'Old', discordId: 'me' };
  // a typed code with no pick is nobody's for a TO, so this one picks themselves
  const { interaction, said } = command({ to: true, values: { code: 'NEW#2' }, picked: { id: 'me', displayName: 'Me' } });
  await slippiAdd(interaction);
  assert.match(reading(said), /You're on the watchlist as Old \(OLD#1\)\. `\/slippi remove`/);
});

test('/slippi rank with nothing typed and no code anywhere says to add one', async () => {
  linkMe();
  const { interaction, said } = command();
  await slippiRank(interaction);
  assert.match(reading(said), /Couldn't find a connect code on Me's start\.gg\. Add yours/);
});

test('the watchlist picker matches names, codes and tags, starts-with first', () => {
  state.players = { 1: { userId: 1, tag: 'Crew Tag' } };
  state.slippi = {
    a: { uid: 'a', code: 'AAA#1', name: 'Zed Anna' },
    b: { uid: 'b', code: 'BBB#2', name: 'Anna' },
    c: { uid: 'c', code: 'CCC#3', name: 'Other', userId: 1 },
    d: { uid: 'd', code: 'DDD#4', name: 'Same', userId: 2 },
  };
  state.players[2] = { userId: 2, tag: 'Same' };
  assert.deepEqual(slippiChoices('anna').map((choice) => choice.value), ['b', 'a']);
  // a start.gg tag different from the slippi name shows both, and the same one shows once
  assert.equal(slippiChoices('crew')[0].name, 'Crew Tag · Other · CCC#3');
  assert.equal(slippiChoices('same')[0].name, 'Same · DDD#4');
});

test('the picker offers a typed code to look up, unless that code is already on the list', () => {
  state.slippi = { a: { uid: 'a', code: 'AAA#1', name: 'Anna' } };
  assert.deepEqual(slippiChoices('zzz#9', { anyCode: true })[0], { name: 'Look up ZZZ#9', value: 'ZZZ#9' });
  assert.deepEqual(slippiChoices('aaa#1', { anyCode: true }).map((choice) => choice.value), ['a']);
  // typed codes only count where they can be looked up
  assert.match(slippiChoices('zzz#9')[0].name, /Nobody on the watchlist matches "zzz#9"/);
});

test('an empty picker says why, and never hands discord an empty value', () => {
  assert.deepEqual(slippiChoices(''), [{ name: 'Nobody on the Slippi watchlist yet, /slippi add someone first', value: 'nobody' }]);
  state.slippi = { a: { uid: 'a', code: 'AAA#1', name: 'Anna' } };
  const [choice] = slippiChoices('x'.repeat(150));
  assert.equal(choice.name.length, 100);
  assert.equal(choice.value.length, 100);
  // discord takes 25 at most
  state.slippi = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`u${i}`, { uid: `u${i}`, code: `AA#${i}`, name: `Player ${i}` }]));
  assert.equal(slippiChoices('player').length, 25);
});

test('a failed search for connect codes is logged and goes again tomorrow', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Crew' } };
  startggAnswer = () => { throw new Error('start.gg says no'); };
  await findSlippiCodes();
  assert.match(said.join('\n'), /finding slippi codes failed/);
  assert.equal(state.players[1].slippiSearchedAt, undefined);
});

test('falling back to pending isn\'t a rank change, and a rank change discord turns down is tried again', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  const season = 'RANKED_SINGLES-u1-season-5';
  state.slippi.u1 = { uid: 'u1', code: 'CREW#1', name: 'CREW', rank: 'Silver 1', rating: 1100, updates: 20, wins: 10, losses: 5, season };
  // too few sets to be ranked
  users.u1 = user({ uid: 'u1', code: 'CREW#1', updates: 1 });
  const sent = [];
  await postRankChanges({ send: async (message) => { sent.push(message); } });
  assert.deepEqual(sent, []);
  assert.equal(state.slippi.u1.rank, 'Pending');

  state.slippi.u1 = { uid: 'u1', code: 'CREW#1', name: 'CREW', rank: 'Silver 1', rating: 1100, updates: 20, wins: 10, losses: 5, season };
  users.u1 = user({ uid: 'u1', code: 'CREW#1', rating: 2100 });
  await postRankChanges({ send: async () => { throw new Error('Discord said no'); } });
  assert.match(said.join('\n'), /posting a slippi rank change for CREW#1 failed/);
  assert.equal(state.slippi.u1.rank, 'Silver 1');
  assert.equal(health.slippiError, null);
});

test('a season nobody on the watchlist finished gets marked, with no card', async () => {
  const season = { name: 'Season 5', endedAt: new Date((now() - 3600) * 1000).toISOString(), wins: 1, losses: 1, rating: 1000 };
  const sent = [];
  await postSeasonWrapUp(new Map([['gone', { seasons: [season] }]]), { send: async (message) => { sent.push(message); } }, now());
  assert.deepEqual(sent, []);
  assert.deepEqual(state.slippiWrapped, ['Season 5']);
});

test('hide_inactive keeps pending players with one ranked set and never changes the watchlist', async () => {
  const show = async (hide_inactive) => {
    const { interaction, said } = command({ values: { hide_inactive } });
    await slippiLeaderboard(interaction);
    const { embeds: [card], files: [badge] } = said[0];
    assert.equal(card.data.thumbnail.url, `attachment://${badge.name}`);
    return card.data;
  };
  state.slippi = {
    idle: { name: 'Idle', code: 'IDLE#1', rank: 'Unranked', updates: 0, wins: 0, losses: 0 },
    active: { name: 'Playing', code: 'PLAY#1', rank: 'Pending', updates: 1, wins: 0, losses: 1 },
  };
  const card = await show(true);
  assert.match(card.title, /leaderboard · 1/);
  assert.match(card.description, /Playing.*0-1/);
  assert.doesNotMatch(card.description, /Idle/);
  assert.doesNotMatch(card.description, /hide_inactive:True/);
  const shownAll = await show(false);
  assert.match(shownAll.description, /Idle/);
  assert.match(shownAll.description, /hide_inactive:True/);
  delete state.slippi.active;
  assert.match((await show(true)).description, /Nobody on the watchlist has played/);
  assert.match((await show(false)).description, /Idle/);
});
