import * as espn from '../espn.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { messageEnabled } from '../message-settings.js';
import {
  currentChannel, secondsNow, health, SPORTS_BASELINE_HOURS, SPORTS_GAMEDAY_MINUTES, SPORTS_PREGAME_HOURS, SPORTS_POSTGAME_HOURS, HOUR,
} from './shared.js';

// Check every five minutes near a game and daily otherwise. Wake up before it starts.
export function gameDelay(nextDate, now = secondsNow()) {
  const daily = SPORTS_BASELINE_HOURS * HOUR * 1000;
  if (nextDate == null || now > nextDate + SPORTS_POSTGAME_HOURS * HOUR) return daily;
  const opensIn = (nextDate - SPORTS_PREGAME_HOURS * HOUR - now) * 1000;
  return opensIn > 0 ? Math.min(daily, opensIn) : SPORTS_GAMEDAY_MINUTES * 60 * 1000;
}

// A recently finished game can still post when a TO turns the switch on after the game.
const RECENT_HOURS = 12;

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
        let details;
        try {
          details = await espn.getDetails(team, game.id);
        } catch (err) {
          console.error(`${team} details for ${game.id} failed:`, err.message);
        }
        if (!messageEnabled(team, game.date + RECENT_HOURS * HOUR)) continue;
        await postChannel.send({ embeds: embeds.withImage([embeds.gameFinal(team, game, details)]), allowedMentions: { parse: [] } });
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
