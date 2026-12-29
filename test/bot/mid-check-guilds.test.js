import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import '../helpers/startgg.js';

// a server or the whole bot going away while a check is still going through every server
process.env.MULTI_GUILD = 'true';
const { forGuild, forgetServer, state } = await import('../../src/store.js');
const { countRun } = await import('../../src/master/usage.js');
const { rememberAccounts } = await import('../../src/accounts.js');
const { eachServer, forgetChannels, runScoped, setBotClient } = await import('../../src/tracker/channels.js');

// more servers than run at once, so some are still waiting for their turn
const ids = Array.from({ length: 7 }, (_, i) => `g${i + 1}`);
let joined;
beforeEach(() => {
  joined = new Map(ids.map((id) => [id, { id }]));
  setBotClient({ user: { id: 'bot' }, guilds: { cache: joined }, channels: { fetch: async (id) => ({ id, isTextBased: () => true }) } });
  forgetChannels();
  state.guilds = {};
  state.accounts = {};
  state.emergency = { killed: false, awaiting: null, at: null };
  for (const id of ids) forGuild(id).channelId = `${id}-posts`;
});
const pause = () => new Promise((resolve) => { setTimeout(resolve, 5); });

test('stopping the bot stops a check before the servers it hasn\'t got to', async () => {
  for (const run of [runScoped, eachServer]) {
    state.emergency.killed = false;
    let ran = 0;
    await run(async () => {
      ran += 1;
      await pause();
      state.emergency.killed = true;
    });
    assert.equal(ran, 5);
  }
});

test('a check still running in a server whose data gets deleted doesn\'t save any of it again', async () => {
  const ran = [];
  await eachServer(async (guild) => {
    ran.push(guild.id);
    if (guild.id !== 'g1') return pause();
    // what Delete everything does once the bot is out
    for (const id of ['g1', 'g7']) {
      joined.delete(id);
      forgetServer(id);
    }
    await pause();
    rememberAccounts([{ discordId: 'someone', userId: 1 }]);
    state.posted = [...state.posted, '701'];
  });
  assert.deepEqual([state.guilds.g1, state.guilds.g7], [undefined, undefined]);
  assert.deepEqual([state.accounts, state.posted], [{}, []], 'not in the copy outside every server either');
  assert.ok(!ran.includes('g7'));

  // added back, it saves like any other
  joined.set('g1', { id: 'g1' });
  forGuild('g1');
  await eachServer(async (guild) => { if (guild.id === 'g1') rememberAccounts([{ discordId: 'someone', userId: 1 }]); });
  assert.deepEqual(state.guilds.g1.accounts, { someone: 1 });
});

test('a command that finishes after its server\'s data was deleted doesn\'t save the server again', () => {
  process.env.MASTER_KEY = 'k'.repeat(32);
  try {
    const run = () => countRun({ client: {}, guildId: 'g1', userId: 'u', name: 'stats', ms: 900 });
    run();
    assert.equal(Object.keys(state.guilds.g1.usage).length, 1);
    forgetServer('g1');
    run();
    assert.equal(state.guilds.g1, undefined);
  } finally {
    delete process.env.MASTER_KEY;
  }
});
