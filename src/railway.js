// the emergency section's way back: roll this service to its previous deployment, or deploy the newest
// commit again. both go through railway's graphql api with a project token the owner sets as RAILWAY_TOKEN
// (project settings > tokens). the service, environment and project ids railway injects are enough besides it.

const ENDPOINT = 'https://backboard.railway.com/graphql/v2';
const NAMES = [['token', 'RAILWAY_TOKEN'], ['serviceId', 'RAILWAY_SERVICE_ID'], ['environmentId', 'RAILWAY_ENVIRONMENT_ID'], ['projectId', 'RAILWAY_PROJECT_ID']];

function config(env = process.env) {
  const values = { token: env.RAILWAY_TOKEN, serviceId: env.RAILWAY_SERVICE_ID, environmentId: env.RAILWAY_ENVIRONMENT_ID, projectId: env.RAILWAY_PROJECT_ID };
  const missing = NAMES.filter(([key]) => !values[key]).map(([, name]) => name);
  if (missing.length) throw new Error(`Railway isn't set up here (missing ${missing.join(', ')}). Set a project token as RAILWAY_TOKEN on the service first.`);
  return values;
}

async function graphql(query, variables, env = process.env) {
  const { token } = config(env);
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json', 'project-access-token': token },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  }).catch((err) => { throw new Error(`Railway didn't answer (${err.message})`); });
  const body = await res.json().catch(() => null);
  const message = body?.errors?.[0]?.message;
  if (!res.ok || message) throw new Error(message ?? `Railway answered ${res.status} with no reason`);
  return body.data;
}

// newest first. the one to roll back to is the newest before this deployment that railway says can roll back
export async function rollbackDeployment(env = process.env) {
  const { projectId, serviceId, environmentId } = config(env);
  const data = await graphql(`query deployments($input: DeploymentListInput!, $first: Int) {
    deployments(input: $input, first: $first) { edges { node { id status createdAt canRollback } } }
  }`, { input: { projectId, serviceId, environmentId }, first: 10 }, env);
  const deployments = (data?.deployments?.edges ?? []).map(({ node }) => node);
  const current = deployments.findIndex((each) => each.id === env.RAILWAY_DEPLOYMENT_ID);
  if (current === -1) throw new Error('Railway did not list the current deployment. Roll back from Railway instead.');
  const target = deployments.slice(current + 1).find((each) => each.canRollback);
  if (!target) throw new Error('No previous deployment to roll back to.');
  const result = await graphql('mutation deploymentRollback($id: String!) { deploymentRollback(id: $id) { id } }', { id: target.id }, env);
  if (!result?.deploymentRollback?.id) throw new Error('Railway did not confirm the rollback.');
  return target.id;
}

// the branch's newest commit, looked up on github when railway says which repo this is. deploying by sha is
// what makes it the latest even after a rollback, whose own commit is the old one. no repo names injected
// means railway's current commit for the service, which is the branch head until a rollback moves it
async function latestCommitSha(env = process.env) {
  const { RAILWAY_GIT_REPO_OWNER: owner, RAILWAY_GIT_REPO_NAME: name } = env;
  if (!owner || !name) return null;
  const repo = await fetch(`https://api.github.com/repos/${owner}/${name}`, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  const branch = repo?.ok ? (await repo.json().catch(() => null))?.default_branch : null;
  if (!branch) throw new Error(`Couldn't read the latest commit from github.com/${owner}/${name}.`);
  const commits = await fetch(`https://api.github.com/repos/${owner}/${name}/commits/${branch}`, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  const sha = commits?.ok ? (await commits.json().catch(() => null))?.sha : null;
  if (!sha) throw new Error(`Couldn't read the latest commit from github.com/${owner}/${name}.`);
  return sha;
}

// a plain process restart: redeploys the current deployment as-is, no rebuild from a newer commit. this is
// the escape hatch when the process itself is wedged but the code is fine
export async function restartService(env = process.env) {
  const { serviceId, environmentId } = config(env);
  const result = await graphql('mutation serviceInstanceRedeploy($serviceId: String!, $environmentId: String!) { serviceInstanceRedeploy(serviceId: $serviceId, environmentId: $environmentId) }', { serviceId, environmentId }, env);
  if (!result?.serviceInstanceRedeploy) throw new Error('Railway did not confirm the restart.');
  return true;
}

// the newest few deployments, for the emergency section's status line. null when railway isn't set up or
// doesn't answer, so the page just leaves that line out instead of failing to load
export async function latestDeployments(env = process.env) {
  try {
    const { projectId, serviceId, environmentId } = config(env);
    const data = await graphql(`query deployments($input: DeploymentListInput!, $first: Int) {
      deployments(input: $input, first: $first) { edges { node { id status createdAt } } }
    }`, { input: { projectId, serviceId, environmentId }, first: 3 }, env);
    return (data?.deployments?.edges ?? []).map(({ node }) => node).filter((node) => node?.id);
  } catch {
    return null;
  }
}

export async function deployLatest(env = process.env) {
  const { serviceId, environmentId } = config(env);
  const commitSha = await latestCommitSha(env);
  const data = await graphql('mutation serviceInstanceDeployV2($serviceId: String!, $environmentId: String!, $commitSha: String) { serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId, commitSha: $commitSha) }', { serviceId, environmentId, commitSha }, env);
  const id = data?.serviceInstanceDeployV2;
  if (typeof id !== 'string' || !id) throw new Error('Railway did not confirm the deployment.');
  return id;
}
