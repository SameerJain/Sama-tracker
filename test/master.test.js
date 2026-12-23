import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { PassThrough } from 'node:stream';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
const { masterScript } = await import('../src/master/client.js');
const { startHealth, stopHealth } = await import('../src/health.js');

const OWNER = '300000000000000001';
const MEMBER = '300000000000000002';
const TEXT = '100000000000000001';
const VOICE = '100000000000000002';
const THREAD = '100000000000000003';
const TO_ROLE = '200000000000000001';
const OTHER_ROLE = '200000000000000002';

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
// fetched members with a role list the bot can actually hand out and take back, kept across fetches
const fakeMembers = new Map(Object.keys(users).map((id) => [id, {
  id, displayName: users[id].displayName,
  roles: {
    cache: new Set(),
    add: async (role) => { fakeMembers.get(id).roles.cache.add(role.id); },
    remove: async (role) => { fakeMembers.get(id).roles.cache.delete(role.id); },
  },
}]));
const guild = {
  id: 'guild-1', name: 'Buffalo Smash',
  commands: { set: async () => {} },
  channels: { cache: new Map([[TEXT, channel(TEXT, 'bot', 0)], [VOICE, channel(VOICE, 'voice', 2, false)], [THREAD, channel(THREAD, 'thread', 11)]]) },
  roles: { cache: new Map([['guild-1', { id: 'guild-1', name: '@everyone' }], [TO_ROLE, { id: TO_ROLE, name: 'TO' }], [OTHER_ROLE, { id: OTHER_ROLE, name: 'Tournament Organizers' }]]) },
  members: {
    cache: new Map([
      [OWNER, { id: OWNER, displayName: 'Sammy', user: users[OWNER] }],
      [MEMBER, { id: MEMBER, displayName: 'Crew Discord', user: users[MEMBER] }],
    ]),
    fetch: async (id) => {
      if (typeof id === 'object') return new Map(id.user.map((each) => [each, fakeMembers.get(each)]).filter(([, member]) => member));
      if (!fakeMembers.has(id)) throw new Error('unknown member');
      return fakeMembers.get(id);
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
  assert.match((await master.masterAction('guild-1', 'preview-tracking', { source: 'server' })).error, /connect/);
  assert.deepEqual(snap.servers, [{ id: 'guild-1', name: 'guild-1' }]);
  assert.equal(snap.current, 'guild-1');
  assert.deepEqual([snap.channels, snap.roles], [[], []]);
  const out = await command('help', {});
  assert.equal(out.ok, true);
  assert.match(text(out), /\/help verbose:True/);
  const res = mockRes();
  await master.handleMaster(mockReq({ url: '/master' }), res);
  assert.doesNotMatch(res.body, /bot-avatar|<img src=/, 'no picture to show yet');
});

test('the snapshot names the server and offers its text channels, its roles and every command the page can run', () => {
  master.setMasterClient(client);
  const snap = master.masterSnapshot('guild-1');
  assert.deepEqual(snap.servers, [{ id: 'guild-1', name: 'Buffalo Smash' }]);
  assert.equal(snap.multi, false);
  assert.deepEqual(snap.channels, [{ id: TEXT, name: 'bot', type: 0 }]);
  assert.deepEqual(snap.roles, [{ id: TO_ROLE, name: 'TO' }, { id: OTHER_ROLE, name: 'Tournament Organizers' }]);
  assert.deepEqual(snap.members, [{ id: OWNER, name: 'Sammy' }, { id: MEMBER, name: 'Crew Discord' }]);
  const names = snap.commands.map(({ name }) => name);
  for (const name of ['t-o auto-posts', 't-o tournament add', 't-o role add', 'notification-settings', 'slippi add', 't-o socials add', 'matchmaking channel', 'stats']) assert.ok(names.includes(name), name);
  // every command has an area, so none lands under Other
  for (const entry of snap.commands) assert.notEqual(entry.area, 'Other', entry.name);
  // the bot's picture isn't a stat
  assert.equal(snap.commands.find((entry) => entry.name === 'view_pfp').area, 'Fun');
  for (const name of ['registration-warn', 'matchmaking search', 'go-bills', 'go-sabres', 'melee', 'stats']) assert.ok(names.includes(name), name);
  // the Apps menu ones ride along as /h2h and /scout
  // a copy, so the page can't change the live state
  snap.pings.calls.push('nobody');
  assert.deepEqual(state.callPings, []);
});

test('commands run the bot\'s own handlers as the owner, so they do what discord does, reminders and all', async () => {
  let out = await command('t-o auto-posts', { sets: false, channel: TEXT, unknown: 'ignored' });
  assert.match(text(out), new RegExp(`Automatic posts go in <#${TEXT}>`));
  assert.equal(state.messages.sets, false);
  assert.equal(state.channelId, TEXT);
  assert.equal(master.masterSnapshot().channelId, TEXT);
  out = await command('t-o schedule', { day: 5, time: '20:00' });
  assert.match(text(out), /Friday 20:00/);

  out = await command('player-track add', { profile: 'https://start.gg/user/crew' });
  assert.equal(state.players[1].tag, 'Crew');

  out = await command('t-o tournament add', { tournament: 'start.gg/tournament/local' });
  assert.match(text(out), /Tracking Local/);
  assert.equal(state.tournaments[7].tracked.schedule, undefined);
  assert.ok(state.tournaments[7].reminder.deadline);

  out = await command('notification-settings', { user: MEMBER, dm_start: 'on' });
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
    await command('notification-settings', { calls: 'on' });
    assert.ok(state.callPings.includes(MEMBER));
  } finally {
    client.application.owner = { id: OWNER };
  }
});

test('options get discord\'s checks before a handler sees them', async () => {
  const fails = async (name, values, pattern) => assert.match((await command(name, values)).error, pattern, JSON.stringify(values));
  await fails('t-o tournament add', {}, /tournament is needed/);
  await fails('t-o auto-posts', { threads: 'bogus' }, /threads can't be bogus/);
  await fails('t-o auto-posts', { event_length: 99 }, /event_length/);
  await fails('t-o auto-posts', { event_length: 2.5 }, /event_length/);
  await fails('t-o auto-posts', { event_length: 'x' }, /event_length/);
  await fails('t-o auto-posts', { sets: 'yes' }, /sets/);
  await fails('t-o auto-posts', { channel: VOICE }, /channel/);
  await fails('t-o auto-posts', { channel: '1' }, /channel/);
  await fails('t-o socials add', { name: 'x'.repeat(51), link: 'https://twitch.tv/x' }, /name/);
  await fails('notification-settings', { user: 'abc' }, /user/);
  await fails('notification-settings', { user: '399999999999999999' }, /user/);
  await fails('t-o role set', { role: '1' }, /role/);
  await fails('matchmaking role', { game: 'ult', duration: 0.25 }, /duration/);
  await fails('samai', { image: 'https://example.com/x.png' }, /image/);
  // a User box takes a tag the bot knows, the way the people list shows it
  const tagged = await command('notification-settings', { user: 'crew' });
  assert.equal(tagged.error, undefined);
  assert.match(text(tagged), /match call|next opponent|stream|reg/i);
  // and a server member's discord name, with the id still working when that's wanted
  const named = await command('notification-settings', { user: 'Sammy' });
  assert.equal(named.error, undefined);
  const byId = await command('notification-settings', { user: MEMBER });
  assert.equal(byId.error, undefined);
  await fails('notification-settings', { user: 'Nobody Here' }, /user/);
  // a role that's there goes through
  const out = await command('t-o role set', { role: TO_ROLE });
  assert.equal(out.ok, true);
  assert.equal(state.toRole.id, TO_ROLE);
});

test('Are you sure, Undo and a report\'s buttons press the way they do in discord', async () => {
  let out = await command('player-track remove', { player: '1' });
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
  let out = await master.masterAction(null, 'autocomplete', { name: 'player-track remove', option: 'player', value: 'cr' });
  assert.ok(out.choices.some((choice) => choice.value === '1'));
  out = await master.masterAction(null, 'autocomplete', { name: 't-o schedule', option: 'timezone', value: 'New_Y' });
  assert.ok(out.choices.some((choice) => choice.value === 'America/New_York'));
  assert.equal((await master.masterAction(null, 'autocomplete', { name: 'nope' })).error, 'unknown command');
  // every box that suggests things answers while it's still empty, required ones too
  const boxes = master.masterSnapshot().commands.flatMap(({ name, options }) => options.filter((option) => option.autocomplete).map((option) => [name, option.name]));
  assert.ok(boxes.length > 10);
  for (const [name, option] of boxes) {
    out = await master.masterAction(null, 'autocomplete', { name, option, value: '' });
    assert.ok(Array.isArray(out.choices), `${name} ${option}: ${out.error}`);
  }
});

test('Run in Discord respects the Features switches, and Run here still works', async () => {
  const before = state.messages;
  state.messages = { ...before, commandsOff: ['tournament_tracking'] };
  try {
    const refused = await master.masterAction(null, 'command', { name: 't-o tournament list' });
    assert.deepEqual(refused, { error: '/t-o tournament list is turned off in this server. Turn it on under Features to run it in Discord.' });
    const here = await master.masterAction(null, 'command', { name: 't-o tournament list', discord: false });
    assert.equal(here.ok, true);
    const { off } = master.masterSnapshot();
    assert.ok(off.includes('t-o tournament remove'));
    assert.ok(!off.includes('help') && !off.includes('t-o auto-posts'));

    // the page doesn't offer the button, and says where the switch is
    const { $ } = page();
    await until(() => /^Opened /.test($('msg').textContent));
    $('nav').querySelector('[data-open="t-o tournament remove"]').click();
    assert.match($('view').innerHTML, /Turned off in this server, so it can't run in Discord\. Turn it on under Features on the Overview page\./);
    assert.match($('view').innerHTML, /<button id="here">Run here<\/button><button id="run" class="primary" hidden>/);
  } finally {
    state.messages = before;
  }
});

test('a handler that throws gets the same line discord would show', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { user } = client;
  client.user = null;
  try {
    const out = await command('sama-status', {});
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
  assert.equal((await command('nope', {})).error, 'unknown command');
  assert.equal((await master.masterAction(null, 'command')).error, 'unknown command');
  assert.match((await master.masterAction(null, 'check', {})).error, /pick tournaments/);
});

test('a server that never saved anything gets its own empty entry instead of the root\'s lists', async () => {
  process.env.MULTI_GUILD = 'true';
  client.guilds.cache.set('g2', { id: 'g2', name: 'Rochester', channels: { cache: new Map() }, roles: { cache: new Map() } });
  try {
    assert.ok(!Object.hasOwn(state.guilds, 'g2'));
    const snap = master.masterSnapshot('g2');
    assert.ok(Object.hasOwn(state.guilds, 'g2'));
    // the root tracks Crew, but the new server starts empty
    assert.ok(state.players[1]);
    assert.deepEqual(snap.players, {});
  } finally {
    client.guilds.cache.delete('g2');
    delete state.guilds.g2;
    delete process.env.MULTI_GUILD;
    save();
  }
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
    await command('t-o socials add', { name: 'Stream', link: 'https://twitch.tv/buffalo' }, 'g1');
    assert.equal(forGuild('g1').socials[0].url, 'https://twitch.tv/buffalo');
    assert.equal(master.masterSnapshot('guild-1').socials.length, 0);
    // no posts channel in g1, so the checks skip it and still answer
    for (const name of ['tournaments', 'reminders', 'dms']) assert.deepEqual(await master.masterAction('g1', 'check', { name }), { ok: true });
  } finally {
    delete process.env.MULTI_GUILD;
    save();
  }
});

test('wrong passwords lock out that address for 15 minutes, right password included, and nobody else', async () => {
  master.forgetMisses();
  const from = (ip, key) => {
    const req = mockReq({ url: '/api/master/snapshot', key });
    req.headers['x-real-ip'] = ip;
    return req;
  };
  for (let i = 0; i < 10; i += 1) {
    const res = mockRes();
    await master.handleMaster(from('203.0.113.9', 'guess'), res);
    assert.equal(res.code, 403);
  }
  let res = mockRes();
  await master.handleMaster(from('203.0.113.9', 'test-key'), res);
  assert.equal(res.code, 429);
  assert.match(JSON.parse(res.body).error, /^Too many wrong passwords\. Try again in 15 minutes\.$/);
  assert.equal(res.headers['retry-after'], '900');
  res = mockRes();
  await master.handleMaster(from('198.51.100.4', 'test-key'), res);
  assert.equal(res.code, 200);
  assert.equal(master.lockedFor('203.0.113.9', Date.now() + 15 * 60 * 1000 + 1), 0);
  master.forgetMisses();
});

test('another website can\'t lock the owner out, since only a tried password counts', async () => {
  master.forgetMisses();
  // a page the owner visits can send these from the owner's address, but never with a password on them
  for (let i = 0; i < 11; i += 1) {
    const req = mockReq({ url: '/api/master/action', method: i % 2 ? 'POST' : 'OPTIONS' });
    delete req.headers.authorization;
    const res = mockRes();
    await master.handleMaster(req, res);
    assert.equal(res.code, 403);
  }
});

test('the page only runs its own script, and nothing keeps a copy of the page or the data', async () => {
  const res = mockRes();
  await master.handleMaster(mockReq({ url: '/master' }), res);
  const policy = res.headers['content-security-policy'];
  const script = res.body.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.ok(!script.includes('\r'), 'browser normalizes line endings before checking the hash');
  const hash = createHash('sha256').update(script).digest('base64');
  assert.match(policy, new RegExp(`script-src 'sha256-${hash.replace(/[+/]/g, '\\$&')}';`));
  assert.doesNotMatch(policy, /script-src[^;]*unsafe-inline/);
  assert.match(policy, /base-uri 'none'; form-action 'none'/);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
  const api = mockRes();
  await master.handleMaster(mockReq({ url: '/api/master/snapshot' }), api);
  assert.equal(api.headers['cache-control'], 'no-store');
});

test('on a phone the command list folds behind Commands, and Log out forgets the password', async () => {
  assert.match(master.MASTER_PAGE, /<button id="lock" hidden>Log out<\/button>/);
  const storage = fakeStorage({ master_pw: 'test-key' });
  const { $, win } = page({ storage });
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  assert.equal($('menu').hidden, false);
  $('menu').click();
  assert.equal($('layout').classList.contains('menu-open'), true);
  assert.equal($('menu').getAttribute('aria-expanded'), 'true');
  $('nav').querySelector('[data-open="stats"]').click();
  assert.equal($('layout').classList.contains('menu-open'), false);
  assert.match($('view').innerHTML, /<h2>\/stats<\/h2>/);
  assert.doesNotMatch($('view').innerHTML, /class="note|Its answer shows|Leave a box empty/);
  let reloaded = false;
  win.location = { reload: () => { reloaded = true; } };
  $('lock').click();
  assert.equal(storage.getItem('master_pw'), null);
  assert.equal(reloaded, true);
});

function mockRes() {
  return { code: null, headers: null, body: null, writeHead(code, headers) { this.code = code; this.headers = headers; }, end(body) { this.body = body; } };
}

function mockReq({ method = 'GET', url = '/', key = 'test-key', body = null } = {}) {
  const req = new PassThrough();
  req.method = method;
  req.url = url;
  req.headers = key ? { authorization: `Bearer ${key}` } : {};
  if (body !== null) req.end(body);
  return req;
}

test('the web shell and direct dashboard use the same Josh Allen tab icon', () => {
  for (const page of [master.MASTER_PAGE, readFileSync('web/index.html', 'utf8')]) {
    const icon = page.match(/<link\s[^>]*rel="icon"[^>]*href="([^"]+)"/)?.[1];
    assert.equal(icon, 'https://static.clubs.nfl.com/image/upload/c_fill,g_face,w_64,h_64/f_png/bills/rupi1nytycprinqanj2l.png');
  }
});

test('the master handler serves the page and gates the api', async () => {
  // the page needs no password, like sam.ai/admin, and runs masterScript as it is
  let res = mockRes();
  assert.equal(await master.handleMaster(mockReq({ url: '/master' }), res), true);
  assert.equal(res.code, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.ok(res.body.includes(`(${masterScript})(document, window)`.replaceAll('\r\n', '\n')));
  // the sign-in page shows whatever picture the bot has on discord right now
  assert.match(res.body, /<div id="intro" class="intro"><img src="https:\/\/cdn\.example\/avatar\.png" alt="" width="96" height="96"><h1>/);
  // replies show under what was pressed, so there's no Answers column
  assert.doesNotMatch(res.body, /Answers|id="answers"/);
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
  assert.match((await post(JSON.stringify({ action: '🍁'.repeat(26000) }))).body, /body too big/);
  const split = mockReq({ method: 'POST', url: '/api/master/action' });
  const bytes = Buffer.from(JSON.stringify({ action: '🍁' }));
  const splitAt = bytes.indexOf('🍁') + 2;
  const response = mockRes();
  const pending = master.handleMaster(split, response);
  split.write(bytes.subarray(0, splitAt));
  await new Promise((resolve) => setImmediate(resolve));
  split.end(bytes.subarray(splitAt));
  await pending;
  assert.equal(JSON.parse(response.body).error, 'unknown action 🍁');
  const broken = mockReq({ method: 'POST', url: '/api/master/action' });
  process.nextTick(() => broken.destroy(new Error('socket hung up')));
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
  // the wrong passwords other tests send would otherwise lock the page out
  master.forgetMisses();
  const doc = fakeDocument();
  const answers = [];
  const sent = [];
  const win = {
    sessionStorage: storage,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    ticks: [],
    setInterval: (fn) => win.ticks.push(fn),
    clearInterval: (id) => { win.ticks[id - 1] = null; },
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
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  assert.match($('view').innerHTML, /Slippi watchlist \(1\)[\s\S]*CREW#1[\s\S]*Gold 2/);
  // an overview button answers on the page and never posts in discord
  find($('view'), 'button', 'Show the leaderboard').click();
  await until(() => $('out').innerHTML.includes('Slippi leaderboard'));
  assert.equal(sent.at(-2).params.discord, false);
  delete state.slippi['slippi-uid'];
  assert.match($('guild').innerHTML, /<option value="guild-1" selected>Buffalo Smash<\/option>/);
  assert.match($('people').innerHTML, /<option value="Crew"><\/option>/);
  assert.match($('view').innerHTML, /Tracked players \(1\)/);
  assert.match($('view').innerHTML, /Tracked tournaments \(1\)/);
  assert.match($('view').innerHTML, /<td data-label="Tracked">By a TO<\/td>/);
  // a tournament the crew entered that nobody tracks, with a button that tracks it
  assert.match($('view').innerHTML, /Not tracked \(0\)/);
  assert.match($('view').innerHTML, /<dt>Auto-track<\/dt><dd><span class="mute">Off<\/span>/);
  assert.match($('view').innerHTML, /#bot/);
  assert.match($('view').innerHTML, /@TO/);
  assert.match($('view').innerHTML, /<h2>Buffalo Smash<\/h2>/);
  // the sidebar lists every command by area
  assert.match($('nav').innerHTML, /\/registration-warn<\/button>/);
  assert.match($('nav').innerHTML, /\/stats<\/button>/);

  // the form follows the command: on or off, choices, channels, roles, people, numbers and autocomplete
  $('nav').querySelector('[data-open="t-o auto-posts"]').click();
  const settingsForm = $('opts').innerHTML;
  assert.match(settingsForm, /<option value="true">True<\/option>/);
  assert.match(settingsForm, new RegExp(`<option value="${TEXT}">#bot<\/option>`));
  assert.doesNotMatch(settingsForm, new RegExp(VOICE));
  assert.match(settingsForm, /type="number"/);
  $('nav').querySelector('[data-open="t-o schedule"]').click();
  assert.match($('opts').innerHTML, /list="ac-timezone"/);
  $('nav').querySelector('[data-open="t-o role set"]').click();
  assert.match($('opts').innerHTML, new RegExp(`<option value="${TO_ROLE}">@TO<\/option>`));
  $('nav').querySelector('[data-open="samai"]').click();
  assert.match($('opts').innerHTML, /Link to a picture in Discord/);
  $('nav').querySelector('[data-open="notification-settings"]').click();
  assert.match($('opts').innerHTML, /list="people"/);
  // a page says where each button's answer goes. one that pings people only runs in discord
  assert.match($('view').innerHTML, /Runs as <b>Sam<\/b>, the bot's owner\. Typed in Discord, it runs as whoever typed it\. <b>Run here<\/b> shows the answer only on this page\. <b>Run in Discord<\/b> also posts it in #bot, unless the answer is private\./);
  assert.match($('view').innerHTML, /<button id="here">Run here<\/button><button id="run" class="primary">Run in Discord<\/button>/);
  $('nav').querySelector('[data-open="registration-warn"]').click();
  assert.match($('view').innerHTML, /Runs as <b>Sam<\/b>, the bot's owner\. Typed in Discord, it runs as whoever typed it\. This one pings people, so it only runs in Discord\./);
  assert.match($('view').innerHTML, /<button id="here" hidden>/);

  // an autocomplete box has no hint, offers names before anything's typed and narrows them as it is
  $('nav').querySelector('[data-open="player-track remove"]').click();
  assert.doesNotMatch($('opts').innerHTML, /placeholder/);
  await until(() => $('ac-player').innerHTML === '<option value="Crew"></option>');
  const player = $('opts').querySelector('[data-opt="player"]');
  player.value = 'zz';
  player.dispatch('input');
  await until(() => $('ac-player').innerHTML.includes('Nobody tracked matches'));
  player.value = 'cr';
  player.dispatch('input');
  await until(() => $('ac-player').innerHTML.includes('Crew'));
  // picking a name asks nothing more, and sends the id it stands for
  const asked = sent.length;
  player.value = 'Crew';
  player.dispatch('input');
  assert.equal(sent.length, asked);
  $('here').onclick();
  await until(() => $('msg').textContent === 'Ran /player-track remove.');
  assert.deepEqual(sent[asked].params, { name: 'player-track remove', values: { player: '1' }, discord: false });

  // run reads each box as its type and skips the empty ones
  $('nav').querySelector('[data-open="t-o auto-posts"]').click();
  // and typing in a box with no autocomplete asks nothing
  $('opts').querySelector('[data-opt="event_length"]').dispatch('input');
  $('opts').querySelector('[data-opt="bills"]').value = 'true';
  $('opts').querySelector('[data-opt="event_length"]').value = '6';
  $('opts').querySelector('[data-opt="auto_track"]').value = 'MNSB';
  $('run').onclick();
  await until(() => $('msg').textContent === 'Ran /t-o auto-posts.');
  assert.deepEqual(sent.find((body) => body?.params?.name === 't-o auto-posts').params.values, { bills: true, event_length: 6, auto_track: 'MNSB' });
  assert.equal(state.messages.bills, true);
  assert.match($('out').innerHTML, /<b>Automatic posts<\/b>/);
  // Run here runs the same command without posting in discord
  assert.equal(sent.filter((body) => body?.params?.name === 't-o auto-posts').at(-1).params.discord, true);
  $('msg').textContent = '';
  $('here').onclick();
  await until(() => $('msg').textContent === 'Ran /t-o auto-posts.');
  assert.equal(sent.filter((body) => body?.params?.name === 't-o auto-posts').at(-1).params.discord, false);
  // right under the Run button, until another page opens
  assert.equal($('view').children.at(-1), $('out'));

  // a command that fails its checks says why
  $('nav').querySelector('[data-open="t-o tournament add"]').click();
  assert.equal($('out').innerHTML, '');
  $('run').onclick();
  await until(() => $('msg').className === 'err');
  assert.equal($('msg').textContent, 'tournament is needed');
  assert.equal($('out').innerHTML, '<p class="err">tournament is needed</p>');
});

test('the dashboard buttons run commands, open their form and run checks', async () => {
  const { $, win } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  assert.equal($('view').querySelectorAll('[data-flip]').length, 0);
  let top = 2400;
  win.scrollTo = (x, y) => { top = y; };
  find($('view'), 'button', 'Track a player').click();
  assert.match($('view').innerHTML, /<h2>\/player-track add<\/h2>/);
  assert.equal(top, 0);
  find($('nav'), 'button', 'Overview').click();
  // a form button opens the command
  find($('view'), 'button', 'Change auto-track').click();
  assert.match($('view').innerHTML, /\/t-o auto-posts/);
  // back to the dashboard for the rest
  find($('nav'), 'button', 'Overview').click();
  // an Are you sure from a dashboard button gets pressed in the section it's about, and stays there once the page redraws
  const heading = () => $('out').closest('section')?.querySelector('h2').textContent;
  const stops = $('view').querySelectorAll('button').filter((button) => button.textContent === 'Stop tracking');
  assert.equal(stops.length, 2);
  stops[1].click();
  await until(() => $('out').innerHTML.includes('Stop tracking Local?') && $('msg').textContent.startsWith('Ran '));
  assert.equal(heading(), 'Tracked tournaments (1)');
  const sure = find($('out'), 'button', 'Stop tracking');
  const question = sure.closest('[data-reply]');
  sure.click();
  await until(() => question.innerHTML.includes('Stopped tracking Local.'));
  assert.ok(!state.tournaments[7].tracked);
  await until(() => heading() === 'Tracked tournaments (0)');
  assert.ok($('view').querySelectorAll('[data-reply]').includes(question));
  find($('view'), 'button', 'Check tournaments').click();
  await until(() => $('msg').textContent === 'Checked the tournaments.');
  assert.equal(heading(), 'Run a check now');
  assert.match($('out').innerHTML, /Checked the tournaments\./);
  // clicks on nothing in particular do nothing
  const said = $('msg').textContent;
  $('view').dispatch('click');
  $('out').dispatch('click');
  assert.equal($('msg').textContent, said);
});

test('TOs are added, removed and re-roled from the overview, with every group off', async (t) => {
  const before = { messages: state.messages, toRole: state.toRole };
  t.after(() => {
    state.messages = before.messages;
    state.toRole = before.toRole;
    fakeMembers.get(OWNER).roles.cache.clear();
    fakeMembers.get(MEMBER).roles.cache.clear();
  });
  // its own thing, not a feature switch: the role picker and remove buttons run whatever the groups say
  state.toRole = { id: TO_ROLE, members: [OWNER, MEMBER] };
  const ownerRoles = fakeMembers.get(OWNER).roles.cache;
  const memberRoles = fakeMembers.get(MEMBER).roles.cache;
  ownerRoles.clear(); ownerRoles.add(TO_ROLE); ownerRoles.add(OTHER_ROLE);
  memberRoles.clear(); memberRoles.add(TO_ROLE);
  const { $ } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');

  const roleSel = $('view').querySelector('[data-to-role]');
  assert.match($('view').innerHTML, new RegExp(`data-to-role[^>]*>[\\s\\S]*value="${TO_ROLE}" selected>@TO</option>`));
  roleSel.value = OTHER_ROLE;
  roleSel.dispatch('change');
  await until(() => state.toRole.id === OTHER_ROLE);
  // setting a role forgets the TOs seen under the old one, keeping whoever running it has the new role
  assert.deepEqual(state.toRole.members, [OWNER]);

  // every group off, and it still works
  state.messages = { commandsOff: Object.keys(master.masterSnapshot().groups) };
  const backSel = $('view').querySelector('[data-to-role]');
  backSel.value = TO_ROLE;
  backSel.dispatch('change');
  await until(() => state.toRole.id === TO_ROLE && /^Ran \/t-o role set/.test($('msg').textContent));

  find($('view'), 'button', 'Add a TO').click();
  assert.match($('view').innerHTML, /<h2>\/t-o role add<\/h2>/);
  $('opts').querySelector('[data-opt="user"]').value = MEMBER;
  $('here').onclick();
  await until(() => $('msg').textContent === 'Ran /t-o role add.');
  assert.ok(memberRoles.has(TO_ROLE), 'add handed out the role');
  assert.ok(state.toRole.members.includes(MEMBER), 'and remembered them');

  find($('nav'), 'button', 'Overview').click();
  await until(() => $('view').querySelector('[data-to-role]'));
  const remove = $('view').querySelectorAll('button').find((button) => button.dataset.run === 't-o role remove' && button.dataset.user === MEMBER);
  assert.ok(remove, 'the TOs table has a remove button for them');
  remove.click();
  await until(() => $('msg').textContent === 'Ran /t-o role remove.');
  assert.ok(!memberRoles.has(TO_ROLE), 'remove took the role');
  assert.ok(!state.toRole.members.includes(MEMBER), 'and forgot them');
});

test('while stopped only the dashboard can run /sama-status and it stays on the page', async (t) => {
  const before = state.emergency;
  const channel = guild.channels.cache.get(TEXT);
  const sent = [];
  channel.send = async (payload) => sent.push(payload);
  t.after(() => { state.emergency = before; delete channel.send; });
  state.emergency = { killed: true, awaiting: null };
  const status = await command('sama-status', {});
  assert.equal(status.error, undefined);
  assert.equal(status.messages[0].embeds[0].title, 'Status: Stopped');
  assert.match(text(status), /Stopped:.*killed the bot/);
  assert.match((await master.masterAction(guild.id, 'force', { type: 'updates', name: 'sama-status' })).error, /stopped/);
  assert.deepEqual(sent, []);
  const { $ } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  $('nav').querySelector('[data-open="sama-status"]').click();
  assert.match($('view').innerHTML, /only on this page/);
});

test('the emergency section kills, rolls back with a confirm, then deploys latest', async (t) => {
  const KEYS = ['RAILWAY_TOKEN', 'RAILWAY_SERVICE_ID', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_PROJECT_ID', 'RAILWAY_DEPLOYMENT_ID', 'RAILWAY_GIT_REPO_OWNER', 'RAILWAY_GIT_REPO_NAME'];
  const savedEnv = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  const before = state.emergency;
  const realFetch = globalThis.fetch;
  const railCalls = [];
  globalThis.fetch = async (url, options = {}) => {
    if (!String(url).includes('backboard.railway.com')) return realFetch(url, options);
    const body = JSON.parse(options.body);
    railCalls.push(body);
    const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (body.query.includes('deploymentRollback')) return ok({ deploymentRollback: { id: body.variables.id } });
    if (body.query.includes('serviceInstanceRedeploy')) return ok({ serviceInstanceRedeploy: true });
    if (body.query.includes('serviceInstanceDeployV2')) return ok({ serviceInstanceDeployV2: 'dep-new' });
    return ok({ deployments: { edges: [
      { node: { id: 'dep-current', status: 'ACTIVE', createdAt: '2026-12-15T00:00:00Z', canRollback: true } },
      { node: { id: 'dep-prev', status: 'REMOVED', createdAt: '2026-12-14T00:00:00Z', canRollback: true } },
    ] } });
  };
  t.after(() => {
    globalThis.fetch = realFetch;
    state.emergency = before;
    for (const key of KEYS) savedEnv[key] === undefined ? delete process.env[key] : process.env[key] = savedEnv[key];
  });
  for (const key of KEYS) delete process.env[key];
  Object.assign(process.env, {
    RAILWAY_TOKEN: 'project-token', RAILWAY_SERVICE_ID: 'service-1', RAILWAY_ENVIRONMENT_ID: 'env-1',
    RAILWAY_PROJECT_ID: 'project-1', RAILWAY_DEPLOYMENT_ID: 'dep-current',
  });
  state.emergency = { killed: false, awaiting: null, at: null };
  const { $, win } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  assert.match((await master.masterAction(master.masterSnapshot().current, 'emergency', { op: 'bogus' })).error, /unknown emergency op bogus/);
  assert.match($('view').innerHTML, /<h2>Emergency<\/h2>[\s\S]*>Kill the bot<[\s\S]*>Roll back<[\s\S]*>Restart the bot</);
  assert.ok($('view').querySelector('[data-emergency="restart-service"]'), 'restart service sits beside rollback');
  assert.match($('view').innerHTML, /<dt>Last deploy<\/dt><dd>[^<]* \(active\)/);
  assert.ok(!$('view').querySelector('[data-emergency="deploy"]'), 'no deploy latest until a rollback is under way');
  const press = (op) => $('view').querySelector(`[data-emergency="${op}"]`).click();

  assert.match((await master.masterAction(guild.id, 'emergency', { op: 'kill' })).error, /confirm/);
  assert.match((await master.masterAction(guild.id, 'emergency', { op: 'rollback', confirmed: 'true' })).error, /confirm/);
  press('kill-open');
  assert.match($('view').innerHTML, /Kill the bot on every server/);
  press('cancel');
  assert.ok(!$('view').querySelector('[data-emergency="kill-confirm"]'));
  assert.equal(state.emergency.killed, false);
  press('kill-open');
  press('kill-confirm');
  await until(() => state.emergency.killed === true && $('view').querySelector('[data-emergency="restart"]'));
  assert.match($('view').innerHTML, /<b>Killed\.<\/b>/);
  assert.match((await command('help', {})).error, /stopped/, 'commands refuse while killed');
  assert.equal(master.masterSnapshot().emergency.killed, true, 'the page still loads');

  press('restart');
  await until(() => state.emergency.killed === false && $('view').querySelector('[data-emergency="kill-open"]'));

  // a failed action says why instead of pretending it worked, and kills nothing
  const pageFetch = win.fetch;
  win.fetch = async () => { throw new Error('offline'); };
  press('kill-open');
  press('kill-confirm');
  await until(() => /offline/.test($('msg').textContent));
  assert.equal(state.emergency.killed, false);
  win.fetch = pageFetch;
  $('load').click();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');

  press('rollback-open');
  assert.match($('view').innerHTML, /Roll back to the version before this one\?/);
  assert.equal(railCalls.filter((each) => each.query.includes('mutation')).length, 0, 'no mutation sent before confirming (the deployments read is fine)');
  press('cancel');
  assert.ok(!$('view').querySelector('[data-emergency="rollback-confirm"]'), 'cancel closes the confirm');
  press('rollback-open');
  press('rollback-confirm');
  await until(() => railCalls.some((each) => each.query.includes('deploymentRollback')) && state.emergency.awaiting === 'rollback');
  assert.deepEqual(railCalls.find((each) => each.query.includes('deploymentRollback')).variables, { id: 'dep-prev' });
  await until(() => $('view').querySelector('[data-emergency="deploy"]'));
  assert.match($('view').innerHTML, /Rolled back\. Deploy latest returns/);

  press('deploy');
  await until(() => railCalls.some((each) => each.query.includes('serviceInstanceDeployV2')) && state.emergency.awaiting === null);
  assert.equal(state.emergency.killed, false, 'deploy latest brings it back running');
  await until(() => !$('view').querySelector('[data-emergency="deploy"]'));

  press('restart-service');
  await until(() => railCalls.some((each) => each.query.includes('serviceInstanceRedeploy')));
  assert.equal(state.emergency.killed, false, 'restart service leaves the kill switch alone');

  // a second press while railway is on the first, from another tab say, is turned away so nothing deploys twice
  const both = await Promise.all([1, 2].map(() => master.masterAction(guild.id, 'emergency', { op: 'restart-service' })));
  assert.equal(both[0].ok, true);
  assert.match(both[1].error, /Railway is still working on the last change/);
  assert.equal((await master.masterAction(guild.id, 'emergency', { op: 'restart-service' })).ok, true, 'and the next one goes once that is done');
});

test('a double click runs a command once, and the button works again after', async () => {
  const { $, sent } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  find($('nav'), 'button', '/help').click();
  const here = $('here');
  here.onclick();
  here.onclick();
  assert.equal(here.disabled, true, 'greyed out while it runs');
  await until(() => $('msg').textContent === 'Ran /help.');
  assert.equal(sent.filter((body) => body?.action === 'command').length, 1);
  assert.equal(here.disabled, false);
});

test('tournaments tracked players entered that nobody tracks get their own list, each with a Track it button', async () => {
  const soon = Math.floor(Date.now() / 1000) + 3600;
  state.tournaments[8] = { id: 8, name: 'Weekly', slug: 'tournament/weekly', startAt: soon, endAt: soon + 3600, entries: [], userIds: [1] };
  // no start time yet, and the one who entered isn't tracked anymore
  state.tournaments[9] = { id: 9, name: 'Online', slug: 'tournament/online', endAt: soon, entries: [], userIds: [99] };
  try {
    const { $ } = page();
    await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
    const view = $('view').innerHTML;
    assert.match(view, /Not tracked \(2\)/);
    assert.match(view, /Weekly<\/a><\/td><td data-label="Starts">[^<]+<\/td><td data-label="Tracked players in it">Crew<\/td><td><button data-run="t-o tournament add" data-tournament="tournament\/weekly">Track it<\/button>/);
    assert.match(view, /Online<\/a><\/td><td data-label="Starts"><span class="mute">Not set<\/span><\/td><td data-label="Tracked players in it"><span class="mute">Nobody now<\/span><\/td>/);
  } finally {
    delete state.tournaments[8];
    delete state.tournaments[9];
  }
});

test('automatic posts flip in place without moving the page', async () => {
  const { $, doc } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  // one switch per automatic post plus set result colors, the same switch ui as the tracked players
  assert.ok($('view').querySelector('[data-settings-switch="bills"]'));
  assert.equal($('view').querySelector('[data-settings-switch="sabres"]').getAttribute('aria-label'), 'Sabres finals');
  assert.ok($('view').querySelector('[data-settings-switch="events"]'));
  assert.ok($('view').querySelector('[data-settings-switch="set_colors"]'));
  // the server's members reach the people list under their discord names
  assert.ok($('people').innerHTML.includes('Sammy'));
  const bills = $('view').querySelector('[data-settings-switch="bills"]');
  assert.equal(bills.getAttribute('aria-label'), 'Bills finals');
  assert.equal(bills.checked, true);
  const savedBills = state.messages.bills;
  bills.checked = false;
  bills.dispatch('change');
  // flipping saves right away: the save is in flight, the page has not redrawn, the save bar is showing
  assert.equal(state.messages.bills, savedBills);
  assert.ok($('view').querySelector('[data-settings-switch="bills"]') === bills);
  assert.equal($('savebar').hidden, false);
  assert.equal($('savecount').textContent, 'Saving…');
  $('saveall').click();
  await until(() => /^Saved 1 change/.test($('msg').textContent));
  assert.equal(state.messages.bills, false);
  assert.equal(Boolean(doc.scrolledTo), false);
  assert.equal($('view').querySelector('[data-settings-switch="bills"]').checked, false);
  assert.equal($('savebar').hidden, true);
  $('msg').textContent = '';
  const back = $('view').querySelector('[data-settings-switch="bills"]');
  back.checked = true;
  back.dispatch('change');
  // flipping back while that save is in flight queues behind it, then flipping on again settles it
  back.checked = false;
  back.dispatch('change');
  assert.equal($('savebar').hidden, false);
  back.checked = true;
  back.dispatch('change');
  $('saveall').click();
  await until(() => /^Saved 1 change/.test($('msg').textContent) && $('savebar').hidden === true);
  assert.equal(state.messages.bills, true);
});

test('returning to Overview during a save shows the final switch position', async (t) => {
  const before = state.messages;
  t.after(() => { state.messages = before; });
  state.messages = {};
  const { $, doc } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  const colors = () => $('view').querySelector('[data-settings-switch="set_colors"]');
  colors().checked = true;
  colors().dispatch('change');
  // its save is in flight: leaving for another page and coming back keeps the switch where it was left
  assert.equal(state.messages.setColors, undefined);
  find($('view'), 'button', 'Track a player').click();
  find($('nav'), 'button', 'Overview').click();
  assert.equal(colors().checked, true);
  assert.equal($('savebar').hidden, false);
  $('saveall').click();
  await until(() => state.messages.setColors === true);
  assert.equal(colors().checked, true);
  assert.equal($('savebar').hidden, true);
  assert.equal(Boolean(doc.scrolledTo), false);
});

test('a saved switch shows a Discord command registration failure beside it', async (t) => {
  const before = state.messages;
  t.after(() => { state.messages = before; });
  state.messages = {};
  t.mock.method(guild.commands, 'set', async () => { throw new Error('unavailable'); });
  const { $, doc } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  const input = $('view').querySelector('[data-group-switch="ask"]');
  input.checked = false;
  input.dispatch('change');
  $('saveall').click();
  await until(() => /command picker/.test($('view').querySelector('[data-group-switch="ask"]')?.closest('.switch').querySelector('small')?.textContent ?? ''));
  assert.deepEqual(state.messages.commandsOff, ['ask']);
  assert.equal($('view').querySelector('[data-group-switch="ask"]').checked, false);
  assert.equal(Boolean(doc.scrolledTo), false);
});

test('flipping every group off reaches the Discord command list and help right away', async (t) => {
  const before = state.messages;
  t.after(() => { state.messages = before; });
  state.messages = {};
  const set = t.mock.method(guild.commands, 'set');
  const { $, doc } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  const groups = Object.keys(master.masterSnapshot().groups);
  for (const group of groups) {
    const input = $('view').querySelector('[data-group-switch="' + group + '"]');
    input.checked = false;
    input.dispatch('change');
  }
  // no save press: each flip saves itself, and every group's flip reaches Discord's list
  for (let i = 0; i < 600 && set.mock.calls.length < groups.length; i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(set.mock.calls.length, groups.length);
  assert.deepEqual(state.messages.commandsOff, groups);
  assert.deepEqual(set.mock.calls.at(-1).arguments[0].map((command) => command.name), ['help'], 'the page itself turns them back on');
  assert.doesNotMatch(text(await command('help', {})), /player-track|notification-settings|matchmaking/);
  assert.equal(Boolean(doc.scrolledTo), false);
});

test('a switch the bot turns down stays staged and says why', async () => {
  const { $, doc, win } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  const events = () => $('view').querySelector('[data-settings-switch="events"]');
  events().checked = true;
  events().dispatch('change');
  // its save is in flight, and the switch stays where it was left until the bot answers
  assert.equal(events().checked, true);
  $('saveall').click();
  await until(() => /Couldn't make a Discord event/.test($('msg').textContent));
  // the bot turned it back off, so the switch stays staged and says why
  assert.equal(events().checked, true);
  assert.notEqual(state.messages.events, true);
  win.fetch = async () => { throw new Error('offline'); };
  $('saveall').click();
  await until(() => /offline/.test($('msg').textContent));
  assert.equal(events().checked, true);
  assert.equal(Boolean(doc.scrolledTo), false);
});

test('a save that hits a transient 503 retries once and lands', async (t) => {
  const before = state.messages;
  t.after(() => { state.messages = before; });
  state.messages = {};
  const { $, win } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  const realFetch = win.fetch;
  let attempts = 0;
  win.fetch = async (path, opts) => {
    if (opts?.body && JSON.parse(opts.body).params?.name === 't-o auto-posts') {
      attempts++;
      if (attempts === 1) return { ok: false, status: 503, json: async () => ({}) };
    }
    return realFetch(path, opts);
  };
  const input = $('view').querySelector('[data-settings-switch="bills"]');
  input.checked = !input.checked;
  input.dispatch('change');
  await until(() => /^Saved 1 change/.test($('msg').textContent));
  assert.equal(attempts, 2);
  assert.equal(state.messages.bills, input.checked);
});

test('a save that stays 502 after the retry stays on the retry bar', async (t) => {
  const before = state.messages;
  t.after(() => { state.messages = before; });
  state.messages = {};
  const { $, win } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  let attempts = 0;
  win.fetch = async (path, opts) => {
    if (opts?.body && JSON.parse(opts.body).params?.name === 't-o auto-posts') {
      attempts++;
      return { ok: false, status: 502, json: async () => ({}) };
    }
    return { ok: false, status: 502, json: async () => ({}) };
  };
  const input = $('view').querySelector('[data-settings-switch="bills"]');
  input.checked = !input.checked;
  input.dispatch('change');
  await until(() => /Couldn't save everything/.test($('msg').textContent));
  assert.equal(attempts, 2);
  assert.equal(state.messages.bills, undefined);
  assert.equal($('savebar').hidden, false);
  assert.match($('savecount').textContent, /error 502/);
});

test('snapshots reuse the deployments answer for a minute instead of asking railway every time', async (t) => {
  const KEYS = ['RAILWAY_TOKEN', 'RAILWAY_SERVICE_ID', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_PROJECT_ID'];
  const savedEnv = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  const realFetch = globalThis.fetch;
  let calls = 0;
  const fresh = await import('../src/master/dashboard.js?deployments-cache');
  fresh.setMasterClient(client);
  globalThis.fetch = async (url, options = {}) => {
    if (!String(url).includes('backboard.railway.com')) return realFetch(url, options);
    calls++;
    return { ok: true, status: 200, json: async () => ({ data: { deployments: { edges: [{ node: { id: 'dep-1', status: 'ACTIVE', createdAt: '2026-12-15T00:00:00Z' } }] } } }) };
  };
  t.after(() => {
    globalThis.fetch = realFetch;
    for (const key of KEYS) savedEnv[key] === undefined ? delete process.env[key] : process.env[key] = savedEnv[key];
  });
  for (const key of KEYS) delete process.env[key];
  Object.assign(process.env, { RAILWAY_TOKEN: 'project-token', RAILWAY_SERVICE_ID: 'service-1', RAILWAY_ENVIRONMENT_ID: 'env-1', RAILWAY_PROJECT_ID: 'project-1' });
  const first = await fresh.masterSnapshotWithDeployments('guild-1');
  const second = await fresh.masterSnapshotWithDeployments('guild-1');
  assert.equal(calls, 1);
  assert.deepEqual(second.deployments, first.deployments);
  assert.equal(first.deployments[0].status, 'ACTIVE');
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  now += 61_000;
  await fresh.masterSnapshotWithDeployments('guild-1');
  assert.equal(calls, 2);
});

test('a post switched on with no bot channel says nothing will post yet', async (t) => {
  const before = { messages: state.messages, channelId: state.channelId };
  t.after(() => { Object.assign(state, before); });
  state.messages = { bills: false };
  // never picked, then picked and deleted since
  for (const channelId of [null, '999']) {
    state.channelId = channelId;
    const { $ } = page();
    await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
    const bills = $('view').querySelector('[data-settings-switch="bills"]');
    const flip = async (on) => {
      const input = $('view').querySelector('[data-settings-switch="bills"]');
      input.checked = on;
      input.dispatch('change');
      $('msg').textContent = '';
      $('saveall').click();
      await until(() => /^Saved/.test($('msg').textContent));
      assert.equal(state.messages.bills, on);
      return $('view').querySelector('[data-settings-switch="bills"]').closest('.switch').querySelector('small').textContent;
    };
    assert.match(await flip(true), /nothing posts until you pick a main bot channel/);
    // off means nothing posts either way
    assert.equal(await flip(false), '');
    // a command group works without one
    const funNow = () => $('view').querySelector('[data-group-switch="fun"]');
    funNow().checked = !funNow().checked;
    funNow().dispatch('change');
    $('msg').textContent = '';
    $('saveall').click();
    await until(() => /^Saved/.test($('msg').textContent));
    assert.equal(funNow().closest('.switch').querySelector('small').textContent, '');
  }
});

test('a dropdown the bot turns down goes back to what is saved and says why', async (t) => {
  const before = { channelId: state.channelId, channels: state.channels, messages: state.messages };
  guild.channels.cache.set('104', { ...channel('104', 'locked', 0), permissionsFor: () => ({ has: () => false, missing: () => [] }) });
  t.after(() => { Object.assign(state, before); guild.channels.cache.delete('104'); });
  state.channelId = TEXT;
  state.channels = {};
  state.messages = {};
  const { $, win } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  // the top line scrolls away on a phone, so the reason has to be by the dropdown too
  const beside = (selector) => $('view').querySelector(selector).closest('.switch').querySelector('small').textContent;
  for (const selector of ['[data-main-channel]', '[data-area-channel="updates"]']) {
    const select = $('view').querySelector(selector);
    select.value = '104';
    select.dispatch('change');
    await until(() => /^I need /.test($('msg').textContent));
    assert.match($('msg').textContent, /in #locked to post there/);
    assert.equal($('msg').className, 'err');
    assert.equal(beside(selector), $('msg').textContent);
    $('msg').textContent = '';
  }
  assert.equal(state.channelId, TEXT);
  assert.equal(state.channels.updates, undefined);
  assert.match($('view').innerHTML, new RegExp(`data-main-channel[^>]*>[^/]*value="${TEXT}" selected`));
  // the save never got there, so the dropdown can't keep showing it
  win.fetch = async () => { throw new Error('offline'); };
  const stats = $('view').querySelector('[data-stat-replies]');
  stats.value = 'private';
  stats.dispatch('change');
  await until(() => $('view').querySelector('[data-stat-replies]') !== stats);
  assert.equal($('msg').textContent, 'offline');
  assert.equal(beside('[data-stat-replies]'), 'offline');
  // leaving the overview before it fails still says so at the top
  const again = $('view').querySelector('[data-stat-replies]');
  again.value = 'private';
  again.dispatch('change');
  find($('nav'), 'button', '/help').click();
  await until(() => $('msg').textContent === 'offline');
  assert.match($('view').innerHTML, /<h2>\/help<\/h2>/);
  find($('nav'), 'button', 'Overview').click();
  assert.ok($('view').querySelector('[data-stat-replies]') !== stats);
  assert.match($('view').innerHTML, /data-stat-replies[^>]*>[^/]*value="both" selected/);
});

test('a dropdown that saves still says which permission the channel is missing', async (t) => {
  const before = { channelId: state.channelId, channels: state.channels, messages: state.messages };
  const { PermissionFlagsBits } = await import('discord.js');
  guild.channels.cache.set('105', { ...channel('105', 'nopins', 0), permissionsFor: () => ({ has: (flag) => flag !== PermissionFlagsBits.PinMessages, missing: () => [] }) });
  t.after(() => { Object.assign(state, before); guild.channels.cache.delete('105'); });
  for (const [language, note] of [['en', /^Without Pin Messages there/], ['es', /^Sin Fijar mensajes/]]) {
    Object.assign(state, { channelId: TEXT, channels: {}, messages: { language } });
    const { $ } = page();
    await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
    const select = $('view').querySelector('[data-area-channel="tournaments"]');
    select.value = '105';
    select.dispatch('change');
    const beside = () => $('view').querySelector('[data-area-channel="tournaments"]').closest('.switch').querySelector('small').textContent;
    await until(() => beside());
    assert.match(beside(), note);
    assert.equal(state.channels.tournaments, '105');
  }
});

test('the Features list has every command group and every automatic post once', () => {
  const snap = master.masterSnapshot('guild-1');
  const groups = snap.features.map((feature) => feature.group).filter(Boolean);
  const posts = snap.features.flatMap((feature) => feature.posts ?? []);
  assert.deepEqual([...groups].sort(), Object.keys(snap.groups).sort());
  assert.deepEqual([...posts].sort(), Object.keys(snap.switches).sort());
});

test('Who sees /help keeps every private reply off the channel, including verbose follow-ups', async (t) => {
  const before = state.messages;
  const channel = guild.channels.cache.get(TEXT);
  const sent = [];
  t.after(() => { state.messages = before; delete channel.send; });
  // With every post enabled the Spanish help needs a follow-up.
  state.messages = { language: 'es', ...Object.fromEntries(Object.keys(master.masterSnapshot().switches).map(key => [key, true])) };
  channel.send = async (payload) => sent.push(payload);
  const { $ } = page();
  const picker = () => $('view').querySelector('[data-help-replies]');
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  assert.match($('view').innerHTML, /value="public" selected>Everyone in the channel/);
  const choose = async (value) => {
    const input = picker();
    input.value = value;
    input.dispatch('change');
    await until(() => picker() !== input);
  };
  await choose('private');
  assert.match($('view').innerHTML, /value="private" selected>Only the person who asked/);
  await choose('invalid');
  assert.match($('msg').textContent, /Choose public or private/);
  for (const verbose of [false, true]) {
    const { messages } = await command('help', { verbose });
    assert.ok(messages.length >= (verbose ? 2 : 1));
    assert.ok(messages.every((message) => message.private));
  }
  assert.equal(sent.length, 0);
  await choose('public');
  await command('help', {});
  assert.ok(sent.length);
});

test('Back online saves independently of bot updates and only appears in verbose help while on', async (t) => {
  const before = state.messages;
  t.after(() => { state.messages = before; });
  state.messages = { updates: true };
  const { $ } = page();
  const toggle = () => $('view').querySelector('[data-notice-switch="backOnline"]');
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  assert.equal(toggle().checked, true);
  assert.ok((await master.masterAction(null, 'back-online', { on: 'false' })).error);
  for (const on of [false, true]) {
    const input = toggle();
    input.checked = on;
    input.dispatch('change');
    await until(() => toggle() !== input);
    assert.equal(toggle().checked, on);
    assert.equal(state.messages.updates, true);
    assert.equal(text(await command('help', { verbose: true })).includes('**Back online**'), on);
  }
});

test('the Channels picker saves the fan command scope and restores it after a refused choice', async () => {
  const { $ } = page();
  const picker = () => $('view').querySelector('[data-sports-channel]');
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  assert.match($('view').innerHTML, /value="any" selected>Any channel/);
  for (const channel of ['main', 'invalid', 'any']) {
    const input = picker();
    input.value = channel;
    input.dispatch('change');
    await until(() => picker() !== input);
    assert.equal(state.messages.sportsMainOnly, channel !== 'any');
    if (channel === 'invalid') assert.match($('msg').textContent, /Choose any channel/);
    else assert.match($('msg').textContent, /Saved the channel/);
    assert.match($('view').innerHTML, channel === 'any' ? /value="any" selected>Any channel/ : /value="main" selected>Main bot channel/);
  }
});

test('command groups flip as switches that run /t-o feature-select, and the overview shows the Tournament starting list', async (t) => {
  const set = t.mock.method(guild.commands, 'set');
  const { $ } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  assert.match($('view').innerHTML, /<dt>Tournament starting<\/dt><dd>Server members who entered<small>[^<]*over 32 people/);
  assert.match($('view').innerHTML, /<dt>Registration reminders<\/dt><dd>Usual \(7 days, 3 days, 1 day, 6 hours\)/);
  // one row per feature, in the usual order, with its commands and posts together
  assert.match($('view').innerHTML, /<h2>Features<\/h2>[\s\S]*Meme posts[\s\S]*<code>\/64<\/code>[\s\S]*sam\.ai[\s\S]*Buffalo data[\s\S]*<code>\/buffalo-data<\/code>[\s\S]*Socials[\s\S]*Slippi ranked[\s\S]*data-group-switch="slippi"[\s\S]*data-settings-switch="slippi"[\s\S]*Discord events[\s\S]*Stat lookups[\s\S]*H2H with me[\s\S]*Set results[\s\S]*Tournament lookups[\s\S]*<code>\/registration-warn<\/code>/);
  const fun = $('view').querySelector('[data-group-switch="fun"]');
  assert.equal(fun.getAttribute('aria-label'), 'Fun commands');
  assert.equal(fun.checked, true);
  fun.checked = false;
  fun.dispatch('change');
  $('saveall').click();
  await until(() => /^Saved/.test($('msg').textContent));
  assert.deepEqual(state.messages.commandsOff, ['fun']);
  assert.equal(set.mock.calls[0].arguments[0].some((command) => command.name === '64'), false);
  assert.equal($('view').querySelector('[data-group-switch="fun"]').checked, false);
  $('msg').textContent = '';
  const back = $('view').querySelector('[data-group-switch="fun"]');
  back.checked = true;
  back.dispatch('change');
  $('saveall').click();
  await until(() => /^Saved/.test($('msg').textContent));
  assert.deepEqual(state.messages.commandsOff, []);
  assert.equal(set.mock.calls[1].arguments[0].some((command) => command.name === '64'), true);

  // stat answers dropdown under Features runs /t-o feature-select stat_replies
  const statSel = $('view').querySelector('[data-stat-replies]');
  assert.match($('view').innerHTML, /data-stat-replies[^>]*>[\s\S]*value="both" selected/);
  statSel.value = 'private';
  statSel.dispatch('change');
  await until(() => state.messages.statReplies === 'private');
  assert.match($('view').innerHTML, /data-stat-replies[^>]*>[\s\S]*value="private" selected/);

  // Channels table dropdowns run /t-o auto-posts channel: and /t-o channels
  $('msg').textContent = '';
  const mainSel = $('view').querySelector('[data-main-channel]');
  mainSel.value = TEXT;
  mainSel.dispatch('change');
  await until(() => /^Ran \/t-o auto-posts/.test($('msg').textContent) && $('view').querySelector('[data-main-channel]') !== mainSel);
  assert.equal(state.channelId, TEXT);
  // the long settings reply stays out of the way
  assert.equal($('out').innerHTML, '');

  $('msg').textContent = '';
  const areaSel = $('view').querySelector('[data-area-channel="updates"]');
  areaSel.value = TEXT;
  areaSel.dispatch('change');
  await until(() => /^Ran \/t-o channels/.test($('msg').textContent) && $('view').querySelector('[data-area-channel="updates"]') !== areaSel);
  await new Promise((resolve) => setTimeout(resolve, 20));
  // the main channel saves as same as main, which isn't a refusal
  assert.equal($('msg').className, 'ok');
  // selecting empty ("Same as main channel") runs /t-o channels same:
  state.channels = { updates: 'other' };
  $('msg').textContent = '';
  const areaClear = $('view').querySelector('[data-area-channel="updates"]');
  areaClear.value = '';
  areaClear.dispatch('change');
  await until(() => /^Ran \/t-o channels/.test($('msg').textContent));
  assert.equal(state.channels.updates, undefined);
});

test('the standings switches stay in place and leave all existing saved-list filters alone', async (t) => {
  const before = { messages: state.messages, savedList: state.savedList };
  t.after(() => { Object.assign(state, before); });
  state.messages = { placements: false, recap: false };
  state.savedList = { name: 'Buffalo', userIds: [1], posts: ['recap'] };
  const { $, doc, sent } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  for (const key of ['saved_results', 'weekly_results', 'saved_weekly']) {
    const input = $('view').querySelector(`[data-settings-switch="${key}"]`);
    assert.equal(input.checked, false);
    input.checked = true;
    input.dispatch('change');
    $('saveall').click();
    await until(() => state.messages[key] === true);
    assert.equal(sent.filter(Boolean).at(-1).params.name, 't-o standings');
    assert.equal($('view').querySelector(`[data-settings-switch="${key}"]`).checked, true);
  }
  assert.equal(Boolean(doc.scrolledTo), false);
  assert.equal(state.messages.recap, false);
  assert.equal(state.messages.placements, false);
  assert.deepEqual(state.savedList.posts, ['recap']);
});

test('the saved list shows who\'s on it, and its switches narrow a post to it', async () => {
  const before = { players: state.players, savedList: state.savedList };
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew' }, 2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival' } };
  state.savedList = { name: 'Buffalo', userIds: [1], posts: ['recap'] };
  try {
    const { $, doc } = page();
    await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
    assert.match($('view').innerHTML, /<h2>Buffalo \(1\)<\/h2>[\s\S]*Crew[\s\S]*data-run="t-o saved-list remove" data-player="1"/);
    assert.doesNotMatch($('view').innerHTML.split('<h2>Buffalo (1)</h2>')[1].split('<h2>')[0], /Rival/);
    assert.equal($('view').querySelector('[data-list-switch="recap"]').checked, true);
    const streams = $('view').querySelector('[data-list-switch="streams"]');
    assert.equal(streams.checked, false);
    streams.checked = true;
    streams.dispatch('change');
    // the scope line follows the switch as soon as it flips, before the save lands
    assert.equal(streams.closest('dd').querySelector('[data-scope]').textContent, 'Only the saved list');
    $('saveall').click();
    await until(() => /^Saved/.test($('msg').textContent));
    assert.deepEqual(state.savedList.posts, ['streams', 'recap']);
    assert.equal(Boolean(doc.scrolledTo), false);
    assert.equal($('view').querySelector('[data-list-switch="streams"]').closest('dd').querySelector('[data-scope]').textContent, 'Only the saved list');
    assert.equal($('view').querySelector('[data-list-switch="streams"]').checked, true);
  } finally {
    Object.assign(state, before);
  }
});

test('the overview names every server in a multi-server build', async () => {
  process.env.MULTI_GUILD = 'true';
  client.guilds.cache.set('g2', { id: 'g2', name: 'Rochester', channels: { cache: new Map() }, roles: { cache: new Map() } });
  try {
    const { $, win } = page();
    await until(() => /^Opened /.test($('msg').textContent));
    const fetch = win.fetch;
    const { promise, resolve } = Promise.withResolvers();
    win.fetch = async (url, options) => {
      if (options.body) await promise;
      return fetch(url, options);
    };
    const input = $('view').querySelector('[data-group-switch="ask"]');
    input.checked = !input.checked;
    input.dispatch('change');
    $('guild').value = 'g2';
    $('guild').onchange();
    await until(() => $('msg').textContent === 'Opened Rochester.');
    resolve();
    assert.equal($('msg').textContent, 'Opened Rochester.');
    // staged switches belong to the server they were flipped in
    assert.equal($('savebar').hidden, true);
    assert.match($('guild').innerHTML, />Buffalo Smash<[\s\S]*>Rochester</);
  } finally {
    client.guilds.cache.delete('g2');
    delete state.guilds.g2;
    delete process.env.MULTI_GUILD;
    save();
  }
});

test('replies show discord\'s markdown, cards, pictures and buttons, and errors say why', async () => {
  const { $, answers } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  // run a command so the run button exists, then hand back a crafted reply instead
  $('nav').querySelector('[data-open="help"]').click();
  answers.push({
    ok: true,
    messages: [
      { content: `**Bold** \`code\` [start.gg](https://start.gg) <t:0:R> <#${TEXT}> <#9> <@&${TO_ROLE}> <@${MEMBER}> <@!5>\n### Head\n-# small <script>` },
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
  assert.match(out, /<b>Head<\/b>\n<small class="tiny">small &lt;script&gt;<\/small>/);
  assert.match(out, /border-color:#ff0000/);
  assert.match(out, /<img class="thumb" src="data:image\/png;base64,AA=="/);
  assert.match(out, /<img class="big" src="https:\/\/img\/b.png"/);
  assert.doesNotMatch(out, /javascript:/);
  assert.match(out, /<a class="button" href="https:\/\/start.gg"/);
  assert.match(out, /<button data-press="more:x" disabled>Full<\/button>/);

  // a reply with nothing to say still shows, and a press that swaps its message in place keeps the title
  answers.push({ ok: true, messages: [] });
  $('run').onclick();
  await until(() => $('out').innerHTML.includes('Done.'));
  // the fake document doesn't write child changes back into its parent's html, so this keeps the element itself
  const swapIn = (title) => {
    $('out').innerHTML = `<div class="reply" data-reply="x"><div class="who"><b>${title}</b></div><button data-press="confirm:x">Go</button></div>`;
    return $('out').querySelector('[data-reply="x"]');
  };
  let home = swapIn('/old');
  answers.push({ ok: true, messages: [{ replaces: true, content: 'Swapped' }, { content: 'Also' }] });
  find(home, 'button', 'Go').click();
  await until(() => $('out').innerHTML.includes('Also'));
  assert.match(home.innerHTML, /^<div class="who"><b>\/old<\/b><\/div><div>Swapped<\/div>$/);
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
  // beside the button too, which stays for another try
  assert.match($('out').innerHTML, /pick a button[\s\S]*data-press="">Dead/);
  $('view').innerHTML = '<section><button data-check="nope">bad check</button></section>';
  find($('view'), 'button', 'bad check').click();
  await until(() => $('msg').textContent === 'pick tournaments, reminders or dms');
  $('pw').value = 'wrong';
  $('pw').onkeydown({ key: 'Enter' });
  await until(() => $('msg').textContent === 'That password didn\'t work.');
  $('pw').onkeydown({ key: 'a' });
});

test('a browser that blocks storage still works, and with nothing saved the page waits for the password', async () => {
  const { $ } = page({ storage: blockedStorage() });
  assert.equal($('pw').value, '');
  $('pw').value = 'test-key';
  $('load').onclick();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  $('msg').textContent = '';
  $('guild').onchange();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  // a server with no saved servers at all shows one choice
  const { GUILD_ID } = process.env;
  delete process.env.GUILD_ID;
  try {
    $('load').onclick();
    await until(() => $('guild').innerHTML === '<option value="">This server</option>');
  } finally {
    process.env.GUILD_ID = GUILD_ID;
  }
});

test('a command that posts goes out in the bot channel for real, with a copy on the page', async () => {
  // the fake channel gains a send, like the real discord one
  const channel = guild.channels.cache.get(TEXT);
  const posted = [];
  channel.send = async (payload) => {
    posted.push(payload);
    return { edit: async () => {}, delete: async () => { posted.pop(); } };
  };
  // start.gg hides nothing when nobody is registered and the count is 0
  fakeTournament.numAttendees = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (typeof url === 'string' && url.includes('api.start.gg') && JSON.parse(opts.body).query.includes('participants(')) {
      return { status: 200, ok: true, json: async () => ({ data: { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: [] } } } }) };
    }
    return realFetch(url, opts);
  };
  try {
    const out = await command('registration-warn', { tournament: 'local', user: MEMBER });
    assert.equal(out.error, undefined);
    assert.equal(posted.length, 1);
    assert.match(posted[0].content, new RegExp(`<@${MEMBER}>`));
    // the thinking reply is gone, but the posted copy stays
    assert.equal(out.messages.length, 1);
    assert.equal(out.messages[0].posted, 'bot');
    assert.match(out.messages[0].content, new RegExp(`<@${MEMBER}>`));
  } finally {
    delete channel.send;
    delete fakeTournament.numAttendees;
    globalThis.fetch = realFetch;
  }
});

test('a private reply stays on the page instead of going to the channel', async () => {
  const channel = guild.channels.cache.get(TEXT);
  let calls = 0;
  channel.send = async () => { calls++; return {}; };
  try {
    // /notification-settings with nothing to change answers in private, the way discord only shows it to whoever ran it
    const out = await command('notification-settings', {});
    assert.ok(out.messages.length > 0);
    assert.ok(out.messages.every((reply) => reply.private));
    assert.match(out.messages[0].content, /Your pings/);
    assert.equal(calls, 0);
  } finally {
    delete channel.send;
  }
});

test('a command run here posts its public answer in the bot channel, with a copy on the page', async () => {
  const channel = guild.channels.cache.get(TEXT);
  const posted = [];
  channel.send = async (payload) => {
    posted.push(payload);
    const message = { edit: async () => message, delete: async () => {} };
    return message;
  };
  try {
    const out = await command('help', {});
    assert.equal(out.error, undefined);
    assert.ok(posted.length >= 1);
    assert.ok(posted[0].embeds?.length);
    assert.equal(out.messages[0].posted, 'bot');
  } finally {
    delete channel.send;
  }
});

test('a preview answers on the page only, and a post-only preview needs no bot channel', async () => {
  const channel = guild.channels.cache.get(TEXT);
  const posted = [];
  channel.send = async (payload) => {
    posted.push(payload);
    const message = { edit: async () => message, delete: async () => {} };
    return message;
  };
  try {
    const out = await master.masterAction(undefined, 'command', { name: 'help', values: {}, discord: false });
    assert.equal(out.error, undefined);
    assert.ok(out.messages.length > 0);
    assert.equal(posted.length, 0);
    assert.ok(out.messages.every((reply) => !reply.posted));
  } finally {
    delete channel.send;
  }
  // the same command in discord mode refuses without a channel; a preview goes through
  const { channelId } = state;
  state.channelId = null;
  const realFetch = globalThis.fetch;
  fakeTournament.numAttendees = 0;
  globalThis.fetch = async (url, opts) => {
    if (typeof url === 'string' && url.includes('api.start.gg') && JSON.parse(opts.body).query.includes('participants(')) {
      return { status: 200, ok: true, json: async () => ({ data: { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: [] } } } }) };
    }
    return realFetch(url, opts);
  };
  try {
    const out = await master.masterAction(undefined, 'command', { name: 'registration-warn', values: { tournament: 'local', user: MEMBER }, discord: false });
    assert.equal(out.error, undefined);
    // warned already by an earlier test, so the handler answers instead of pinging; either way it ran
    assert.match(out.messages[0].content, /warned/);
  } finally {
    state.channelId = channelId;
    delete fakeTournament.numAttendees;
    globalThis.fetch = realFetch;
  }
});

test('a dashboard stat lookup uses the configured stats channel and keeps private results off Discord', async (t) => {
  const main = guild.channels.cache.get(TEXT);
  const stats = channel('106', 'reports', 0);
  const before = { channels: state.channels, messages: state.messages };
  const posted = [];
  main.send = async () => posted.push('main');
  stats.send = async () => posted.push('reports');
  guild.channels.cache.set(stats.id, stats);
  state.channels = { stats: stats.id };
  state.messages = { ...state.messages, statReplies: 'both' };
  t.after(() => {
    Object.assign(state, before);
    guild.channels.cache.delete(stats.id);
    delete main.send;
  });
  const out = await command('profile', { player: '1' });
  assert.match(text(out), /Crew/);
  assert.equal(out.messages[0].posted, 'reports');
  const hidden = await command('profile', { player: '1', private: true });
  assert.match(text(hidden), /Crew/);
  assert.ok(hidden.messages[0].private);
  assert.deepEqual(posted, ['reports']);
  const { $ } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  $('nav').querySelector('[data-open="profile"]').click();
  assert.match($('view').innerHTML, /#reports/);
});

test('a go-bills or go-sabres run here posts its picture in the bot channel, at its real type on the page', async (t) => {
  // two photos to one gif a round, in that order with the random pinned, so the third bills run is the gif
  t.mock.method(Math, 'random', () => 0);
  const channel = guild.channels.cache.get(TEXT);
  const posted = [];
  channel.send = async (payload) => {
    posted.push(payload);
    const message = { edit: async () => message, delete: async () => {} };
    return message;
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const text = String(url);
    if (text === 'https://giphy.com/buffalobills') return { ok: true, text: async () => String.raw`\"id\":\"gif1\",\"title\":\"Bills Celebration GIF by Buffalo Bills\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/gif1/giphy.gif\"}}` };
    if (text === 'https://giphy.com/buffalosabres') return { ok: true, text: async () => String.raw`\"id\":\"sgif1\",\"title\":\"Sabres Goal GIF by Buffalo Sabres\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/sgif1/giphy.gif\"}}` };
    if (text.endsWith('.gif')) return { ok: true, headers: new Headers({ 'content-type': 'image/gif' }), arrayBuffer: async () => new Uint8Array([71, 73, 70, 56]).buffer };
    return { ok: true, headers: new Headers({ 'content-type': 'image/jpeg' }), arrayBuffer: async () => new Uint8Array([255, 216, 255, 224]).buffer };
  };
  try {
    const photo = await command('go-bills', {});
    assert.equal(photo.error, undefined);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].embeds[0].data.image.url, 'attachment://bills.jpg');
    assert.equal(posted[0].files[0].name, 'bills.jpg');
    assert.equal(posted[0].files[0].attachment[0], 0xff);
    assert.equal(photo.messages[0].posted, 'bot');
    assert.match(photo.messages[0].files['bills.jpg'], /^data:image\/jpeg;base64,/);
    await command('go-bills', {});
    const gif = await command('go-bills', {});
    assert.equal(posted.at(-1).embeds[0].data.image.url, 'attachment://bills.gif');
    assert.equal(posted.at(-1).files[0].name, 'bills.gif');
    assert.match(gif.messages[0].files['bills.gif'], /^data:image\/gif;base64,/);
    const sabres = await command('go-sabres', {});
    assert.equal(posted.at(-1).embeds[0].data.image.url, 'attachment://sabres.jpg');
    assert.match(sabres.messages[0].files['sabres.jpg'], /^data:image\/jpeg;base64,/);
    // the made-ahead fills still running against this fake, so they don't leak into the next test's fetch
    for (let i = 0; i < 1000 && ((state.funQueue.bills?.length ?? 0) < 5 || (state.funQueue.sabres?.length ?? 0) < 5); i++) await new Promise((resolve) => setTimeout(resolve, 1));
  } finally {
    delete channel.send;
    globalThis.fetch = realFetch;
  }
});

test('Force a post offers every automatic post and sends the picked one', async () => {
  const { $, answers, sent, win } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  assert.match($('view').innerHTML, /Force a post/);
  assert.equal($('view').querySelector('[id="force-type"]').children.length, Object.keys(master.masterSnapshot().switches).length);
  $('force-type').value = 'sets';
  answers.push({ ok: true, type: 'sets', sent: 1 });
  find($('view'), 'button', 'Post now').click();
  await until(() => $('msg').textContent === 'Posted Set results in its channel.');
  assert.deepEqual(sent.find((body) => body?.action === 'force')?.params, { type: 'sets' });
  assert.deepEqual(win.ticks, [null], 'it stops asking once it is out');

  // a slow one says how far along it is, and a late answer can't replace the result
  const realFetch = win.fetch;
  let finish;
  win.fetch = async (path, options) => {
    const { action } = JSON.parse(options?.body ?? '{}');
    const reply = (data) => ({ ok: true, status: 200, json: async () => data });
    if (action === 'force') return new Promise((resolve) => { finish = () => resolve(reply({ ok: true, sent: 1 })); });
    if (action === 'force-progress') return reply({ ok: true, sent: 14, waiting: 13 });
    return realFetch(path, options);
  };
  $('force-type').value = 'weekly_results';
  find($('view'), 'button', 'Post now').click();
  const tick = win.ticks.at(-1);
  await tick();
  assert.equal($('msg').textContent, 'Posting Weekly standings for tracked players... 14 of 27 start.gg lookups.');
  finish();
  await until(() => $('msg').textContent === 'Posted Weekly standings for tracked players in its channel.');
  await tick();
  assert.equal($('msg').textContent, 'Posted Weekly standings for tracked players in its channel.');
  win.fetch = realFetch;

  // a failed send says why instead of pretending it went out
  const pageFetch = win.fetch;
  win.fetch = async () => { throw new Error('offline'); };
  find($('view'), 'button', 'Post now').click();
  await until(() => /offline/.test($('msg').textContent));
  win.fetch = pageFetch;
  $('load').click();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
});

test('force with an unknown kind or no bot channel picked says so', async () => {
  assert.match((await master.masterAction('guild-1', 'force', { type: 'nope' })).error, /unknown post nope/);
  const { channelId } = state;
  state.channelId = null;
  try {
    assert.match((await master.masterAction('guild-1', 'force', { type: 'sets' })).error, /hasn't picked a bot channel/);
  } finally {
    state.channelId = channelId;
  }
});

test('a post with no bot channel picked says to pick one instead of posting', async () => {
  const { channelId } = state;
  state.channelId = null;
  try {
    const out = await command('registration-warn', { tournament: 'local', user: MEMBER });
    assert.match(out.error, /hasn't picked one/);
  } finally {
    state.channelId = channelId;
  }
});

test('a /samai picture goes as its discord link, and the card shows it', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (typeof url === 'string' && url.startsWith('https://sam-ai-olive.vercel.app')) {
      return { ok: true, status: 200, text: async () => 'nice pic' };
    }
    return realFetch(url, opts);
  };
  try {
    const out = await command('samai', { prompt: 'what is this', image: 'https://cdn.discordapp.com/pic.png' });
    assert.equal(out.error, undefined);
    assert.match(JSON.stringify(out.messages[0].embeds), /cdn\.discordapp\.com\/pic\.png/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('dashboard previews a tournament, escapes tags and only adds new players on confirmation', async (t) => {
  const previous = { players: state.players, deploy: state.deploy };
  const project = process.env.RAILWAY_PROJECT_ID;
  t.after(() => {
    Object.assign(state, previous);
    if (project) process.env.RAILWAY_PROJECT_ID = project;
    else delete process.env.RAILWAY_PROJECT_ID;
  });
  state.players = { 1: { tag: 'Already here', userId: 1, playerId: 10, trackedAt: 42 } };
  state.deploy = { id: 'deploy', message: 'Fixed <help>' };
  process.env.RAILWAY_PROJECT_ID = 'project-test';
  const entrants = [{ user: { id: 1 } }, { user: { id: 2 } }, { user: { id: 2 } }, {}, { user: { id: 3 } }];
  let rosters = 0;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const { query, variables } = JSON.parse(opts.body);
    let data;
    if (query.includes('participants(')) {
      rosters++;
      data = { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: entrants } } };
    } else if (query.includes('tournament(slug:')) data = { tournament: ['local', 'local-2'].includes(variables.slug) ? fakeTournament : null };
    else {
      assert.match(query, /player \{ id gamerTag \}/);
      data = { u1: fakeUser, u2: { id: 2, slug: 'user/new', player: { id: 20, gamerTag: '<New>' } }, u3: null };
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  });
  const preview = (params) => master.masterAction(guild.id, 'preview-tracking', params);
  assert.match((await preview({})).error, /Pick/);
  assert.match((await preview({ source: 'tournament' })).error, /Paste/);
  assert.match((await preview({ source: 'tournament', tournament: 'gone' })).error, /not found/);
  const { $, sent } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  assert.match($('view').innerHTML, /Developer stats.*Server ID.*guild-1.*Bot channel ID.*Bot ID.*railway.com\/project\/project-test.*Fixed &lt;help&gt;/);
  $('tournament-link').value = 'https://start.gg/tournament/local/details';
  $('view').querySelector('[data-preview="tournament"]').click();
  await until(() => $('out').querySelector('[data-track]'));
  assert.match($('out').innerHTML, /Local · 2 matched out of 5.*1 already tracked.*&lt;New&gt;/);
  assert.deepEqual(Object.keys(state.players), ['1']);
  $('out').querySelector('[data-track]').click();
  await until(() => $('msg').textContent === 'Added 1 player to Buffalo Smash.');
  assert.equal(state.players[1].trackedAt, 42);
  assert.equal(state.players[2].playerId, 20);
  assert.ok(state.players[2].trackedAt);
  assert.deepEqual(Object.keys(state.players), ['1', '2']);
  const confirm = sent.find((body) => body?.action === 'track-players');
  assert.match((await master.masterAction(guild.id, confirm.action, confirm.params)).error, /Preview/);
  // pressing Preview again soon after reuses the first lookup, and still leaves out who's tracked now
  assert.deepEqual(await preview({ source: 'tournament', tournament: 'local' }).then(({ matched, adding }) => [matched, adding]), [2, 0]);
  assert.equal(rosters, 1);
  entrants.length = 0;
  assert.match((await preview({ source: 'tournament', tournament: 'local-2' })).error, /hidden/);
});

test('server import checks both memberships, isolates guilds and cannot overwrite later edits', async (t) => {
  process.env.MULTI_GUILD = 'true';
  const saved = state.guilds;
  state.guilds = {};
  t.after(() => { state.guilds = saved; delete process.env.MULTI_GUILD; });
  const here = forGuild(guild.id);
  const other = forGuild('other');
  here.accounts = { stranger: 33, robot: 4, [OWNER]: 5 };
  other.links[MEMBER] = { userId: 1, discordId: MEMBER };
  other.players[1] = { userId: 1, playerId: 10, discordId: MEMBER };
  other.tournaments[193] = { id: 193, tracked: true };
  t.mock.method(guild.members, 'fetch', async ({ user }) => {
    assert.ok(user.includes('registered'));
    return new Map(user.filter((id) => id !== 'stranger').map((id) => [id, { user: { bot: id === 'robot' } }]));
  });
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const { query } = JSON.parse(opts.body);
    assert.doesNotMatch(query, /u33:|u4:/);
    const nodes = [{ user: { id: 6, authorizations: [{ externalId: 'registered' }] } }];
    const data = query.includes('participants(')
      ? { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes } } }
      : { u1: fakeUser, u5: { ...fakeUser, authorizations: [] }, u6: { id: 6, slug: 'user/6', player: { id: 60, gamerTag: 'Registered' }, authorizations: [{ externalId: 'registered' }] } };
    return { ok: true, status: 200, json: async () => ({ data }) };
  });
  const { $ } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  $('view').querySelector('[data-preview="server"]').click();
  await until(() => $('out').querySelector('[data-track]'));
  const token = $('out').querySelector('[data-track]').dataset.track;
  assert.match($('out').innerHTML, /2 matched.*Crew, Registered/);
  assert.match((await master.masterAction('other', 'track-players', { token })).error, /Preview/);
  here.players[1] = { userId: 1, tag: 'Added while waiting' };
  const result = await master.masterAction(guild.id, 'track-players', { token });
  assert.equal(result.added, 1);
  assert.equal(here.players[1].tag, 'Added while waiting');
  assert.equal(here.players[6].discordId, 'registered');
  assert.equal(here.players[6].userId, 6);
  assert.deepEqual(Object.keys(here.players), ['1', '6']);
  assert.deepEqual(Object.keys(other.players), ['1']);
  let expire;
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => {
    if (ms !== 300000) return schedule(fn, ms, ...args);
    expire = fn;
    return { unref() {} };
  });
  const expired = await master.masterAction(guild.id, 'preview-tracking', { source: 'server' });
  expire();
  assert.match((await master.masterAction(guild.id, 'track-players', expired)).error, /Preview/);
});

test('the web presets preview, cancel and then refresh this server’s commands and help in one save', async (t) => {
  const previous = state.messages;
  t.after(() => { state.messages = previous; });
  state.messages = { bills: true, sabres: false, recapTime: '17:45', commandsOff: ['matchmaking', 'fun'] };
  const set = t.mock.method(guild.commands, 'set');
  const { $, sent } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  // a browser runs each click on its own, after the last one's button is clickable again
  const click = async (attribute, value) => {
    $('view').querySelector(`[data-${attribute}="${value}"]`).click();
    await null;
  };
  assert.match((await master.masterAction(guild.id, 'apply-preset', { preset: 'big' })).error, /confirm/);
  await click('preset', 'big');
  assert.match($('out').innerHTML, /Apply Big server to Buffalo Smash\?.*Player tracking.*Off.*Confirm Big server/);
  await click('preset', 'cancel');
  assert.equal($('out').innerHTML, '');
  assert.equal(sent.filter((body) => body?.action === 'apply-preset').length, 0);
  const options = () => set.mock.calls.at(-1).arguments[0].find((cmd) => cmd.name === 'notification-settings')?.options.map((option) => option.name);
  await click('preset', 'big');
  await click('apply-preset', 'big');
  await until(() => /Applied Big server/.test($('msg').textContent));
  assert.equal(set.mock.calls.length, 1);
  assert.deepEqual(options(), ['user', 'registration', 'dm_registration', 'dm_start', 'all']);
  assert.equal(state.messages.statReplies, 'private');
  assert.equal(state.messages.sets, false);
  assert.equal(state.messages.sabres, false);
  assert.equal(state.messages.bills, true);
  assert.equal(state.messages.recapTime, '17:45');
  assert.deepEqual(state.messages.commandsOff, ['fun', 'tracking', 'saved_list']);
  assert.doesNotMatch(text(await command('help', { verbose: true })), /\/player-track|\/t-o saved-list/);
  await click('preset', 'little');
  assert.match($('out').innerHTML, /Apply Little server to Buffalo Smash\?.*Confirm Little server/);
  assert.equal(set.mock.calls.length, 1);
  await click('apply-preset', 'little');
  await until(() => /Applied Little server/.test($('msg').textContent));
  assert.equal(set.mock.calls.length, 2);
  assert.ok(options().includes('calls'));
  assert.equal(state.messages.startingList, 'tracked');
  assert.equal(state.messages.statReplies, 'both');
  assert.ok(state.messages.enabledAt.sets);
  assert.deepEqual(state.messages.commandsOff, ['fun']);
  assert.match(text(await command('help', {})), /player-track/);
  assert.match((await master.masterAction(guild.id, 'apply-preset', { preset: '__proto__', confirmed: true })).error, /preset/);
  set.mock.mockImplementation(async () => { throw Error('rejected'); });
  await click('preset', 'little');
  await click('apply-preset', 'little');
  await until(() => /Discord rejected/.test($('msg').textContent));
});

test('a post switch refreshes notification options and help without redeploying the bot', async (t) => {
  const previous = state.messages;
  t.after(() => { state.messages = previous; });
  state.messages = { calls: true, next: false, streams: false, registration: false };
  const set = t.mock.method(guild.commands, 'set');
  const { $ } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  const toggle = (post, on) => {
    const input = $('view').querySelector(`[data-settings-switch="${post}"]`);
    input.checked = on;
    input.dispatch('change');
  };
  toggle('calls', false);
  $('view').querySelector('[data-preset="big"]').click();
  assert.match($('msg').textContent, /Finish saving/);
  await until(() => /^Saved/.test($('msg').textContent));
  const notification = () => set.mock.calls.at(-1).arguments[0].find((cmd) => cmd.name === 'notification-settings');
  assert.equal(notification(), undefined);
  assert.doesNotMatch(text(await command('help', {})), /notification-settings/);
  toggle('registration', true);
  await until(() => set.mock.calls.length === 2 && /^Saved/.test($('msg').textContent));
  assert.deepEqual(notification().options.map((option) => option.name), ['user', 'player', 'registration', 'dm_registration', 'dm_start', 'all']);
  assert.match(text(await command('help', {})), /notification-settings/);
});

test('the overview never gets watched posts or bracket entries', (t) => {
  const { tournaments, resultPosts } = state;
  t.after(() => Object.assign(state, { tournaments, resultPosts }));
  state.tournaments = { 8: { id: 8, name: 'Local', entries: [{ tag: 'Private entry' }] } };
  state.resultPosts = [...resultPosts, { messageId: 'internal-id' }];
  const snapshot = master.masterSnapshot();
  assert.equal(snapshot.tournaments[0].name, 'Local');
  assert.doesNotMatch(JSON.stringify(snapshot), /Private entry|internal-id/);
});

test('out-of-order dashboard requests cannot replace a newer server or its status', async () => {
  const { $, win } = page();
  await until(() => $('msg').textContent === 'Opened Buffalo Smash.');
  const next = { ...master.masterSnapshot(), servers: [{ id: 'other', name: 'Other' }], current: 'other' };
  const requests = [];
  win.fetch = () => new Promise((resolve, reject) => requests.push({ resolve, reject }));
  const slow = $('load').onclick();
  const failed = $('load').onclick();
  const newest = $('load').onclick();
  requests[2].resolve({ ok: true, json: async () => next });
  await newest;
  requests[0].resolve({ ok: true, json: async () => master.masterSnapshot() });
  requests[1].reject(new Error('old server went offline'));
  await Promise.all([slow, failed]);
  assert.equal($('msg').textContent, 'Opened Other.');
  assert.equal($('guild').value, 'other');
  assert.equal($('signin').hidden, true);
});
