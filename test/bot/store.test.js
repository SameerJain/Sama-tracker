import assert from 'node:assert/strict';
import test from 'node:test';
import '../helpers/bot.js';
import { cleanState } from '../../src/store.js';

// wrong shapes in state.json shouldn't stick around to crash whoever reads them

test('a non-object file loads as empty instead of spreading keys', async () => {
  assert.deepEqual(cleanState(JSON.parse('"hi"')).players, {});
  assert.deepEqual(cleanState(JSON.parse('[1,2]')).players, {});
  assert.deepEqual(cleanState(null).players, {});
});

test('wrong-typed keys fall back, good ones stay', async () => {
  const cleaned = cleanState({ players: [], posted: {}, toRole: null, weeklyRecap: 'soon', deploy: 7, tournaments: { 1: { id: 1 } }, futureKey: 1 });
  assert.deepEqual(cleaned.players, {});
  assert.deepEqual(cleaned.posted, []);
  assert.deepEqual(cleaned.toRole, { id: null, members: [] });
  assert.equal(cleaned.weeklyRecap, null);
  assert.equal(cleaned.deploy, null);
  assert.deepEqual(cleaned.tournaments, { 1: { id: 1 } });
  assert.equal(cleaned.futureKey, 1);
});

test('only a profile still connected to its saved Discord ID survives a restart', () => {
  const links = { current: { discordId: 'current' }, changed: { discordId: 'other' }, disconnected: {} };
  const saved = cleanState({ links: { ...links }, guilds: { second: { links: { ...links } } } });
  assert.deepEqual(saved.links, { current: links.current });
  assert.deepEqual(saved.guilds.second.links, saved.links);
});

test('missing keys fill in without sharing references', async () => {
  const first = cleanState({});
  const second = cleanState({});
  first.players[7] = { tag: 'Leak' };
  assert.deepEqual(second.players, {});
});

test('a server that had every command group off gets the newer groups off too, once', async () => {
  const firstGroups = ['fun', 'bills', 'samai', 'ask', 'data', 'socials', 'matchmaking', 'slippi', 'stats', 'tournaments'];
  const { COMMAND_GROUPS } = await import('../../src/commands/definitions.js');
  const all = Object.keys(COMMAND_GROUPS).sort();
  const saved = cleanState({ messages: { commandsOff: firstGroups }, guilds: {
    lean: { messages: { commandsOff: firstGroups } }, some: { messages: { commandsOff: firstGroups.slice(1) } }, all: { messages: {} },
  } });
  const off = (from, id) => from.guilds[id].messages.commandsOff;
  assert.deepEqual([...saved.messages.commandsOff].sort(), all);
  assert.deepEqual([...off(saved, 'lean')].sort(), all);
  // stat lookups are off here, so wrapped is too
  assert.deepEqual(off(saved, 'some'), [...firstGroups.slice(1), 'wrapped']);
  assert.equal(off(saved, 'all'), undefined);
  // a TO who turns a newer one back on keeps it on through a restart
  saved.guilds.lean.messages.commandsOff = firstGroups;
  assert.deepEqual(off(cleanState(JSON.parse(JSON.stringify(saved))), 'lean'), firstGroups);
});

test('/wrapped starts out however the stat lookups were when it got its own switch, once', () => {
  const off = (commandsOff, done) => cleanState({ newGroupsSet: true, messages: { commandsOff }, ...done }).messages.commandsOff;
  assert.deepEqual(off(['fun', 'stats']), ['fun', 'stats', 'wrapped']);
  assert.deepEqual(off(['fun']), ['fun']);
  // turned back on by itself, it stays on through a restart
  assert.deepEqual(off(['stats'], { wrappedGroupSet: true }), ['stats']);
});

test('a server with everything off when the setup commands got a switch has them off too, once', async () => {
  const { COMMAND_GROUPS } = await import('../../src/commands/definitions.js');
  const older = Object.keys(COMMAND_GROUPS).filter((group) => group !== 'setup');
  const saved = cleanState({ newGroupsSet: true, guilds: {
    lean: { messages: { commandsOff: older } }, some: { messages: { commandsOff: older.slice(1) } }, all: { messages: {} },
  } });
  const off = (from, id) => from.guilds[id].messages.commandsOff;
  assert.deepEqual(off(saved, 'lean'), [...older, 'setup']);
  assert.deepEqual(off(saved, 'some'), older.slice(1));
  assert.equal(off(saved, 'all'), undefined);
  // the owner turning them back on keeps them through a restart
  saved.guilds.lean.messages.commandsOff = older;
  assert.deepEqual(off(cleanState(JSON.parse(JSON.stringify(saved))), 'lean'), older);
});
