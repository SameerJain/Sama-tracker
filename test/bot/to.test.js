import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { MessageFlags, PermissionsBitField } from 'discord.js';
import { fakeInteraction } from '../helpers/interaction.js';
import '../helpers/bot.js';
import { state } from '../../src/store.js';
import { handleCommand } from '../../src/commands/index.js';
import * as slippi from '../../src/slippi/index.js';

// the TO role: who can hand it out, what it lets someone change for other people
slippi.setRequestGap(0);

const slippiUsers = ['FAN#1', 'OTHER#2'].map((code, i) => ({
  fbUid: `uid-${i}`, displayName: code.split('#')[0], connectCode: { code },
  rankedNetplayProfile: { id: `RANKED_SINGLES-uid-${i}-season-5`, ratingOrdinal: 1500, ratingUpdateCount: 20, wins: 10, losses: 5, characters: [] },
  rankedNetplayProfileHistory: [],
}));
globalThis.fetch = async (url, options) => {
  const { query, variables } = JSON.parse(options.body);
  if (String(url).includes('internal.slippi.gg')) {
    const found = (value) => slippiUsers.find((each) => each.fbUid === value || each.connectCode.code === value) ?? null;
    return { ok: true, json: async () => ({ data: Object.fromEntries(Object.entries(variables).map(([name, value]) => [name.replace('v', 'u'), found(value)])) }) };
  }
  throw new Error(`no fake for ${query.slice(0, 80)}`);
};

// a server member whose roles the bot can change, unless locked says discord won't let it
function member(id, { roles = [], locked = false } = {}) {
  const cache = new Set(roles);
  const change = (fn) => async (role) => {
    if (locked) throw Object.assign(new Error('Missing Permissions'), { code: 50013 });
    fn(role.id);
  };
  return { id, displayName: id.replace('-discord', ''), roles: { cache, add: change((role) => cache.add(role)), remove: change((role) => cache.delete(role)) } };
}

// the server: its roles, and who's in it
let roles;
let members;
const guild = {
  roles: {
    get cache() { return Object.assign(roles, { find: (fn) => [...roles.values()].find(fn) }); },
    create: async ({ name, permissions }) => {
      assert.deepEqual(permissions, []);
      const role = { id: 'made-role', name };
      roles.set(role.id, role);
      return role;
    },
  },
  members: {
    fetch: async (arg) => {
      if (typeof arg === 'string') {
        if (!members.has(arg)) throw Object.assign(new Error('Unknown Member'), { code: 10007 });
        return members.get(arg);
      }
      return new Map(arg.user.filter((id) => members.has(id)).map((id) => [id, members.get(id)]));
    },
  },
};

// a command run by someone in the server. manager is Manage Server. picked is the member or role an option picked
async function run(commandName, user, { group = commandName === 't-o' ? 'role' : null, subcommand, values, manager = false, site, picked = null, pickedRole = null } = {}) {
  const interaction = fakeInteraction([commandName, group, subcommand].filter(Boolean).join(' '), {
    user, manager, site, guild, member: members.get(user) ?? member(user),
    values: {
      ...values, role: pickedRole, member: picked?.bot ? null : picked,
      user: picked && { id: picked.id, bot: Boolean(picked.bot), displayName: picked.displayName },
    },
  });
  await handleCommand(interaction);
  return interaction.calls;
}

// what the command said last, and whether only they saw it
const said = (calls) => {
  const [, result] = calls.findLast(([kind]) => kind !== 'defer' && kind !== 'delete');
  return { content: result.content, private: result.flags === MessageFlags.Ephemeral };
};

beforeEach(() => {
  roles = new Map();
  members = new Map();
  Object.assign(state, {
    toRole: { id: null, members: [] }, players: {}, links: {}, slippi: {}, slippiSkipped: [], messages: {},
  });
});

test('until the server has a TO role Manage Server counts as one, and /t-o role add makes the role and hands it out', async () => {
  const x = member('x-discord');
  members.set(x.id, x);
  const first = said(await run('t-o', 'admin-discord', { subcommand: 'add', manager: true, picked: x }));
  assert.equal(first.content, 'x is a TO now. TOs can control automatic messages, track, untrack, change posts and set pings for anyone, take anyone off the Slippi watchlist, and use `/t-o tournament` and `/t-o cleanup`.\n-# To let TOs see `/t-o` in Discord, allow their role on it in Server Settings > Integrations.');
  assert.equal(first.private, false);
  assert.deepEqual([...roles.values()], [{ id: 'made-role', name: 'TO' }]);
  assert.ok(x.roles.cache.has('made-role'));
  assert.equal(state.toRole.id, 'made-role');
  assert.deepEqual(state.toRole.members, ['x-discord']);

  // now there's a role, Manage Server alone can't, but a TO can
  const y = member('y-discord');
  members.set(y.id, y);
  const refused = said(await run('t-o', 'admin-discord', { subcommand: 'add', manager: true, picked: y }));
  assert.deepEqual(refused, { content: 'Only TOs can add TOs. You manage this server, so give yourself the TO role first.', private: true });
  Object.assign(process.env, { DISCORD_CLIENT_SECRET: 'not a real one', SITE_URL: 'https://bot.example' });
  const { content } = said(await run('t-o', 'admin-discord', { subcommand: 'add', manager: true, picked: y }));
  assert.match(content, /^Only TOs can add TOs\. You manage this server, so you can do it here: https:\/\/bot\.example\/servers\/\S+$/);
  // nobody gets told a TO can change settings while only Manage Server can. with setup off this only runs from the website
  state.messages = { commandsOff: ['setup'] };
  assert.match(said(await run('t-o', 'admin-discord', { subcommand: 'add', site: 'manager', picked: y })).content, /^y is a TO now\.[^]*\n-# Changing settings needs Manage Server until \*\*TO setup\*\* is switched on, on the website\.$/);
  state.messages = {};
  delete process.env.DISCORD_CLIENT_SECRET;
  delete process.env.SITE_URL;
  assert.ok(y.roles.cache.has('made-role'));

  assert.deepEqual(said(await run('t-o', 'x-discord', { subcommand: 'add', picked: y })), { content: 'y is already a TO.', private: true });
  assert.deepEqual(said(await run('t-o', 'x-discord', { subcommand: 'add', picked: { id: 'bot', bot: true, displayName: 'Bot' } })), { content: 'Bots can\'t be TOs.', private: true });
});

test('a TO role made by hand counts by its name, and keeps counting once renamed', async () => {
  roles.set('hand-role', { id: 'hand-role', name: 'TO' });
  const x = member('x-discord', { roles: ['hand-role'] });
  members.set(x.id, x);
  const z = member('z-discord');
  members.set(z.id, z);
  assert.match(said(await run('t-o', 'x-discord', { subcommand: 'add', picked: z })).content, /Discord server settings/);
  assert.equal(state.toRole.id, 'hand-role');
  assert.ok(!z.roles.cache.has('hand-role'));
  z.roles.cache.add('hand-role');

  roles.get('hand-role').name = 'Tournament Organizers';
  assert.match(said(await run('t-o', 'z-discord', { subcommand: 'remove', picked: x })).content, /Discord server settings/);
});

test('a server manager can set any existing role as the TO role', async () => {
  const buffalo = { id: 'buffalo-role', name: 'TO(Buffalo)' };
  roles.set(buffalo.id, buffalo);
  const x = member('x-discord', { roles: [buffalo.id] });
  members.set(x.id, x);

  assert.deepEqual(said(await run('t-o', 'admin-discord', { subcommand: 'set', manager: true, pickedRole: buffalo })), {
    content: 'TO(Buffalo) is the TO role now.', private: false,
  });
  assert.equal(state.toRole.id, buffalo.id);
  const y = member('y-discord');
  members.set(y.id, y);
  assert.match(said(await run('t-o', x.id, { subcommand: 'add', picked: y })).content, /Discord server settings/);

  const refused = said(await run('t-o', x.id, { subcommand: 'set', pickedRole: { id: 'other', name: 'Other' } }));
  assert.deepEqual(refused, { content: 'You need Manage Server permission to set the TO role.', private: true });
  assert.equal(state.toRole.id, buffalo.id);
});

test('/t-o role remove refuses to remove the last known TO', async () => {
  state.toRole.createdId = 'to-role';
  roles.set('to-role', { id: 'to-role', name: 'TO' });
  const x = member('x-discord', { roles: ['to-role'] });
  const y = member('y-discord', { roles: ['to-role'] });
  const z = member('z-discord');
  for (const each of [x, y, z]) members.set(each.id, each);

  assert.deepEqual(said(await run('t-o', 'z-discord', { subcommand: 'remove', picked: y })), { content: 'Only TOs can remove TOs.', private: true });
  assert.ok(y.roles.cache.has('to-role'));
  assert.deepEqual(said(await run('t-o', 'x-discord', { subcommand: 'remove', picked: z })), { content: 'z isn\'t a TO.', private: true });

  assert.equal(said(await run('t-o', 'x-discord', { subcommand: 'remove', picked: y })).content, 'y isn\'t a TO anymore.');
  assert.ok(!y.roles.cache.has('to-role'));
  assert.equal(said(await run('t-o', 'x-discord', { subcommand: 'remove', picked: x })).content, 'x is the last known TO. Add another TO first, or have someone with Manage Server set the TO role.');
  assert.ok(x.roles.cache.has('to-role'));
  assert.deepEqual(state.toRole.members, ['x-discord']);
});

test('a role discord won\'t let the bot hand out says what it needs', async () => {
  roles.set('to-role', { id: 'to-role', name: 'TO' });
  const x = member('x-discord', { roles: ['to-role'] });
  state.toRole.createdId = 'to-role';
  const stuck = member('stuck-discord', { locked: true });
  members.set(x.id, x);
  assert.equal(said(await run('t-o', 'x-discord', { subcommand: 'add', picked: stuck })).content, 'I couldn\'t give stuck the TO role. That needs Manage Roles, with my role above TO.');
  assert.deepEqual(state.toRole.members, ['x-discord']);
});

test('/t-o role list shows the TOs the bot has seen, dropping anyone who left or lost the role', async () => {
  roles.set('to-role', { id: 'to-role', name: 'TO' });
  const kept = member('kept-discord', { roles: ['to-role'] });
  const lost = member('lost-discord');
  members.set(kept.id, kept);
  members.set(lost.id, lost);
  state.toRole = { id: 'to-role', members: ['kept-discord', 'lost-discord', 'left-discord'] };
  const calls = await run('t-o', 'anyone-discord', { subcommand: 'list' });
  const card = JSON.stringify(calls.findLast(([kind]) => kind === 'edit')[1].embeds[0]);
  assert.match(card, /TOs · 1/);
  assert.match(card, /add and remove people in Discord server settings/);
  assert.match(card, /<@kept-discord>/);
  assert.doesNotMatch(card, /lost-discord|left-discord/);
  assert.deepEqual(state.toRole.members, ['kept-discord']);

  roles.clear();
  const none = JSON.stringify((await run('t-o', 'anyone-discord', { subcommand: 'list' })).at(-1)[1].embeds[0]);
  assert.match(none, /There's no TO role yet, so anyone with Manage Server counts as a TO/);
});

test('anyone can put their own code on the slippi watchlist and take it off, and only TOs someone else\'s', async () => {
  roles.set('to-role', { id: 'to-role', name: 'TO' });
  members.set('to-discord', member('to-discord', { roles: ['to-role'] }));

  // a typed code goes on as whoever typed it
  assert.match(said(await run('slippi', 'fan-discord', { subcommand: 'add', values: { code: 'fan#1' } })).content, /^Added FAN to the Slippi watchlist/);
  assert.equal(state.slippi['uid-0'].discordId, 'fan-discord');
  // one each, and the same one again is fine
  assert.deepEqual(said(await run('slippi', 'fan-discord', { subcommand: 'add', values: { code: 'OTHER#2' } })), {
    content: 'You\'re on the watchlist as FAN (FAN#1). Only TOs can add someone else. `/slippi remove` takes you off first if your code changed.', private: true,
  });
  assert.match(said(await run('slippi', 'fan-discord', { subcommand: 'add', values: { code: 'FAN#1' } })).content, /^FAN is already on the Slippi watchlist/);
  assert.equal(state.slippi['uid-1'], undefined);

  // a TO's typed code belongs to nobody
  assert.match(said(await run('slippi', 'to-discord', { subcommand: 'add', values: { code: 'OTHER#2' } })).content, /^Added OTHER/);
  assert.equal(state.slippi['uid-1'].discordId, undefined);

  // someone else's stays put
  assert.deepEqual(said(await run('slippi', 'other-discord', { subcommand: 'remove', values: { player: 'uid-0' } })), {
    content: 'Only TOs can take someone else off the watchlist. Leave out `player` to take yourself off.', private: true,
  });
  assert.deepEqual(said(await run('slippi', 'other-discord', { subcommand: 'remove' })), { content: 'You aren\'t on the Slippi watchlist. Pick someone to take off, if you\'re a TO.', private: true });
  assert.ok(state.slippi['uid-0']);

  // their own, left out, and a TO's pick
  assert.equal(said(await run('slippi', 'fan-discord', { subcommand: 'remove' })).content, 'Took FAN (FAN#1) off the Slippi watchlist.');
  assert.equal(said(await run('slippi', 'to-discord', { subcommand: 'remove', values: { player: 'OTHER#2' } })).content, 'Took OTHER (OTHER#2) off the Slippi watchlist.');
  assert.deepEqual(state.slippi, {});
});

// the rank card that went out, as text
const rankCard = (calls) => JSON.stringify(calls.findLast(([kind]) => kind === 'edit' || kind === 'followUp')[1].embeds);

test('/slippi rank with player left out finds the code you typed in, not just the one on start.gg', async () => {
  assert.match(said(await run('slippi', 'fan-discord', { subcommand: 'add', values: { code: 'FAN#1' } })).content, /^Added FAN/);
  // not linked and not tracked, so this used to ask for /link
  assert.match(rankCard(await run('slippi', 'fan-discord', { subcommand: 'rank' })), /FAN · FAN#1/);
  assert.deepEqual(said(await run('slippi', 'other-discord', { subcommand: 'rank' })), {
    content: 'Pick someone, or add your code with `/slippi add code:ABCD#123` so leaving it out finds you.', private: true,
  });
});

test('a TO says whose code it is with user, themselves included, and an untied one says so', async () => {
  roles.set('to-role', { id: 'to-role', name: 'TO' });
  members.set('to-discord', member('to-discord', { roles: ['to-role'] }));
  const untied = said(await run('slippi', 'to-discord', { subcommand: 'add', values: { code: 'OTHER#2' } })).content;
  assert.match(untied, /^Added OTHER to the Slippi watchlist\..*\n-# Not tied to anyone/s);
  assert.equal(state.slippi['uid-1'].discordId, undefined);
  // the screenshot case: a TO who added their own code that way, then claims it
  const me = member('to-discord', { roles: ['to-role'] });
  const claimed = said(await run('slippi', 'to-discord', { subcommand: 'add', values: { code: 'OTHER#2' }, picked: me })).content;
  assert.equal(claimed, 'OTHER is on the Slippi watchlist as yours now.');
  assert.equal(state.slippi['uid-1'].discordId, 'to-discord');
  assert.match(rankCard(await run('slippi', 'to-discord', { subcommand: 'rank' })), /OTHER · OTHER#2/);

  // someone else's, picked by a TO
  const fan = member('fan-discord');
  assert.match(said(await run('slippi', 'to-discord', { subcommand: 'add', values: { code: 'FAN#1' }, picked: fan })).content, /^Added FAN/);
  assert.equal(state.slippi['uid-0'].discordId, 'fan-discord');
  // and that stays theirs: a second code for them gets turned down
  delete state.slippi['uid-1'];
  assert.deepEqual(said(await run('slippi', 'to-discord', { subcommand: 'add', values: { code: 'OTHER#2' }, picked: fan })), {
    content: 'fan is on the watchlist as FAN (FAN#1). `/slippi remove` takes them off first if their code changed.', private: true,
  });
});

test('only a TO can pick someone else for /slippi add, and typing a listed code never makes it yours', async () => {
  roles.set('to-role', { id: 'to-role', name: 'TO' });
  assert.deepEqual(said(await run('slippi', 'fan-discord', { subcommand: 'add', values: { code: 'OTHER#2' }, picked: member('other-discord') })), {
    content: 'Only TOs can add someone else to the watchlist. Leave out `user` to add yourself.', private: true,
  });
  assert.deepEqual(state.slippi, {});
  state.slippi = { 'uid-1': { uid: 'uid-1', code: 'OTHER#2', name: 'OTHER', rank: 'Gold 1' } };
  assert.match(said(await run('slippi', 'fan-discord', { subcommand: 'add', values: { code: 'OTHER#2' } })).content, /^OTHER is already on the Slippi watchlist\.$/);
  assert.equal(state.slippi['uid-1'].discordId, undefined);
  assert.deepEqual(said(await run('slippi', 'fan-discord', { subcommand: 'add', values: { code: 'X#1' }, picked: { id: 'bot', bot: true } })), {
    content: 'Bots don\'t have connect codes.', private: true,
  });
});

test('a code added in another server finds you in this one, for /slippi rank and /slippi add', async () => {
  state.guilds['other-server'] = { slippi: { 'uid-0': { uid: 'uid-0', code: 'FAN#1', name: 'FAN', discordId: 'fan-discord', rank: 'Gold 1' } } };
  try {
    assert.match(rankCard(await run('slippi', 'fan-discord', { subcommand: 'rank' })), /FAN · FAN#1.*Not on the watchlist/);
    assert.match(said(await run('slippi', 'fan-discord', { subcommand: 'add' })).content, /^Added FAN to the Slippi watchlist/);
    assert.equal(state.slippi['uid-0'].discordId, 'fan-discord');
  } finally {
    delete state.guilds['other-server'];
  }
});

test('a watchlist entry found on someone\'s start.gg is theirs to take off', async () => {
  roles.set('to-role', { id: 'to-role', name: 'TO' });
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew', discordId: 'crew-discord' } };
  state.slippi = { 'uid-0': { uid: 'uid-0', code: 'FAN#1', name: 'FAN', userId: 1, rank: 'Gold 1' } };
  assert.equal(said(await run('slippi', 'crew-discord', { subcommand: 'remove', values: { player: 'FAN#1' } })).content, 'Took FAN (FAN#1) off the Slippi watchlist.');
});

test('a self-service role cannot become a TO role, and elevated bot roles stop being assignable', async () => {
  const ping = { id: 'wifi', name: 'Wifi' };
  state.matchmaking = { ult: ping.id };
  const attempt = await run('t-o', 'admin-discord', { subcommand: 'set', manager: true, pickedRole: ping });
  assert.match(said(attempt).content, /staff role/);
  assert.equal(state.toRole.id, null);
  const x = member('x-discord');
  members.set(x.id, x);
  await run('t-o', 'admin-discord', { subcommand: 'add', manager: true, picked: x });
  const made = roles.get('made-role');
  const y = member('y-discord');
  const refused = async () => {
    assert.match(said(await run('t-o', x.id, { subcommand: 'add', picked: y })).content, /Discord server settings/);
    assert.equal(y.roles.cache.size, 0);
  };
  made.permissions = new PermissionsBitField(PermissionsBitField.Flags.ManageMessages);
  await refused();

  // no server-wide permission, but one channel lets the role in
  made.permissions = new PermissionsBitField();
  const overwrites = (allow) => ({ permissionOverwrites: { cache: new Map([[made.id, { allow: new PermissionsBitField(allow) }]]) } });
  const channels = [{ name: 'a thread' }, overwrites([]), overwrites('ViewChannel')];
  made.guild = { channels: { cache: channels } };
  await refused();
  channels.pop();
  assert.match(said(await run('t-o', x.id, { subcommand: 'add', picked: y })).content, /^y is a TO now/);
  const card = JSON.stringify((await run('t-o', x.id, { subcommand: 'list' })).findLast(([kind]) => kind === 'edit')[1].embeds[0]);
  assert.match(card, /TOs add and remove each other/);
});
