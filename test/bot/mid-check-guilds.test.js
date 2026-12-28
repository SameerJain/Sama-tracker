import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import '../helpers/startgg.js';

// a server or the whole bot going away while a check is still going through every server
process.env.MULTI_GUILD = 'true';
const { forGuild, forgetServer, state } = await import('../../src/store.js');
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
