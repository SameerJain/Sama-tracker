import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { periodSummary, weeklyPeriod } from '../stats/reports.js';
import { countPost } from '../master/usage.js';
import { messageEnabled, messageSettings, playersFor, savedList, savedPlayers } from '../message-settings.js';
import { t } from '../i18n/index.js';
import { secondsNow } from '../time.js';
import { sendCards, sendQuietly } from './posts.js';
import { currentChannel } from './shared.js';

// what goes out when the recap's week ends, by switch. key is where state keeps how far each one got
export const WEEKLY_POSTS = {
  recap: { key: 'weeklyRecap', players: () => playersFor('recap'), cards: embeds.weeklyRecap },
  weekly_results: {
    key: 'weeklyResults',
    players: () => state.players,
    cards: (rows, period) => embeds.weeklyStandings(rows, period, t('Tracked players')),
  },
  saved_weekly: {
    key: 'savedWeekly',
    players: savedPlayers,
    cards: (rows, period) => embeds.weeklyStandings(rows, period, savedList().name || t('Saved list')),
  },
};

// All three weekly posts use the same set and placement lookups, even when their audiences overlap. Everyone's go in
// start.gg's line at once, since one player at a time took minutes.
export async function weeklyRows(players, period) {
  const active = await startgg.getActivePlayers(players.map((player) => player.playerId), period.since);
  const rows = await Promise.all(players.filter((player) => active.has(player.playerId)).map(async (player) => {
    const sets = await startgg.getPeriodHistory(player.playerId, period.since, period.until);
    const summary = periodSummary(player, sets, [], period.since, period.until);
    if (!summary.played.length) return null;
    // Include finishes for events that began before this week but had sets in it.
    const events = await startgg.getEventHistory(player.userId, { recent: true });
    const playedEvents = new Set(summary.played.map(({ set }) => set.event.slug));
    summary.finishes = events.filter(({ event, dq }) => !dq && playedEvents.has(event.slug));
    return { player, summary };
  }));
  return rows.filter(Boolean).sort((a, b) => a.player.tag.localeCompare(b.player.tag));
}

export async function postWeeklyRecap(postChannel = currentChannel(), now = secondsNow()) {
  const period = weeklyPeriod(now, messageSettings());
  if (!period) return;
  const { until } = period;
  const canPost = (type) => messageEnabled(type, until) && until > (messageSettings().recapChangedAt ?? 0);
  const pending = Object.keys(WEEKLY_POSTS).filter((type) => {
    const progress = state[WEEKLY_POSTS[type].key];
    return canPost(type) && !(progress?.until === until && progress.done);
  });
  await writeWeekly(pending.filter((type) => state[WEEKLY_POSTS[type].key]?.until !== until), period, canPost);

  let failure;
  for (const type of pending.filter(canPost)) {
    try {
      await sendWeekly(postChannel, type, () => canPost(type));
    } catch (err) {
      failure ??= err;
    }
  }
  if (failure) throw failure;
}

// the week's cards for these posts, saved before any goes out so a retry sends the same ones
async function writeWeekly(types, period, canPost) {
  if (!types.length) return;
  const everyone = Object.assign({}, ...types.map((type) => WEEKLY_POSTS[type].players()));
  const rows = await weeklyRows(Object.values(everyone), period);
  for (const type of types.filter(canPost)) {
    const { key, players, cards } = WEEKLY_POSTS[type];
    const current = players();
    const included = rows.filter(({ player }) => current[player.userId]);
    const batches = included.length ? embeds.messages(cards(included, period)) : [];
    state[key] = { until: period.until, sent: 0, done: false, batches: batches.map((batch) => batch.map((embed) => embed.toJSON())) };
  }
  save();
}

// saved after each message, so a retry never resends one that went out
async function sendWeekly(postChannel, type, stillOn) {
  const progress = state[WEEKLY_POSTS[type].key];
  while (progress.sent < progress.batches.length) {
    if (!stillOn()) return;
    await sendQuietly(postChannel, { embeds: progress.batches[progress.sent] });
    progress.sent++;
    if (progress.sent === 1) countPost(type);
    save();
  }
  progress.done = true;
  delete progress.batches;
  save();
}

// tournaments starting between two times with who's registered, soonest first. everyone tracked, or only the saved
// list when /t-o saved-list narrows it
export function comingUp(from, until) {
  const players = playersFor('upcoming');
  return Object.values(state.tournaments)
    .filter((tournament) => !tournament.archivedAt && tournament.startAt >= from && tournament.startAt < until)
    .map((tournament) => {
      const ids = new Set((tournament.entries ?? []).map((entry) => entry.userId));
      return { tournament, players: [...ids].map((id) => players[id]).filter(Boolean) };
    })
    .filter((each) => each.players.length)
    .sort((a, b) => a.tournament.startAt - b.tournament.startAt);
}

// Upcoming this week goes out on its own day and time, like the recap
export function upcomingSchedule() {
  const { upcomingDay, upcomingTime, timezone } = messageSettings();
  return { recapDay: upcomingDay, recapTime: upcomingTime, timezone };
}

// the tournaments that start before the next one. nothing when nobody's registered for anything. the first run after it
// existed starts with the next one, so it didn't post right after the recap that used to carry it
export async function postWeeklyUpcoming(postChannel = currentChannel(), now = secondsNow()) {
  const period = weeklyPeriod(now, upcomingSchedule());
  if (!state.weeklyUpcoming) {
    state.weeklyUpcoming = { until: period?.until ?? null };
    save();
    return;
  }
  if (!period || state.weeklyUpcoming.until === period.until) return;
  // turning it back on or changing the schedule waits for the next one instead of sending an overdue one
  if (!messageEnabled('upcoming', period.until) || period.until <= (messageSettings().upcomingChangedAt ?? 0)) return;
  const upcoming = comingUp(now, period.next);
  // marked once it's out, so a send that fails tries again at the next check
  if (upcoming.length) {
    await sendCards(postChannel, embeds.weeklyUpcoming(upcoming, period), { about: `upcoming:${period.until}` });
    countPost('upcoming');
  }
  state.weeklyUpcoming = { until: period.until };
  save();
}
