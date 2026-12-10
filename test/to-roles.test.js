import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-roles-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { state } = await import('../src/store.js');
const { toSetMatchmaking, toSetReminders, findRegRole } = await import('../src/commands/to.js');
after(() => rmSync(directory, { recursive: true, force: true }));

beforeEach(() => {
  Object.assign(state, { toRole: { id: null, members: [], seeded: false }, regRole: null, matchmaking: {}, players: {}, links: {} });
});

function guild(roles = []) {
  const cache = new Map(roles.map((role) => [role.id, role]));
  return { roles: { cache: Object.assign(cache, { find: (fn) => [...cache.values()].find(fn) }) } };
}

function interaction({ game = null, role = null, manager = false } = {}) {
  const calls = [];
  return {
    calls, manager,
    memberPermissions: { has: () => manager },
    options: { getString: (name) => (name === 'game' ? game : null), getRole: () => role },
    reply: async (result) => calls.push(['reply', result]),
    deferReply: async () => calls.push(['defer']),
    editReply: async (result) => calls.push(['edit', result]),
  };
}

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
  const { cleanState } = await import('../src/store.js');
  assert.equal(cleanState({ regRole: 'kept' }).regRole, 'kept');
});
