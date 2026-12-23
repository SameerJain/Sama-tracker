// putting a built site up: what stops it, and how it knows the site is really serving it
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { rmSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { deploy } from '../../series/refresh.mjs';
import { checkBuilt, checkNotShrunk, deployFolder, killTree, liveMatches, runVercel } from '../../series/shared/deploy.mjs';
import { quiet } from '../helpers/series-startgg.js';
import { tempFolder } from '../helpers/temp-folder.js';

const pageWith = (body) => `<!DOCTYPE html><html><body>${body}</body></html>`;
const PAGE = pageWith('');
const counting = (events) =>
  pageWith(`<button type="button" class="viewtile clickable" data-k="metric:events"><span>Events held</span><b>${events}</b></button>`);
const site = (t, page = PAGE) => tempFolder(t, { '.vercel/project.json': {}, 'index.html': page });
const wait = async () => {};
const fail = (message) => async () => { throw new Error(message); };

test('a page that was cut off, or a folder with no project link, never deploys', (t) => {
  checkBuilt(site(t));
  assert.throws(() => checkBuilt(site(t, '<!DOCTYPE html><html><body><table>')), /index\.html is cut off/);
  const empty = site(t);
  rmSync(path.join(empty, 'index.html'));
  assert.throws(() => checkBuilt(empty), /no index\.html/);
  rmSync(empty, { recursive: true });
  assert.throws(() => checkBuilt(empty), /deploy as a new project/);
});

test('a build that lost a lot of events stays off the live site', (t) => {
  assert.equal(checkNotShrunk(site(t, counting('1,234')), null), 1234);
  assert.equal(checkNotShrunk(site(t, counting(170)), 183), 170);
  assert.throws(() => checkNotShrunk(site(t, counting(100)), 183), /counts 100 events and the live site has 183/);
  // a page with no count has nothing to go by
  assert.equal(checkNotShrunk(site(t), 183), null);
});

test('a failed deploy is tried again, and it only counts once the site serves what was built', async (t) => {
  const dir = site(t);
  let runs;
  // vercel failing this many times before it works
  const send = (failures, live, folder = dir) => {
    runs = 0;
    const run = async () => { if (++runs <= failures) throw new Error('login expired'); };
    return deployFolder('s', folder, 'https://x', { run, live: async () => live, wait, log: () => {} });
  };
  assert.equal(await send(2, 'live'), 'live');
  assert.equal(runs, 3);
  await assert.rejects(send(9), /after 3 tries: login expired/);
  assert.equal(runs, 3);
  // vercel said yes, and the site never changed
  await assert.rejects(send(0, null), /isn't serving this build/);
  assert.equal(runs, 3);
  // a broken build doesn't get as far as asking
  await assert.rejects(send(0, 'live', site(t, 'nope')), /cut off/);
  assert.equal(runs, 0);
  assert.equal(await deployFolder('s', dir, null, { run: wait }), 'no address to check');
});

test('the live check waits out an old copy and a dropped connection, and can tell protected from missing', async (t) => {
  const answer = (body, status = 200) => async () => ({ status, ok: status < 400, arrayBuffer: async () => Buffer.from(body) });
  const check = (...answers) => liveMatches('https://x', site(t), { fetchPage: () => answers.shift()(), wait, checks: answers.length });
  assert.equal(await check(fail('reset'), answer('old build'), answer(PAGE)), 'live');
  assert.equal(await check(answer('', 401)), 'protected');
  assert.equal(await check(answer('old build'), answer('old build')), null);
});

test('vercel runs in the folder, and a hung one gets stopped with everything it started', async () => {
  const child = Object.assign(new EventEmitter(), { pid: 7, kill: (signal) => stopped.push(signal) });
  const started = [], stopped = [];
  const start = (command, args, { cwd }) => {
    started.push([command, args[1], cwd]);
    return child;
  };
  const ending = (event, value) => {
    const run = runVercel('site', { start });
    child.emit(event, value);
    child.removeAllListeners();
    return run;
  };
  await ending('exit', 0);
  assert.equal(started[0].join(' ').replace(/@[\d.]+/, '@version'), 'npx vercel@version site');
  await assert.rejects(ending('exit', 2), /vercel exited with 2/);
  await assert.rejects(ending('error', new Error('no npx')), /no npx/);
  await assert.rejects(runVercel('site', { start, limit: 1, kill: (each) => killTree(each, 'linux') }), /still going/);
  killTree(child, 'win32', (command, args) => stopped.push([command, ...args].join(' ')));
  assert.deepEqual(stopped, ['SIGKILL', 'taskkill /pid 7 /T /F']);
});

test('a deploy says what it did, and goes nowhere on a dry run or --no-deploy', async (t) => {
  const said = quiet(t);
  const cfg = { outDir: site(t, counting(42)), url: 'https://x.example' };
  assert.equal(await deploy('s', cfg, { dryRun: true }), null);
  assert.match(said.at(-1), /skipped \(dry run\)/);
  assert.equal(await deploy('s', cfg, { noDeploy: true }), null);
  assert.match(said.at(-1), /skipped \(--no-deploy\)/);
  assert.equal(await deploy('s', cfg, { send: async () => 'live' }), 42);
  assert.match(said.at(-1), /https:\/\/x\.example is serving this build/);
  await deploy('s', cfg, { send: async () => 'protected' });
  assert.match(said.at(-1), /deploy: protected/);
  await assert.rejects(deploy('s', cfg, { before: 100, send: fail('sent anyway') }), /counts 42 events and the live site has 100/);
});
