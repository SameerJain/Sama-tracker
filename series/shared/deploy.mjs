// puts a built folder on Vercel and makes sure it got there. this runs unattended, so a bad build has to stop here with
// the old site still up, and a network hiccup has to be tried again instead of waiting two days for the next run
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

// it runs with the deploy login, so it's a version someone picked, not whatever npm has that day. bump it by hand
export const VERCEL_CLI = 'vercel@64.7.0';
const DEPLOY_TIMEOUT_MS = 10 * 60_000;
const TRIES = 3;
const BETWEEN_TRIES_MS = 60_000;
const LIVE_CHECKS = 6;
const LIVE_GAP_MS = 10_000;
// losing this many events at once is broken data, not a TO tidying up
const MOST_EVENTS_LOST = 0.1;

const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

const isWhole = (html) => /^\s*<!doctype html/i.test(html) && /<\/html>\s*$/i.test(html);

// anything that would put a broken site up. without its link, vercel --yes makes a brand new project and calls it a success
export function checkBuilt(folder) {
  const problems = [];
  const project = path.join(folder, '.vercel', 'project.json');
  if (!existsSync(project)) problems.push('no .vercel/project.json, so it would deploy as a new project');
  if (!existsSync(path.join(folder, 'index.html'))) problems.push('no index.html');
  for (const file of existsSync(folder) ? readdirSync(folder) : []) {
    if (file.endsWith('.html') && !isWhole(readFileSync(path.join(folder, file), 'utf8'))) problems.push(`${file} is cut off`);
  }
  if (problems.length) throw new Error(`not deploying ${folder}: ${problems.join(', ')}`);
}

// how many events a built page counts, from its Events tile. the hub has none
const eventsOnPage = (html) => {
  const found = html.match(/data-k="metric:events"><span>[^<]*<\/span><b>([\d,]+)</);
  return found ? Number(found[1].replace(/,/g, '')) : null;
};

export function checkNotShrunk(folder, before) {
  const now = eventsOnPage(readFileSync(path.join(folder, 'index.html'), 'utf8'));
  if (before && now != null && now < before * (1 - MOST_EVENTS_LOST)) {
    throw new Error(`not deploying ${folder}: it counts ${now} events and the live site has ${before}. if that's right, run with --force`);
  }
  return now;
}

// windows runs npx through a shell, and killing the shell would leave vercel itself running
export function killTree(child, platform = process.platform, run = spawnSync) {
  if (platform === 'win32') run('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGKILL');
}

export function runVercel(folder, { start = spawn, kill = killTree, limit = DEPLOY_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const child = start('npx', ['-y', VERCEL_CLI, '--prod', '--yes'], { cwd: folder, stdio: 'inherit', shell: true });
    const timer = setTimeout(() => {
      kill(child);
      reject(new Error(`vercel still going after ${limit / 60_000} minutes`));
    }, limit);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`vercel exited with ${code}`));
    });
  });
}

// the site has to be serving exactly what was built. a project with deployment protection on can't be seen from here,
// which isn't a failed deploy, so it reads as protected. null means it never showed up
export async function liveMatches(url, folder, options = {}) {
  const { fetchPage = fetch, wait = sleep, checks = LIVE_CHECKS, gap = LIVE_GAP_MS } = options;
  const want = hashOf(readFileSync(path.join(folder, 'index.html')));
  for (let check = 1; check <= checks; check++) {
    try {
      const res = await fetchPage(`${url}/?check=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
      if (res.status === 401 || res.status === 403) return 'protected';
      if (res.ok && hashOf(Buffer.from(await res.arrayBuffer())) === want) return 'live';
    } catch { /* the network, so it gets another look */ }
    if (check < checks) await wait(gap);
  }
  return null;
}

export async function deployFolder(name, folder, url, options = {}) {
  const { run = runVercel, live = liveMatches, wait = sleep, tries = TRIES, between = BETWEEN_TRIES_MS, log = console.error } = options;
  checkBuilt(folder);
  let failure = null;
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      await run(folder);
      const seen = url ? await live(url, folder) : 'no address to check';
      if (seen) return seen;
      throw new Error(`${url} isn't serving this build`);
    } catch (err) {
      failure = err;
      log(`[${name}] deploy try ${attempt} of ${tries} failed: ${err.message}`);
      if (attempt < tries) await wait(between * attempt);
    }
  }
  throw new Error(`deploy failed for ${name} after ${tries} tries: ${failure.message}`);
}
