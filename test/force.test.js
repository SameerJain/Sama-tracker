import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { node, playedThisWeek } from './fixtures.js';

const directory = mkdtempSync(join(tmpdir(), 'sama-force-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.MULTI_GUILD;
process.env.MASTER_KEY = 'test-key';
process.env.STARTGG_TOKEN = 'fake-token';
process.env.GUILD_ID = 'guild-1';

const { state } = await import('../src/store.js');
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);
const master = await import('../src/master.js');
const { forcePost } = await import('../src/master/force.js');
const { weeklyPeriod } = await import('../src/reports.js');

const OWNER = '300000000000000001';
const MEMBER = '300000000000000002';
const TEXT = '100000000000000001';
const ROLE = '200000000000000001';
const nowSec = Math.floor(Date.now() / 1000);

// the most recently ended week, the way force finds it, so the weekly fake set lands inside it
let week;
for (let back = 0; back <= 8 * 24 && !week; back++) week = weeklyPeriod(nowSec - back * 3600, {});
const weeklyNode = { ...node('301', week.until - 3600), state: 3 };
let weekLookups = 0;
let liveSetNodes = [{ ...node('201', nowSec - 120), state: 3 }];
const byId = {
  101: { ...node('101', nowSec - 60), state: 2, stream: { streamName: 'Twitch', streamSource: 'TWITCH' } },
  102: { ...node('102', null), state: 6, updatedAt: nowSec - 60, station: { number: 3 } },
  103: { ...node('103', null), state: 6, updatedAt: nowSec - 60 },
};
const registration = {
  id: 7, name: 'Local', slug: 'tournament/local', startAt: nowSec + 86400, endAt: nowSec + 86400 + 3600,
  registrationClosesAt: nowSec + 43200, isRegistrationOpen: true, numAttendees: 0, city: 'Buffalo', addrState: 'NY',
  venueName: 'Hall', venueAddress: '1 Main St', isOnline: false, images: [],
  events: [{ id: 42, name: 'Singles', slug: 'tournament/local/event/singles' }], streams: [],
};

let espnFinals = true;
let espnDetailsOk = true;
const espnEvent = {
  id: 'game1', date: new Date((nowSec - 3600) * 1000).toISOString(), week: { text: 'Week 1' },
  competitions: [{
    status: { type: { completed: true, shortDetail: 'Final' } },
    competitors: [
      { team: { abbreviation: 'BUF' }, score: { displayValue: '27' }, winner: true, record: [{ type: 'total', displayValue: '1-0' }] },
      { team: { abbreviation: 'KC', logos: [{ href: 'https://img.example/kc.png' }] }, score: { displayValue: '20' }, record: [{ type: 'total', displayValue: '0-1' }] },
    ],
    venue: { fullName: 'Highmark Stadium' }, attendance: 1000, links: [],
  }],
};

function respond(query) {
  if (query.includes('standings(query:')) {
    const out = {};
    for (const [, id] of query.matchAll(/e(\d+): event/g)) {
      out[`e${id}`] = { state: 'COMPLETED', standings: { nodes: [1, 2].map((placement) => ({ placement, isFinal: true, entrant: { name: placement === 1 ? 'Winner' : 'Runner-up' } })) } };
    }
    return out;
  }
  if (query.includes('participants(')) return { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: [] } } };
  if (query.includes('sets(perPage: 1')) return playedThisWeek(query, [10]);
  if (query.includes('user(id:')) return { user: { events: { pageInfo: { totalPages: 1 }, nodes: [] } } };
  if (/s\d+: set\(/.test(query)) {
    const out = {};
    for (const [, id] of query.matchAll(/s(\d+): set\(/g)) out[`s${id}`] = byId[id] ?? null;
    return out;
  }
  if (query.includes('tournament(slug:') || query.includes('tournament(id:')) return { tournament: registration };
  if (query.includes('player(id: $id)') && query.includes('pageInfo')) {
    weekLookups++;
    return { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [weeklyNode] } } };
  }
  if (/p\d+: player/.test(query)) {
    const out = {};
    for (const [, id] of query.matchAll(/p(\d+): player/g)) out[`p${id}`] = { sets: { nodes: liveSetNodes } };
    return out;
  }
  return {};
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const text = String(url);
  if (text.includes('site.web.api.espn.com')) {
    if (text.includes('/summary')) {
      if (!espnDetailsOk) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, json: async () => ({ header: { competitions: [{ competitors: [{ team: { abbreviation: 'BUF' }, linescores: [{ displayValue: '7' }] }] }] }, boxscore: { teams: [{ team: { abbreviation: 'BUF' }, statistics: [{ name: 'totalYards', displayValue: '300' }, { name: 'turnovers', displayValue: '1' }] }] } }) };
    }
    return { ok: true, json: async () => ({ events: espnFinals ? [espnEvent] : [] }) };
  }
  if (!text.includes('api.start.gg')) return { ok: true, arrayBuffer: async () => new ArrayBuffer(4), json: async () => ({}) };
  const { query } = JSON.parse(opts.body);
  return { ok: true, json: async () => ({ data: respond(query) }) };
};
after(() => { globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });

const sent = [];
const createdEvents = [];
const everything = { has: () => true, missing: () => [] };
const guild = {
  id: 'guild-1', name: 'Buffalo Smash',
  channels: { cache: new Map() },
  roles: { cache: new Map([[ROLE, { id: ROLE, name: 'Reg Reminders' }]]) },
  members: { cache: new Map(), fetch: async (id) => ({ id }) },
  scheduledEvents: {
    fetch: async () => new Map([['event-1', { id: 'event-1', status: 1, description: 'made', url: 'https://discord.com/events/g/event-1' }]]),
    create: async (options) => { createdEvents.push(options); return { id: 'event-1', url: 'https://discord.com/events/g/event-1' }; },
  },
};
const channel = {
  id: TEXT, name: 'bot', type: 0, guild, isTextBased: () => true, isThread: () => false, permissionsFor: () => everything,
  send: async (payload) => {
    sent.push(payload);
    const message = { id: `m${sent.length}`, channelId: TEXT, edit: async () => message, delete: async () => {} };
    return message;
  },
};
guild.channels.cache.set(TEXT, channel);
const client = {
  guilds: { cache: new Map([['guild-1', guild]]) },
  users: { fetch: async (id) => ({ id, username: `u${id}` }) },
  application: { owner: { id: OWNER } },
  user: { id: 'bot', displayAvatarURL: () => 'https://cdn.example/avatar.png' },
  channels: { cache: guild.channels.cache },
};
master.setMasterClient(client);

const entry = { userId: 1, event: 'Singles', eventSlug: 'tournament/local/event/singles', eventId: 42, entrants: 32, started: true, final: true, done: true, placement: 1, seed: 9 };
const finished = {
  id: 7, name: 'Local', slug: 'tournament/local', startAt: nowSec - 7200, endAt: nowSec - 3600,
  tracked: { by: 'manual', at: 0 }, resultsPosted: true, entries: [entry],
  events: [{ id: 42, name: 'Singles', slug: 'tournament/local/event/singles', numEntrants: 32, state: 'COMPLETED' }],
};
const upcomingTracked = {
  id: 7, name: 'Local', slug: 'tournament/local', startAt: nowSec + 86400, endAt: nowSec + 90000,
  tracked: { by: 'manual', at: 0 }, reminder: { next: 0, deadline: nowSec + 43200 }, entries: [entry],
};

function reset() {
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Active', slug: 'user/active', discordId: MEMBER } };
  state.links = {};
  state.slippi = {};
  state.tournaments = {};
  state.streamed = [];
  state.streamPings = [];
  state.streamPinged = [];
  state.called = [];
  state.callPings = [];
  state.callPosts = [];
  state.nextPosts = [];
  state.nextPings = [];
  state.nextPosted = [];
  state.posted = [];
  state.regPings = [];
  state.regRole = null;
  state.savedList = { name: 'Crew list', userIds: [1], posts: [] };
  state.discordEvents = {};
  state.weeklyUpcoming = null;
  state.weeklyRecap = null;
  state.weeklyResults = null;
  state.savedWeekly = null;
  state.billsSent = [];
  state.sabresSent = [];
  state.billsPosted = [];
  state.sabresPosted = [];
  state.deploy = null;
  state.channelId = TEXT;
  state.buttons = [];
  state.threads = {};
  state.messages = {};
  state.funQueue = {};
  liveSetNodes = [{ ...node('201', nowSec - 120), state: 3 }];
  espnFinals = true;
  espnDetailsOk = true;
  registration.isRegistrationOpen = true;
  guild.roles.cache = new Map([[ROLE, { id: ROLE, name: 'Reg Reminders' }]]);
  guild.scheduledEvents = {
    fetch: async () => new Map([['event-1', { id: 'event-1', status: 1, description: 'made', url: 'https://discord.com/events/g/event-1' }]]),
    create: async (options) => { createdEvents.push(options); return { id: 'event-1', url: 'https://discord.com/events/g/event-1' }; },
  };
  sent.length = 0;
  createdEvents.length = 0;
}

const force = (type) => master.masterAction('guild-1', 'force', { type });
const titles = () => sent.map((payload) => payload.embeds?.[0]?.data?.title ?? '');

test('force with nothing saved says so for every kind, and an unknown kind never reaches them', async () => {
  reset();
  state.players = {};
  espnFinals = false;
  for (const type of ['sets', 'streams', 'calls', 'next', 'starting', 'placements', 'saved_results', 'top8', 'registration', 'events', 'slippi', 'recap', 'weekly_results', 'saved_weekly', 'upcoming', 'bills', 'sabres', 'updates', 'archive_updates']) {
    assert.match((await force(type)).error, /Nothing to post\. \S/, type);
  }
  assert.equal(sent.length, 0);
  await assert.rejects(forcePost('nope', guild, channel), /unknown post nope/);
  master.setMasterClient(null);
  try {
    assert.match((await force('sets')).error, /connect/);
  } finally {
    master.setMasterClient(client);
  }
});

test('force sets reposts the latest finished set, and says so when there is none', async () => {
  reset();
  const out = await force('sets');
  assert.equal(out.ok, true);
  assert.equal(out.sent, 1);
  assert.match(titles()[0], /Set result/);
  assert.deepEqual(state.posted, []);
  liveSetNodes = [];
  assert.match((await force('sets')).error, /Nothing to post\. \S/);
});

test('force streams, calls and next repost their last card with its pings', async () => {
  reset();
  state.streamed = ['101'];
  state.streamPings = [MEMBER];
  assert.equal((await force('streams')).sent, 1);
  assert.match(sent[0].content, new RegExp(`<@${MEMBER}>`));
  state.streamed = ['999'];
  assert.match((await force('streams')).error, /Nothing to post\. \S/);

  reset();
  state.callPosts = [{ setId: '102', discordIds: [MEMBER], text: "You're up - Station 3" }];
  assert.equal((await force('calls')).sent, 1);
  assert.match(sent[0].content, /You're up - Station 3/);
  reset();
  state.called = ['102'];
  state.callPings = [MEMBER];
  assert.equal((await force('calls')).sent, 1);
  assert.match(sent[0].content, new RegExp(`<@${MEMBER}>`));
  reset();
  state.called = ['999'];
  state.callPings = [MEMBER];
  assert.equal((await force('calls')).sent, 1);
  assert.equal(sent[0].content, undefined, 'a set that is over pings nobody');

  reset();
  state.nextPosts = [{ setId: '103', discordIds: [MEMBER] }];
  assert.equal((await force('next')).sent, 1);
  assert.match(sent[0].content, /Next opponent/);
  reset();
  // its card isn't followed anymore, but the pairing is still remembered
  state.nextPosted = ['103:10:20'];
  assert.equal((await force('next')).sent, 1);
  assert.match(titles()[0], /Next opponent/);
});

test('force has something to send for a post that has always been off', async () => {
  reset();
  state.messages = Object.fromEntries(Object.keys(master.masterSnapshot().switches).map((type) => [type, false]));
  // nothing this week, so it looks further back
  const old = { ...node('202', nowSec - 30 * 86400), state: 3, stream: { streamName: 'Twitch', streamSource: 'TWITCH' } };
  const windows = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const since = JSON.parse(opts?.body ?? '{}').variables?.filters?.updatedAfter;
    if (since) {
      windows.push(Math.round((nowSec - since) / 86400));
      liveSetNodes = since < nowSec - 30 * 86400 ? [old, { ...old, id: '203', completedAt: nowSec - 40 * 86400, stream: null }] : [];
    }
    return realFetch(url, opts);
  };
  state.callPings = [MEMBER];
  state.streamPings = [MEMBER];
  try {
    for (const type of ['sets', 'streams', 'calls', 'next']) assert.equal((await force(type)).sent, 1, type);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(windows.slice(0, 2), [7, 90]);
  assert.deepEqual(titles().map((title) => title.split(' · ')[0].replace(/^Set result.*/, 'Set result')), ['Set result', 'Stream alert', 'Match call', 'Next opponent']);
  assert.ok(sent.every(({ content }) => !content?.includes('<@')), 'nobody gets pinged about an old set');

  state.tournaments = { 7: { ...finished, resultsPosted: false } };
  assert.equal((await force('starting')).sent, 1);
  state.slippi = { u1: { uid: 'u1', name: 'Crew', code: 'CREW#1', rank: 'Gold 2', peak: 'Platinum 1', rating: 1600, wins: 10, losses: 5, updates: 15, checkedAt: nowSec, characters: [], seasons: [] } };
  assert.equal((await force('slippi')).sent, 1);
  // one a player entered that nobody tracks
  state.tournaments = { 7: { ...upcomingTracked, tracked: null, reminder: null } };
  assert.equal((await force('registration')).sent, 1);
});

test('pressing force again while it is still looking waits on the same post, and the page can ask how far it is', async () => {
  reset();
  assert.deepEqual(await master.masterAction('guild-1', 'force-progress', { type: 'sets' }), { ok: true });
  const both = [force('sets'), force('sets')];
  await new Promise((resolve) => setImmediate(resolve));
  const { sent: asked, waiting } = await master.masterAction('guild-1', 'force-progress', { type: 'sets' });
  assert.equal(asked + waiting, 1);
  assert.deepEqual((await Promise.all(both)).map((each) => each.sent), [1, 1]);
  assert.equal(sent.length, 1);
});

test('force starting, placements, saved standings and the top 8 repost the last tournament', async () => {
  reset();
  state.tournaments = { 7: { ...finished, resultsPosted: false, rollCallPosted: true } };
  assert.equal((await force('starting')).sent, 1);
  assert.match(titles()[0], /Tournament starting/);

  reset();
  state.tournaments = { 7: finished };
  assert.equal((await force('placements')).sent, 1);
  assert.match(sent[0].embeds[0].data.description, /Active/);
  state.savedList = { name: 'Crew list', userIds: [1], posts: ['placements'] };
  sent.length = 0;
  assert.equal((await force('placements')).sent, 1);
  assert.equal((await force('saved_results')).sent, 1);
  assert.match(sent.at(-1).embeds[0].data.description, /Active/);
  state.savedList = { name: 'Crew list', userIds: [], posts: [] };
  assert.match((await force('saved_results')).error, /Nothing to post\. \S/);
  assert.equal((await force('top8')).sent, 1);
  assert.match(titles().at(-1), /Top 8/);
  assert.match(sent.at(-1).embeds[0].data.description, /Winner/);
  state.tournaments = { 7: { ...finished, events: [], entries: [{ ...entry, eventId: null }] } };
  sent.length = 0;
  assert.match((await force('top8')).error, /Nothing to post\. \S/);
});

test('force registration sends the next reminder the way the scheduled one would, without advancing it', async () => {
  reset();
  state.tournaments = { 7: upcomingTracked };
  state.regRole = ROLE;
  assert.equal((await force('registration')).sent, 1);
  assert.match(sent[0].content, new RegExp(`<@&${ROLE}> registration reminder`));
  assert.equal(state.tournaments[7].reminder.next, 0);

  reset();
  state.tournaments = { 7: upcomingTracked };
  guild.roles.cache = new Map();
  state.regPings = [MEMBER];
  assert.equal((await force('registration')).sent, 1);
  assert.match(sent[0].content, new RegExp(`<@${MEMBER}>`));

  reset();
  state.tournaments = { 7: upcomingTracked };
  assert.equal((await force('registration')).sent, 1);
  assert.deepEqual(sent[0].allowedMentions, { parse: [] });

  reset();
  state.tournaments = { 7: upcomingTracked };
  registration.isRegistrationOpen = false;
  assert.match((await force('registration')).error, /Nothing to post\. \S/);
});

test('force events makes the missing Discord events, logs the ones it cannot, and refuses without permission', async () => {
  reset();
  state.tournaments = { 7: upcomingTracked, 8: { ...upcomingTracked, id: 8 } };
  let tries = 0;
  guild.scheduledEvents.create = async (options) => {
    tries++;
    if (tries === 1) {
      const err = new Error('missing access');
      err.code = 50013;
      throw err;
    }
    createdEvents.push(options);
    return { id: 'event-1', url: 'https://discord.com/events/g/event-1' };
  };
  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  try {
    assert.equal((await force('events')).sent, 1);
  } finally {
    console.error = originalError;
  }
  assert.equal(createdEvents.length, 1);
  assert.match(logged.join('\n'), /Manage Events permission/);

  reset();
  state.tournaments = { 7: upcomingTracked };
  const scheduled = guild.scheduledEvents;
  guild.scheduledEvents = undefined;
  try {
    assert.match((await force('events')).error, /Couldn't make a Discord event/);
  } finally {
    guild.scheduledEvents = scheduled;
  }
});

test('force slippi reposts the last peak rank change', async () => {
  reset();
  state.slippi = { u1: { uid: 'u1', name: 'Crew', code: 'CREW#1', rank: 'Gold 2', peak: 'Gold 2', rating: 1600, wins: 10, losses: 5, updates: 15, checkedAt: nowSec, characters: [], seasons: [] } };
  assert.equal((await force('slippi')).sent, 1);
  assert.match(titles()[0], /Slippi rank change/);
  assert.equal(sent[0].files.length, 1);
});

test('force recap, the weekly standings and upcoming repost their week and mark it sent', async () => {
  reset();
  weekLookups = 0;
  assert.equal((await force('recap')).sent, 1);
  assert.match(titles()[0], /Weekly recap/);
  assert.equal(state.weeklyRecap.until, week.until);
  assert.equal(state.weeklyRecap.done, true);
  assert.equal((await force('weekly_results')).sent, 1);
  assert.match(titles().at(-1), /Weekly standings · Tracked players/);
  assert.equal((await force('saved_weekly')).sent, 1);
  assert.match(titles().at(-1), /Weekly standings · Crew list/);
  assert.equal(weekLookups, 1, 'the three cover the same player, so they share one lookup');

  reset();
  state.tournaments = { 9: { id: 9, name: 'Soon', slug: 'tournament/soon', startAt: nowSec + 300, endAt: nowSec + 3600, entries: [{ userId: 1 }] } };
  assert.equal((await force('upcoming')).sent, 1);
  assert.match(titles()[0], /Upcoming this week/);
  assert.equal(state.weeklyUpcoming.until, week.until);
});

test('force bills and sabres repost the latest final, marks it sent, and survives missing details', async () => {
  reset();
  assert.equal((await force('bills')).sent, 1);
  assert.match(titles()[0], /Bills/);
  assert.deepEqual(state.billsSent, ['game1']);
  espnDetailsOk = false;
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal((await force('sabres')).sent, 1);
  } finally {
    console.error = originalError;
  }
  assert.match(titles().at(-1), /Sabres/);
  assert.deepEqual(state.sabresSent, ['game1']);
});

test('force updates reposts the deploy card', async () => {
  reset();
  state.deploy = { id: 'dep1', at: nowSec, message: 'A change' };
  for (const type of ['updates', 'archive_updates']) assert.equal((await force(type)).sent, 1);
  assert.ok(sent.every((post) => post.embeds.length));
});
