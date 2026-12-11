import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-ask-queue-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { inAskQueue } = await import('../src/ask-queue.js');
after(() => rmSync(directory, { recursive: true, force: true }));
const nextTurn = () => new Promise(setImmediate);

test('three chats run together, waiting questions get an immediate position and start in order', async () => {
  const direct = [];
  assert.equal(await inAskQueue(async () => 'direct', { onStatus: (s) => direct.push(s) }), 'direct');
  assert.equal(direct.length, 0, 'unqueued jobs get no status');
  const releases = [], started = [], statuses = [];
  const work = (id) => async () => { started.push(id); await new Promise((resolve) => releases.push(resolve)); return id; };
  const jobs = [0, 1, 2].map((id) => inAskQueue(work(id)));
  await nextTurn();
  assert.deepEqual(started, [0, 1, 2]);
  jobs.push(inAskQueue(work(3), { scope: 'same', onStatus: (s) => statuses.push(s) }));
  jobs.push(inAskQueue(work(4), { scope: 'same', onStatus: (s) => statuses.push(s) }));
  jobs.push(inAskQueue(work(5), { scope: 'same' }));
  assert.match(await inAskQueue(work(6), { scope: 'same' }), /several questions queued/);
  await nextTurn();
  assert.match(statuses[0], /queued.*1/);
  assert.match(statuses[1], /queued.*2/);
  assert.equal(started.length, 3, 'queued work has not started');
  releases[0]();
  await nextTurn();
  assert.deepEqual(started, [0, 1, 2, 3]);
  assert.match(statuses.at(-1), /Sama-tracker is typing/);
  releases[1]();
  releases[2]();
  await nextTurn();
  releases.slice(3).forEach((release) => release());
  assert.deepEqual(await Promise.all(jobs), [0, 1, 2, 3, 4, 5]);
});

test('the global queue is bounded, and a failed job or progress edit never wedges it', async () => {
  const releases = [];
  const running = [0, 1, 2].map(() => inAskQueue(() => new Promise((resolve) => releases.push(resolve))));
  await nextTurn();
  const waiting = Array.from({ length: 20 }, () => inAskQueue(async () => 'done'));
  assert.match(await inAskQueue(async () => 'overflow'), /several questions queued/);
  releases.forEach((release) => release());
  await Promise.all([...running, ...waiting]);
  await assert.rejects(inAskQueue(async () => { throw Error('failed job'); }), /failed job/);
  const held = [0, 1, 2].map(() => inAskQueue(() => new Promise((resolve) => releases.push(resolve))));
  await nextTurn();
  const queuedRefused = inAskQueue(async () => 'still works', { onStatus: () => { throw Error('Discord refused'); } });
  await nextTurn();
  releases.splice(-3).forEach((release) => release());
  assert.equal(await queuedRefused, 'still works', 'a refused progress edit still lets the queued job run');
  await Promise.all(held);
});
