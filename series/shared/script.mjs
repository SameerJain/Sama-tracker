// a file that's both a script and something tests import. main only runs when this file was started directly, with the
// command line's arguments, and a failure prints and sets the exit code instead of an unhandled rejection
import { pathToFileURL } from 'node:url';

export function asScript(url, main, argv = process.argv) {
  if (!argv[1] || url !== pathToFileURL(argv[1]).href) return;
  Promise.resolve().then(() => main(argv.slice(2))).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
