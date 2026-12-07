import * as bills from '../bills.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { messageEnabled } from '../message-settings.js';
import {
  currentChannel, secondsNow, health, BILLS_BASELINE_HOURS, BILLS_GAMEDAY_MINUTES, BILLS_PREGAME_HOURS, BILLS_POSTGAME_HOURS, HOUR,
} from './shared.js';

// 15 minutes from an hour before kickoff until 8 hours after, daily otherwise, but never past the hour before
// kickoff: a check the morning before a 1pm game slept a whole day and posted the final the next morning.
// a live game keeps its kickoff as the next date until it's final, so the tight polling covers the whole game
// plus any OT or ESPN delay
export function billsDelay(nextDate, now = secondsNow()) {
  const daily = BILLS_BASELINE_HOURS * HOUR * 1000;
  if (nextDate == null || now > nextDate + BILLS_POSTGAME_HOURS * HOUR) return daily;
  const opensIn = (nextDate - BILLS_PREGAME_HOURS * HOUR - now) * 1000;
  return opensIn > 0 ? Math.min(daily, opensIn) : BILLS_GAMEDAY_MINUTES * 60 * 1000;
}

// a final skipped while the switch was off still goes out if it's turned on within this long of kickoff, so
// turning it on after a game posts that game. anything older stays skipped
export const BILLS_RECENT_HOURS = 12;

// Bills finals, one request for the schedule and one per new final for quarters
// and yards. off by default, and anything final while it was off stays skipped, unless it kicked off
// within BILLS_RECENT_HOURS of turning it on. billsPosted are the finals already dealt with, posted or
// skipped, and billsSent the ones that went out.
// returns when to check again so the loop stays daily except near kickoff. a failed check tries again
// in 15 minutes, since without the schedule it can't tell a game isn't on right now
export async function postBillsResults(postChannel = currentChannel()) {
  const checkedAt = secondsNow();
  try {
    const { finals, nextDate } = await bills.getScheduleState();
    finals.sort((a, b) => a.date - b.date);
    for (const game of finals) {
      const recent = game.date >= checkedAt - BILLS_RECENT_HOURS * HOUR;
      if (state.billsPosted.includes(game.id) && !(recent && !state.billsSent.includes(game.id))) continue;
      if (messageEnabled('bills', game.date + BILLS_RECENT_HOURS * HOUR)) {
        let details = null;
        try {
          details = await bills.getDetails(game.id);
        } catch (err) {
          console.error(`bills details for ${game.id} failed:`, err.message);
        }
        await postChannel.send({ embeds: embeds.withImage([embeds.billsFinal(game, details)]), allowedMentions: { parse: [] } });
        state.billsSent.push(game.id);
      }
      if (!state.billsPosted.includes(game.id)) state.billsPosted.push(game.id);
      save();
    }
    state.billsPosted = state.billsPosted.slice(-50);
    state.billsSent = state.billsSent.slice(-50);
    health.billsCheck = checkedAt;
    health.billsError = null;
    save();
    return billsDelay(nextDate, checkedAt);
  } catch (err) {
    console.error('checking Bills finals failed:', err.message);
    health.billsError = err.message;
  }
  save();
  return BILLS_GAMEDAY_MINUTES * 60 * 1000;
}
