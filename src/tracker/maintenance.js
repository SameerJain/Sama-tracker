import { forGuild, guildIds, guildLocal, isMultiGuild, migrateLegacyToGuild, state, save } from '../store.js';
import { alertOwner } from '../alert.js';
import { syncDiscordEvents } from '../discord-events.js';
import { messageEnabled } from '../message-settings.js';
import { warmHistory } from '../commands/lookup-cache.js';
import { checkMatchmakingExpiry } from '../commands/matchmaking.js';
import { followWrappedSeason } from '../commands/picker.js';
import { deleteLeftServers, forgetOldHistories } from '../master/server-data.js';
import { DAY, HOUR, secondsNow } from '../time.js';
import { sendAnnouncements } from './announcements.js';
import { followCalls, postMatchCalls } from './calls.js';
import { eachServer, forgetChannels, joinedServers, runInArea, runScoped, setBotClient } from './channels.js';
import { postDmReminders } from './dms.js';
import { migrateSaved } from './migrations.js';
import { followNextOpponents, postNextOpponents } from './next.js';
import { clearFinishedButtons } from './pings.js';
import { pruneInactive, updateProfiles } from './profiles.js';
import { postWeeklyRecap, postWeeklyUpcoming } from './recap.js';
import { postRegReminders } from './reminders.js';
import { fixCorrectedResults, postNewSets } from './sets.js';
import { CATCH_UP_HOURS, currentChannel, health, queued, setChannel } from './shared.js';
import { findSlippiCodes, postRankChanges } from './slippi.js';
import { SPORTS_BASELINE_HOURS, postGameResults } from './sports.js';
import { postStreamAlerts } from './streams.js';
import { updateTournaments } from './tournaments.js';
import { deployedAt, lastOutage, postStartNotice, recordDeploy, watchUptime } from './uptime.js';

// starts the background checks and stops them again

const MINUTE = 60;

const checkSets = queued(() => runInArea('tournaments', async () => {
  await postNewSets();
  await fixCorrectedResults();
  await postStreamAlerts();
  await postMatchCalls();
  await followCalls();
  // crossed out before the check, so a changed pairing's new card posts in the same run
  await followNextOpponents();
  await postNextOpponents();
  await clearFinishedButtons();
}), { isLive: true });
export const checkTournaments = queued(() => runInArea('tournaments', updateTournaments));
export const checkRegReminders = queued(() => runInArea('posts', postRegReminders));
export const checkDmReminders = queued(() => runScoped(postDmReminders));
export const checkMatchmaking = queued(() => eachServer(checkMatchmakingExpiry));

// the slow ones go by when they last ran, saved, and get looked at every hour. every restart used to run them all in every
// server, which with a lot of servers filled start.gg's line for minutes after each deploy
function every(seconds, name, check) {
  return [() => {
    const ran = state.ops.ran ??= {};
    if (state.emergency.killed || secondsNow() - (ran[name] ?? 0) < seconds) return;
    ran[name] = secondsNow();
    save();
    return check();
  }, HOUR];
}

// every check and how often it runs, in seconds. tuned for one server, where start.gg's 80 requests a minute have room to
// spare. commands still go ahead of these in start.gg's line, and a check that runs long just starts again when it's
// done. sports have their own loop below
const CHECKS = [
  [checkTournaments, 5 * MINUTE],
  [checkSets, 30],
  every(DAY, 'profiles', queued(() => runScoped(updateProfiles))),
  [checkRegReminders, 5 * MINUTE],
  [checkDmReminders, 5 * MINUTE],
  [queued(() => runInArea('posts', postWeeklyRecap)), MINUTE],
  [queued(() => runInArea('posts', postWeeklyUpcoming)), MINUTE],
  every(DAY, 'slippiCodes', queued(() => runScoped(findSlippiCodes))),
  // slippi ranks only change after ranked sets, and its API isn't public, so it gets asked less than start.gg
  [queued(() => runInArea('posts', postRankChanges)), 10 * MINUTE],
  // it only looks at dates, so every two weeks is plenty
  every(14 * DAY, 'inactive', queued(() => runScoped(pruneInactive))),
  [queued(() => runScoped(() => syncDiscordEvents(currentChannel()?.guild))), 15 * MINUTE],
  [checkMatchmaking, MINUTE],
  [queued(() => eachServer(followWrappedSeason)), 5 * MINUTE],
  every(DAY, 'leftServers', queued(async () => deleteLeftServers(joinedServers()))),
  every(DAY, 'oldHistories', queued(async () => forgetOldHistories())),
  [warmHistory, MINUTE],
];

// every repeating check and the sports timer, so a shutdown stops them all instead of leaving them running
const intervals = [];
let sportsTimeout = null;
let stopping = false;

// stops the loops started below, for a shutdown. in-flight checks finish on their own
export function stopTracking() {
  stopping = true;
  for (const id of intervals.splice(0)) clearInterval(id);
  clearTimeout(sportsTimeout);
  forgetChannels();
}

const lastChecks = () => Object.values(state.players).map((player) => player.lastCheck).filter(Boolean);

// brings every server's saved data up to date. returns when its players were last checked
function loadServers(client) {
  // old single-server installs keep their track list: the root becomes that server's entry
  if (process.env.GUILD_ID && client?.guilds.cache.has(process.env.GUILD_ID) !== false) migrateLegacyToGuild(process.env.GUILD_ID, process.env.CHANNEL_ID);
  for (const guild of client?.guilds.cache.values() ?? []) forGuild(guild.id);
  return guildIds().flatMap((id) => guildLocal.run(id, () => {
    // one server's data being odd is never why the rest don't start
    try {
      migrateSaved();
      return lastChecks();
    } catch (err) {
      console.error(`couldn't bring server ${id}'s saved data up to date:`, err);
      alertOwner('A server\'s saved data couldn\'t be read at startup', `Server ${id}: ${err.message}`);
      return [];
    }
  }));
}

// lastCheck only moves while the set check runs, so the oldest one is when the bot went down. the heartbeat
// knows better when there is one. a redeploy leaves the set check quiet a minute or two, which isn't downtime
const QUIET_BEFORE_DOWN_SECONDS = 4 * MINUTE;
function noteDowntime(oldest, outage, now) {
  if (oldest < now - QUIET_BEFORE_DOWN_SECONDS) {
    health.downSince = oldest;
    if (oldest < now - CATCH_UP_HOURS * HOUR) health.skippedBefore = now - CATCH_UP_HOURS * HOUR;
  }
  if (outage) health.downSince = outage.from;
}

// single-server builds post in CHANNEL_ID with everything on the root state. multi-server builds post in
// each server's channel from /t-o auto-posts channel:
export function startTracking(client, singleChannel = null) {
  stopping = false;
  setBotClient(client);
  const now = secondsNow();
  let checked = [];
  if (isMultiGuild()) {
    checked = loadServers(client);
  } else {
    setChannel(singleChannel);
    migrateSaved();
  }
  // the root, for single-server builds and a multi-server one that has no servers yet
  if (!checked.length) checked = lastChecks();
  recordDeploy();
  // read before the first heartbeat replaces the old one
  const outage = lastOutage(now);
  intervals.push(...watchUptime(client ?? singleChannel?.client));
  noteDowntime(Math.min(...checked), outage, now);
  save();

  // a new railway deployment or an outage posts once, before the checks start their own posts. a deployment that
  // couldn't post, or came up with updates off, gets looked at again every minute
  const notice = (off = null) => postStartNotice({ deploy: deployedAt() === null ? null : state.deploy, outage: off }, isMultiGuild() ? null : currentChannel())
    .catch(console.error);
  notice(outage);
  intervals.push(setInterval(notice, MINUTE * 1000));
  intervals.push(setInterval(() => sendAnnouncements().catch(console.error), MINUTE * 1000));

  for (const [check] of CHECKS) check();
  loopSports();
  intervals.push(...CHECKS.map(([check, seconds]) => setInterval(check, seconds * 1000)));
}

// Enabling a team looks right away, so a final from the last few hours goes out now instead of at the
// next daily check. only once the loop is running, which tests and a stopping bot skip
export function checkSportsNow() {
  if (sportsTimeout && !stopping) loopSports();
}

// The soonest game sets the next check. Only teams enabled in at least one server cost a request.
let sportsRunning = false;
async function loopSports() {
  let delay = SPORTS_BASELINE_HOURS * HOUR * 1000;
  if (!sportsRunning) {
    sportsRunning = true;
    try {
      const delays = [];
      const schedules = {};
      // the kill switch stops this pass too, and the loop below still schedules the next one
      if (!state.emergency?.killed) await runInArea('posts', async () => {
        for (const team of ['bills', 'sabres']) {
          if (messageEnabled(team)) delays.push(await postGameResults(team, currentChannel(), schedules));
        }
      });
      if (delays.length) delay = Math.min(...delays);
    } finally {
      sportsRunning = false;
    }
  }
  if (stopping) return;
  if (sportsTimeout) clearTimeout(sportsTimeout);
  sportsTimeout = setTimeout(loopSports, delay);
}
