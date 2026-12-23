// rebuilds the public archive from the saved UB and MNSB results, without network requests
// usage: node series/buffalo/build-stats.mjs
import { ROOT } from '../shared/files.mjs';
import { asScript } from '../shared/script.mjs';
import { seedSeries } from './seed.mjs';
import { aggregate } from './summary.mjs';

export function run(root = ROOT) {
  seedSeries(root);
  return aggregate(root);
}

asScript(import.meta.url, () => run());
