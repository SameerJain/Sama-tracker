import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EmbedBuilder, MessageFlags } from 'discord.js';

// the replies nobody hits often: a bot picked as a player, someone who left, a permission missing, a press that
// died, and the wording of each. these all answer before or instead of the usual report
const directory = mkdtempSync(join(tmpdir(), 'sama-commands-edges-'));
process.env.STATE_DIR = directory;
process.env.CHANNEL_ID = 'posts';
delete process.env.MULTI_GUILD;
delete process.env.ANTHROPIC_API_KEY;
const { state } = await import('../src/store.js');
const { handleButton } = await import('../src/commands/index.js');
const { reportButton, buttonRow, findPlayer, fetchPlayer, statPlayer } = await import('../src/commands/shared.js');
const { notify } = await import('../src/commands/notify.js');
const { matchmakingRole, checkMatchmakingExpiry } = await import('../src/commands/matchmaking.js');
const { MATCHMAKING } = await import('../src/commands/definitions.js');
const { trackAdd, upcoming } = await import('../src/commands/players.js');
const { bracket } = await import('../src/commands/registration.js');
const { headToHead, scout, predict, oddsWithSlippi } = await import('../src/commands/stats.js');
const { toAdd, toRemove, seedFirstTO } = await import('../src/commands/to.js');
const { tournamentAdd } = await import('../src/commands/tournaments.js');
const { setHistory, doublesEvents } = await import('../src/commands/history.js');
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });

const now = () => Math.floor(Date.now() / 1000);
const GAME = Object.keys(MATCHMAKING)[0];

// respond gets the query and the variables and gives back the reply's data. throwing reads as start.gg saying no
function startggSays(respond) {
  startgg.forgetMisses();
  globalThis.fetch = async (_url, options) => {
    if (typeof _url === 'string' && !_url.includes('start.gg')) return { ok: false, status: 404, json: async () => ({}) };
    const { query, variables } = JSON.parse(options.body);
    try {
      const data = respond(query, variables);
      return { ok: true, status: 200, json: async () => ({ data }) };
    } catch (err) {
      return { ok: true, status: 200, json: async () => ({ errors: [{ message: err.message }] }) };
    }
  };
}
const nothingGoes = () => { throw new Error('start.gg says no'); };

// a slash command, what it said kept to read back. to says whether they count as a TO
function command({ id = 'me', strings = {}, numbers = {}, user = null, member = null, memberOf = null, to = true, guild = null, client = null } = {}) {
  const said = [];
  const run = {
    user: { id }, guild, member, client, guildId: guild?.id ?? null, deferred: false, replied: false, ephemeral: false, createdTimestamp: Date.now(), commandName: 'test',
    memberPermissions: { has: () => to },
    options: {
      getString: (name) => strings[name] ?? null, getNumber: (name) => numbers[name] ?? null, getInteger: () => null, getBoolean: () => null,
      getUser: () => user, getMember: () => memberOf,
    },
    isButton: () => false,
    reply: async (body) => { said.push(body); run.replied = true; },
    deferReply: async () => { run.deferred = true; },
    deleteReply: async () => {},
    editReply: async (body) => { said.push(body); return { id: 'reply' }; },
    followUp: async (body) => { said.push(body); return { id: 'more' }; },
  };
  return { run, said, text: () => said.map((body) => (typeof body === 'string' ? body : body?.content ?? '')).join('\n') };
}
const cardText = (said) => JSON.stringify(said.flatMap((body) => body?.embeds ?? []));

// a server with these roles. makes one with roles.create, and members.fetch is what a test gives it
function server({ roles = [], members = async () => new Map() } = {}) {
  const list = [...roles];
  return {
    id: 'guild',
    roles: {
      cache: { find: (fn) => list.find(fn), get: (id) => list.find((role) => role.id === id) },
      create: async (options) => { const role = { id: `made-${list.length}`, ...options }; list.push(role); return role; },
    },
    members: { fetch: members },
  };
}
const person = (id, { roleIds = [], add = async () => {}, remove = async () => {} } = {}) => ({
  id, displayName: `Person ${id}`, roles: { cache: { has: (role) => roleIds.includes(role) }, add, remove },
});
const noRoles = () => { throw Object.assign(new Error('Missing Permissions'), { code: 50013 }); };

beforeEach(() => {
  Object.assign(state, {
    players: {}, links: {}, accounts: {}, tournaments: {}, messages: {}, threads: {}, regPings: [], callPings: [], streamPings: [], nextPings: [], regDmPings: [], startDmPings: [],
    matchmaking: {}, matchmakingExpiry: {}, recentPicks: {}, toRole: {},
  });
});

// a press of this button, the way buttons.test.js does it, with each way it can die
function press(button, { user = 'presser', messageId = 'm1', ephemeral = false, dead = null, channel = null, dm = null } = {}) {
  const calls = [];
  const run = {
    customId: button.toJSON().custom_id, calls,
    user: { id: user, createDM: dm ?? (async () => ({ send: async (body) => calls.push(['dm', body]) })) },
    message: {
      id: messageId, content: '', embeds: [new EmbedBuilder().setTitle('Short report')], components: buttonRow(button), flags: { has: () => ephemeral },
      edit: async (body) => calls.push(['messageEdit', body]),
    },
    channel,
    isButton: () => true,
    deferUpdate: async () => { if (dead) dead(); calls.push(['update']); run.deferred = true; },
    deferReply: async () => { if (dead) dead(); calls.push(['defer']); run.deferred = true; },
    editReply: async (body) => calls.push(['edit', body]),
    deleteReply: async () => calls.push(['delete']),
    followUp: async (body) => calls.push(['followUp', body]),
  };
  return run;
}
const dying = (code) => () => { throw Object.assign(new Error('press died'), { code }); };
const crew = { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew' };
const rival = { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival' };
const emptyHistories = (query) => (query.includes('events(query:')
  ? { user: { events: { pageInfo: { totalPages: 1 }, nodes: [] } } }
  : { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } });

test('a press that dies for a reason that isn\'t an expired one is the caller\'s to report', async () => {
  state.players = { 1: crew };
  const run = press(reportButton('Stats', 'new', 'stats', { player: crew }), { dead: dying(99999), channel: { send: async () => {} } });
  await assert.rejects(handleButton(run), /press died/);
});

test('a retry with nowhere to answer is logged and stops there', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  state.players = { 1: crew };
  const noDm = press(reportButton('Stats', 'private', 'stats', { player: crew }), { dead: dying(10062), dm: async () => { throw new Error('DMs closed'); } });
  await handleButton(noDm);
  assert.match(said.join('\n'), /\/stats button retry failed: couldn't open a DM \(DMs closed\)/);

  said.length = 0;
  const noPost = press(reportButton('Stats', 'new', 'stats', { player: crew }), { dead: dying(10062), channel: { send: async () => { throw new Error('Missing Access'); } } });
  await handleButton(noPost);
  assert.match(said.join('\n'), /\/stats button retry failed: couldn't post \(Missing Access\)/);
});

test('a retry with only words to say still says them', async () => {
  const posted = [];
  const gone = { slug: 'user/gone' };
  startggSays(() => ({ user: null }));
  const run = press(reportButton('Stats', 'new', 'stats', { player: gone }), { dead: dying(10062), channel: { send: async (body) => posted.push(body) } });
  await handleButton(run);
  assert.match(posted[0].content, /Retrying \/stats/);
  assert.match(posted.at(-1).content, /Couldn't find a start\.gg account for that player/);
});

test('a second press whose own ack dies leaves the first to answer, unless it was only already answered', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  state.players = { 1: crew, 2: rival };
  startggSays(emptyHistories);
  const button = reportButton('Full report', 'more', 'h2h', { player: crew, opponent: rival });
  const first = press(button);
  const dead = press(button, { dead: dying(10062) });
  const answered = press(button, { dead: dying(40060) });
  await Promise.all([handleButton(first), handleButton(dead), handleButton(answered)]);
  assert.match(said.join('\n'), /\/h2h button waiter couldn't answer: press died/);
  assert.deepEqual(dead.calls, []);
  assert.match(answered.calls[0][1].content, /already working/);
  assert.equal(answered.calls[0][1].flags, MessageFlags.Ephemeral);
});

test('when the first press fails its waiters share one retry instead of each asking alone', async () => {
  const a = { userId: 301, playerId: 3010, tag: 'Lima', slug: 'user/lima' };
  const b = { userId: 302, playerId: 3020, tag: 'Mike', slug: 'user/mike' };
  state.players = { 301: a, 302: b };
  // the first press's first request is the only one that fails, which sinks that press
  let failures = 1;
  startggSays((query) => {
    if (failures > 0) {
      failures -= 1;
      throw new Error('start.gg says no');
    }
    return emptyHistories(query);
  });
  const button = reportButton('Full report', 'more', 'h2h', { player: a, opponent: b });
  const [first, second, third] = [press(button), press(button), press(button)];
  const [firstPress] = await Promise.allSettled([handleButton(first), handleButton(second), handleButton(third)]);
  assert.match(firstPress.reason.message, /start\.gg says no/);
  // the first waiter runs it again and swaps the report in, and the second only heard it was loading
  const swapped = (run) => run.calls.some(([kind, body]) => kind === 'edit' && /Lima vs Mike/.test(JSON.stringify(body.embeds ?? [])));
  assert.ok(swapped(second));
  assert.deepEqual(third.calls.map(([kind]) => kind), ['update', 'followUp']);
  assert.match(third.calls[1][1].content, /already working/);
});

test('/notification-settings registration says when it couldn\'t change the role, for you or them, and passes on anything else', async () => {
  const guild = server({ roles: [{ id: 'reg', name: 'Reg Reminders', mentionable: true }] });
  const self = command({ strings: { registration: 'on' }, guild, member: person('me', { add: noRoles }) });
  await notify(self.run);
  assert.match(self.text(), /I couldn't change your Reg Reminders role/);
  assert.ok(state.regPings.includes('me'));

  const other = command({ strings: { registration: 'on' }, guild, user: { id: 'them' }, memberOf: person('them', { add: noRoles }) });
  await notify(other.run);
  assert.match(other.text(), /I couldn't change their Reg Reminders role/);

  const broken = command({ strings: { registration: 'off' }, guild, member: person('me', { remove: () => { throw new Error('Discord is out'); } }) });
  await assert.rejects(notify(broken.run), /Discord is out/);
});

test('/notification-settings player:all with nothing changed counts who has what, and who stays out', async () => {
  const none = command({ strings: { player: 'all' } });
  await notify(none.run);
  assert.match(none.text(), /Nobody is tracked yet/);

  state.players = { 1: { ...crew, discordId: 'a' }, 2: { ...rival, discordId: 'b' }, 3: { userId: 3, tag: 'No Discord', slug: 'user/x' } };
  state.callPings = ['a', 'someone-else'];
  const one = command({ strings: { player: 'all' } });
  await notify(one.run);
  assert.match(one.text(), /Pings for 2 tracked players/);
  assert.match(one.text(), /Match calls:\*\* on for 1/);
  assert.match(one.text(), /1 tracked player has no Discord/);

  state.players[4] = { userId: 4, tag: 'Also None', slug: 'user/y' };
  const two = command({ strings: { player: 'all' } });
  await notify(two.run);
  assert.match(two.text(), /2 tracked players have no Discord/);
});

test('a TO changing a tracked player\'s registration ping changes the role too, when they\'re in the server', async () => {
  const added = [];
  state.players = { 1: { ...crew, discordId: 'crew-discord' } };
  const member = person('crew-discord', { add: async (role) => added.push(role.id) });
  const guild = server({ roles: [{ id: 'reg', name: 'Reg Reminders', mentionable: true }], members: async () => member });
  const here = command({ strings: { player: '1', registration: 'on' }, guild });
  await notify(here.run);
  assert.deepEqual(added, ['reg']);
  assert.ok(state.regPings.includes('crew-discord'));

  // left the server, so the ping still changes with nobody to hand a role to
  const gone = command({ strings: { player: '1', registration: 'off' }, guild: server({ members: async () => { throw new Error('Unknown Member'); } }) });
  await notify(gone.run);
  assert.ok(!state.regPings.includes('crew-discord'));
  assert.match(gone.text(), /./);
});

test('a Change pings button from the old longer form still works', async () => {
  state.players = { 1: { ...crew, discordId: 'a' } };
  state.streamPings = ['a'];
  let answer;
  await handleButton({
    customId: 'confirm:notify_all:calls-on_streams-off_nothing-on:me', user: { id: 'me' }, guildId: null, message: null, memberPermissions: { has: () => true },
    reply: async () => {},
    update: async (body) => { answer = body; },
  });
  assert.deepEqual(state.callPings, ['a']);
  assert.deepEqual(state.streamPings, []);
  assert.match(answer.content, /Updated \/notification-settings for 1 tracked player/);
});

test('a timed matchmaking role says hours and minutes', async () => {
  const added = [];
  const { run, text } = command({ strings: { game: GAME }, numbers: { duration: 1.5 }, guild: server(), member: person('me', { add: async (role) => added.push(role.id) }) });
  run.options.getString = (name) => (name === 'game' ? GAME : null);
  await matchmakingRole(run);
  assert.match(text(), /for 1 hour 30 minutes/);
  assert.equal(added.length, 1);
  assert.ok(state.matchmakingExpiry[`me:${GAME}`] > now());
});

test('the matchmaking check drops what it can\'t ever finish and keeps what might work next time', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  // not a game anymore, and nobody in the key
  state.matchmakingExpiry = { 'me:not-a-game': 1, [`:${GAME}`]: 1, [`gone:${GAME}`]: 1 };
  // and the role itself is gone
  assert.deepEqual(await checkMatchmakingExpiry(server(), now()), []);
  assert.deepEqual(state.matchmakingExpiry, {});

  const role = { id: 'role', name: MATCHMAKING[GAME].role };
  state.matchmakingExpiry = { [`me:${GAME}`]: 1 };
  await checkMatchmakingExpiry(server({ roles: [role], members: async () => { throw new Error('Discord is out'); } }), now());
  assert.match(said.join('\n'), /checking matchmaking expiry failed/);
  assert.ok(state.matchmakingExpiry[`me:${GAME}`]);

  said.length = 0;
  const member = person('me', { roleIds: ['role'], remove: async () => { throw new Error('Missing Permissions'); } });
  await checkMatchmakingExpiry(server({ roles: [role], members: async () => new Map([['me', member]]) }), now());
  assert.match(said.join('\n'), /taking the matchmaking role off me failed/);
  assert.ok(state.matchmakingExpiry[`me:${GAME}`]);
});

const account = (id, tag, discordId) => ({ id, slug: `user/${tag.toLowerCase()}`, images: [], player: { id: id * 10, gamerTag: tag }, authorizations: discordId ? [{ externalId: discordId }] : [] });

test('/player-track add on someone already tracked says so', async () => {
  state.players = { 1: { ...crew } };
  startggSays(() => ({ user: account(1, 'Crew') }));
  const { run, text } = command({ strings: { profile: 'user/crew' } });
  await trackAdd(run);
  assert.match(text(), /Already tracking Crew\./);
});

test('/tracked-upcoming for someone only linked asks start.gg, leaving out what they only admin', async () => {
  state.links.me = { userId: 1, playerId: 10, tag: 'Linked', slug: 'user/linked' };
  const soon = (id, name, startAt) => ({ id, name, slug: `tournament/${id}`, startAt, endAt: startAt + 3600, images: [] });
  const list = [soon(61, 'Later', now() + 7200), soon(62, 'Sooner', now() + 3600), soon(63, 'They Admin', now() + 3600)];
  startggSays((query, variables) => {
    if (query.includes('tournaments(query:')) return { u1: { tournaments: { nodes: list } } };
    const found = list.find((each) => String(each.id) === String(variables.id));
    const entrant = { id: 9, isDisqualified: false, standing: { placement: 1, isFinal: false } };
    return { tournament: { ...found, events: [{ id: 1, name: 'Singles', slug: 'e', state: 'CREATED', numEntrants: 8, ...(found.id === 63 ? {} : { u1: entrant }) }] } };
  });
  const { run, said } = command();
  await upcoming(run);
  const cards = cardText(said);
  assert.ok(cards.indexOf('Sooner') < cards.indexOf('Later'));
  assert.doesNotMatch(cards, /They Admin/);
});

test('/bracket-path lists what\'s live and what\'s about to start, with a link to each event', async () => {
  const tracked = { by: 'manual', at: 0, posts: {} };
  state.tournaments = {
    1: { id: 1, name: 'Going', slug: 'tournament/going', startAt: now() - 600, endAt: now() + 3600, images: [], tracked, events: [{ name: 'Singles', slug: 'tournament/going/event/singles' }] },
    2: { id: 2, name: 'About', slug: 'tournament/about', startAt: now() + 300, endAt: now() + 3600, images: [], tracked },
  };
  const { run, said } = command();
  await bracket(run);
  const cards = cardText(said);
  assert.match(cards, /Live/);
  assert.match(cards, /Starting soon/);
  assert.match(cards, /tournament\/going\/event\/singles\/brackets/);
});

test('a missing profile gives a link example and a mistyped name gets a suggestion', async () => {
  startggSays(() => ({ user: null }));
  const own = command();
  own.run.deferred = true;
  assert.equal(await findPlayer(own.run, 'user/deadbeef'), null);
  assert.match(own.text(), /Use their profile link/);

  const typo = command();
  typo.run.deferred = true;
  assert.equal(await fetchPlayer(typo.run, 'just a name'), null);
  assert.match(typo.text(), /just a name|Pick|link/i);
});

test('a bot or someone not in the server can\'t be a stat command\'s player', async () => {
  const bot = command({ user: { id: 'b', bot: true }, memberOf: {} });
  assert.equal(await statPlayer(bot.run), null);
  assert.match(bot.text(), /Bots don't have start\.gg accounts/);
  const left = command({ user: { id: 'gone' } });
  assert.equal(await statPlayer(left.run), null);
  assert.match(left.text(), /Pick someone in this server/);
});

test('/h2h turns down a bot or someone who left the same way', async () => {
  const bot = command({ user: { id: 'b', bot: true }, memberOf: {} });
  await headToHead(bot.run);
  assert.match(bot.text(), /Bots don't have start\.gg accounts/);
  const left = command({ user: { id: 'gone' } });
  await headToHead(left.run);
  assert.match(left.text(), /Pick someone in this server/);
});

test('/h2h and /scout remember a member found through their start.gg, for next time\'s list', async () => {
  state.links.me = { userId: 1, playerId: 10, tag: 'Me', slug: 'user/me' };
  state.accounts.them = 2;
  startggSays((query) => {
    if (query.includes('u1: user') || query.includes('u2: user')) return { u1: account(1, 'Me', 'me'), u2: account(2, 'Them', 'them') };
    return emptyHistories(query);
  });
  const h2h = command({ user: { id: 'them' }, memberOf: {} });
  await headToHead(h2h.run);
  assert.deepEqual(state.recentPicks.me, ['2']);

  state.recentPicks = {};
  const scouted = command({ user: { id: 'them' }, memberOf: {} });
  await scout(scouted.run);
  assert.deepEqual(state.recentPicks.me, ['2']);
});

test('/scout turns down a bot or someone who left once it knows who ran it', async () => {
  state.links.me = { userId: 1, playerId: 10, tag: 'Me', slug: 'user/me' };
  startggSays(() => ({ u1: account(1, 'Me', 'me') }));
  const bot = command({ user: { id: 'b', bot: true }, memberOf: {} });
  await scout(bot.run);
  assert.match(bot.text(), /Bots don't have start\.gg accounts/);
  const left = command({ user: { id: 'gone' } });
  await scout(left.run);
  assert.match(left.text(), /Pick someone in this server/);
});

test('/predict with filters and nobody matching them says the filters are why', async () => {
  state.players = { 1: { ...crew, userId: 401, playerId: 4010 }, 2: { ...rival, userId: 402, playerId: 4020 } };
  state.players = { 401: state.players[1], 402: state.players[2] };
  startggSays(emptyHistories);
  const { run, text } = command({ strings: { player: '401', opponent: '402', since: '2026-01-01' } });
  await predict(run);
  assert.match(text(), /Neither Crew nor Rival has played Ultimate singles on start\.gg matching those filters\./);
});

const twoPlayers = [{ playerId: 1, tag: 'A', slug: 'user/a' }, { playerId: 2, tag: 'B', slug: 'user/b' }];
const meleeSet = (me, them, won, i) => ({
  id: `s${me}${i}`, completedAt: 2_000_000_000 - i * 86400, winnerId: won ? me : them,
  event: { slug: `tournament/e${i}/event/singles`, videogame: { displayName: 'Melee' }, tournament: { name: `e${i}` }, numEntrants: 32 },
  sides: [{ id: me, name: `P${me}`, playerIds: [me], score: won ? 2 : 0 }, { id: them, name: `P${them}`, playerIds: [them], score: won ? 0 : 2 }],
});
const historyOf = (me, them, wins) => Array.from({ length: 6 }, (_, i) => meleeSet(me, them, i < wins, i));

test('melee odds take in slippi ratings when both are ranked, and carry on without them when that fails', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  const [a, b] = twoPlayers;
  const [historyA, historyB] = [historyOf(1, 2, 3), historyOf(2, 1, 3)];
  const options = { game: 'Melee', now: 2_000_000_000 };
  const ranked = [{ rating: 2400, updates: 50, rank: 'Master 1', wins: 30, losses: 20 }, { rating: 1100, updates: 50, rank: 'Silver 1', wins: 20, losses: 30 }];
  const plain = await oddsWithSlippi(a, b, historyA, historyB, options, async () => null, false);
  assert.equal(plain.odds.slippi ?? null, null);
  const withRanks = await oddsWithSlippi(a, b, historyA, historyB, options, async () => ranked, false);
  assert.ok(withRanks.odds.slippi);
  assert.ok(withRanks.odds.chance > plain.odds.chance);
  assert.equal(withRanks.profiles, ranked);

  const failed = await oddsWithSlippi(a, b, historyA, historyB, options, async () => { throw new Error('slippi is out'); }, true);
  assert.match(said.join('\n'), /slippi odds failed: slippi is out/);
  assert.deepEqual(failed.odds, plain.odds);
  assert.equal(failed.profiles, null);
});

test('/t-o role add needs someone in the server, and taking the role off says when the bot can\'t', async (t) => {
  const left = command({ user: { id: 'gone' }, guild: server() });
  await toAdd(left.run);
  assert.match(left.text(), /Pick someone in this server/);

  const role = { id: 'to', name: 'TO' };
  state.toRole = { id: 'to', members: ['me', 'them'] };
  const guild = server({ roles: [role], members: async () => new Map([['me', person('me', { roleIds: ['to'] })], ['them', person('them', { roleIds: ['to'] })]]) });
  const { run, text } = command({ guild, member: person('me', { roleIds: ['to'] }), user: { id: 'them' }, memberOf: person('them', { roleIds: ['to'], remove: noRoles }) });
  run.options.getUser = () => ({ id: 'them' });
  await toRemove(run);
  assert.match(text(), /I couldn't take the TO role off Person them/);
  assert.ok(state.toRole.members.includes('them'));

  const broken = command({ guild, member: person('me', { roleIds: ['to'] }), user: { id: 'them' }, memberOf: person('them', { roleIds: ['to'], remove: () => { throw new Error('Discord is out'); } }) });
  await assert.rejects(toRemove(broken.run), /Discord is out/);

  // the first TO comes on the next start when start.gg can't say who that is
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  state.toRole = {};
  startggSays(nothingGoes);
  await seedFirstTO(guild);
  assert.match(said.join('\n'), /giving the first TO the role failed/);
  assert.notEqual(state.toRole.seeded, true);
});

test('tracking a tournament warns when its thread can\'t start, and why', async () => {
  const found = { id: 71, name: 'Warned', slug: 'tournament/warned', startAt: now() + 86400, endAt: now() + 90000, registrationClosesAt: now() + 80000, isRegistrationOpen: true, images: [], events: [] };
  startggSays(() => ({ tournament: found, participants: { nodes: [] } }));
  const noThreads = command({ strings: { tournament: 'tournament/warned' }, client: { channels: { cache: { get: () => ({ id: 'posts' }) } } } });
  await tournamentAdd(noThreads.run);
  assert.match(noThreads.text(), /Threads can't be started in <#posts>/);

  state.tournaments = {};
  const missing = command({
    strings: { tournament: 'tournament/warned' },
    client: { channels: { cache: { get: () => ({ id: 'posts', threads: {}, client: { user: { id: 'bot' } }, permissionsFor: () => ({ has: () => false }) }) } } },
  });
  await tournamentAdd(missing.run);
  assert.match(missing.text(), /I need .* in <#posts> to start its thread/);

  // with what it needs there's nothing to warn about
  state.tournaments = {};
  const fine = command({
    strings: { tournament: 'tournament/warned' },
    client: { channels: { cache: { get: () => ({ id: 'posts', threads: {}, client: { user: { id: 'bot' } }, permissionsFor: () => ({ has: () => true }) }) } } },
  });
  await tournamentAdd(fine.run);
  assert.doesNotMatch(fine.text(), /to start its thread|Threads can't be started/);
  assert.match(fine.text(), /Warned/);
});

test('the set history cache lets go of whoever was looked up longest ago once it\'s over its pages', async () => {
  const askedAbout = [];
  startggSays((query, variables) => {
    askedAbout.push(variables.playerId ?? variables.id);
    return { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [] } } };
  });
  // more than the cache holds, at the biggest size a lookup asks for
  for (let id = 9000; id < 9060; id += 1) await setHistory(id, { lifetime: true });
  const before = askedAbout.length;
  await setHistory(9059, { lifetime: true });
  assert.equal(askedAbout.length, before, 'the newest is still kept');
  await setHistory(9000, { lifetime: true });
  assert.ok(askedAbout.length > before, 'the oldest had to be asked for again');
});

test('doubles placements start.gg couldn\'t give aren\'t kept, so the next report asks again', async () => {
  const player = { userId: 81, playerId: 810, tag: 'Dubs', slug: 'user/dubs' };
  startggSays(nothingGoes);
  await assert.rejects(doublesEvents(player, [1]));
  await new Promise((resolve) => setImmediate(resolve));
  let asked = 0;
  startggSays(() => { asked += 1; return {}; });
  assert.deepEqual(await doublesEvents(player, [1]), []);
  assert.equal(asked, 1);
});
