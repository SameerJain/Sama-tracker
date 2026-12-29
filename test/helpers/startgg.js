// a fake start.gg with no wait between requests
import './bot.js';
import { forgetMisses, queueLength, setRequestGap } from '../../src/startgg/index.js';

setRequestGap(0);

// the background checks a command kicks off, done once nothing has lined up for a few turns in a row. turns, not a
// stretch of real time, so a busy machine can't end the wait early
export async function checksDone() {
  for (let still = 0; still < 10; still++) {
    await new Promise((resolve) => { setImmediate(resolve); });
    if (queueLength()) still = 0;
  }
}

// respond gets { query, variables } and gives back the reply's data. a new fake answers everything again, links that
// missed before included, and one that throws reads as start.gg turning the request down
export function mockApi(respond) {
  forgetMisses();
  globalThis.fetch = async (_url, options) => {
    try {
      const data = await respond(JSON.parse(options.body));
      return { ok: true, status: 200, json: async () => ({ data }) };
    } catch (err) {
      return { ok: true, status: 200, json: async () => ({ errors: [{ message: err.message }] }) };
    }
  };
}
