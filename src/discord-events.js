import { GuildScheduledEventEntityType, GuildScheduledEventPrivacyLevel, GuildScheduledEventStatus, PermissionFlagsBits } from 'discord.js';
import { getRegistrationById, startggUrl } from './startgg/index.js';
import { locale, t } from './i18n/index.js';
import { state, save } from './store.js';
import { BIG_EVENT_ATTENDEES, BIG_EVENT_BRACKETS, BIG_EVENT_HOURS, messageSettings } from './message-settings.js';
import { venueText } from './embeds/shared.js';
import { DAY, HOUR, secondsNow } from './time.js';

// a saved event is forgotten this long after its tournament started. discord events have to start in the
// future, so by then nothing would make it again anyway
const EVENT_KEPT_DAYS = 7;

// a major or regional, going by its size. past this an evening can't hold it
function looksBig(found) {
  return (found.numAttendees ?? 0) >= BIG_EVENT_ATTENDEES || (found.events ?? []).length >= BIG_EVENT_BRACKETS;
}

// how long an event runs when start.gg has no end time for it. usually the server's tuned
// length, but a major or regional gets pushed to a full day. that only ever pushes back,
// it never pulls a tuned length in
function defaultLengthHours(found) {
  if (looksBig(found)) return Math.max(messageSettings().eventLength, BIG_EVENT_HOURS);
  return messageSettings().eventLength;
}

const NO_PERMISSION = 'I need Create Events permission to make Discord events.';

// discord external events need a location, 100 characters at most. the venue and its street address when
// the TO put them on start.gg, the address alone when both don't fit
function eventLocation(tournament) {
  if (tournament.isOnline) return t('Online');
  for (const each of [venueText(tournament), tournament.venueAddress?.trim()]) {
    if (each && each.length <= 100) return each;
  }
  return ([tournament.city, tournament.addrState].filter(Boolean).join(', ') || t('See the start.gg link')).slice(0, 100);
}

// written out in the server's timezone, since an event description may not show discord timestamps
function timeText(seconds) {
  return new Intl.DateTimeFormat(locale(), {
    timeZone: messageSettings().timezone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(seconds * 1000));
}

// twitch names link to the channel, anything already a link stays one, the rest show with their source
function streamLink({ streamName, streamSource }) {
  if (streamSource === 'TWITCH') return `https://twitch.tv/${encodeURIComponent(streamName)}`;
  if (/^https?:\/\//i.test(streamName)) return streamName;
  return streamSource ? `${streamName} (${streamSource.charAt(0)}${streamSource.slice(1).toLowerCase()})` : streamName;
}

// the start.gg link gets a line to itself, which is how an event made earlier gets found again
function eventDescription(tournament) {
  const lines = [t`${tournament.name} on start.gg`, startggUrl(tournament.slug), eventLocation(tournament)];
  const streams = (tournament.streams ?? []).filter((stream) => stream?.streamName).map(streamLink);
  if (streams.length) lines.push(t`Streams: ${streams.join(', ')}`);
  if (tournament.registrationClosesAt && tournament.registrationClosesAt < tournament.startAt) {
    lines.push(t`Registration closes ${timeText(tournament.registrationClosesAt)}`);
  }
  const names = (tournament.events ?? []).map((event) => event.name).filter(Boolean).slice(0, 10);
  if (names.length) lines.push(t`Events: ${names.join(', ')}`);
  return lines.join('\n').slice(0, 1000);
}

// the banner for the discord cover, the logo when there's no banner. discord's cover is wide like the banner
function coverUrl(tournament) {
  const image = (type) => tournament.images?.find((each) => each.type === type)?.url;
  return image('banner') ?? image('profile') ?? null;
}

// downloaded, so a bad image leaves the event without a cover instead of failing the whole create
async function coverImage(tournament) {
  const url = coverUrl(tournament);
  if (!url) return { url: null, image: null };
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`status ${res.status}`);
    return { url, image: Buffer.from(await res.arrayBuffer()) };
  } catch (err) {
    console.error(`downloading the cover for ${tournament.name ?? tournament.id} failed:`, err.message);
    return { url: null, image: null };
  }
}

// discord requires an end time on external events, and start.gg doesn't always have one, so that falls back
// to the server's tuned length, or a full day for a major or regional
const eventEnd = (found) => (found.endAt > found.startAt ? found.endAt : found.startAt + defaultLengthHours(found) * HOUR);

// what a discord event shows for a tournament from getRegistration
function eventFields(found) {
  return {
    name: found.name.slice(0, 100),
    scheduledStartTime: new Date(found.startAt * 1000),
    scheduledEndTime: new Date(eventEnd(found) * 1000),
    description: eventDescription(found),
    entityMetadata: { location: eventLocation(found) },
  };
}

// start.gg's side of an event as of the last make or sync. the sync only edits when this changes, so an edit a
// mod made in discord stays until the TO changes something on start.gg
function syncKey(fields, cover) {
  const { name, scheduledStartTime, scheduledEndTime, description, entityMetadata } = fields;
  return JSON.stringify([name, +scheduledStartTime, +scheduledEndTime, description, entityMetadata.location, cover ?? null]);
}

// synced null means the event may not match start.gg yet, and the next sync puts start.gg's details on it
function remember(found, eventId, synced) {
  state.discordEvents[found.id] = { eventId, slug: found.slug, startAt: found.startAt, endAt: eventEnd(found), synced };
}

// why the bot can't make events in this server, or null when it can
export function cantMakeEvents(guild) {
  if (!guild?.scheduledEvents?.create) return t('Couldn\'t make a Discord event here.');
  // the bot's own member isn't always cached, and then discord says no on the create instead. Manage Events stopped
  // counting for this on 2026-02-23, and is only for changing events someone else made
  const permissions = guild.members?.me?.permissions;
  if (permissions && !permissions.has(PermissionFlagsBits.CreateEvents)) return t(NO_PERMISSION);
  return null;
}

const eventUrl = (guild, event) => event.url ?? `https://discord.com/events/${guild.id ?? ''}/${event.id}`;

// the discord event for a tournament from getRegistration, made or found: { url, isNew }, or { error } to
// show. the saved id goes first, then the start.gg link in a description, so /t-o tournament event, add_event:on
// and /t-o auto-posts events land on the same one. the id gets saved either way, for the sync and so a deleted
// event isn't made again
// one at a time for each tournament, or two at once would both find none and make one each
const ensuring = new Map();
export function ensureDiscordEvent(found, guild) {
  const key = `${guild?.id}:${found.id}`;
  const run = (ensuring.get(key) ?? Promise.resolve()).catch(() => {}).then(() => findOrMakeEvent(found, guild));
  ensuring.set(key, run);
  const forget = () => { if (ensuring.get(key) === run) ensuring.delete(key); };
  run.then(forget, forget);
  return run;
}

async function findOrMakeEvent(found, guild) {
  const cant = cantMakeEvents(guild);
  if (cant) return { error: cant };
  const saved = state.discordEvents[found.id];
  const link = startggUrl(found.slug);

  try {
    const existing = [...(await guild.scheduledEvents.fetch()).values()];
    const made = existing.find((event) => String(event.id) === String(saved?.eventId))
      ?? existing.find((event) => event.description?.split('\n').includes(link));
    if (made) {
      if (String(saved?.eventId) !== String(made.id)) remember(found, made.id, null);
      return { url: eventUrl(guild, made), isNew: false };
    }
  } catch (err) {
    console.error(`checking discord events for ${found.name ?? found.id} failed:`, err.message);
    // it has one, or a mod deleted it, and making another would leave the first with nobody keeping it up to date
    if (saved) return { error: t('Discord didn\'t let me do that just now. Try again in a minute.') };
  }

  const fields = eventFields(found);
  const cover = await coverImage(found);
  const options = { ...fields, privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly, entityType: GuildScheduledEventEntityType.External };
  if (cover.image) options.image = cover.image;
  let created;
  try {
    created = await guild.scheduledEvents.create(options);
  } catch (err) {
    if (err.code === 50013) return { error: t(NO_PERMISSION) };
    throw err;
  }
  remember(found, created.id, syncKey(fields, cover.url));
  return { url: eventUrl(guild, created), isNew: true };
}

// still up in discord as far as the bot knows. one saved before end times were kept goes by the server's usual length
const stillUp = (saved, now) => !saved.gone && (saved.endAt ?? saved.startAt + messageSettings().eventLength * HOUR) > now;

export const hasDiscordEvent = (id) => Boolean(state.discordEvents[id]) && stillUp(state.discordEvents[id], secondsNow());

// discord only lets one that's going be ended, not cancelled
const cancelEvent = (guild, event) => guild.scheduledEvents.edit(event, {
  status: event.status === GuildScheduledEventStatus.Active ? GuildScheduledEventStatus.Completed : GuildScheduledEventStatus.Canceled,
});

// for a tournament a TO stopped tracking. false when a mod already took its event down. a cancelled one is
// forgotten, so tracking the tournament again can make another
export async function cancelDiscordEvent(id, guild) {
  const event = (await guild.scheduledEvents.fetch()).get(state.discordEvents[id].eventId);
  if (!event) return false;
  await cancelEvent(guild, event);
  delete state.discordEvents[id];
  save();
  return true;
}

// the discord events the bot made keep up with start.gg until they start: a new time, end time, cover, name,
// venue, close time, streams or event list gets edited in, and a tournament deleted or unpublished on start.gg cancels
// its event. once it's going, until it ends, only the description and place, so a stream a TO adds mid-tournament
// still shows. it goes by tournament id, since a TO can change the link. an event a mod deleted, ended or cancelled
// is left alone. nothing gets posted, and each event costs one start.gg request a run, or one every 6 hours while it's
// more than 2 days off
const SOON = 2 * DAY;
const FAR_OFF_EVERY = 6 * HOUR;
const isFresh = ({ startAt, checkedAt }, now) => startAt - now > SOON && now - (checkedAt ?? 0) < FAR_OFF_EVERY;
export async function syncDiscordEvents(guild, now = secondsNow()) {
  let changed = false;
  for (const [id, saved] of Object.entries(state.discordEvents)) {
    if (saved.startAt && saved.startAt < now - EVENT_KEPT_DAYS * DAY) {
      delete state.discordEvents[id];
      changed = true;
    }
  }
  const due = Object.entries(state.discordEvents).filter(([, saved]) => stillUp(saved, now));
  if (due.length && !cantMakeEvents(guild)) {
    // a failed list keeps the prunes above but leaves the syncs for next time
    let events;
    try {
      events = await guild.scheduledEvents.fetch();
    } catch (err) {
      console.error('listing discord events failed:', err.message);
      if (changed) save();
      return;
    }
    for (const [id, saved] of due) {
      try {
        const event = events.get(saved.eventId);
        // deleted by a mod, ended or cancelled in discord. a deleted one stays deleted
        const status = event?.status ?? GuildScheduledEventStatus.Scheduled;
        if (!event || ![GuildScheduledEventStatus.Scheduled, GuildScheduledEventStatus.Active].includes(status)) {
          saved.gone = true;
          changed = true;
          continue;
        }
        if (isFresh(saved, now)) continue;
        const found = await getRegistrationById(id);
        if (saved.startAt - now > SOON) {
          saved.checkedAt = now;
          changed = true;
        }
        if (!found) {
          await cancelEvent(guild, event);
          saved.gone = true;
          changed = true;
          continue;
        }
        const fields = eventFields(found);
        const key = syncKey(fields, coverUrl(found));
        if (key === saved.synced) continue;
        // going on, or moved to a time that's already past. discord won't take a start time in the past
        if (!(found.startAt > now) || status === GuildScheduledEventStatus.Active) {
          await guild.scheduledEvents.edit(event, { description: fields.description, entityMetadata: fields.entityMetadata });
          Object.assign(saved, { endAt: eventEnd(found), synced: key });
          changed = true;
          continue;
        }
        // a cover that won't download still gets the text edits. the saved key keeps no cover, so the next
        // run tries the image again
        const cover = await coverImage(found);
        await guild.scheduledEvents.edit(event, cover.image ? { ...fields, image: cover.image } : fields);
        Object.assign(saved, { slug: found.slug, startAt: found.startAt, endAt: eventEnd(found), synced: syncKey(fields, cover.url) });
        changed = true;
      } catch (err) {
        console.error(`syncing the discord event for tournament ${id} failed:`, err.message);
      }
    }
  }
  if (changed) save();
}
