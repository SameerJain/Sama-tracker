import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Collection, MessageFlags, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { fakeInteraction } from '../helpers/interaction.js';
import { stateDir } from '../helpers/bot.js';
import { state, flushSave } from '../../src/store.js';
import { commands } from '../../src/commands/definitions.js';
import { handleCommand } from '../../src/commands/index.js';
import { unsafePingRole } from '../../src/commands/ping-roles.js';
import { checkMatchmakingExpiry, expiryKey, forgetSearches, SEARCH_COOLDOWN_MINUTES } from '../../src/commands/matchmaking.js';

beforeEach(() => {
  state.matchmaking = {};
  state.matchmakingChannels = {};
  state.matchmakingExpiry = {};
  forgetSearches();
  state.toRole = { id: null, members: [] };
});

// a server with these roles. made is what the bot asked discord to create.
// members is discord id to member, for the background expiry check, and
// channels is channel id to channel, for the per-game search channels
function server(roles = [], members = new Map(), channels = new Map()) {
  const made = [];
  const cache = new Collection(roles.map((role) => [role.id, role]));
  const create = async (options) => {
    made.push(options);
    const role = { id: `made-${made.length}`, ...options, permissions: new PermissionsBitField(options.permissions) };
    cache.set(role.id, role);
    return role;
  };
  return {
    made, roles: { cache, create },
    members: { fetch: async ({ user: ids }) => new Map(ids.filter((id) => members.has(id)).map((id) => [id, members.get(id)])) },
    channels: { fetch: async (id) => channels.get(id) ?? null },
  };
}

// a text channel the bot can post in. sent is what went there. canPost false
// is a channel whose permissions keep the bot out
function textChannel(id, canPost = true) {
  const sent = [];
  const threads = [];
  const channel = {
    id, sent, threads,
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => canPost }),
    send: async (payload) => {
      if (!canPost) throw Object.assign(new Error('Missing Access'), { code: 50001 });
      const message = {
        id: `sent-${sent.length + 1}`, channelId: id, ...payload,
        startThread: async (options) => {
          threads.push(options);
          return { id: `channel-thread-${threads.length}` };
        },
      };
      sent.push(message);
      return message;
    },
  };
  return channel;
}

// a member holding the role ids in held. fail is what discord throws when the bot changes their roles
function person(held = [], fail = null) {
  const roles = new Set(held);
  const change = (apply) => async (role) => {
    if (fail) throw fail;
    apply(role.id);
  };
  return {
    held: roles,
    displayAvatarURL: () => 'https://cdn.example/me.png',
    roles: { cache: { has: (id) => roles.has(id) }, add: change((id) => roles.add(id)), remove: change((id) => roles.delete(id)) },
  };
}

// run('matchmaking role', ...) is the role subcommand
async function run(command, { guild = server(), member = person(), user = { id: 'me-discord', username: 'Me' }, threadFail = null, channelId = 'here-channel', memberPermissions = null, ...rest } = {}) {
  const threads = [];
  const startThread = async (options) => {
    if (threadFail) throw threadFail;
    threads.push(options);
    return { id: `match-thread-${threads.length}` };
  };
  const interaction = fakeInteraction(command, { guild, member, user, channelId, memberPermissions, fetchReply: async () => ({ startThread }), ...rest });
  await handleCommand(interaction);
  return Object.assign(interaction.calls, { threads });
}

const lastText = (calls) => {
  const [, result] = calls.at(-1);
  return typeof result === 'string' ? result : result.content;
};

test('the toggle takes a required game first, with an optional duration in hours', () => {
  const subcommand = (name) => commands.find((command) => command.name === 'matchmaking').options.find((option) => option.name === name);
  const toggle = subcommand('role');
  const ping = subcommand('search');
  const channel = subcommand('channel');
  const games = [{ name: 'Ultimate', value: 'ult' }, { name: 'Melee', value: 'melee' }];
  for (const command of [toggle, ping, channel]) {
    assert.equal(command.options[0].name, 'game');
    assert.equal(command.options[0].required, true);
    // only the channel can be set for every game at once
    assert.deepEqual(command.options[0].choices, command === channel ? [...games, { name: 'All games', value: 'all' }] : games);
  }
  assert.deepEqual(toggle.options.map((option) => option.name), ['game', 'duration']);
  const duration = toggle.options.find((option) => option.name === 'duration');
  assert.equal(duration.type, 10);
  assert.equal(duration.required ?? false, false);
  assert.equal(duration.min_value, 0.5);
  assert.equal(duration.max_value, 24);
  assert.ok(duration.description.length <= 100);
  assert.deepEqual(ping.options.map((option) => [option.name, option.required ?? false]), [['game', true], ['message', false], ['thread', false]]);
  assert.equal(ping.options.find((option) => option.name === 'thread').type, 5);
  assert.deepEqual(channel.options.map((option) => option.name), ['game', 'channel', 'clear']);
  assert.equal(channel.options.find((option) => option.name === 'channel').type, 7);
  assert.equal(channel.options.find((option) => option.name === 'channel').required ?? false, false);
  assert.equal(channel.options.find((option) => option.name === 'clear').type, 5);
});

test('the first toggle makes a mentionable role that grants nothing, saves its id and hands it out', async () => {
  const guild = server();
  const member = person();
  const calls = await run('matchmaking role', { guild, member, values: { game: 'melee' } });

  // making a role can take discord past 3 seconds, so the private reply comes first
  assert.deepEqual(calls[0], ['defer', { flags: MessageFlags.Ephemeral }]);
  assert.equal(guild.made.length, 1);
  assert.equal(guild.made[0].name, 'Melee Matchmaking');
  assert.equal(guild.made[0].mentionable, true);
  assert.deepEqual(guild.made[0].permissions, []);
  assert.equal(guild.made[0].colors, undefined);
  assert.ok(member.held.has('made-1'));
  flushSave();
  assert.equal(JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8')).matchmaking.melee, 'made-1');
  assert.match(lastText(calls), /You have the \*\*Melee Matchmaking\*\* role now.*`\/matchmaking search game:Melee` pings it, and so does typing @Melee Matchmaking/);
});

test('running it again takes the role off without making another', async () => {
  const guild = server();
  const member = person();
  await run('matchmaking role', { guild, member, values: { game: 'ult' } });
  const calls = await run('matchmaking role', { guild, member, values: { game: 'ult' } });

  assert.equal(guild.made.length, 1);
  assert.equal(member.held.size, 0);
  assert.match(lastText(calls), /Took off your \*\*Ultimate Matchmaking\*\* role/);
});

test('each game has its own role', async () => {
  const guild = server();
  const member = person();
  await run('matchmaking role', { guild, member, values: { game: 'ult' } });
  await run('matchmaking role', { guild, member, values: { game: 'melee' } });

  assert.deepEqual(guild.made.map((role) => role.name), ['Ultimate Matchmaking', 'Melee Matchmaking']);
  assert.deepEqual(state.matchmaking, { ult: 'made-1', melee: 'made-2' });
  assert.equal(member.held.size, 2);
});

test('a role renamed in server settings is still the one it hands out and pings', async () => {
  state.matchmaking = { ult: 'ult-role' };
  const guild = server([{ id: 'ult-role', name: 'Ult LFG', mentionable: true }]);
  const member = person();
  const toggled = await run('matchmaking role', { guild, member, values: { game: 'ult' } });

  assert.equal(guild.made.length, 0);
  assert.ok(member.held.has('ult-role'));
  assert.match(lastText(toggled), /You have the \*\*Ult LFG\*\* role now/);

  const pinged = await run('matchmaking search', { guild, member, values: { game: 'ult' } });
  assert.equal(lastText(pinged), '<@&ult-role>');
});

test('a role someone made by hand with the right name gets used and remembered', async () => {
  const guild = server([{ id: 'by-hand', name: 'Melee Matchmaking', mentionable: true }]);
  await run('matchmaking role', { guild, values: { game: 'melee' } });

  assert.equal(guild.made.length, 0);
  assert.equal(state.matchmaking.melee, 'by-hand');
});

test('pinging needs the role, whether or not anyone has made it yet', async () => {
  for (const guild of [server(), server([{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }])]) {
    const calls = await run('matchmaking search', { guild, values: { game: 'melee' } });
    assert.equal(calls.length, 1);
    const [kind, result] = calls[0];
    assert.equal(kind, 'reply');
    assert.equal(result.flags, MessageFlags.Ephemeral);
    assert.deepEqual(result.allowedMentions, { parse: [] });
    assert.match(result.content, /You need the \*\*Melee Matchmaking\*\* role to ping it\. `\/matchmaking role game:Melee` gives it to you\./);
  }
});

test('a ping mentions only the role, with a card naming who asked and their message', async () => {
  state.matchmaking = { melee: 'melee-role' };
  const guild = server([{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }]);
  const calls = await run('matchmaking search', { guild, member: person(['melee-role']), values: { game: 'melee', message: '  @everyone netplay? FOXY#420  ' } });

  assert.equal(calls.length, 1);
  const [kind, result] = calls[0];
  assert.equal(kind, 'reply');
  assert.equal(result.flags, undefined);
  assert.equal(result.content, '<@&melee-role>');
  // nothing but the role, so @everyone in the message does nothing
  assert.deepEqual(result.allowedMentions, { roles: ['melee-role'] });
  const card = result.embeds[0].data;
  assert.equal(card.title, 'Melee matchmaking');
  assert.equal(card.thumbnail.url, 'https://cdn.example/me.png');
  assert.equal(card.description, '<@me-discord> is looking for Melee games.\n> @everyone netplay? FOXY#420\n-# `/matchmaking role game:Melee` gets you these pings, or stops them');
});

test('a ping without a message leaves out the quote', async () => {
  state.matchmaking = { ult: 'ult-role' };
  const guild = server([{ id: 'ult-role', name: 'Ultimate Matchmaking', mentionable: true }]);
  const calls = await run('matchmaking search', { guild, member: person(['ult-role']), values: { game: 'ult', message: '   ' } });

  assert.equal(calls[0][1].embeds[0].data.description, '<@me-discord> is looking for Ultimate games.\n-# `/matchmaking role game:Ultimate` gets you these pings, or stops them');
});

test('a role with mentions turned off only gets pinged when the bot has Mention Everyone', async () => {
  state.matchmaking = { melee: 'melee-role' };
  const guild = server([{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: false }]);
  const member = person(['melee-role']);

  const refused = await run('matchmaking search', { guild, member, values: { game: 'melee' } });
  assert.equal(refused[0][1].flags, MessageFlags.Ephemeral);
  assert.match(refused[0][1].content, /\*\*Melee Matchmaking\*\* can't be pinged right now.*Allow anyone to @mention this role/);

  const appPermissions = { has: (permission) => permission === PermissionFlagsBits.MentionEveryone };
  const sent = await run('matchmaking search', { guild, member, values: { game: 'melee' }, appPermissions });
  assert.equal(sent[0][1].content, '<@&melee-role>');
});

test('missing Manage Roles, or a role above the bot\'s, gets a reply saying so', async () => {
  const fail = Object.assign(new Error('Missing Permissions'), { code: 50013 });
  const calls = await run('matchmaking role', { member: person([], fail), values: { game: 'ult' } });

  assert.match(lastText(calls), /I couldn't change your \*\*Ultimate Matchmaking\*\* role\. That needs Manage Roles, with my role above Ultimate Matchmaking\./);
});

test('any other discord failure says to try again instead of blaming start.gg', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const fail = Object.assign(new Error('Service Unavailable'), { status: 503 });
  const calls = await run('matchmaking role', { member: person([], fail), values: { game: 'melee' } });

  assert.match(lastText(calls), /Discord didn't let me change your \*\*Melee Matchmaking\*\* role just now\. Try again in a minute\./);
  assert.equal(logged.mock.callCount(), 1);
});

test('one search per person per game every 10 minutes, so the role can\'t be pinged over and over', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  state.matchmaking = { melee: 'melee-role', ult: 'ult-role' };
  const guild = server([{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }, { id: 'ult-role', name: 'Ultimate Matchmaking', mentionable: true }]);
  const member = person(['melee-role', 'ult-role']);
  const search = (game, user) => run('matchmaking search', { guild, member, values: { game }, user });

  assert.equal((await search('melee'))[0][1].content, '<@&melee-role>');
  const again = (await search('melee'))[0][1];
  assert.equal(again.flags, MessageFlags.Ephemeral);
  assert.equal(again.content, 'You pinged **Melee Matchmaking** <t:1800000000:R>. You can ping it again <t:1800000600:R>, and anyone with the role can still answer that one.');
  // the other game, and somebody else, aren't held up by it
  assert.equal((await search('ult'))[0][1].content, '<@&ult-role>');
  assert.equal((await search('melee', { id: 'friend-discord', username: 'Friend' }))[0][1].content, '<@&melee-role>');

  t.mock.timers.tick(SEARCH_COOLDOWN_MINUTES * 60 * 1000 - 1000);
  assert.match((await search('melee'))[0][1].content, /^You pinged/);
  t.mock.timers.tick(1000);
  assert.equal((await search('melee'))[0][1].content, '<@&melee-role>');
});

test('a search that couldn\'t post doesn\'t start the wait', async () => {
  state.matchmaking = { melee: 'melee-role' };
  state.matchmakingChannels = { melee: 'locked' };
  const locked = { id: 'locked', isTextBased: () => true, send: async () => { throw Object.assign(new Error('Missing Access'), { code: 50001 }); } };
  const guild = server([{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }], new Map(), new Map([['locked', locked]]));
  const member = person(['melee-role']);
  const failed = await run('matchmaking search', { guild, member, values: { game: 'melee' } });
  assert.match(failed[0][1].content, /I couldn't post in <#locked>/);
  state.matchmakingChannels = {};
  assert.equal((await run('matchmaking search', { guild, member, values: { game: 'melee' } }))[0][1].content, '<@&melee-role>');
});

test('thread:True starts a thread on the ping, left out it sends none', async (t) => {
  // 8:30 at night in New York, when it's already the 29th in UTC
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 29, 1, 30) });
  state.matchmaking = { melee: 'melee-role' };
  const guild = server([{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }]);
  const member = { ...person(['melee-role']), displayName: 'Sam' };

  const withThread = await run('matchmaking search', { guild, member, values: { game: 'melee', thread: true }, user: { id: 'me-discord', username: 'Sam' } });
  assert.equal(withThread[0][1].content, '<@&melee-role>');
  assert.equal(withThread.threads.length, 1);
  assert.equal(withThread.threads[0].name, 'Melee:Sam (12/28)');
  // discord archives it after a day, so nothing about it is saved
  flushSave();
  assert.equal(JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8')).matchmakingThreads, undefined);

  forgetSearches();
  const withoutThread = await run('matchmaking search', { guild, member, values: { game: 'melee' } });
  assert.equal(withoutThread[0][1].content, '<@&melee-role>');
  assert.equal(withoutThread.threads.length, 0);
});

test('a thread that cannot start still posts the ping and says so privately', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  state.matchmaking = { ult: 'ult-role' };
  const guild = server([{ id: 'ult-role', name: 'Ultimate Matchmaking', mentionable: true }]);
  const member = { ...person(['ult-role']), displayName: 'Sam' };
  const calls = await run('matchmaking search', {
    guild, member, values: { game: 'ult', thread: true },
    user: { id: 'me-discord', username: 'Sam' }, threadFail: new Error('Missing Permissions'),
  });

  assert.equal(calls[0][1].content, '<@&ult-role>');
  assert.equal(calls.threads.length, 0);
  assert.equal(calls[1][0], 'followUp');
  assert.equal(calls[1][1].flags, MessageFlags.Ephemeral);
  assert.match(calls[1][1].content, /couldn't start a thread/);
  assert.equal(logged.mock.callCount(), 1);
});

test('duration hands out the role and saves when it comes off', async () => {
  const guild = server();
  const member = person();
  const before = Math.floor(Date.now() / 1000);
  const calls = await run('matchmaking role', { guild, member, values: { game: 'melee', duration: 0.5 } });

  assert.ok(member.held.has('made-1'));
  const key = expiryKey('me-discord', 'melee');
  assert.ok(state.matchmakingExpiry[key] >= before + 30 * 60);
  assert.ok(state.matchmakingExpiry[key] <= Math.floor(Date.now() / 1000) + 30 * 60);
  assert.match(lastText(calls), /You have the \*\*Melee Matchmaking\*\* role now for 30 minutes.*It comes off on its own after that/);
  // saved, so a restart doesn't cancel it
  flushSave();
  assert.equal(JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8')).matchmakingExpiry[key], state.matchmakingExpiry[key]);
});

test('duration on someone who has the role keeps it and moves the timer', async () => {
  const guild = server();
  const member = person();
  await run('matchmaking role', { guild, member, values: { game: 'ult' } });
  assert.ok(member.held.has('made-1'));
  assert.equal(state.matchmakingExpiry[expiryKey('me-discord', 'ult')], undefined);

  const kept = await run('matchmaking role', { guild, member, values: { game: 'ult', duration: 2 } });
  assert.ok(member.held.has('made-1'));
  assert.equal(guild.made.length, 1);
  assert.ok(state.matchmakingExpiry[expiryKey('me-discord', 'ult')] > Math.floor(Date.now() / 1000));
  assert.match(lastText(kept), /Keeping your \*\*Ultimate Matchmaking\*\* role for 2 hours, then it comes off on its own/);

  const off = await run('matchmaking role', { guild, member, values: { game: 'ult' } });
  assert.equal(member.held.size, 0);
  assert.equal(state.matchmakingExpiry[expiryKey('me-discord', 'ult')], undefined);
  assert.match(lastText(off), /Took off your \*\*Ultimate Matchmaking\*\* role/);
});

test('a bad duration says so and changes nothing', async () => {
  const guild = server();
  const member = person();
  for (const duration of [0.1, 25]) {
    const calls = await run('matchmaking role', { guild, member, values: { game: 'melee', duration } });
    assert.match(lastText(calls), /Duration is hours to keep the role, 0\.5-24/);
  }
  assert.equal(guild.made.length, 0);
  assert.equal(member.held.size, 0);
  assert.deepEqual(state.matchmakingExpiry, {});
});

test('a role that gained staff permissions is never handed out again, but its timer still takes it off', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.matchmaking = { melee: 'melee-role' };
  const timed = person(['melee-role']);
  const guild = server(
    [{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true, permissions: new PermissionsBitField('KickMembers') }],
    new Map([['timed-discord', timed]]),
  );
  state.matchmakingExpiry = { [expiryKey('timed-discord', 'melee')]: now - 10 };
  assert.equal((await checkMatchmakingExpiry(guild, now)).length, 1);
  assert.ok(!timed.held.has('melee-role'));

  const me = person();
  await run('matchmaking role', { guild, member: me, values: { game: 'melee' } });
  assert.deepEqual([...me.held], ['made-1']);
  assert.equal(state.matchmaking.melee, 'made-1');
});

test('expired timers take the role off, live ones stay', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.matchmaking = { melee: 'melee-role' };
  const expired = person(['melee-role']);
  const live = person(['melee-role']);
  const guild = server(
    [{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }],
    new Map([['gone-discord', expired], ['staying-discord', live]]),
  );
  state.matchmakingExpiry = { [expiryKey('gone-discord', 'melee')]: now - 10, [expiryKey('staying-discord', 'melee')]: now + 3600 };

  const removed = await checkMatchmakingExpiry(guild, now);
  assert.deepEqual(removed, [{ discordId: 'gone-discord', game: 'melee', roleId: 'melee-role' }]);
  assert.ok(!expired.held.has('melee-role'));
  assert.ok(live.held.has('melee-role'));
  assert.equal(state.matchmakingExpiry[expiryKey('gone-discord', 'melee')], undefined);
  assert.equal(state.matchmakingExpiry[expiryKey('staying-discord', 'melee')], now + 3600);
});

test('a timer renewed while members fetch keeps the role and the new timer', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.matchmaking = { melee: 'melee-role' };
  const member = person(['melee-role']);
  const guild = server(
    [{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }],
    new Map([['me-discord', member]]),
  );
  const key = expiryKey('me-discord', 'melee');
  state.matchmakingExpiry = { [key]: now - 10 };
  const fetchMembers = guild.members.fetch;
  guild.members.fetch = async (request) => { state.matchmakingExpiry[key] = now + 3600; return fetchMembers(request); };

  const removed = await checkMatchmakingExpiry(guild, now);
  assert.deepEqual(removed, []);
  assert.ok(member.held.has('melee-role'));
  assert.equal(state.matchmakingExpiry[key], now + 3600);
});

test('a timer renewed while the role comes off puts the role back', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.matchmaking = { melee: 'melee-role' };
  const key = expiryKey('me-discord', 'melee');
  const member = person(['melee-role']);
  const remove = member.roles.remove;
  member.roles.remove = async (role) => { state.matchmakingExpiry[key] = now + 7200; return remove(role); };
  const guild = server(
    [{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }],
    new Map([['me-discord', member]]),
  );
  state.matchmakingExpiry = { [key]: now - 10 };

  const removed = await checkMatchmakingExpiry(guild, now);
  assert.deepEqual(removed, []);
  assert.ok(member.held.has('melee-role'));
  assert.equal(state.matchmakingExpiry[key], now + 7200);
});

test('a role replaced while members fetch is left for the next check', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.matchmaking = { melee: 'melee-role' };
  const member = person(['melee-role']);
  const guild = server(
    [{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }],
    new Map([['me-discord', member]]),
  );
  const key = expiryKey('me-discord', 'melee');
  state.matchmakingExpiry = { [key]: now - 10 };
  const fetchMembers = guild.members.fetch;
  guild.members.fetch = async (request) => {
    guild.roles.cache.delete('melee-role');
    guild.roles.cache.set('melee-role-new', { id: 'melee-role-new', name: 'Melee Matchmaking', mentionable: true });
    return fetchMembers(request);
  };

  const removed = await checkMatchmakingExpiry(guild, now);
  assert.deepEqual(removed, []);
  assert.ok(member.held.has('melee-role'));
  assert.equal(state.matchmakingExpiry[key], now - 10);
});

test('someone who left or took it off by hand just clears the timer', async () => {
  const now = Math.floor(Date.now() / 1000);
  state.matchmaking = { ult: 'ult-role' };
  const bare = person();
  const guild = server(
    [{ id: 'ult-role', name: 'Ultimate Matchmaking', mentionable: true }],
    new Map([['bare-discord', bare]]),
  );
  state.matchmakingExpiry = {
    [expiryKey('left-discord', 'ult')]: now - 5,
    [expiryKey('bare-discord', 'ult')]: now - 5,
  };

  const removed = await checkMatchmakingExpiry(guild, now);
  assert.deepEqual(removed, []);
  assert.deepEqual(state.matchmakingExpiry, {});
});

// a TO's member for /matchmaking channel, on a server with the role and these channels
function toServer(channels = new Map()) {
  const guild = server([{ id: 'to-role', name: 'TO' }], new Map(), channels);
  return { guild, member: person(['to-role']) };
}

test('anyone can see where searches go, only TOs change it', async () => {
  const nobody = { has: () => false };

  const unset = await run('matchmaking channel', { values: { game: 'melee' }, memberPermissions: nobody });
  assert.equal(unset.length, 1);
  assert.equal(unset[0][0], 'reply');
  assert.equal(unset[0][1].flags, MessageFlags.Ephemeral);
  assert.match(unset[0][1].content, /\*\*Melee\*\* searches post wherever the command runs\./);

  state.matchmakingChannels = { melee: 'lfg-melee' };
  const set = await run('matchmaking channel', { values: { game: 'melee' }, memberPermissions: nobody });
  assert.match(set[0][1].content, /\*\*Melee\*\* searches post in <#lfg-melee>\./);

  const denied = await run('matchmaking channel', { values: { game: 'melee', channel: { id: 'lfg-melee' } }, memberPermissions: nobody });
  assert.match(lastText(denied), /Only TOs can set matchmaking channels/);
  assert.equal(state.matchmakingChannels.melee, 'lfg-melee');

  const deniedClear = await run('matchmaking channel', { values: { game: 'melee', clear: true }, memberPermissions: nobody });
  assert.match(lastText(deniedClear), /Only TOs can set matchmaking channels/);
  assert.equal(state.matchmakingChannels.melee, 'lfg-melee');

  const both = await run('matchmaking channel', { values: { game: 'melee', channel: { id: 'lfg-melee' }, clear: true }, memberPermissions: nobody });
  assert.match(lastText(both), /Pick either a channel or `clear:True`, not both\./);
});

test('a TO sets, then clears, a game channel', async () => {
  const lfg = textChannel('lfg-melee');
  const { guild, member } = toServer(new Map([['lfg-melee', lfg]]));
  guild.members.me = { id: 'bot' };

  const calls = await run('matchmaking channel', { guild, member, values: { game: 'melee', channel: { id: 'lfg-melee' } } });
  assert.deepEqual(calls[0], ['defer', { flags: MessageFlags.Ephemeral }]);
  assert.match(lastText(calls), /\*\*Melee\*\* searches will post in <#lfg-melee>\./);
  assert.equal(state.matchmakingChannels.melee, 'lfg-melee');
  flushSave();
  assert.equal(JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8')).matchmakingChannels.melee, 'lfg-melee');

  const cleared = await run('matchmaking channel', { guild, member, values: { game: 'melee', clear: true } });
  assert.match(lastText(cleared), /\*\*Melee\*\* searches post wherever the command runs now\./);
  assert.deepEqual(state.matchmakingChannels, {});
});

test('game:All puts every game in one channel, shows each, and clears them all', async () => {
  const lfg = textChannel('lfg');
  const { guild, member } = toServer(new Map([['lfg', lfg]]));
  guild.members.me = { id: 'bot' };

  const set = await run('matchmaking channel', { guild, member, values: { game: 'all', channel: { id: 'lfg' } } });
  assert.match(lastText(set), /\*\*Ultimate and Melee\*\* searches will post in <#lfg>\./);
  assert.deepEqual(state.matchmakingChannels, { ult: 'lfg', melee: 'lfg' });

  // one game can still go its own way after
  state.matchmakingChannels.melee = 'lfg-melee';
  const shown = await run('matchmaking channel', { guild, member, values: { game: 'all' } });
  assert.equal(lastText(shown), '**Ultimate** searches post in <#lfg>.\n**Melee** searches post in <#lfg-melee>.');

  const cleared = await run('matchmaking channel', { guild, member, values: { game: 'all', clear: true } });
  assert.match(lastText(cleared), /\*\*Ultimate and Melee\*\* searches post wherever the command runs now\./);
  assert.deepEqual(state.matchmakingChannels, {});

  const denied = await run('matchmaking channel', { values: { game: 'all', channel: { id: 'lfg' } }, memberPermissions: { has: () => false } });
  assert.match(lastText(denied), /Only TOs can set matchmaking channels/);
  assert.deepEqual(state.matchmakingChannels, {});
});

test('a channel the bot cannot use or see is refused', async () => {
  const quiet = textChannel('quiet', false);
  const { guild, member } = toServer(new Map([['quiet', quiet]]));
  guild.members.me = { id: 'bot' };

  const denied = await run('matchmaking channel', { guild, member, values: { game: 'ult', channel: { id: 'quiet' } } });
  assert.match(lastText(denied), /I can't post in <#quiet>\. Give me View Channel and Send Messages there first\./);
  assert.deepEqual(state.matchmakingChannels, {});

  const missing = await run('matchmaking channel', { guild, member, values: { game: 'ult', channel: { id: 'gone' } } });
  assert.match(lastText(missing), /Couldn't use that channel for \*\*Ultimate\*\* searches\. Pick one in this server\./);
  assert.deepEqual(state.matchmakingChannels, {});

  const voice = { id: 'voice', isTextBased: () => false };
  const notText = await run('matchmaking channel', { guild: { ...guild, channels: { fetch: async (id) => (id === 'voice' ? voice : null) } }, member, values: { game: 'ult', channel: { id: 'voice' } } });
  assert.match(lastText(notText), /\*\*Ultimate\*\* searches need a text channel\./);
  assert.deepEqual(state.matchmakingChannels, {});
});

test('a search posts in its game channel', async () => {
  state.matchmaking = { melee: 'melee-role' };
  state.matchmakingChannels = { melee: 'lfg-melee' };
  const lfg = textChannel('lfg-melee');
  const guild = server(
    [{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }],
    new Map(),
    new Map([['lfg-melee', lfg]]),
  );
  const calls = await run('matchmaking search', { guild, member: person(['melee-role']), values: { game: 'melee' }, channelId: 'here-channel' });

  assert.equal(lfg.sent.length, 1);
  assert.equal(lfg.sent[0].content, '<@&melee-role>');
  assert.deepEqual(lfg.sent[0].allowedMentions, { roles: ['melee-role'] });
  assert.equal(lfg.sent[0].embeds[0].data.title, 'Melee matchmaking');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'reply');
  assert.equal(calls[0][1].flags, MessageFlags.Ephemeral);
  assert.match(calls[0][1].content, /Posted your Melee search in <#lfg-melee>\./);
});

test('a search run in its own channel stays there', async () => {
  state.matchmaking = { melee: 'melee-role' };
  state.matchmakingChannels = { melee: 'lfg-melee' };
  const lfg = textChannel('lfg-melee');
  const guild = server(
    [{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }],
    new Map(),
    new Map([['lfg-melee', lfg]]),
  );
  const calls = await run('matchmaking search', { guild, member: person(['melee-role']), values: { game: 'melee' }, channelId: 'lfg-melee' });

  assert.equal(lfg.sent.length, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].content, '<@&melee-role>');
  assert.equal(calls[0][1].flags, undefined);
});

test('a deleted search channel posts here and clears itself', async () => {
  state.matchmaking = { melee: 'melee-role' };
  state.matchmakingChannels = { melee: 'gone' };
  const guild = server([{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }]);
  const calls = await run('matchmaking search', { guild, member: person(['melee-role']), values: { game: 'melee' }, channelId: 'here-channel' });

  assert.equal(calls[0][1].content, '<@&melee-role>');
  assert.equal(calls[1][0], 'followUp');
  assert.equal(calls[1][1].flags, MessageFlags.Ephemeral);
  assert.match(calls[1][1].content, /The saved Melee channel is gone, so this posted here\. A TO can set a new one/);
  assert.deepEqual(state.matchmakingChannels, {});
});

test('a search the bot cannot post fails privately', async () => {
  state.matchmaking = { ult: 'ult-role' };
  state.matchmakingChannels = { ult: 'quiet' };
  const quiet = textChannel('quiet', false);
  const guild = server(
    [{ id: 'ult-role', name: 'Ultimate Matchmaking', mentionable: true }],
    new Map(),
    new Map([['quiet', quiet]]),
  );
  const calls = await run('matchmaking search', { guild, member: person(['ult-role']), values: { game: 'ult' }, channelId: 'here-channel' });

  assert.equal(quiet.sent.length, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].flags, MessageFlags.Ephemeral);
  assert.match(calls[0][1].content, /I couldn't post in <#quiet>\./);
  // kept, so it retries once the permission is fixed instead of silently moving
  assert.equal(state.matchmakingChannels.ult, 'quiet');
});

test('a search whose saved channel can\'t be reached posts nowhere and keeps it', async () => {
  state.matchmaking = { melee: 'melee-role' };
  state.matchmakingChannels = { melee: 'lfg-melee' };
  const lfg = textChannel('lfg-melee');
  const guild = server(
    [{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }],
    new Map(),
    new Map([['lfg-melee', lfg]]),
  );
  guild.channels.fetch = async () => { throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }); };
  const calls = await run('matchmaking search', { guild, member: person(['melee-role']), values: { game: 'melee' }, channelId: 'here-channel' });

  assert.equal(lfg.sent.length, 0);
  assert.equal(calls.some(([, result]) => result.content === '<@&melee-role>'), false);
  assert.equal(calls[0][1].flags, MessageFlags.Ephemeral);
  assert.match(calls[0][1].content, /couldn't post in the saved Melee channel <#lfg-melee> just now, so nothing posted/);
  assert.equal(state.matchmakingChannels.melee, 'lfg-melee');
  // nothing posted, so no cooldown was burned: the next search goes through once Discord answers again
  guild.channels.fetch = async () => lfg;
  await run('matchmaking search', { guild, member: person(['melee-role']), values: { game: 'melee' }, channelId: 'here-channel' });
  assert.equal(lfg.sent.length, 1);
});

test('a search channel Discord says is gone falls back here and clears itself', async () => {
  state.matchmaking = { melee: 'melee-role' };
  state.matchmakingChannels = { melee: 'gone' };
  const guild = server([{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }]);
  guild.channels.fetch = async () => { throw Object.assign(new Error('Unknown Channel'), { code: 10003 }); };
  const calls = await run('matchmaking search', { guild, member: person(['melee-role']), values: { game: 'melee' }, channelId: 'here-channel' });

  assert.equal(calls[0][1].content, '<@&melee-role>');
  assert.match(calls[1][1].content, /The saved Melee channel is gone, so this posted here/);
  assert.deepEqual(state.matchmakingChannels, {});
});

test('two searches at once ping once', async () => {
  state.matchmaking = { melee: 'melee-role' };
  state.matchmakingChannels = { melee: 'lfg-melee' };
  const lfg = textChannel('lfg-melee');
  let openGate;
  const gate = new Promise((resolve) => { openGate = resolve; });
  const send = lfg.send;
  lfg.send = async (payload) => { await gate; return send(payload); };
  const guild = server(
    [{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }],
    new Map(),
    new Map([['lfg-melee', lfg]]),
  );
  const member = person(['melee-role']);
  const first = run('matchmaking search', { guild, member, values: { game: 'melee' }, channelId: 'here-channel' });
  const second = await run('matchmaking search', { guild, member, values: { game: 'melee' }, channelId: 'here-channel' });
  assert.match(second.at(-1)[1].content, /You pinged \*\*Melee Matchmaking\*\*/);
  openGate();
  await first;
  assert.equal(lfg.sent.length, 1);
});

test('a redirected search still starts its thread', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 29, 1, 30) });
  state.matchmaking = { melee: 'melee-role' };
  state.matchmakingChannels = { melee: 'lfg-melee' };
  const lfg = textChannel('lfg-melee');
  const guild = server(
    [{ id: 'melee-role', name: 'Melee Matchmaking', mentionable: true }],
    new Map(),
    new Map([['lfg-melee', lfg]]),
  );
  const member = { ...person(['melee-role']), displayName: 'Sam' };
  const calls = await run('matchmaking search', {
    guild, member, values: { game: 'melee', thread: true },
    user: { id: 'me-discord', username: 'Sam' }, channelId: 'here-channel',
  });

  assert.equal(lfg.sent.length, 1);
  assert.equal(lfg.threads.length, 1);
  assert.equal(lfg.threads[0].name, 'Melee:Sam (12/28)');
  assert.match(calls[0][1].content, /Posted your Melee search in <#lfg-melee>\./);
});

test('two people asking for a role that isn\'t there yet get the same one', async (t) => {
  const guild = server();
  const { create } = guild.roles;
  guild.roles.create = async (options) => {
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    return create(options);
  };
  state.players = {};
  state.links = {};
  state.channelId = 'here-channel';
  t.after(() => { state.channelId = null; });
  const asks = [
    ['matchmaking role', () => ({ values: { game: 'melee' } })],
    ['notification-settings', () => ({ values: { registration: 'on' } })],
    ['t-o role add', (id, member) => ({ values: { user: { id, username: id, displayName: id }, member }, member: person(), memberPermissions: { has: () => true } })],
  ];
  for (const [i, [command, more]] of asks.entries()) {
    const people = [person(), person()];
    await Promise.all(people.map((member, n) => run(command, { guild, member, user: { id: `person-${n}`, username: 'Me' }, ...more(`person-${n}`, member) })));
    assert.equal(guild.made.length, i + 1, command);
    assert.deepEqual(people.map(({ held }) => [...held]), [[`made-${i + 1}`], [`made-${i + 1}`]], command);
  }
  assert.equal(state.toRole.createdId, 'made-3');
});

test('a role with staff powers in even one channel can\'t be handed out, one that only opens a channel can', () => {
  const role = { id: 'mods', permissions: new PermissionsBitField() };
  const allowing = (...allow) => {
    const overwrites = new Collection([['mods', { allow: new PermissionsBitField(allow) }]]);
    role.guild = { id: 'g', channels: { cache: new Collection([['open', {}], ['c', { permissionOverwrites: { cache: overwrites } }]]) } };
    return unsafePingRole(role);
  };
  assert.equal(allowing(PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageMessages), true);
  assert.equal(allowing(PermissionFlagsBits.ViewChannel), false);
});
