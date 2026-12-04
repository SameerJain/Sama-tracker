import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeDocument, fakeStorage, blockedStorage } from './helpers/fake-dom.js';

const directory = mkdtempSync(join(tmpdir(), 'sama-master-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.MULTI_GUILD;
process.env.MASTER_KEY = 'test-key';
process.env.STARTGG_TOKEN = 'fake-token';
process.env.GUILD_ID = 'guild-1';

const { state, save, forGuild } = await import('../src/store.js');
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);
const master = await import('../src/master.js');
const { masterScript } = await import('../src/master-page.js');
const { startHealth, stopHealth } = await import('../src/health.js');

const OWNER = '300000000000000001';
const MEMBER = '300000000000000002';
const TEXT = '100000000000000001';
const VOICE = '100000000000000002';
const THREAD = '100000000000000003';
const TO_ROLE = '200000000000000001';

const now = Math.floor(Date.now() / 1000);
const fakeUser = {
  id: 1, slug: 'user/crew', images: [{ url: 'http://img/crew.png' }],
  player: { id: 10, gamerTag: 'Crew' }, authorizations: [{ externalId: MEMBER }],
};
const fakeTournament = {
  id: 7, name: 'Local', slug: 'tournament/local', startAt: now + 10 * 86400, endAt: now + 10 * 86400 + 3600,
  city: 'Buffalo', addrState: 'NY', venueName: 'Hall', venueAddress: '1 Main St', isOnline: false, isRegistrationOpen: true,
  images: [{ type: 'profile', url: 'http://img/t.png' }, { type: 'banner', url: 'http://img/b.png' }],
};
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (typeof url !== 'string' || !url.includes('api.start.gg')) return originalFetch(url, opts);
  const { query, variables } = JSON.parse(opts.body);
  if (query.includes('user(slug:')) {
    if (variables.slug.includes('nobody')) return { status: 200, ok: true, json: async () => ({ data: { user: null } }) };
    return { status: 200, ok: true, json: async () => ({ data: { user: fakeUser } }) };
  }
  // by id too, or the background check after /t-o tournament add takes it for deleted and drops it
  if (/tournament\((slug|id):/.test(query)) return { status: 200, ok: true, json: async () => ({ data: { tournament: fakeTournament } }) };
  return { status: 200, ok: true, json: async () => ({ data: {} }) };
};
after(async () => { globalThis.fetch = originalFetch; await stopHealth().catch(() => {}); rmSync(directory, { recursive: true, force: true }); });

// just enough of a logged in discord client: one server with a text channel, a voice channel, a thread and two roles
const everything = { has: () => true, missing: () => [] };
const channel = (id, name, type, text = true) => ({ id, name, type, isTextBased: () => text, isThread: () => type === 11, permissionsFor: () => everything });
const users = {
  [OWNER]: { id: OWNER, bot: false, username: 'sam', displayName: 'Sam' },
  [MEMBER]: { id: MEMBER, bot: false, username: 'crew', displayName: 'Crew' },
};
const guild = {
  id: 'guild-1', name: 'Buffalo Smash',
  channels: { cache: new Map([[TEXT, channel(TEXT, 'bot', 0)], [VOICE, channel(VOICE, 'voice', 2, false)], [THREAD, channel(THREAD, 'thread', 11)]]) },
  roles: { cache: new Map([['guild-1', { id: 'guild-1', name: '@everyone' }], [TO_ROLE, { id: TO_ROLE, name: 'TO' }]]) },
  members: {
    fetch: async (id) => {
      if (typeof id === 'object') return new Map(id.user.map((each) => [each, { id: each }]));
      if (!users[id]) throw new Error('unknown member');
      return { id, displayName: users[id].displayName, roles: { cache: new Map() } };
    },
  },
};
const client = {
  guilds: { cache: new Map([['guild-1', guild]]) },
  users: { fetch: async (id) => users[id] ?? Promise.reject(new Error('unknown user')) },
  application: { owner: null, async fetch() { this.owner = { id: OWNER }; } },
  user: { id: 'bot', displayAvatarURL: () => 'https://cdn.example/avatar.png' },
  channels: { cache: guild.channels.cache },
};

const command = (name, values, guildId) => master.masterAction(guildId, 'command', { name, values });
const press = (customId, guildId) => master.masterAction(guildId, 'button', { customId });
const text = (out) => out.messages.map((reply) => [reply.content, ...(reply.embeds ?? []).map((card) => JSON.stringify(card))].join(' ')).join('\n');

test('the master key comes from MASTER_KEY, then ADMIN_SECRET, then nothing', () => {
  assert.equal(master.masterKey({ MASTER_KEY: 'a' }), 'a');
  assert.equal(master.masterKey({ ADMIN_SECRET: 'b' }), 'b');
  assert.equal(master.masterKey({}), '');
});

test('auth needs the key and the right bearer', () => {
  assert.equal(master.masterAuthorized({ headers: { authorization: 'Bearer test-key' } }, { MASTER_KEY: 'test-key' }), true);
  assert.equal(master.masterAuthorized({ headers: { authorization: 'Bearer wrong' } }, { MASTER_KEY: 'test-key' }), false);
  assert.equal(master.masterAuthorized({ headers: {} }, { MASTER_KEY: 'test-key' }), false);
  assert.equal(master.masterAuthorized({ headers: { authorization: 'Bearer test-key' } }, {}), false);
  assert.equal(master.masterAuthorized({ headers: { authorization: 'Bearer b' } }, { ADMIN_SECRET: 'b' }), true);
});

test('before discord is up, a command still runs, as a stand-in owner with no server to look at', async () => {
  const snap = master.masterSnapshot();
  assert.deepEqual(snap.servers, [{ id: 'guild-1', name: 'guild-1' }]);
  assert.equal(snap.current, 'guild-1');
  assert.deepEqual([snap.channels, snap.roles], [[], []]);
  const out = await command('help', {});
  assert.equal(out.ok, true);
  assert.match(text(out), /\/help verbose:True/);
});

test('the snapshot names the server and offers its text channels, its roles and every command the page can run', () => {
  master.setMasterClient(client);
  const snap = master.masterSnapshot('guild-1');
  assert.deepEqual(snap.servers, [{ id: 'guild-1', name: 'Buffalo Smash' }]);
  assert.equal(snap.multi, false);
  assert.deepEqual(snap.channels, [{ id: TEXT, name: 'bot', type: 0 }]);
  assert.deepEqual(snap.roles, [{ id: TO_ROLE, name: 'TO' }]);
  const names = snap.commands.map(({ name }) => name);
  for (const name of ['t-o settings', 't-o tournament add', 't-o role add', 'track posts', 'notify', 'slippi add', 'socials_edit add', 'matchmaking channel', 'stats', 'link']) assert.ok(names.includes(name), name);
  // a ping or a fun post only means something in discord
  for (const name of ['reg_warn', 'matchmaking search', 'bills', 'H2H with me']) assert.ok(!names.includes(name), name);
  // a copy, so the page can't change the live state
  snap.pings.calls.push('nobody');
  assert.deepEqual(state.callPings, []);
});

test('commands run the bot\'s own handlers as the owner, so they do what discord does, reminders and all', async () => {
  let out = await command('t-o settings', { sets: false, day: 5, time: '20:00', channel: TEXT, unknown: 'ignored' });
  assert.match(text(out), /Friday 20:00/);
  assert.match(text(out), new RegExp(`Automatic posts go in <#${TEXT}>`));
  assert.equal(state.messages.sets, false);
  assert.equal(state.channelId, TEXT);
  assert.equal(master.masterSnapshot().channelId, TEXT);

  out = await command('track add', { profile: 'https://start.gg/user/crew' });
  assert.equal(state.players[1].tag, 'Crew');

  // the hand-written copy this replaced tracked it with no reminders and no schedule
  out = await command('t-o tournament add', { tournament: 'start.gg/tournament/local', schedule: '2d,6h' });
  assert.match(text(out), /Tracking Local/);
  assert.deepEqual(state.tournaments[7].tracked.schedule, [48, 6]);
  assert.ok(state.tournaments[7].reminder.deadline);

  out = await command('notify', { user: MEMBER, dm_start: 'on' });
  assert.ok(state.startDmPings.includes(MEMBER));

  // a picture uploaded from disk comes along as data, and a link stays a link
  out = await command('slippi leaderboard', {});
  assert.match(Object.values(out.messages[0].files)[0], /^data:image\/png;base64,/);
  out = await command('view_pfp', {});
  assert.deepEqual(Object.values(out.messages[0].files), ['https://cdn.example/avatar.png']);
});

test('the team\'s owner runs commands for an app a team owns', async () => {
  client.application.owner = { ownerId: MEMBER, id: 'team' };
  try {
    await command('notify', { calls: 'on' });
    assert.ok(state.callPings.includes(MEMBER));
  } finally {
    client.application.owner = { id: OWNER };
  }
});

test('options get discord\'s checks before a handler sees them', async () => {
  const fails = async (name, values, pattern) => assert.match((await command(name, values)).error, pattern, JSON.stringify(values));
  await fails('t-o tournament add', {}, /tournament is needed/);
  await fails('t-o settings', { threads: 'bogus' }, /threads can't be bogus/);
  await fails('t-o settings', { event_length: 99 }, /event_length/);
  await fails('t-o settings', { event_length: 2.5 }, /event_length/);
  await fails('t-o settings', { event_length: 'x' }, /event_length/);
  await fails('t-o settings', { sets: 'yes' }, /sets/);
  await fails('t-o settings', { channel: VOICE }, /channel/);
  await fails('t-o settings', { channel: '1' }, /channel/);
  await fails('socials_edit add', { name: 'x'.repeat(51), link: 'https://twitch.tv/x' }, /name/);
  await fails('notify', { user: 'abc' }, /user/);
  await fails('notify', { user: '399999999999999999' }, /user/);
  await fails('t-o role set', { role: '1' }, /role/);
  await fails('matchmaking role', { game: 'ult', duration: 0.25 }, /duration/);
  await fails('samai', { image: 'https://example.com/x.png' }, /image/);
  // a role that's there goes through
  const out = await command('t-o role set', { role: TO_ROLE });
  assert.equal(out.ok, true);
  assert.equal(state.toRole.id, TO_ROLE);
});

test('Are you sure, Undo and a report\'s buttons press the way they do in discord', async () => {
  let out = await command('track remove', { player: '1' });
  const [confirm, cancel] = out.messages[0].buttons;
  assert.match(confirm.customId, /^confirm:/);
  assert.match(cancel.customId, /^cancel:/);
  out = await press(cancel.customId);
  assert.equal(out.messages[0].replaces, true);
  assert.ok(state.players[1]);
  out = await press(confirm.customId);
  assert.equal(out.messages[0].replaces, true);
  assert.ok(!state.players[1]);
  const [undo] = out.messages[0].buttons;
  out = await press(undo.customId);
  assert.ok(state.players[1]);

  // a private report that can't run drops its thinking reply for a private note, and a Full report puts its message back
  out = await press('private:nope');
  assert.equal(out.messages.length, 1);
  assert.match(out.messages[0].content, /doesn't work anymore/);
  out = await press('more:nope');
  assert.ok(out.messages.some((reply) => reply.replaces));
  assert.equal((await press('')).error, 'pick a button');
  assert.equal((await press(5)).error, 'pick a button');
});

test('autocomplete answers with the bot\'s own choices', async () => {
  let out = await master.masterAction(null, 'autocomplete', { name: 'track posts', option: 'player', value: 'cr' });
  assert.ok(out.choices.some((choice) => choice.value === '1'));
  out = await master.masterAction(null, 'autocomplete', { name: 't-o settings', option: 'timezone', value: 'New_Y' });
  assert.ok(out.choices.some((choice) => choice.value === 'America/New_York'));
  assert.equal((await master.masterAction(null, 'autocomplete', { name: 'nope' })).error, 'unknown command');
});

test('a handler that throws gets the same line discord would show', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { user } = client;
  client.user = null;
  try {
    const out = await command('status', {});
    assert.match(out.messages.at(-1).content, /went wrong|bug/i);
  } finally {
    client.user = user;
  }
});

test('an unknown server, action or command fails closed without making an entry', async () => {
  assert.equal((await command('help', {}, 'junk')).error, 'unknown server');
  assert.ok(!Object.hasOwn(state.guilds, 'junk'));
  // __proto__ used to reach the store's forGuild and land on Object.prototype
  assert.equal((await master.masterAction('__proto__', 'check', { name: 'tournaments' })).error, 'unknown server');
  assert.equal({}.players, undefined);
  assert.equal(master.masterSnapshot('__proto__').current, 'guild-1');
  assert.match((await master.masterAction(null, 'nope', {})).error, /unknown action nope/);
  assert.equal((await command('reg_warn', {})).error, 'unknown command');
  assert.equal((await master.masterAction(null, 'command')).error, 'unknown command');
  assert.match((await master.masterAction(null, 'check', {})).error, /pick tournaments/);
});

test('every server gets its own data, and the checks run in each', async () => {
  process.env.MULTI_GUILD = 'true';
  try {
    forGuild('g1');
    const snap = master.masterSnapshot('g1');
    assert.deepEqual(snap.servers, [{ id: 'g1', name: 'g1' }, { id: 'guild-1', name: 'Buffalo Smash' }]);
    assert.equal(snap.current, 'g1');
    assert.equal(snap.multi, true);
    // a command lands in the server it ran for, and nowhere else
    await command('socials_edit add', { name: 'Stream', link: 'https://twitch.tv/buffalo' }, 'g1');
    assert.equal(forGuild('g1').socials[0].url, 'https://twitch.tv/buffalo');
    assert.equal(master.masterSnapshot('guild-1').socials.length, 0);
    // no posts channel in g1, so the checks skip it and still answer
    for (const name of ['tournaments', 'reminders', 'dms']) assert.deepEqual(await master.masterAction('g1', 'check', { name }), { ok: true });
  } finally {
    delete process.env.MULTI_GUILD;
    save();
  }
});

function mockRes() {
  return { code: null, headers: null, body: null, writeHead(code, headers) { this.code = code; this.headers = headers; }, end(body) { this.body = body; } };
}

function mockReq({ method = 'GET', url = '/', key = 'test-key', body = null } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = key ? { authorization: `Bearer ${key}` } : {};
  if (body !== null) process.nextTick(() => { req.emit('data', body); req.emit('end'); });
  return req;
}

test('the master handler serves the page and gates the api', async () => {
  // the page needs no password, like sam.ai/admin, and runs masterScript as it is
  let res = mockRes();
  assert.equal(await master.handleMaster(mockReq({ url: '/master' }), res), true);
  assert.equal(res.code, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.ok(res.body.includes(`(${masterScript})(document, window)`));
  assert.match(res.headers['content-security-policy'], /img-src https: data:; connect-src 'self'/);
  assert.match(res.headers['content-security-policy'], /frame-ancestors 'self' https:\/\/samatracker\.vercel\.app$/);

  res = mockRes();
  assert.equal(await master.handleMaster(mockReq({ url: '/api/master/snapshot', key: null }), res), true);
  assert.equal(res.code, 403);
  delete process.env.MASTER_KEY;
  res = mockRes();
  assert.equal(await master.handleMaster(mockReq({ url: '/api/master/snapshot', key: 'x' }), res), true);
  assert.equal(res.code, 503);
  process.env.MASTER_KEY = 'test-key';

  // only the guildId param counts, and a lone % never throws
  for (const url of ['/api/master/snapshot?xguildId=g2&guildId=guild-1', '/api/master/snapshot?guildId=%']) {
    res = mockRes();
    assert.equal(await master.handleMaster(mockReq({ url }), res), true);
    assert.equal(JSON.parse(res.body).current, 'guild-1');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
  }

  const post = async (body) => {
    const answer = mockRes();
    assert.equal(await master.handleMaster(mockReq({ method: 'POST', url: '/api/master/action', body }), answer), true);
    return answer;
  };
  assert.equal((await post(JSON.stringify({ action: 'command', params: { name: 'help', values: {} } }))).code, 200);
  assert.equal((await post(JSON.stringify({ action: 'command', params: { name: 'nope' } }))).code, 400);
  // bad json and oversized bodies fail closed
  assert.equal((await post('{bad')).code, 400);
  assert.equal((await post('x'.repeat(100_001))).code, 400);
  const broken = mockReq({ method: 'POST', url: '/api/master/action' });
  process.nextTick(() => broken.emit('error', new Error('socket hung up')));
  res = mockRes();
  assert.equal(await master.handleMaster(broken, res), true);
  assert.equal(res.code, 400);
  assert.equal(await master.handleMaster(mockReq({ url: '/nope' }), mockRes()), false);
});

test('the health server answers the master view', async () => {
  const server = startHealth(0);
  await new Promise((resolve) => server.on('listening', resolve));
  const { port } = server.address();
  assert.equal((await fetch(`http://127.0.0.1:${port}/master`)).status, 200);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/master/snapshot`)).status, 403);
  const snap = await fetch(`http://127.0.0.1:${port}/api/master/snapshot`, { headers: { Authorization: 'Bearer test-key' } });
  assert.equal((await snap.json()).current, 'guild-1');
  await stopHealth();
});

// the page's script against a fake document, talking to the real handler. answers holds a reply to hand back once
// instead, for the parts of a message no test command makes
function page({ storage = fakeStorage({ master_pw: 'test-key' }) } = {}) {
  const doc = fakeDocument();
  const answers = [];
  const sent = [];
  const win = {
    sessionStorage: storage,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    fetch: async (path, { method = 'GET', headers = {}, body = null } = {}) => {
      sent.push(body && JSON.parse(body));
      if (body && answers.length) return { ok: true, status: 200, json: async () => answers.shift() };
      const res = mockRes();
      await master.handleMaster(mockReq({ method, url: path, key: headers.Authorization.slice(7), body }), res);
      return { ok: res.code < 400, status: res.code, json: async () => JSON.parse(res.body) };
    },
  };
  masterScript(doc, win);
  return { doc, win, answers, sent, $: (id) => doc.getElementById(id) };
}

async function until(check) {
  for (let i = 0; i < 300 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(check());
}

const find = (root, selector, label) => root.querySelectorAll(selector).find((each) => each.textContent === label);

test('the page loads the server, lists what it tracks and runs commands from its form', async () => {
  state.slippi['slippi-uid'] = { uid: 'slippi-uid', name: 'Crew', code: 'CREW#1', rank: 'Gold 2', discordId: MEMBER };
  const { $, sent } = page();
  await until(() => $('msg').textContent === 'Loaded Buffalo Smash.');
  assert.match($('dash').innerHTML, /Slippi watchlist \(1\)[\s\S]*CREW#1[\s\S]*Gold 2/);
  delete state.slippi['slippi-uid'];
  assert.match($('guild').innerHTML, /<option value="guild-1" selected>Buffalo Smash<\/option>/);
  assert.match($('people').innerHTML, new RegExp(`<option value="${MEMBER}">Crew</option>`));
  assert.match($('dash').innerHTML, /tracked players \(1\)/);
  assert.match($('dash').innerHTML, /tracked tournaments \(1\)/);
  assert.match($('dash').innerHTML, /reminders 48h, 6h/);
  assert.match($('dash').innerHTML, /posts channel #bot/);
  assert.match($('dash').innerHTML, /role @TO/);

  // the form follows the command: on or off, choices, channels, roles, people, numbers and autocomplete
  $('cmd').value = 't-o settings';
  $('cmd').onchange();
  const settingsForm = $('opts').innerHTML;
  assert.match(settingsForm, /<option value="true">True<\/option>/);
  assert.match(settingsForm, /<option value="tournament">/);
  assert.match(settingsForm, new RegExp(`<option value="${TEXT}">#bot</option>`));
  assert.doesNotMatch(settingsForm, new RegExp(VOICE));
  assert.match(settingsForm, /type="number"/);
  assert.match(settingsForm, /list="ac-timezone"/);
  $('cmd').value = 't-o role set';
  $('cmd').onchange();
  assert.match($('opts').innerHTML, new RegExp(`<option value="${TO_ROLE}">@TO</option>`));
  $('cmd').value = 'samai';
  $('cmd').onchange();
  assert.match($('opts').innerHTML, /only in Discord/);
  $('cmd').value = 'link';
  $('cmd').onchange();
  $('cmd').value = 'notify';
  $('cmd').onchange();
  assert.match($('opts').innerHTML, /list="people" placeholder="Discord id"/);

  // typing in an autocomplete box asks the bot
  $('cmd').value = 'track posts';
  $('cmd').onchange();
  const player = $('opts').querySelector('[data-opt="player"]');
  player.value = 'cr';
  player.dispatch('input');
  await until(() => $('ac-player').innerHTML.includes('Crew'));
  $('opts').querySelector('[data-opt="sets"]').dispatch('input');

  // run reads each box as its type and skips the empty ones
  $('cmd').value = 't-o settings';
  $('cmd').onchange();
  $('opts').querySelector('[data-opt="bills"]').value = 'true';
  $('opts').querySelector('[data-opt="event_length"]').value = '6';
  $('opts').querySelector('[data-opt="time"]').value = '19:30';
  $('run').onclick();
  await until(() => $('msg').textContent === 'Ran /t-o settings.');
  assert.deepEqual(sent.find((body) => body?.params?.name === 't-o settings').params.values, { bills: true, event_length: 6, time: '19:30' });
  assert.equal(state.messages.bills, true);
  assert.match($('out').innerHTML, /<b>Automatic posts<\/b>/);

  // a command that fails its checks says why
  $('cmd').value = 't-o tournament add';
  $('cmd').onchange();
  $('run').onclick();
  await until(() => $('msg').className === 'err');
  assert.equal($('msg').textContent, 'tournament is needed');
});

test('the dashboard\'s buttons run commands, open their form and run checks', async () => {
  const { $ } = page();
  await until(() => $('msg').textContent === 'Loaded Buffalo Smash.');
  // flipping someone's set results runs /track posts for them
  find($('dash'), 'button', 'turn on').click();
  await until(() => $('msg').textContent === 'Ran /track posts.');
  assert.equal(state.players[1].setResults, true);
  // a form button opens the command with the row's options filled in
  find($('dash'), 'button', 'posts').click();
  assert.equal($('cmd').value, 't-o tournament posts');
  assert.match($('opts').innerHTML, /data-opt="tournament" data-type="3" type="text" list="ac-tournament" value="7"/);
  // an Are you sure from a dashboard button gets pressed in the replies
  find($('dash'), 'button', 'stop').click();
  await until(() => $('out').innerHTML.includes('Stop tracking Local?'));
  const sure = find($('out'), 'button', 'Stop tracking');
  const question = sure.closest('[data-reply]');
  sure.click();
  await until(() => question.innerHTML.includes('Stopped tracking Local.'));
  assert.ok(!state.tournaments[7].tracked);
  find($('dash'), 'button', 'run the tournament check').click();
  await until(() => $('msg').textContent === 'Ran the tournaments check.');
  // clicks on nothing in particular do nothing
  $('dash').dispatch('click');
  $('out').dispatch('click');
});

test('replies show discord\'s markdown, cards, pictures and buttons, and errors say why', async () => {
  const { $, answers } = page();
  await until(() => $('msg').textContent === 'Loaded Buffalo Smash.');
  answers.push({
    ok: true,
    messages: [
      { content: `**Bold** \`code\` [start.gg](https://start.gg) <t:0:R> <#${TEXT}> <#9> <@&${TO_ROLE}> <@${MEMBER}> <@!5>\n-# small <script>` },
      {
        embeds: [
          { title: 'Card', url: 'https://start.gg/t', color: 0xff0000, author: { name: 'Author' }, description: 'Desc', fields: [{ name: 'F', value: 'V' }], thumbnail: { url: 'attachment://a.png' }, image: { url: 'https://img/b.png' }, footer: { text: 'Foot' } },
          { title: 'Plain', url: 'javascript:alert(1)' },
        ],
        files: { 'a.png': 'data:image/png;base64,AA==' },
        buttons: [{ url: 'https://start.gg', label: 'Open' }, { customId: 'more:x', label: 'Full', disabled: true }],
      },
    ],
  });
  $('run').onclick();
  await until(() => $('out').innerHTML.includes('Card'));
  const out = $('out').innerHTML;
  assert.match(out, /<b>Bold<\/b> <code>code<\/code> <a href="https:\/\/start.gg" target="_blank" rel="noopener noreferrer">start.gg<\/a>/);
  assert.match(out, /#bot #9 @TO @Crew @5/);
  assert.match(out, /<small class="tiny">small &lt;script&gt;<\/small>/);
  assert.match(out, /border-left-color:#ff0000/);
  assert.match(out, /<img class="thumb" src="data:image\/png;base64,AA=="/);
  assert.match(out, /<img class="big" src="https:\/\/img\/b.png"/);
  assert.doesNotMatch(out, /javascript:/);
  assert.match(out, /<a class="button" href="https:\/\/start.gg"/);
  assert.match(out, /<button data-press="more:x" disabled>Full<\/button>/);

  // a reply with nothing to say still shows, and a press that swaps its message in place keeps the title
  answers.push({ ok: true, messages: [] });
  $('run').onclick();
  await until(() => $('out').innerHTML.includes('Done, with no reply.'));
  // the fake document doesn't write child changes back into its parent's html, so this keeps the element itself
  const swapIn = (title) => {
    $('out').innerHTML = `<div class="reply" data-reply="x"><div class="who">${title}</div><button data-press="confirm:x">Go</button></div>`;
    return $('out').querySelector('[data-reply="x"]');
  };
  let home = swapIn('/old');
  answers.push({ ok: true, messages: [{ replaces: true, content: 'Swapped' }, { content: 'Also' }] });
  find(home, 'button', 'Go').click();
  await until(() => $('out').innerHTML.includes('Also'));
  assert.match(home.innerHTML, /^<div class="who">\/old<\/div><div>Swapped<\/div>$/);
  // a swap with nothing in it leaves the message as it was
  home = swapIn('/again');
  answers.push({ ok: true, messages: [{ replaces: true }] });
  find(home, 'button', 'Go').click();
  await until(() => $('msg').textContent === 'Done.');
  assert.equal(home.innerHTML, '');
  assert.ok(find(home, 'button', 'Go'));

  // a press, a check and a load that fail say why
  $('out').innerHTML = '<div class="reply" data-reply="y"><div class="who">/x</div><button data-press="">Dead</button></div>';
  find($('out'), 'button', 'Dead').click();
  await until(() => $('msg').textContent === 'pick a button');
  $('dash').innerHTML = '<button data-check="nope">bad check</button>';
  find($('dash'), 'button', 'bad check').click();
  await until(() => $('msg').textContent === 'pick tournaments, reminders or dms');
  $('pw').value = 'wrong';
  $('pw').onkeydown({ key: 'Enter' });
  await until(() => $('msg').textContent === 'forbidden');
  $('pw').onkeydown({ key: 'a' });
});

test('a browser that blocks storage still works, and with nothing saved the page waits for the password', async () => {
  const { $ } = page({ storage: blockedStorage() });
  assert.equal($('pw').value, '');
  $('pw').value = 'test-key';
  $('load').onclick();
  await until(() => $('msg').textContent === 'Loaded Buffalo Smash.');
  $('msg').textContent = '';
  $('guild').onchange();
  await until(() => $('msg').textContent === 'Loaded Buffalo Smash.');
  // a server with no saved servers at all shows one choice
  const { GUILD_ID } = process.env;
  delete process.env.GUILD_ID;
  try {
    $('load').onclick();
    await until(() => $('guild').innerHTML === '<option value="">single server</option>');
  } finally {
    process.env.GUILD_ID = GUILD_ID;
  }
});
