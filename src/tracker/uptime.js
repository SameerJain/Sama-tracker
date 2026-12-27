import { ActivityType, Status } from 'discord.js';
import * as embeds from '../embeds/index.js';
import * as startgg from '../startgg/index.js';
import { t } from '../i18n/index.js';
import { countMinute, countPost } from '../master/usage.js';
import { messageEnabled } from '../message-settings.js';
import { guildId, readHeartbeat, save, state, writeHeartbeat } from '../store.js';
import { secondsNow } from '../time.js';
import { areaChannel, eachGuild } from './channels.js';
import { sendCard } from './posts.js';
import { CATCH_UP_HOURS } from './shared.js';

// off this long gets a back online post, which a railway redeploy's minute or two never does
const OUTAGE_MINUTES = 10;
const HEARTBEAT_SECONDS = 60;
const PRESENCE_SECONDS = 30;

// how long the bot was off before this start, by the heartbeat, when that's long enough that people noticed.
// null for a normal restart or redeploy, and on the very first start
export function lastOutage(now = secondsNow()) {
  const at = readHeartbeat();
  return at && now - at >= OUTAGE_MINUTES * 60 ? { from: at, to: now } : null;
}

// the bot's discord status says when start.gg is down, so someone whose command failed can see it's not just
// them. only sent to discord when it changes
let shownDown = false;

export function updatePresence(client, downSince = startgg.startggDownSince()) {
  const down = Boolean(downSince);
  if (down === shownDown || !client?.user) return;
  shownDown = down;
  const lookupsWait = { type: ActivityType.Custom, name: t('start.gg is down'), state: t('start.gg is down, lookups wait until it\'s back') };
  try {
    client.user.setPresence(down ? { status: 'idle', activities: [lookupsWait] } : { status: 'online', activities: [] });
  } catch (err) {
    console.error('changing the bot\'s status failed:', err.message);
  }
}

// client.isReady() stays true once it's been ready, so a dropped connection only shows on the shard
function countUp(client) {
  const shards = client?.ws?.shards;
  countMinute({ online: Boolean(shards?.size && shards.every(({ status }) => status === Status.Ready)), limited: startgg.limitedSinceLast() });
}

// keeps the heartbeat and the status going, and returns the timers doing it
export function watchUptime(client) {
  const beat = () => {
    writeHeartbeat(secondsNow());
    countUp(client);
  };
  beat();
  shownDown = false;
  return [setInterval(beat, HEARTBEAT_SECONDS * 1000), setInterval(() => updatePresence(client), PRESENCE_SECONDS * 1000)];
}

// railway gives each deploy an id but no time, so the first start under a new id is when it went live.
// railway restarting the same deploy keeps that time. the commit message goes with it for the bot
// update post. no commit id anywhere, the date and message are enough
export function recordDeploy(env = process.env) {
  const id = env.RAILWAY_DEPLOYMENT_ID;
  if (!id || state.deploy?.id === id) return null;
  const message = String(env.RAILWAY_GIT_COMMIT_MESSAGE ?? '').split('\n')[0].trim().slice(0, 200);
  state.deploy = message ? { id, at: secondsNow(), message } : { id, at: secondsNow() };
  save();
  return state.deploy;
}

// what the Buffalo archive workflow calls its commits. it deploys like any push, with nothing new in the bot
export const ARCHIVE_COMMIT = 'Refresh Buffalo tournament archive';

// when the running version went live. a local run has none, so it never shows railway's
export function deployedAt(env = process.env) {
  return env.RAILWAY_DEPLOYMENT_ID && state.deploy?.id === env.RAILWAY_DEPLOYMENT_ID ? state.deploy.at : null;
}

// what goes out when the bot starts: the bot update for a new deployment, with the outage on the same card
// when there was one, or a back online card for an outage alone. single-server builds pass their channel,
// multi-server ones post in every server's
export async function postStartNotice({ deploy = null, outage = null }, postChannel = null) {
  if (state.emergency?.killed || (!deploy && !outage)) return;
  if (postChannel) return sendNotice(postChannel, deploy, outage);
  await eachGuild((id, channel) => sendNotice(channel, deploy, outage, ` in ${id}`));
}

function markSeen(deploy) {
  state.deployNotice = { id: deploy.id };
  save();
}

// it's asked for again every minute, so a slow send can't go out twice
const sending = new Set();

async function sendNotice(postChannel, deploy, outage, where = '') {
  const server = guildId() ?? 'single';
  const downtime = messageEnabled('backOnline') ? outage : null;
  const fresh = deploy && state.deployNotice?.id !== deploy.id;
  const kind = deploy?.message === ARCHIVE_COMMIT ? 'archive_updates' : 'updates';
  const update = fresh && messageEnabled('updates') && messageEnabled(kind);
  // one that doesn't post counts as seen, so turning updates on won't post an old version
  if (fresh && !update) markSeen(deploy);
  if (sending.has(server) || (!update && !downtime)) return;
  sending.add(server);
  try {
    const card = update ? embeds.deployUpdate(deploy, downtime, CATCH_UP_HOURS) : embeds.backOnline(downtime, CATCH_UP_HOURS);
    await sendCard(await areaChannel('updates', postChannel), card);
    if (!update) return;
    countPost(kind);
    markSeen(deploy);
  } catch (err) {
    console.error(`posting ${update ? 'the bot update' : 'the back online notice'} failed${where}:`, err.message);
  } finally {
    sending.delete(server);
  }
}
