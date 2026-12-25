import assert from 'node:assert/strict';
import test, { beforeEach, mock } from 'node:test';
import { crewPlayer, node } from '../helpers/fixtures.js';
import { mockApi } from '../helpers/startgg.js';
import { inGuildContext, state } from '../../src/store.js';
import { postStreamAlerts } from '../../src/tracker/index.js';

// one clock for the whole file that only goes forward, since the start.gg queue goes by it too
mock.timers.enable({ apis: ['Date'], now: Date.now() });
const wait = (seconds) => mock.timers.tick(seconds * 1000);

let onStream;
let asked;
const on = (streamName) => [{ ...node('flub', null), state: 2, updatedAt: 1, stream: { streamName, streamSource: 'TWITCH' } }];

beforeEach(() => {
  asked = 0;
  mockApi(() => {
    asked++;
    return { p10: { sets: { nodes: onStream } } };
  });
  state.players = { 1: { ...crewPlayer, lastCheck: 1 } };
});

test('a set put on stream by mistake and taken back before the next check is not posted', async () => {
  const sent = [];
  const channel = { send: async (payload) => sent.push(payload) };
  // one check with these sets on stream, this long after the last
  const check = async (sets, seconds) => {
    wait(seconds);
    onStream = sets;
    await postStreamAlerts(channel);
    return sent.length;
  };
  assert.equal(await check(on('local'), 0), 0);
  assert.equal(await check([], 30), 0);
  assert.ok(!state.streamed.includes('flub'));

  // back on, so the wait starts over, and starts over again once it's moved to another stream
  assert.equal(await check(on('local'), 30), 0);
  assert.equal(await check(on('other'), 30), 0);
  // a check someone runs from the website a moment later is too soon
  assert.equal(await check(on('other'), 5), 0);
  // the next one on the clock posts it, even a little early
  assert.equal(await check(on('other'), 24.9), 1);
  assert.ok(JSON.stringify(sent[0].embeds).includes('twitch.tv/other'));
  assert.ok(state.streamed.includes('flub'));
  assert.equal(await check(on('other'), 30), 1);
  assert.equal(asked, 7, 'each check looks once');
});

test('an alert discord turned down goes out on the next check, with whoever turned pings on since', async (t) => {
  t.mock.method(console, 'error', () => {});
  state.streamed = [];
  state.players[1].discordId = 'late-fan';
  onStream = on('local');
  const channel = { send: async () => { throw new Error('Discord said no'); } };
  await postStreamAlerts(channel);
  wait(30);
  await postStreamAlerts(channel);
  assert.deepEqual(state.streamed, []);
  state.streamPings = ['late-fan'];
  const sent = [];
  channel.send = async (payload) => sent.push(payload);
  wait(5);
  await postStreamAlerts(channel);
  assert.equal(sent[0].content, '<@late-fan> on stream');
});

test('each server waits for a new set by itself, and never holds up another', async (t) => {
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  onStream = on('local');
  const sent = [];
  const check = (id) => inGuildContext(id, () => {
    state.players = { 1: { ...crewPlayer, lastCheck: 1 } };
    return postStreamAlerts({ send: async () => sent.push(id) });
  });
  await check('first');
  wait(20);
  await check('second');
  wait(10);
  await check('first');
  await check('second');
  assert.deepEqual(sent, ['first'], 'the second server has only seen it for 10 seconds');
  wait(30);
  await check('second');
  assert.deepEqual(sent, ['first', 'second']);
});
