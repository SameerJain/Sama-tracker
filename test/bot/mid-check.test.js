import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { beforeEach } from 'node:test';
import { Collection } from 'discord.js';
import { stateDir } from '../helpers/bot.js';
import { mockApi } from '../helpers/startgg.js';
import { ensureDiscordEvent } from '../../src/discord-events.js';
import { flushSave, state } from '../../src/store.js';
import * as tracker from '../../src/tracker/index.js';
import { trackTournament, trackedLive } from '../../src/tracker/saved-tournament.js';

// something changes while a check is partway through: a TO stops a tournament, the owner stops the bot, a send or an edit
// fails, or the same thing gets asked for twice

const now = () => Math.floor(Date.now() / 1000);
const HOUR = 3600;
const tracked = () => ({ by: 'manual', at: 0 });
const singles = { id: 501, name: 'Singles', slug: 'tournament/local/event/singles', state: 'COMPLETED', numEntrants: 32 };
const doubles = { id: 502, name: 'Doubles', slug: 'tournament/local/event/doubles', state: 'ACTIVE', numEntrants: 12 };
const entry = (userId, more = {}) => ({
  userId, eventId: 501, event: 'Singles', eventSlug: singles.slug, entrants: 32, started: true, done: true, placement: 5, final: true, ...more,
});
const local = (more = {}) => ({ id: 5, name: 'Local', slug: 'tournament/local', startAt: now() - 2 * HOUR, endAt: now() + HOUR, entries: [], userIds: [], ...more });
const registration = (more = {}) => ({
  id: 5, name: 'Local', slug: 'tournament/local', startAt: now() + 24 * HOUR, endAt: now() + 30 * HOUR, isRegistrationOpen: true, images: [], events: [], ...more,
});
const topEight = () => ({ e501: { state: 'COMPLETED', standings: { nodes: [{ placement: 1, isFinal: true, entrant: { name: 'Champ' } }] } } });

// fails says which send, counting from 1, or which edited message discord turns down
function fakeChannel({ fails = () => false } = {}) {
  const channel = { tries: 0, sent: [], edits: [] };
  channel.send = async (payload) => {
    channel.tries += 1;
    if (fails(channel.tries)) throw new Error('discord hiccup');
    channel.sent.push(payload);
    return { id: `m${channel.sent.length}`, channelId: 'c1' };
  };
  const messages = {
    fetch: async (id) => ({ id, embeds: [{ data: {}, toJSON: () => ({ title: 'Tournament starting' }) }] }),
    edit: async (id, payload) => {
      if (fails(id)) throw Object.assign(new Error('Missing Access'), { code: 50001 });
      channel.edits.push([id, payload]);
    },
  };
  channel.client = { channels: { fetch: async () => ({ messages }) } };
  return channel;
}

const onDisk = () => JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8'));

beforeEach((t) => {
  t.mock?.method(console, 'error', () => {});
  Object.assign(state, {
    players: { 1: { userId: 1, playerId: 10, tag: 'Active', slug: 'user/active' } },
    tournaments: {}, messages: {}, accounts: {}, resultPosts: [], callPosts: [], called: [], callPings: [], discordEvents: {},
    regPings: [], regDmPings: [], startDmPings: [], dmsSent: [], emergency: { killed: false, awaiting: null, at: null },
  });
});

test('a tournament tracked after the only event a tracked player entered is over still gets its other events\' posts', async () => {
  mockApi(() => ({}));
  const tournament = local({ entries: [entry(1)], userIds: [1] });
  state.tournaments[5] = tournament;
  const channel = fakeChannel();
  await tracker.postResults(tournament, channel);
  assert.ok(tournament.doneAt, 'over as far as the one player goes');

  trackTournament(tournament, 'manual');
  tournament.events = [singles, doubles];
  await tracker.postResults(tournament, channel);
  assert.equal(tournament.doneAt, undefined, 'doubles is still going');
  for (const kind of ['sets', 'calls', 'next']) assert.deepEqual(trackedLive(kind), [tournament], kind);

  tournament.lastCheck = now();
  doubles.state = 'COMPLETED';
  state.messages = { top8: false };
  await tracker.postResults(tournament, channel);
  doubles.state = 'ACTIVE';
  assert.ok(tournament.doneAt && tournament.resultsPosted);
});
