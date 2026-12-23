// rebuilds every series page in series.json. a new series only needs its entry there and a build script
// usage: node series/build-all.mjs
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { LINK_PREVIEWS, renderAllPreviews } from './page/preview.mjs';
import { readRegistry, ROOT } from './shared/files.mjs';

const registry = readRegistry();
for (const { build } of Object.values(registry)) {
  console.log('build:', build);
  const { status } = spawnSync(process.execPath, [path.join(ROOT, build)], { cwd: ROOT, stdio: 'inherit' });
  if (status !== 0) throw new Error(`build failed: ${build}`);
}
if (LINK_PREVIEWS) renderAllPreviews(registry, ROOT);
console.log('all built. redeploy with: node series/refresh.mjs --deploy-only');
