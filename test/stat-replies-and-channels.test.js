import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { mockApi } from './fixtures.js';

const directory = mkdtempSync(join(tmpdir(), 'sama-stat-channels-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;

const { state } = await import('../src/store.js');
const { commands, handleCommand, handleButton } = await import('../src/commands/index.js');
const { areaChannel, dropAreaChannels, postStartNotice, checkTournaments, checkRegReminders, stopTracking, setBotClient } = await import('../src/tracker.js');
const { setChannel, inChannel } = await import('../src/tracker/shared.js');
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);
const originalFetch = globalThis.fetch;
after(() => {
  stopTracking();
  globalThis.fetch = originalFetch;
  rmSync(directory, { recursive: true, force: true });
});

function fakeChannel(id, { text = true, denied = [], noThreads = false } = {}) {
  const sent = [];
  return {
    id, name: id, sent,
    isTextBased: () => text,
    isThread: () => false,
    threads: noThreads ? undefined : {},
    client: { user: { id: 'bot' } },
    permissionsFor: () => ({
      has: (flag) => !denied.some((name) => PermissionFlagsBits[name] === flag),
      missing: (needed) => Object.keys(PermissionFlagsBits).filter((name) => denied.includes(name) && needed.includes(PermissionFlagsBits[name])),
    }),
    send: async (payload) => { sent.push(payload); return { id: `m-${sent.length}`, channelId: id }; },
  };
}

function makeInteraction(commandName, { subcommand = null, values = {}, channelId = 'posts', parentId = null, allowed = true, guildId = 'g1', targetUser = null } = {}) {
  const calls = [];
  const interaction = {
    id: `i-${Math.random()}`,
    commandName,
    guildId,
    guild: guildId ? { id: guildId, roles: { cache: Object.assign(new Map(), { find: () => null }) } } : null,
    channelId,
    channel: parentId ? { isThread: () => true, parentId } : { isThread: () => false },
    user: { id: 'crew-discord', username: 'Crew', displayName: 'Crew' },
    targetUser,
    targetMember: targetUser ? { displayName: targetUser.displayName } : null,
    member: { displayName: 'Crew', displayAvatarURL: () => 'https://cdn.example/crew.png', roles: { cache: new Map() } },
    memberPermissions: { has: (permission) => allowed && permission === PermissionFlagsBits.ManageGuild },
    appPermissions: { has: () => false },
    client: { user: { id: 'bot', displayAvatarURL: () => 'https://cdn.example/bot.png' } },
    deferred: false, replied: false, ephemeral: false, createdTimestamp: Date.now(),
    calls,
    options: {
      getSubcommandGroup: () => null,
      getSubcommand: () => subcommand,
      getString: (name) => (typeof values[name] === 'string' ? values[name] : null),
      getBoolean: (name) => (typeof values[name] === 'boolean' ? values[name] : null),
      getInteger: (name) => (typeof values[name] === 'number' ? values[name] : null),
      getChannel: (name) => (values[name] && typeof values[name] === 'object' ? values[name] : null),
      getUser: () => null,
      getMember: () => null,
    },
    deferReply: async (opts) => { calls.push(['defer', opts ?? {}]); interaction.deferred = true; if (opts?.flags === MessageFlags.Ephemeral) interaction.ephemeral = true; },
    reply: async (payload) => { calls.push(['reply', payload]); interaction.replied = true; if (payload?.flags === MessageFlags.Ephemeral) interaction.ephemeral = true; },
    editReply: async (payload) => { calls.push(['edit', payload]); },
    followUp: async (payload) => { calls.push(['followUp', payload]); },
    deleteReply: async () => { calls.push(['delete']); },
  };
  return interaction;
}

function setupPlayersAndApi() {
  state.channelId = 'posts';
  state.channels = {};
  state.messages = {};
  state.players = {
    1: { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew', discordId: 'crew-discord' },
    2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', discordId: 'rival-discord' },
  };
  state.links = {};
  state.tournaments = {};
  mockApi(({ query }) => {
    if (query.includes('user(slug')) {
      return {
        user: {
          id: 1, slug: 'user/crew', images: [], player: { id: 10, gamerTag: 'Crew' },
          authorizations: [{ type: 'DISCORD', externalId: 'crew-discord' }],
        },
      };
    }
    if (query.includes('standings') || query.includes('sets(') || query.includes('events(')) {
      return {
        player: {
          id: 10, gamerTag: 'Crew', user: { id: 1, slug: 'user/crew', images: [], authorizations: [{ type: 'DISCORD', externalId: 'crew-discord' }] },
          sets: { pageInfo: { totalPages: 1 }, nodes: [] },
        },
        user: {
          id: 1, slug: 'user/crew', events: { pageInfo: { totalPages: 1 }, nodes: [] },
          tournaments: { nodes: [] },
        },
      };
    }
    return {};
  });
}

test('private:True option exists on the eight configurable stat commands, not on /scout or /run', () => {
  for (const name of ['stats', 'h2h', 'predict', 'progress', 'doubles', 'characters', 'recent', 'profile']) {
    const command = commands.find((each) => each.name === name);
    assert.ok(command.options.some((opt) => opt.name === 'private' && opt.type === 5), `${name} missing private option`);
  }
  for (const name of ['scout', 'run']) {
    const command = commands.find((each) => each.name === name);
    assert.ok(!command.options.some((opt) => opt.name === 'private'), `${name} should not have private option`);
  }
});

test('stat_replies controls both, private and public modes, while /scout, /run and Scout them stay always private', async () => {
  setupPlayersAndApi();
  // default mode is both: public without flag, private with private:True
  let run = makeInteraction('profile', { values: { player: '1' } });
  await handleCommand(run);
  assert.equal(run.calls.find(([kind]) => kind === 'defer')[1].flags, undefined);

  run = makeInteraction('profile', { values: { player: '1', private: true } });
  await handleCommand(run);
  assert.equal(run.calls.find(([kind]) => kind === 'defer')[1].flags, MessageFlags.Ephemeral);

  // early validation replies on private stat commands also stay ephemeral through the dispatcher wrapper
  run = makeInteraction('profile', { values: { player: 'nobody', private: true } });
  await handleCommand(run);
  assert.equal(run.calls.find(([kind]) => kind === 'reply')[1].flags, MessageFlags.Ephemeral);

  // /t-o feature-select sets stat_replies, validates bad values, and enforces TO check
  let cfg = makeInteraction('t-o', { subcommand: 'feature-select', values: { stat_replies: 'bogus' } });
  await handleCommand(cfg);
  assert.match(cfg.calls[0][1].content, /Pick both, private or public/);

  cfg = makeInteraction('t-o', { subcommand: 'feature-select', values: { stat_replies: 'private' }, allowed: false });
  await handleCommand(cfg);
  assert.match(cfg.calls[0][1].content, /Only TOs/);

  cfg = makeInteraction('t-o', { subcommand: 'feature-select', values: { stat_replies: 'private', group: 'fun', on: false } });
  await handleCommand(cfg);
  assert.equal(state.messages.statReplies, 'private');
  assert.deepEqual(state.messages.commandsOff, ['fun']);
  assert.match(cfg.calls[0][1].content, /Stat answers set to \*\*Always private\*\*/);
  assert.match(cfg.calls[0][1].content, /Who sees stat answers:\*\* Always private/);

  // private mode makes /profile private even without private:True
  run = makeInteraction('profile', { values: { player: '1' } });
  await handleCommand(run);
  assert.equal(run.calls.find(([kind]) => kind === 'defer')[1].flags, MessageFlags.Ephemeral);

  // public mode makes /profile public even with private:True
  cfg = makeInteraction('t-o', { subcommand: 'feature-select', values: { stat_replies: 'public' } });
  await handleCommand(cfg);
  assert.equal(state.messages.statReplies, 'public');

  run = makeInteraction('profile', { values: { player: '1', private: true } });
  await handleCommand(run);
  assert.equal(run.calls.find(([kind]) => kind === 'defer')[1].flags, undefined);

  // /scout, /run and Scout them ALWAYS stay private even in public mode
  for (const [name, opts] of [
    ['scout', { values: { opponent: '2' } }],
    ['run', {}],
    ['Scout them', { targetUser: { id: 'rival-discord', bot: false, displayName: 'Rival' } }],
  ]) {
    const check = makeInteraction(name, opts);
    await handleCommand(check);
    const first = check.calls[0];
    assert.equal(first[1].flags, MessageFlags.Ephemeral, `${name} leaked public in public mode`);
  }
});

test('stat buttons stay private in Private mode and when pressed on a private message', async () => {
  setupPlayersAndApi();
  const makeButton = (customId, { ephemeral = false, channelId = 'posts' } = {}) => {
    const calls = [];
    const btn = {
      customId,
      channelId,
      guildId: 'g1',
      user: { id: 'crew-discord' },
      appPermissions: { has: () => false },
      channel: { isThread: () => false },
      message: { id: 'm1', content: '', embeds: [], components: [], flags: { has: (f) => ephemeral && f === MessageFlags.Ephemeral } },
      deferred: false, replied: false, ephemeral: false, createdTimestamp: Date.now(),
      isButton: () => true,
      calls,
      deferReply: async (opts) => { calls.push(['defer', opts ?? {}]); btn.deferred = true; },
      deferUpdate: async () => { calls.push(['deferUpdate']); btn.deferred = true; },
      reply: async (p) => { calls.push(['reply', p]); btn.replied = true; },
      editReply: async (p) => calls.push(['edit', p]),
      followUp: async (p) => calls.push(['followUp', p]),
    };
    return btn;
  };

  // Private mode turns a public card's Full report button into a private reply (not overwriting public)
  state.messages = { statReplies: 'private' };
  const moreInPrivate = makeButton('more:stats:crew::::');
  await handleButton(moreInPrivate);
  assert.equal(moreInPrivate.calls.find(([k]) => k === 'defer')[1].flags, MessageFlags.Ephemeral);

  // Private mode also turns a 'new' H2H button private
  const newInPrivate = makeButton('new:h2h:crew:rival:::');
  await handleButton(newInPrivate);
  assert.equal(newInPrivate.calls.find(([k]) => k === 'defer')[1].flags, MessageFlags.Ephemeral);

  // Public mode: a 'new' button on an ephemeral message STILL stays private
  state.messages = { statReplies: 'public' };
  const fromEphemeral = makeButton('new:h2h:crew:rival:::', { ephemeral: true });
  await handleButton(fromEphemeral);
  assert.equal(fromEphemeral.calls.find(([k]) => k === 'defer')[1].flags, MessageFlags.Ephemeral);

  // Public mode: a 'new' button in wrong channel points to #stats when stats channel is set
  state.channels = { stats: 'stats-ch' };
  const wrongBtn = makeButton('new:h2h:crew:rival:::', { channelId: 'posts' });
  await handleButton(wrongBtn);
  assert.match(wrongBtn.calls[0][1].content, /Use stat commands in <#stats-ch>/);
});

test('/t-o channels configures areas, validates permissions/conflicts, routes commands and background posts, and falls back safely', async () => {
  setupPlayersAndApi();
  // viewing defaults
  let run = makeInteraction('t-o', { subcommand: 'channels', allowed: false });
  await handleCommand(run);
  assert.match(run.calls[0][1].content, /Main posts channel:\*\* <#posts>/);
  assert.match(run.calls[0][1].content, /Tournament feed:\*\* Same as posts channel/);

  // when main channel isn't set yet
  state.channelId = null;
  run = makeInteraction('t-o', { subcommand: 'channels', allowed: false });
  await handleCommand(run);
  assert.match(run.calls[0][1].content, /Main posts channel:\*\* not set/);
  state.channelId = 'posts';

  // non-TO rejected on edits
  const feed = fakeChannel('feed-ch');
  run = makeInteraction('t-o', { subcommand: 'channels', values: { tournaments: feed }, allowed: false });
  await handleCommand(run);
  assert.match(run.calls[0][1].content, /Only TOs/);

  // conflict between channel and same:
  run = makeInteraction('t-o', { subcommand: 'channels', values: { tournaments: feed, same: 'tournaments' } });
  await handleCommand(run);
  assert.match(run.calls[0][1].content, /Pick either a channel or `same:`/);

  run = makeInteraction('t-o', { subcommand: 'channels', values: { tournaments: feed, same: 'all' } });
  await handleCommand(run);
  assert.match(run.calls[0][1].content, /Pick either a channel or `same:`/);

  // invalid same value
  run = makeInteraction('t-o', { subcommand: 'channels', values: { same: 'bogus' } });
  await handleCommand(run);
  assert.match(run.calls[0][1].content, /Pick an area or all/);

  // missing permission rejected
  const locked = fakeChannel('locked', { denied: ['SendMessages'] });
  run = makeInteraction('t-o', { subcommand: 'channels', values: { updates: locked } });
  await handleCommand(run);
  assert.match(run.calls[0][1].content, /I need Send Messages in <#locked>/);

  // setting all four areas, with thread-permission note on tournaments
  const feedNoThreads = fakeChannel('feed-ch', { denied: ['CreatePublicThreads'] });
  const updates = fakeChannel('updates-ch');
  const posts = fakeChannel('other-ch');
  const stats = fakeChannel('stats-ch');
  run = makeInteraction('t-o', { subcommand: 'channels', values: { tournaments: feedNoThreads, updates, posts, stats } });
  await handleCommand(run);
  assert.deepEqual(state.channels, { tournaments: 'feed-ch', updates: 'updates-ch', posts: 'other-ch', stats: 'stats-ch' });
  assert.match(run.calls[0][1].content, /Tournament feed:\*\* <#feed-ch>/);
  assert.match(run.calls[0][1].content, /Without Create Public Threads/);

  // stat commands work in #stats (and its thread), and point there from #posts
  let statInMain = makeInteraction('profile', { values: { player: '1' }, channelId: 'posts' });
  await handleCommand(statInMain);
  assert.match(statInMain.calls[0][1].content, /Use stat commands in <#stats-ch>/);

  let statInStats = makeInteraction('profile', { values: { player: '1' }, channelId: 'stats-ch' });
  await handleCommand(statInStats);
  assert.equal(statInStats.calls[0][0], 'defer');

  let statInThread = makeInteraction('profile', { values: { player: '1' }, channelId: 'thread-1', parentId: 'stats-ch' });
  await handleCommand(statInThread);
  assert.equal(statInThread.calls[0][0], 'defer');

  // non-stat commands still work in #posts
  let dataInMain = makeInteraction('buffalo-data', { channelId: 'posts' });
  await handleCommand(dataInMain);
  assert.equal(dataInMain.calls[0][0], 'reply');

  // /t-o channels works from anywhere
  let chAnywhere = makeInteraction('t-o', { subcommand: 'channels', channelId: 'random-ch' });
  await handleCommand(chAnywhere);
  assert.match(chAnywhere.calls[0][1].content, /Stat lookups:\*\* <#stats-ch>/);

  // picking the main posts channel clears that area override
  run = makeInteraction('t-o', { subcommand: 'channels', values: { stats: fakeChannel('posts') } });
  await handleCommand(run);
  assert.equal(state.channels.stats, undefined);

  // same:<area> clears one, same:all clears the rest
  run = makeInteraction('t-o', { subcommand: 'channels', values: { same: 'posts' } });
  await handleCommand(run);
  assert.equal(state.channels.posts, undefined);
  assert.equal(state.channels.updates, 'updates-ch');

  // areaChannel resolution, caching, permission fallback, deleted-channel fallback, and postStartNotice routing
  const mainCh = fakeChannel('posts');
  const updatesCh = fakeChannel('updates-ch');
  const deniedCh = fakeChannel('denied-ch', { denied: ['SendMessages'] });
  const channelMap = new Map([['updates-ch', updatesCh], ['denied-ch', deniedCh], ['feed-ch', feed]]);
  mainCh.client = { user: { id: 'bot' }, channels: { fetch: async (id) => { if (!channelMap.has(id)) throw new Error('Unknown'); return channelMap.get(id); } } };
  setBotClient(mainCh.client);
  setChannel(mainCh);
  dropAreaChannels();

  assert.equal(await areaChannel('updates', mainCh), updatesCh);
  // hits cache on second call
  assert.equal(await areaChannel('updates', mainCh), updatesCh);

  // postStartNotice goes to updates channel
  state.deployNotice = null;
  await postStartNotice({ deploy: { id: 'd1', at: 1000, message: 'test' } }, mainCh);
  assert.equal(updatesCh.sent.length, 1);
  assert.equal(mainCh.sent.length, 0);

  // channel lacking permissions falls back to mainCh
  state.channels.updates = 'denied-ch';
  dropAreaChannels();
  assert.equal(await areaChannel('updates', mainCh), mainCh);

  // deleted channel falls back to mainCh
  state.channels.updates = 'gone-ch';
  dropAreaChannels();
  assert.equal(await areaChannel('updates', mainCh), mainCh);

  // same:all puts everything back in the main channel
  run = makeInteraction('t-o', { subcommand: 'channels', values: { same: 'all' } });
  await handleCommand(run);
  assert.deepEqual(state.channels, {});

  // runInArea runs background checks cleanly with a channel set
  state.tournaments = {};
  state.players = {};
  await inChannel(mainCh, async () => {
    checkTournaments();
    checkRegReminders();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
});
