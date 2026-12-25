import crypto from 'node:crypto';
import { save, state } from '../store.js';
import * as startgg from '../startgg/index.js';
import { serverAccounts } from '../accounts.js';
import { TRACK_LIMITS, isTooBig, trackingRoom } from '../message-settings.js';
import { keptPromises } from '../commands/lookup-cache.js';
import { tournamentSlug } from '../commands/registration.js';
import { newTracked } from '../tracker/index.js';
import { SUPPORT } from './guard.js';

// tracking everyone at a tournament or in the server at once: a preview first, then the same people get added. the browser
// only sends back the preview's token, never who's in it

const PREVIEW_MS = 5 * 60_000;
const previews = new Map();

// a big tournament is many requests, so pressing Preview again within a couple of minutes, or from a second tab,
// reuses the first lookup
const lookups = keptPromises(2, 20);
// each server's lookup that's still going, so one can't have several big ones at once
const looking = new Map();

async function serverPeople(guild) {
  return { profiles: await serverAccounts(guild), total: guild.memberCount, name: guild.name };
}

async function tournamentPeople(slug) {
  const found = await startgg.getRegistration(slug);
  if (!found) return { error: 'Tournament not found on start.gg.' };
  if (isTooBig(found.numAttendees)) return { error: `That one has more than ${TRACK_LIMITS.entrants} people, the most this server can add from. Ask for more in the support server: ${SUPPORT}` };
  const participants = await startgg.getParticipants(found.id);
  if (startgg.attendeesHidden(found, participants)) return { error: 'The tournament has hidden its registration list.' };
  const ids = new Set(participants.map((player) => player.userId).filter(Boolean).map(String));
  return { profiles: await startgg.getProfiles([...ids]), total: participants.length, name: found.name };
}

export async function previewTracking({ source, tournament }, guildId, guild) {
  if (!guild) return { error: 'Wait for the bot to connect to this server.' };
  if (source !== 'server' && source !== 'tournament') return { error: 'Pick a tournament or this server.' };
  const slug = source === 'tournament' ? tournamentSlug(String(tournament ?? '').trim()) : '';
  if (source === 'tournament' && !/^[\w-]+$/.test(slug)) return { error: 'Paste a start.gg tournament link or slug.' };
  const key = `${guildId} ${source} ${slug}`;
  if ((looking.get(guildId) ?? key) !== key) return { error: 'This server\'s last preview is still loading. Try again once it\'s done.' };
  looking.set(guildId, key);
  const look = () => (source === 'server' ? serverPeople(guild) : tournamentPeople(slug));
  const { profiles, total, name, error } = await lookups(key, () => startgg.asCommand(look, undefined, guildId)).finally(() => looking.delete(guildId));
  if (error) return { error };

  const matched = profiles.filter(([, player]) => player?.userId && player.playerId && player.slug && player.tag);
  const players = matched.filter(([userId]) => !state.players[userId]);
  const token = crypto.randomUUID();
  previews.set(guildId, { token, players, until: Date.now() + PREVIEW_MS });
  const tags = players.slice(0, 10).map(([, player]) => player.tag);
  // fits is how many of them the server still has room for
  const fits = Math.min(players.length, trackingRoom('players'));
  return { token, name, total, matched: matched.length, adding: players.length, fits, tags };
}

export function trackPlayers({ token }, guildId) {
  const preview = previews.get(guildId);
  if (!preview || preview.token !== token || Date.now() > preview.until) return { error: 'Preview the players again before adding them.' };
  previews.delete(guildId);
  // someone can get tracked between the preview and the press
  const added = preview.players.filter(([userId]) => !state.players[userId]).slice(0, trackingRoom('players'));
  for (const [userId, player] of added) state.players[userId] = newTracked(player);
  if (added.length) save();
  return { added: added.length };
}
