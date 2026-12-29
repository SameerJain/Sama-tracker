import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { fakeInteraction } from '../helpers/interaction.js';
import '../helpers/bot.js';
import { state } from '../../src/store.js';
import { toSetMatchmaking, toSetReminders, findRegRole } from '../../src/commands/ping-roles.js';

beforeEach(() => {
  Object.assign(state, { toRole: { id: null, members: [] }, regRole: null, matchmaking: {}, players: {}, links: {} });
});

function guild(roles = []) {
  const cache = new Map(roles.map((role) => [role.id, role]));
  return { roles: { cache: Object.assign(cache, { find: (fn) => [...cache.values()].find(fn) }) } };
}

const interaction = ({ game, role, manager = false } = {}) => fakeInteraction('t-o role', { values: { game, role }, manager });

const said = (calls) => calls.find(([kind]) => kind !== 'defer')?.[1];

test('managers can point matchmaking and reminders at roles that already exist', async () => {
  const wifi = { id: 'wifi-1', name: 'Wifi', mentionable: true };
  const run = interaction({ game: 'ult', role: wifi, manager: true });
  await toSetMatchmaking(run);
  assert.equal(state.matchmaking.ult, 'wifi-1');
  assert.match(said(run.calls).content, /Using Wifi for Ultimate matchmaking pings now/);
  assert.equal(wifi.mentionable, true);

  const run2 = interaction({ role: { id: 'wifi-2', name: 'Wifi 2', mentionable: true }, manager: true });
  await toSetReminders(run2);
  assert.equal(state.regRole, 'wifi-2');
  assert.match(said(run2.calls).content, /Using Wifi 2 for reg reminder pings now/);
  assert.equal(findRegRole(guild([{ id: 'wifi-2', name: 'Wifi 2' }])).id, 'wifi-2');
});

test('managers only, and real games only', async () => {
  const no = interaction({ game: 'ult', role: { id: 'x', name: 'X' } });
  await toSetMatchmaking(no);
  assert.match(said(no.calls).content, /Manage Server/);

  const bad = interaction({ game: 'smash4', role: { id: 'x', name: 'X' }, manager: true });
  await toSetMatchmaking(bad);
  assert.match(said(bad.calls).content, /Ultimate or Melee/);

  const no2 = interaction({ role: { id: 'x', name: 'X' } });
  await toSetReminders(no2);
  assert.match(said(no2.calls).content, /Manage Server/);
});

test('the reminders role falls back to its name, or null with no guild', async () => {
  assert.equal(findRegRole(null), null);
  assert.equal(findRegRole(guild([{ id: 'r', name: 'Reg Reminders' }])).name, 'Reg Reminders');
  assert.equal(state.regRole, null);
});

test('ping roles cannot grant staff powers, and changing games clears the old role timers', async () => {
  for (const role of [
    { id: 'staff', name: 'TO', mentionable: true },
    { id: 'managed', managed: true, mentionable: true },
    { id: 'high', editable: false, mentionable: true },
    { id: 'admin', permissions: { has: () => true }, mentionable: true },
    { id: 'quiet', name: 'Quiet', mentionable: false },
  ]) {
    const run = interaction({ game: 'ult', role, manager: true });
    await toSetMatchmaking(run);
    assert.equal(state.matchmaking.ult, undefined);
    assert.match(said(run.calls).content, /role/);
  }
  state.matchmakingExpiry = { 'person:ult': 20, 'other:melee': 30 };
  await toSetMatchmaking(interaction({ game: 'ult', role: { id: 'wifi', name: 'Wifi', mentionable: true }, manager: true }));
  assert.deepEqual(state.matchmakingExpiry, { 'other:melee': 30 });
  const { cleanState } = await import('../../src/store.js');
  assert.equal(cleanState({ regRole: 'kept' }).regRole, 'kept');
});

test('a new reminders role goes to everyone who already asked for the pings, and says who it couldn\'t reach', async (t) => {
  t.mock.method(console, 'error', () => {});
  const role = { id: 'new', name: 'New Reminders', mentionable: true };
  const given = [];
  const member = (id, add = async () => given.push(id)) => [id, { id, roles: { cache: new Map(), add } }];
  const people = new Map([member('a'), member('b', async () => { throw new Error('Missing Permissions'); })]);
  state.regPings = ['a', 'b', 'left'];
  const run = interaction({ role, manager: true });
  run.guild = { ...guild([role]), id: 'g', members: { fetch: async () => people } };
  const followUps = [];
  run.followUp = async (payload) => followUps.push(payload);
  await toSetReminders(run);
  assert.deepEqual(given, ['a']);
  assert.match(followUps[0].content, /couldn't change the New Reminders role for 1 player/);
  state.regPings = [];
});
