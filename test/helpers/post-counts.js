// how often each automatic post got counted. only a bot with a website counts, so this gives it one
import './bot.js';
import { postTotals } from '../../src/master/usage.js';
import { state } from '../../src/store.js';

process.env.DISCORD_CLIENT_SECRET = 'client-secret';

export const postCounts = (usage = state.usage) => postTotals(Object.values(usage));
