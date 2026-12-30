import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-railway-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { deployLatest, latestDeployments, restartService, rollbackDeployment } = await import('../../src/master/railway.js');

const KEYS = ['RAILWAY_TOKEN', 'RAILWAY_SERVICE_ID', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_PROJECT_ID', 'RAILWAY_DEPLOYMENT_ID', 'RAILWAY_GIT_REPO_OWNER', 'RAILWAY_GIT_REPO_NAME'];
const savedEnv = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
after(() => {
  for (const key of KEYS) savedEnv[key] === undefined ? delete process.env[key] : process.env[key] = savedEnv[key];
  rmSync(directory, { recursive: true, force: true });
});

let calls;
let deployments;
let mode;
const originalFetch = globalThis.fetch;
beforeEach(() => {
  for (const key of KEYS) delete process.env[key];
  Object.assign(process.env, {
    RAILWAY_TOKEN: 'project-token', RAILWAY_SERVICE_ID: 'service-1', RAILWAY_ENVIRONMENT_ID: 'env-1',
    RAILWAY_PROJECT_ID: 'project-1', RAILWAY_DEPLOYMENT_ID: 'dep-current',
  });
  calls = [];
  mode = 'ok';
  deployments = [
    { id: 'dep-current', status: 'ACTIVE', createdAt: '2026-12-15T00:00:00Z', canRollback: true },
    { id: 'dep-failed', status: 'FAILED', createdAt: '2026-12-14T00:00:00Z', canRollback: false },
    { id: 'dep-prev', status: 'REMOVED', createdAt: '2026-12-13T00:00:00Z', canRollback: true },
  ];
  globalThis.fetch = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url: String(url), body, redirect: options.redirect, headers: options.headers });
    const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (String(url).includes('api.github.com')) {
      if (mode === 'github-missing') return { ok: false, status: 404, json: async () => ({}) };
      return String(url).endsWith('/commits/master')
        ? { ok: true, status: 200, json: async () => ({ sha: 'abc123' }) }
        : { ok: true, status: 200, json: async () => ({ default_branch: 'master' }) };
    }
    if (mode === 'graphql-error') return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'bad token' }] }) };
    if (mode === 'status') return { ok: false, status: 500, json: async () => ({}) };
    if (mode === 'network') throw new Error('socket hang up');
    if (mode === 'refused' && body.query.startsWith('mutation')) return ok({ serviceInstanceDeployV2: null, serviceInstanceRedeploy: false, deploymentRollback: null });
    if (body.query.includes('deploymentRollback')) return ok({ deploymentRollback: { id: body.variables.id } });
    if (body.query.includes('serviceInstanceRedeploy')) return ok({ serviceInstanceRedeploy: true });
    if (body.query.includes('serviceInstanceDeployV2')) return ok({ serviceInstanceDeployV2: 'dep-new' });
    return ok({ deployments: { edges: deployments.map((node) => ({ node })) } });
  };
});
after(() => { globalThis.fetch = originalFetch; });

const sent = (needle) => calls.find((each) => each.body?.query?.includes(needle));

test('the owner audit distinguishes a refused rollback from a confirmed retry', async () => {
  const { emergencyAction } = await import('../../src/master/emergency.js');
  const { state } = await import('../../src/store.js');
  const rollback = () => emergencyAction({ id: 'owner', name: 'Owner' }, { op: 'rollback' });
  const before = structuredClone(state.emergency);
  mode = 'refused';
  assert.match((await rollback()).error, /did not confirm/);
  assert.deepEqual(state.emergency, before);
  assert.deepEqual(state.audit.map(({ what }) => what), ['Requested a rollback', 'Railway did not confirm the change']);
  mode = 'ok';
  assert.equal((await rollback()).ok, true);
  assert.equal(state.emergency.awaiting, 'rollback');
  assert.deepEqual(state.audit.slice(-2).map(({ by, what }) => [by, what]), [
    ['owner', 'Requested a rollback'], ['owner', 'Railway confirmed the request'],
  ]);
});

test('rollback picks the newest deployment before this one that can roll back', async () => {
  deployments.unshift({ id: 'dep-newer', canRollback: true, createdAt: '2026-12-16T00:00:00Z' });
  assert.equal(await rollbackDeployment(), 'dep-prev');
  assert.deepEqual(sent('deploymentRollback').body.variables, { id: 'dep-prev' });
  assert.deepEqual(sent('deployments').body.variables, { input: { projectId: 'project-1', serviceId: 'service-1', environmentId: 'env-1' }, first: 10 });
});

test('rollback makes no change if the running deployment is missing from the list', async () => {
  deployments.shift();
  await assert.rejects(rollbackDeployment(), /current deployment/);
  assert.ok(!sent('deploymentRollback'));
});

test('a refused Railway operation never counts as a successful deployment', async () => {
  mode = 'refused';
  for (const action of [rollbackDeployment, deployLatest, restartService]) {
    await assert.rejects(action(), /Railway/);
  }
});

test('rollback with nowhere to go says so', async () => {
  deployments = deployments.filter((each) => !each.canRollback || each.id === 'dep-current');
  await assert.rejects(rollbackDeployment(), /No previous deployment/);
  assert.ok(!sent('deploymentRollback'));
});

test('missing railway settings name what to set', async () => {
  delete process.env.RAILWAY_TOKEN;
  await assert.rejects(rollbackDeployment(), /missing RAILWAY_TOKEN/);
  await assert.rejects(deployLatest(), /missing RAILWAY_TOKEN/);
  assert.equal(calls.length, 0);
});

test('deploy latest sends the branch head commit from github', async () => {
  process.env.RAILWAY_GIT_REPO_OWNER = 'SameerJain';
  process.env.RAILWAY_GIT_REPO_NAME = 'Sama-tracker';
  assert.equal(await deployLatest(), 'dep-new');
  const deploy = sent('serviceInstanceDeployV2');
  assert.equal(deploy.url, 'https://backboard.railway.com/graphql/v2');
  assert.equal(deploy.headers['project-access-token'], 'project-token');
  assert.equal(deploy.redirect, 'error');
  assert.ok(calls.filter((call) => call.url.startsWith('https://api.github.com/')).every((call) => !call.headers['project-access-token']));
  assert.deepEqual(sent('serviceInstanceDeployV2').body.variables, { serviceId: 'service-1', environmentId: 'env-1', commitSha: 'abc123' });
});

test('deploy latest without the repo names uses the service commit', async () => {
  assert.equal(await deployLatest(), 'dep-new');
  assert.deepEqual(sent('serviceInstanceDeployV2').body.variables, { serviceId: 'service-1', environmentId: 'env-1', commitSha: null });
});

test('deploy latest says when github cannot be read', async () => {
  process.env.RAILWAY_GIT_REPO_OWNER = 'SameerJain';
  process.env.RAILWAY_GIT_REPO_NAME = 'Sama-tracker';
  mode = 'github-missing';
  await assert.rejects(deployLatest(), /latest commit from github\.com\/SameerJain\/Sama-tracker/);
  assert.ok(!sent('serviceInstanceDeployV2'));
});

test('restart service redeploys the current deployment as-is', async () => {
  assert.equal(await restartService(), true);
  assert.deepEqual(sent('serviceInstanceRedeploy').body.variables, { serviceId: 'service-1', environmentId: 'env-1' });
});

test('latest deployments lists the newest few, and is null when railway does not answer', async () => {
  assert.deepEqual((await latestDeployments()).map((each) => each.id), ['dep-current', 'dep-failed', 'dep-prev']);
  mode = 'network';
  assert.equal(await latestDeployments(), null);
  mode = 'status';
  assert.equal(await latestDeployments(), null);
});

test('railway errors come through as their message, status when there is none', async () => {
  mode = 'graphql-error';
  await assert.rejects(rollbackDeployment(), /bad token/);
  mode = 'status';
  await assert.rejects(deployLatest(), /Railway answered 500/);
});
