// the start.gg request line: the rate limit, commands taking turns, 429s, retries and background order
import assert from 'node:assert/strict';
import test, { after, mock } from 'node:test';
import { settle } from '../helpers/fixtures.js';

// start.gg requests go out 800ms apart, a fake clock gets through minutes of them right away
mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
const startgg = await import('../../src/startgg/index.js');
const originalFetch = globalThis.fetch;
after(() => { mock.timers.reset(); globalThis.fetch = originalFetch; });

// moves the fake clock until it settles
const okFetch = () => {
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: {} }) });
};

test('a burst of commands all gets through, one request every 800ms', async () => {
  okFetch();
  let calls = 0;
  const counting = globalThis.fetch;
  globalThis.fetch = async (...args) => { calls++; return counting(...args); };
  const start = Date.now();
  const finished = await settle(Promise.all(Array.from({ length: 5 }, () => startgg.asCommand(async () => {
    for (let n = 0; n < 20; n++) await startgg.checkToken();
  }))));
  assert.equal(finished.length, 5);
  assert.equal(calls, 100);
  assert.equal(startgg.queueLength(), 0);
  // 100 requests at 800ms apart, so nothing skipped the rate limit
  const elapsed = Date.now() - start;
  assert.ok(elapsed >= 79_000, `${elapsed}ms for 100 requests`);
  assert.ok(elapsed < 100_000, `${elapsed}ms for 100 requests`);
});

test('a small command takes turns with a big one instead of waiting behind it', async () => {
  okFetch();
  let calls = 0;
  const counting = globalThis.fetch;
  globalThis.fetch = async (...args) => { calls++; return counting(...args); };
  const start = Date.now();
  let smallDone;
  const big = startgg.asCommand(async () => {
    for (let n = 0; n < 30; n++) await startgg.checkToken();
  });
  const small = startgg.asCommand(async () => {
    for (let n = 0; n < 2; n++) await startgg.checkToken();
    smallDone = Date.now() - start;
  });
  await settle(Promise.all([big, small]));
  assert.equal(calls, 32);
  assert.equal(startgg.queueLength(), 0);
  // two of its own slots plus a turn each for the big one, not 30 slots behind it
  assert.ok(smallDone < 10_000, `${smallDone}ms`);
});

test('429s push everything back 15 seconds, then every request still goes through', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    // the first three go out before the token notices the other copy
    if (calls <= 3) return { ok: false, status: 429, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ data: {} }) };
  };
  const start = Date.now();
  const seen = [];
  await settle(Promise.all([1, 2].map(() => startgg.asCommand(async () => {
    for (let n = 0; n < 3; n++) await startgg.checkToken();
    seen.push(startgg.commandProgress()());
  }))));
  assert.equal(startgg.limitedSinceLast(), 3);
  assert.equal(startgg.limitedSinceLast(), 0);
  // six requests plus one retry for each 429
  assert.equal(calls, 9);
  assert.deepEqual(seen.map((progress) => progress.waiting), [0, 0]);
  assert.equal(seen.reduce((sum, progress) => sum + progress.sent, 0), 9);
  assert.equal(seen.reduce((sum, progress) => sum + progress.limited, 0), 3);
  assert.equal(startgg.queueLength(), 0);
  const elapsed = Date.now() - start;
  assert.ok(elapsed >= 45_000, `${elapsed}ms`);
  assert.ok(elapsed < 120_000, `${elapsed}ms`);
});

test('a timed-out request retries instead of failing the command', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) throw new Error('The operation was aborted due to timeout');
    return { ok: true, status: 200, json: async () => ({ data: {} }) };
  };
  await settle(startgg.asCommand(() => startgg.checkToken()));
  assert.equal(calls, 2);
  assert.equal(startgg.queueLength(), 0);

  // retries run out after the first try and two more
  calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('The operation was aborted due to timeout');
  };
  await assert.rejects(settle(startgg.asCommand(() => startgg.checkToken())), /start\.gg didn't respond/);
  assert.equal(calls, 3);
  assert.equal(startgg.queueLength(), 0);
});

test('commands and background checks take every other request, and a command\'s wait counts both', async () => {
  const order = [];
  globalThis.fetch = async (_url, options) => {
    order.push(JSON.parse(options.body).query.includes('currentUser') ? 'command' : 'background');
    return { ok: true, status: 200, json: async () => ({ data: { u1: null } }) };
  };
  // one person's slow report used to leave the checks one request in 10
  const checks = Array.from({ length: 5 }, () => startgg.inBackground(() => startgg.getProfiles(['1'])));
  let progress;
  const report = startgg.asCommand(() => {
    const pages = Array.from({ length: 10 }, () => startgg.checkToken());
    progress = startgg.commandProgress()();
    return Promise.all(pages);
  });
  assert.equal(progress.waiting, 10);
  assert.ok(progress.seconds >= 15 * 0.8 - 0.01 && progress.seconds < 16 * 0.8 + 0.8, `${progress.seconds}s`);
  await settle(Promise.all([...checks, report]));
  assert.equal(order.slice(0, 10).filter((who) => who === 'background').length, 5);
  assert.equal(order.length, 15);
});

test('sets going on now go ahead of the slow checks, which still get every third turn', async () => {
  const order = [];
  globalThis.fetch = async (_url, options) => {
    order.push(JSON.parse(options.body).query.includes('currentUser') ? 'live' : 'slow');
    return { ok: true, status: 200, json: async () => ({ data: { u1: null } }) };
  };
  const slow = Array.from({ length: 6 }, () => startgg.inBackground(() => startgg.getProfiles(['1'])));
  const live = Array.from({ length: 6 }, () => startgg.inBackground(() => startgg.checkToken(), { isLive: true }));
  await settle(Promise.all([...slow, ...live]));
  // asked for after the slow ones, and out before most of them
  assert.equal(order.slice(0, 9).filter((who) => who === 'live').length, 6);
  assert.equal(order.slice(0, 6).filter((who) => who === 'slow').length, 2);
  assert.equal(order.length, 12);
});

test('a command and a check asked at once both get through', async () => {
  const order = [];
  globalThis.fetch = async (_url, options) => {
    order.push(JSON.parse(options.body).query.includes('currentUser') ? 'command' : 'background');
    return { ok: true, status: 200, json: async () => ({ data: { currentUser: { id: 1 }, u1: { slug: 'user/t', player: { gamerTag: 'T' }, authorizations: [] } } }) };
  };
  const background = startgg.inBackground(() => startgg.getProfiles(['1']));
  const command = startgg.asCommand(() => startgg.checkToken());
  const [profiles] = await settle(Promise.all([background, command]));
  assert.deepEqual(order.toSorted(), ['background', 'command']);
  assert.equal(profiles[0][1].tag, 'T');
  assert.equal(startgg.queueLength(), 0);
});
