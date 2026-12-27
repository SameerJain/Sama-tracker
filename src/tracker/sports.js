import * as espn from '../fun/espn.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { countPost } from '../master/usage.js';
import { messageEnabled } from '../message-settings.js';
import { HOUR, secondsNow } from '../time.js';
import { sendCard } from './posts.js';
import { currentChannel, health } from './shared.js';

// Bills and Sabres share a daily poll outside game windows.
export const SPORTS_BASELINE_HOURS = 24;
const SPORTS_GAMEDAY_MINUTES = 5;
const SPORTS_PREGAME_HOURS = 1;
const SPORTS_POSTGAME_HOURS = 8;

// Check every five minutes near a game and daily otherwise. Wake up before it starts.
export function gameDelay(nextDate, now = secondsNow()) {
  const daily = SPORTS_BASELINE_HOURS * HOUR * 1000;
  if (nextDate == null || now > nextDate + SPORTS_POSTGAME_HOURS * HOUR) return daily;
  const opensIn = (nextDate - SPORTS_PREGAME_HOURS * HOUR - now) * 1000;
  return opensIn > 0 ? Math.min(daily, opensIn) : SPORTS_GAMEDAY_MINUTES * 60 * 1000;
}

// A recently finished game can still post when a TO turns the switch on after the game.
const RECENT_HOURS = 12;

// the final without its box score when ESPN doesn't have one
export async function finalCard(team, game, asked = espn.getDetails(team, game.id)) {
  const details = await asked.catch((err) => console.error(`${team} details for ${game.id} failed:`, err.message));
  return embeds.gameFinal(team, game, details);
}

// The two teams share a timer, but keep their own sent IDs in each server.
export async function postGameResults(team, postChannel = currentChannel(), schedules = {}) {
  const checkedAt = secondsNow();
  const posted = state[`${team}Posted`];
  const sent = state[`${team}Sent`];
  try {
    const { finals, nextDate } = await (schedules[team] ??= espn.getScheduleState(team));
    for (const game of finals) {
      const recent = game.date >= checkedAt - RECENT_HOURS * HOUR;
      if (sent.includes(game.id) || (!recent && posted.includes(game.id))) continue;
      if (messageEnabled(team, game.date + RECENT_HOURS * HOUR)) {
        const card = await finalCard(team, game, schedules[`${team} ${game.id}`] ??= espn.getDetails(team, game.id));
        if (!messageEnabled(team, game.date + RECENT_HOURS * HOUR)) continue;
        await sendCard(postChannel, card);
        countPost(team);
        sent.push(game.id);
        save();
      }
      if (!posted.includes(game.id)) posted.push(game.id);
    }
    // A full NHL season plus playoffs must fit, or early games would post again.
    const keep = team === 'sabres' ? 150 : 50;
    state[`${team}Posted`] = posted.slice(-keep);
    state[`${team}Sent`] = sent.slice(-keep);
    health[`${team}Check`] = checkedAt;
    health[`${team}Error`] = null;
    save();
    return gameDelay(nextDate, checkedAt);
  } catch (err) {
    console.error(`checking ${team} finals failed:`, err.message);
    health[`${team}Error`] = err.message;
    return SPORTS_GAMEDAY_MINUTES * 60 * 1000;
  }
}
