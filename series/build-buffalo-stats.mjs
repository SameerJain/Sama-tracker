// rebuild the public archive from already saved UB/MNSB results, without network requests.
import { fileURLToPath } from 'node:url';
import { seedSeries, aggregate } from './build-716.mjs';
import { asScript } from './shared/script.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export function run(root = ROOT) {
  seedSeries(root);
  return aggregate(root);
}
asScript(import.meta.url, () => run());
