import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { commandsOn, offEverywhere } from '../message-settings.js';
import { serverMembers } from '../accounts.js';
import { DAY, HOUR, secondsNow } from '../time.js';
import { mentionable } from './posts.js';
import { registeredDiscords } from './reminders.js';
import { named, posting, regDeadline } from './saved-tournament.js';
import { currentChannel } from './shared.js';

const DM_HOURS_BEFORE = 1;
// the saved times can be a little stale, so start.gg gets asked this much before a DM is due. further out costs no request
const DM_LOOKAHEAD_HOURS = 2;
// DMs already sent are kept a day past the time they were about, so nobody gets one twice
const timeOf = (key) => Number(key.slice(key.lastIndexOf(':') + 1));

// 1-hour DMs for tracked tournaments with reminders on, to whoever turned them on with /notification-settings, and nothing else
// decides. reg DMs skip anyone registered. when registration closes within an hour of the start there's one DM,
// the start one, since it carries the register link too. each goes once, and again only when a TO moves the time by an
// hour or more. none go out while /notification-settings is switched off, since nobody could turn theirs off
export async function postDmReminders(postChannel = currentChannel()) {
  const { client, guild } = postChannel ?? {};
  // before the checks below, since start DMs already sent still get edited after people turn them off
  if (client) await pastTenseStartDms(client);
  // DMs only go to members of the posts channel's server, so with no server to check against nobody gets one
  if (!client || !guild || !commandsOn('pings') || offEverywhere('commands', 'pings') || (!state.regDmPings.length && !state.startDmPings.length)) return;

  for (const tournament of Object.values(state.tournaments)) {
    if (!posting(tournament, 'registration') || !dmSoon(tournament)) continue;
    let latest;
    try {
      // TOs move the close time and the start, so the DM goes off the latest
      latest = await startgg.getRegistration(tournament.slug);
    } catch (err) {
      console.error(`DM reminders for ${named(tournament)} failed:`, err.message);
    }
    if (!latest) continue;
    // saved for dmSoon, since the reg reminders stop saving it after their last call
    if (tournament.reminder) tournament.reminder.deadline = regDeadline(latest);
    await sendRegDms(postChannel, tournament, latest).catch((err) => console.error(`registration DMs for ${named(tournament)} failed:`, err.message));
    await sendStartDms(postChannel, tournament, latest).catch((err) => console.error(`start DMs for ${named(tournament)} failed:`, err.message));
  }
  save();
}

// both kinds get marked once the lookups worked and before anything goes out, so a failure tries again next check
// and nobody gets it twice
async function sendRegDms({ client, guild }, tournament, latest) {
  const deadline = regDeadline(latest);
  // registration closes within an hour of the start, so the start DM covers it
  if (deadline >= latest.startAt - DM_HOURS_BEFORE * HOUR) return;
  if (!state.regDmPings.length || tournament.dmRegSentFor === deadline || !dmDue(deadline)) return;
  let members = [];
  // not open means it filled up
  if (latest.isRegistrationOpen) {
    const registered = await registeredDiscords(latest.id);
    members = await stillInServer(guild, state.regDmPings.filter((id) => !registered.has(id)));
  }
  // a TO stopped it during the lookups
  if (!posting(tournament, 'registration')) return;
  const to = notSentYet(members, tournament, 'reg', deadline);
  tournament.dmRegSentFor = deadline;
  const card = embeds.regReminder(latest, deadline, true);
  for (const discordId of to) await dmUser(client, discordId, card);
}

async function sendStartDms({ client, guild }, tournament, latest) {
  const { startAt } = latest;
  if (!state.startDmPings.length || tournament.dmStartSentFor === startAt || !dmDue(startAt)) return;
  const members = await stillInServer(guild, state.startDmPings);
  if (!posting(tournament, 'registration')) return;
  const to = notSentYet(members, tournament, 'start', startAt);
  tournament.dmStartSentFor = startAt;
  const card = embeds.startReminder(latest);
  const sent = [];
  for (const discordId of to) {
    const message = await dmUser(client, discordId, card);
    if (message?.id) sent.push([message.channelId, message.id]);
  }
  // so they can say Started once it does, see pastTenseStartDms
  if (sent.length) tournament.startDms = [...(tournament.startDms ?? []), ...sent];
}

// within the hour before this time
function dmDue(at, now = secondsNow()) {
  return now >= at - DM_HOURS_BEFORE * HOUR && now < at;
}

// whether a DM not sent yet comes due soon, by the saved start and the close time the reg reminders saved.
// the tournament check refreshes the start every 5 minutes in its last day
function dmSoon(tournament, now = secondsNow()) {
  const { startAt } = tournament;
  const deadline = Math.min(tournament.reminder?.deadline ?? startAt, startAt);
  const pending = [];
  if (state.regDmPings.length && tournament.dmRegSentFor !== deadline) pending.push(deadline);
  if (state.startDmPings.length && tournament.dmStartSentFor !== startAt) pending.push(startAt);
  return pending.some((at) => at > now && at - now <= (DM_HOURS_BEFORE + DM_LOOKAHEAD_HOURS) * HOUR);
}

// the ones of these discord ids in the server right now. it's asked right before the DMs go out, since a start.gg
// lookup can take long enough for someone to leave. leavers keep their /notification-settings switches for if they rejoin.
// throws when discord can't say, so the caller sends nothing
async function stillInServer(guild, ids) {
  const wanted = ids.filter(mentionable);
  if (!wanted.length) return [];
  const members = await serverMembers(guild, [...new Set(wanted)]);
  return wanted.filter((id) => members.has(id));
}

// the ones of these discord ids this DM hasn't gone to yet from any server, marked as sent. someone in two servers
// that both track the tournament would otherwise get it twice. a TO moving the time by an hour or more makes it a new DM.
// less doesn't, or moving it a minute at a time would DM everyone every 5 minutes
function notSentYet(ids, tournament, kind, at) {
  const about = (id) => `${id}:${tournament.id}:${kind}:`;
  const isSent = (id) => state.dmsSent.some((key) => key.startsWith(about(id)) && Math.abs(key.slice(about(id).length) - at) < HOUR);
  const to = ids.filter((id) => !isSent(id));
  state.dmsSent = [...state.dmsSent.filter((key) => timeOf(key) > secondsNow() - DAY), ...to.map((id) => about(id) + at)];
  return to;
}

// one DM, skipped when DMs are closed or the user left. failures stay in the logs, the rest still go out.
// the message it sent, or null
async function dmUser(client, discordId, card) {
  try {
    const user = await client.users.fetch(discordId);
    return await user.send({ embeds: embeds.withImage([card]) });
  } catch (err) {
    console.error(`DM to ${discordId} failed:`, err.message);
    return null;
  }
}

// a start DM says Starts in an hour, so once the tournament starts each one gets edited to say Started, with the
// latest from start.gg. a lookup that fails tries again next check. one DM that won't edit, like a deleted one, is skipped
async function pastTenseStartDms(client, now = secondsNow()) {
  for (const tournament of Object.values(state.tournaments)) {
    if (!tournament.startDms?.length || tournament.startAt > now) continue;
    let latest;
    try {
      latest = await startgg.getRegistration(tournament.slug);
    } catch (err) {
      console.error(`start DM edits for ${named(tournament)} failed:`, err.message);
      continue;
    }
    // moved later, so it hasn't started after all
    if (latest && latest.startAt > now) continue;
    const embed = embeds.withImage([embeds.startReminder(latest ?? tournament)]);
    for (const [channelId, messageId] of tournament.startDms) {
      try {
        const channel = await client.channels.fetch(channelId);
        await channel.messages.edit(messageId, { embeds: embed });
      } catch (err) {
        console.error(`editing a start DM for ${named(tournament)} failed:`, err.message);
      }
    }
    delete tournament.startDms;
    save();
  }
}
