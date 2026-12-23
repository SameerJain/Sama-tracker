// the emergency section's way back, through railway's graphql api: roll this service back to its previous deployment,
// deploy the newest commit, or restart it. the owner sets a project token as RAILWAY_TOKEN (project settings > tokens),
// and railway sets the ids itself
const ENDPOINT = 'https://backboard.railway.com/graphql/v2';
const NEEDED = ['RAILWAY_TOKEN', 'RAILWAY_SERVICE_ID', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_PROJECT_ID'];

function thisService() {
  const missing = NEEDED.filter((name) => !process.env[name]);
  if (missing.length) {
    throw new Error(`Railway isn't set up here (missing ${missing.join(', ')}). `
      + 'Set a project token as RAILWAY_TOKEN on the service first.');
  }
  return { serviceId: process.env.RAILWAY_SERVICE_ID, environmentId: process.env.RAILWAY_ENVIRONMENT_ID };
}

async function graphql(query, variables) {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json', 'project-access-token': process.env.RAILWAY_TOKEN },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  }).catch((err) => { throw new Error(`Railway didn't answer (${err.message})`); });
  const body = await response.json().catch(() => null);
  const problem = body?.errors?.[0]?.message;
  if (!response.ok || problem) throw new Error(problem ?? `Railway answered ${response.status} with no reason`);
  return body?.data;
}

// newest first
async function listDeployments(first, fields) {
  const input = { projectId: process.env.RAILWAY_PROJECT_ID, ...thisService() };
  const data = await graphql(`query deployments($input: DeploymentListInput!, $first: Int) {
    deployments(input: $input, first: $first) { edges { node { ${fields} } } }
  }`, { input, first });
  return (data?.deployments?.edges ?? []).map(({ node }) => node);
}

// for the emergency section's status line. null when railway isn't set up or doesn't answer, so the page leaves the
// line out instead of failing to load
export const latestDeployments = () => listDeployments(3, 'id status createdAt').catch(() => null);

// goes to the newest deployment before this one that railway says can roll back
export async function rollbackDeployment() {
  const deployments = await listDeployments(10, 'id canRollback');
  const current = deployments.findIndex(({ id }) => id === process.env.RAILWAY_DEPLOYMENT_ID);
  if (current === -1) throw new Error('Railway did not list the current deployment. Roll back from Railway instead.');
  const target = deployments.slice(current + 1).find(({ canRollback }) => canRollback);
  if (!target) throw new Error('No previous deployment to roll back to.');
  const data = await graphql(`mutation deploymentRollback($id: String!) {
    deploymentRollback(id: $id) { id }
  }`, { id: target.id });
  if (!data?.deploymentRollback?.id) throw new Error('Railway did not confirm the rollback.');
  return target.id;
}

async function github(path) {
  const response = await fetch(`https://api.github.com/repos/${path}`, {
    headers: { accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  return response?.ok ? response.json().catch(() => null) : null;
}

// deploying the branch's newest commit by its sha is what makes it the latest even after a rollback, whose own commit is
// the old one. when railway doesn't say which repo this is, it deploys the service's current commit
async function latestCommitSha() {
  const { RAILWAY_GIT_REPO_OWNER: owner, RAILWAY_GIT_REPO_NAME: name } = process.env;
  if (!owner || !name) return null;
  const repo = await github(`${owner}/${name}`);
  const commit = repo && await github(`${owner}/${name}/commits/${repo.default_branch}`);
  if (!commit?.sha) throw new Error(`Couldn't read the latest commit from github.com/${owner}/${name}.`);
  return commit.sha;
}

export async function deployLatest() {
  const service = thisService();
  const data = await graphql(`mutation serviceInstanceDeployV2($serviceId: String!, $environmentId: String!, $commitSha: String) {
    serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId, commitSha: $commitSha)
  }`, { ...service, commitSha: await latestCommitSha() });
  if (!data?.serviceInstanceDeployV2) throw new Error('Railway did not confirm the deployment.');
  return data.serviceInstanceDeployV2;
}

// starts the current deployment again with no rebuild, for a process that's stuck while its code is fine
export async function restartService() {
  const data = await graphql(`mutation serviceInstanceRedeploy($serviceId: String!, $environmentId: String!) {
    serviceInstanceRedeploy(serviceId: $serviceId, environmentId: $environmentId)
  }`, thisService());
  if (!data?.serviceInstanceRedeploy) throw new Error('Railway did not confirm the restart.');
  return true;
}
