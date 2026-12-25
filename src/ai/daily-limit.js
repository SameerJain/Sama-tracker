import { t } from '../i18n/index.js';
import { dayOf, ownerId } from '../master/usage.js';
import { state } from '../store.js';

// how many questions each person put to an AI today, in every server together. only in memory, so a restart starts
// everyone over, and it goes by the same day as the AI budget
const asked = new Map();
let day;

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
