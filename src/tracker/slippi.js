import * as startgg from '../startgg/index.js';
import * as slippi from '../slippi/index.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { countPost } from '../master/usage.js';
import { messageEnabled, trackingRoom } from '../message-settings.js';
import { DAY, secondsNow } from '../time.js';
import { askTogether } from './channels.js';
import { sendQuietly } from './posts.js';
import { currentChannel, health } from './shared.js';

// players with no connect code on start.gg get looked at again this often, in case they play a netplay tournament since
const SLIPPI_SEARCH_DAYS = 7;
const SLIPPI_SKIPPED_KEPT = 1000;
// a season that ended longer ago than this when the history first shows it gets no wrap-up, so the first
// check after a long outage, or after this shipped, doesn't post about an old season
const SEASON_WRAP_DAYS = 7;
const SEASONS_WRAPPED_KEPT = 20;

// a /slippi watchlist entry from a slippi profile. rank is the one it's at as of this check. past
// seasons are only for /slippi rank, which asks slippi again anyway
export function slippiEntry(profile, entry = {}) {
  const { seasons, ...current } = profile;
  return { ...entry, ...current, rank: slippi.rankOf(profile).name, checkedAt: secondsNow() };
}

// tracked players whose slippi isn't on the watchlist yet, looked for once a week in their
// start.gg netplay registrations. anyone found goes on the watchlist with their start.gg attached
export async function findSlippiCodes() {
  const now = secondsNow();
  const watched = new Set(Object.values(state.slippi).map((entry) => String(entry.userId)));
  const due = Object.values(state.players)
    .filter((player) => !watched.has(String(player.userId)) && now - (player.slippiSearchedAt ?? 0) >= SLIPPI_SEARCH_DAYS * DAY);
  if (!due.length) return;

  try {
    const codes = await startgg.getConnectCodes(due.map((player) => player.playerId));
    // typed by hand at registration, so some are lowercase or not codes at all
    const readable = new Map([...codes].map(([playerId, code]) => [playerId, slippi.readCode(code)]).filter(([, code]) => code));
    const profiles = readable.size ? await slippi.getProfilesByCode([...readable.values()]) : new Map();
    for (const player of due) {
      const profile = profiles.get(readable.get(player.playerId));
      if (!profile || state.slippiSkipped.includes(profile.uid)) continue;
      // already on it from /slippi add. the rank check moves its numbers, or a rank change would go unposted
      if (state.slippi[profile.uid]) state.slippi[profile.uid].userId = player.userId;
      else if (trackingRoom('slippi')) state.slippi[profile.uid] = { ...slippiEntry(profile), userId: player.userId };
    }
    // only once it worked, so a failed search goes again tomorrow
    for (const player of due) player.slippiSearchedAt = now;
  } catch (err) {
    console.error('finding slippi codes failed:', err.message);
  }
  save();
}

export const above = (rank, than) => slippi.RANKS.indexOf(rank) > slippi.RANKS.indexOf(than);

// everyone on the watchlist, 20 a request. only a rank above their best this season gets posted, so drops and
// climbing back to a rank they already had stay quiet. a new season, or going back to pending or unranked,
// wipes their best, so the first rank after that is a placement. the season that ended gets a wrap-up instead
export async function postRankChanges(postChannel = currentChannel()) {
  const entries = Object.values(state.slippi);
  if (!entries.length) return;
  const checkedAt = secondsNow();
  try {
    const latest = await askTogether('slippiProfiles', () => Object.values(state.slippi).map((entry) => entry.uid), slippi.getProfiles);
    for (const entry of entries) {
      const profile = latest.get(entry.uid);
      // removed while this was running, or gone from slippi. kept in case slippi only hiccuped
      if (!profile || state.slippi[entry.uid] !== entry) continue;
      const before = { ...entry };
      const next = slippiEntry(profile, entry);
      // history has ratings but no characters or placements, so the wrap-up reads them from here
      if (before.season && before.season !== next.season) {
        next.lastSeason = {
          at: checkedAt,
          characters: before.characters ?? [],
          global: before.global ?? null,
          regional: before.regional ?? null,
        };
      }
      // entries from before peaks were kept start at their current rank
      const peak = before.season === next.season && above(next.rank, 'Pending') ? (before.peak ?? before.rank) : null;
      const newPeak = Boolean(peak) && above(next.rank, peak);
      next.peak = peak && !newPeak ? peak : next.rank;
      if (!newPeak || !messageEnabled('slippi', checkedAt)) {
        Object.assign(entry, next);
        continue;
      }
      try {
        const { files, characterFile } = await slippi.slippiArt(next);
        await sendQuietly(postChannel, { embeds: [embeds.rankChange(next, before, state.players, { characterFile })], files });
        countPost('slippi');
        Object.assign(entry, next);
        // saved per post so a crash can't post it again
        save();
      } catch (err) {
        // stays on the old rank so the next check tries again
        console.error(`posting a slippi rank change for ${before.code ?? before.uid} failed:`, err.message);
      }
    }
    await postSeasonWrapUp(latest, postChannel, checkedAt);
    health.slippiCheck = checkedAt;
    health.slippiError = null;
  } catch (err) {
    console.error('checking slippi ranks failed:', err.message);
    health.slippiError = err.message;
  }
  state.slippiSkipped = state.slippiSkipped.slice(-SLIPPI_SKIPPED_KEPT);
  save();
}

// slippi's season end time, which comes as an ISO date. a number is taken as seconds, or milliseconds
// when it's that big. null when it can't be read, which keeps the season from getting a wrap-up
function secondsOf(value) {
  if (typeof value === 'number') return Math.floor(value > 1e12 ? value / 1000 : value);
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : Math.floor(parsed / 1000);
}

// once slippi's history shows a season finished, a wrap-up of it for the watchlist, once: final ranks, who
// climbed most since the season before, and what they played. latest is this check's profiles by uid
export async function postSeasonWrapUp(latest, postChannel = currentChannel(), checkedAt = secondsNow()) {
  const ended = [...latest.values()].map((profile) => profile.seasons[0])
    .filter((season) => season && checkedAt - (secondsOf(season.endedAt) ?? -Infinity) <= SEASON_WRAP_DAYS * DAY)
    .sort((a, b) => secondsOf(b.endedAt) - secondsOf(a.endedAt))[0];
  if (!ended || state.slippiWrapped.includes(ended.name)) return;
  // skipped while off stays skipped, so that marks it too. a failed send stays unmarked to try again
  if (messageEnabled('slippi', secondsOf(ended.endedAt))) {
    const card = embeds.seasonWrapUp(ended, finishers(latest, ended), state.players);
    if (card) {
      await sendQuietly(postChannel, { embeds: [card.embed], files: card.files });
      countPost('slippi');
    }
  }
  state.slippiWrapped = [...state.slippiWrapped, ended.name].slice(-SEASONS_WRAPPED_KEPT);
}

// how everyone on the watchlist who played a season finished it. ratings and records come from the history, so a player
// still on last season's profile counts the same as one who already played the new one
function finishers(latest, ended) {
  const found = [];
  for (const [uid, profile] of latest) {
    const entry = state.slippi[uid];
    const at = profile.seasons.findIndex((season) => season.name === ended.name);
    if (!entry || at === -1) continue;
    const { rating, wins, losses } = profile.seasons[at];
    // turned over since the season ended, so the saved copy is that season's. otherwise the entry still is
    const last = entry.lastSeason?.at >= secondsOf(ended.endedAt) ? entry.lastSeason : entry;
    const updates = wins + losses;
    found.push({
      uid,
      code: entry.code,
      name: entry.name,
      userId: entry.userId,
      rating,
      wins,
      losses,
      updates,
      rank: slippi.rankOf({ rating, updates, global: last.global, regional: last.regional }).name,
      characters: last.characters ?? [],
      previous: profile.seasons[at + 1] ?? null,
    });
  }
  return found;
}
