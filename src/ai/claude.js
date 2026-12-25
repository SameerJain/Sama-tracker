import Anthropic from '@anthropic-ai/sdk';
import { countAnswer, spentToday } from '../master/usage.js';
import { state } from '../store.js';

// what a call throws once claude has cost all it may in one day, in every server together
export class OverBudget extends Error {
  name = 'OverBudget';
  message = 'today\'s AI budget is spent';
}

export const overBudget = () => spentToday() >= state.aiLimits.dollars;

// every claude client comes from here, so what each answer cost gets counted, under the kind of thing it was for.
// null without a key. the short timeouts are so a post falls back to its line fast if claude is down
export function claudeClient(timeout, kind = 'other') {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  const client = new Anthropic({ timeout, maxRetries: 1 });
  const create = client.messages.create.bind(client.messages);
  client.messages.create = async (request, options) => {
    // calls already on their way when it runs out still finish, so a day can end a little over
    if (overBudget()) throw new OverBudget();
    const answer = await create(request, options);
    countAnswer(request.model, answer.usage, undefined, kind);
    return answer;
  };
  return client;
}
