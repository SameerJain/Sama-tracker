// a fake start.gg with no wait between requests
import './bot.js';
import { forgetMisses, setRequestGap } from '../../src/startgg/index.js';

setRequestGap(0);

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
