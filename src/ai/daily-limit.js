import { t } from '../i18n/index.js';
import { dayOf, ownerId } from '../master/usage.js';
import { state } from '../store.js';

// how many questions each person put to an AI today, in every server together. only in memory, so a restart starts
// everyone over, and it goes by the same day as the AI budget
const asked = new Map();
let day;
// sam.ai isn't counted in that budget: it's another site spending its own owner's money, so the bot stops asking
// it after this many questions a day across every server together, whoever they came from
export const SAMAI_PER_DAY = 100;
let samAiAsked = 0;
let samAiDay;

// counts one more question for this person, or gives back what to tell them once they're out. whoever runs the bot
// never runs out
export function countQuestion({ user, client, master }) {
  if (master || user.id === ownerId(client)) return null;
  const today = dayOf(Date.now());
  if (day !== today) asked.clear();
  day = today;
  const count = asked.get(user.id) ?? 0;
  if (count >= state.aiLimits.questions) return t('You\'ve used up your AI questions for today. Try again tomorrow.');
  asked.set(user.id, count + 1);
  return null;
}

// one more /samai question for everyone together, or what to tell them once today's are out. whoever runs the bot
// never runs out, same as countQuestion
export function countSamAiQuestion({ user, client, master }) {
  if (master || user.id === ownerId(client)) return null;
  const today = dayOf(Date.now());
  if (samAiDay !== today) {
    samAiDay = today;
    samAiAsked = 0;
  }
  if (samAiAsked >= SAMAI_PER_DAY) return t('sam.ai questions through the bot are used up for today. Try again tomorrow.');
  samAiAsked += 1;
  return null;
}
