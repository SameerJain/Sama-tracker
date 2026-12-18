import * as startgg from '../startgg.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { periodSummary, weeklyPeriod } from '../reports.js';
import { messageEnabled, messageSettings, playersFor, savedList, savedPlayers } from '../message-settings.js';
import { t } from '../i18n.js';
import { currentChannel, secondsNow } from './shared.js';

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
  const pending = [
    { type: 'recap', key: 'weeklyRecap', players: () => playersFor('recap'), cards: embeds.weeklyRecap },
    { type: 'weekly_results', key: 'weeklyResults', players: () => state.players, cards: (rows) => embeds.weeklyStandings(rows, period, t('Tracked players')) },
    { type: 'saved_weekly', key: 'savedWeekly', players: savedPlayers, cards: (rows) => embeds.weeklyStandings(rows, period, savedList().name || t('Saved list')) },
  ].filter(({ type, key }) => canPost(type) && !(state[key]?.until === until && state[key].done));

  const fresh = pending.filter(({ key }) => state[key]?.until !== until);
  if (fresh.length) {
    const players = Object.assign({}, ...fresh.map((job) => job.players()));
    const rows = await weeklyRows(Object.values(players), period);
    for (const { type, key, players, cards } of fresh) {
      if (!canPost(type)) continue;
      const current = players();
      const included = rows.filter(({ player }) => current[player.userId]);
      const batches = included.length ? embeds.messages(cards(included, period)) : [];
      state[key] = { until, sent: 0, done: false, batches: batches.map((batch) => batch.map((embed) => embed.toJSON())) };
    }
    save();
  }

  // Save progress separately so a retry never resends a completed card or message batch.
  let failure;
  for (const { type, key } of pending) {
    const progress = state[key];
    if (!canPost(type) || progress?.until !== until) continue;
    while (progress.sent < progress.batches.length && canPost(type)) {
      try {
        await postChannel.send({ embeds: progress.batches[progress.sent], allowedMentions: { parse: [] } });
      } catch (err) {
        failure ??= err;
        break;
      }
      progress.sent++;
      save();
    }
    if (progress.sent === progress.batches.length) {
      progress.done = true;
      delete progress.batches;
      save();
    }
  }
  if (failure) throw failure;
}

// Upcoming this week, on its own day and time: tracked tournaments and the ones tracked players are in that start
// before the next one, with who's registered. everyone tracked, or only the saved list when /t-o saved-list narrows it.
// nothing when nobody's registered for anything. the first run after it existed starts with the next one, so it
// didn't post right after the recap that used to carry it
export async function postWeeklyUpcoming(postChannel = currentChannel(), now = secondsNow()) {
  const settings = messageSettings();
  const period = weeklyPeriod(now, { recapDay: settings.upcomingDay, recapTime: settings.upcomingTime, timezone: settings.timezone });
  if (!state.weeklyUpcoming) {
    state.weeklyUpcoming = { until: period?.until ?? null };
    save();
    return;
  }
  if (!period || state.weeklyUpcoming.until === period.until) return;
  // turning it back on or changing the schedule waits for the next one instead of sending an overdue one
  if (!messageEnabled('upcoming', period.until) || period.until <= (settings.upcomingChangedAt ?? 0)) return;
  const players = playersFor('upcoming');
  const upcoming = [];
  for (const tournament of Object.values(state.tournaments)) {
    if (!(tournament.startAt >= now && tournament.startAt < period.next)) continue;
    const going = [...new Set((tournament.entries ?? []).map((entry) => entry.userId))].filter((id) => players[id]);
    if (going.length) upcoming.push({ tournament, players: going.map((id) => players[id]) });
  }
  upcoming.sort((a, b) => a.tournament.startAt - b.tournament.startAt);
  // marked once it's out, so a send that fails tries again at the next check
  for (const batch of upcoming.length ? embeds.messages(embeds.weeklyUpcoming(upcoming, period)) : []) {
    await postChannel.send({ embeds: batch, allowedMentions: { parse: [] } });
  }
  state.weeklyUpcoming = { until: period.until };
  save();
}
