import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { MessageFlags } from 'discord.js';
import { answer, fakeInteraction } from '../helpers/interaction.js';
import '../helpers/startgg.js';
import { state } from '../../src/store.js';
import { handleButton } from '../../src/commands/buttons.js';
import { handleCommand } from '../../src/commands/index.js';
import { confirmable, handleChoice } from '../../src/commands/confirm.js';
import * as startgg from '../../src/startgg/index.js';
import * as tracker from '../../src/tracker/index.js';

// posts that turn out wrong get fixed, and commands that are a pain to undo ask first

const now = Math.floor(Date.now() / 1000);
const crew = { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew', discordId: 'crew-discord', lastCheck: now };
const event = {
  name: 'Ultimate Singles', slug: 'tournament/local/event/singles', videogame: { id: 1386, displayName: 'Ultimate' },
  tournament: { name: 'Local', slug: 'tournament/local', isOnline: false, images: [] },
};
// crew (player 10, entrant 1) against rival (player 20, entrant 2). scores are crew's then rival's
const setNode = (id, { setState = 3, winner = 1, scores = [2, 1], updatedAt = now - 60 } = {}) => ({
  id, state: setState, completedAt: setState === 3 ? now - 60 : null, updatedAt, fullRoundText: 'Winners Final',
  winnerId: setState === 3 ? winner : null, stream: null, event,
  slots: [[1, 10, 'Crew'], [2, 20, 'Rival']].map(([entrantId, playerId, name], i) => ({
    entrant: { id: entrantId, name, initialSeedNum: i + 1, participants: [{ player: { id: playerId } }] },
    standing: setState === 3 ? { stats: { score: { value: scores[i] } } } : null,
  })),
  games: [],
});

// answers by matching the query, and remembers what was asked
let asked = [];
function mockStartgg(respond) {
  asked = [];
  globalThis.fetch = async (_url, options) => {
    const { query } = JSON.parse(options.body);
    asked.push(query);
    return { ok: true, json: async () => ({ data: respond(query) }) };
  };
}
const setIds = (query) => [...query.matchAll(/s(\d+): set\(id/g)].map(([, id]) => id);

// a channel whose posts come back with ids, and whose messages can be fetched and edited by id
function fakeChannel() {
  const sent = [];
  const edits = [];
  const posted = new Map();
  const known = (id) => {
    if (!posted.has(id)) throw Object.assign(new Error('Unknown Message'), { code: 10008 });
    return posted.get(id);
  };
  const messages = {
    fetch: async (id) => known(id),
    edit: async (id, payload) => {
      known(id);
      edits.push([id, payload]);
    },
  };
  return {
    sent, edits,
    send: async (payload) => {
      sent.push(payload);
      const message = { id: `m${sent.length}`, channelId: 'c1', embeds: (payload.embeds ?? []).map((embed) => embed.toJSON?.() ?? embed) };
      posted.set(message.id, message);
      return message;
    },
    client: { channels: { fetch: async (id) => { assert.equal(id, 'c1'); return { messages }; } } },
  };
}

test('a set result the TO corrects gets edited, a reset one gets marked, and an hour on it\'s left alone', async () => {
  state.players = { 1: { ...crew, setResults: true } };
  state.messages = {};
  state.posted = [];
  state.dqs = [];
  state.resultPosts = [];
  const channel = fakeChannel();
  mockStartgg((query) => ({ p10: { sets: { nodes: [setNode('701')] } } }));
  await tracker.postNewSets(channel);
  assert.equal(channel.sent.length, 1);
  assert.deepEqual(state.resultPosts.map(({ setId, messageId, outcome, reset }) => [setId, messageId, outcome, reset]), [['701', 'm1', '1:2:1', false]]);

  // the TO had the winner backwards
  let latest = { state: 3, winner: 2, scores: [1, 2] };
  mockStartgg((query) => Object.fromEntries(setIds(query).map((id) => [`s${id}`, query.includes('fullRoundText')
    ? setNode(id, { setState: latest.state, winner: latest.winner, scores: latest.scores })
    : { state: latest.state, winnerId: latest.state === 3 ? latest.winner : null, slots: latest.scores.map((value) => ({ standing: latest.state === 3 ? { stats: { score: { value } } } : null })) }])));
  await tracker.fixCorrectedResults(channel);
  assert.equal(channel.edits.length, 1);
  const [[id, { embeds: [card] }]] = channel.edits;
  assert.equal(id, 'm1');
  assert.equal(card.data.title, 'Set result · W · Rival 2-1 Crew · L');
  assert.match(card.data.description, /^\*\*Corrected by TO\*\*\n/);
  assert.equal(state.resultPosts[0].outcome, '2:1:2');

  // nothing changed since, so only the small request goes out and nothing's edited
  asked = [];
  await tracker.fixCorrectedResults(channel);
  assert.equal(asked.length, 1);
  assert.equal(channel.edits.length, 1);
  assert.equal(asked.filter((query) => query.includes('fullRoundText')).length, 0);

  // reset on start.gg: the card it had stays, marked
  latest = { state: 1, scores: [null, null] };
  await tracker.fixCorrectedResults(channel);
  assert.equal(channel.edits.length, 2);
  const marked = channel.edits[1][1].embeds[0].data;
  assert.match(marked.title, /^Reset by TO · Set result · W · Crew 2-1 Rival · L$/);
  assert.match(marked.description, /The TO reset this set on start\.gg/);
  assert.equal(state.resultPosts[0].reset, true);
  await tracker.fixCorrectedResults(channel);
  assert.equal(channel.edits.length, 2, 'marked twice');

  // reported again, even with the result it first had, and the card comes back
  latest = { state: 3, winner: 1, scores: [2, 1] };
  await tracker.fixCorrectedResults(channel);
  assert.equal(channel.edits.length, 3);
  assert.equal(channel.edits[2][1].embeds[0].data.title, 'Set result · W · Crew 2-1 Rival · L');
  assert.equal(state.resultPosts[0].reset, false);

  // a deleted set counts as reset, and a deleted post stops being watched
  latest = { state: 3, winner: 1, scores: [2, 1] };
  mockStartgg(() => ({ s701: null }));
  state.resultPosts[0].messageId = 'gone';
  await tracker.fixCorrectedResults(channel);
  assert.deepEqual(state.resultPosts, []);

  // an hour after it went out, start.gg isn't asked anymore
  state.resultPosts = [{ setId: '701', channelId: 'c1', messageId: 'm1', at: now - 61 * 60, outcome: '1:2:1', reset: false }];
  mockStartgg(() => assert.fail('nothing to check'));
  await tracker.fixCorrectedResults(channel);
  assert.deepEqual(state.resultPosts, []);
});

test('a match call that stays called does not ping again, and one that goes back to waiting is taken back', async () => {
  state.players = { 1: crew };
  state.callPings = ['crew-discord'];
  state.dqWarnPings = ['crew-discord']; // old saved opt-ins must not cause a second ping
  state.messages = { calls: true };
  state.called = [];
  state.callPosts = [];
  state.buttons = [];
  const channel = fakeChannel();
  let setState = 6;
  mockStartgg((query) => (query.includes('set(id:')
    ? Object.fromEntries(setIds(query).map((id) => [`s${id}`, { state: setState }]))
    : { p10: { sets: { nodes: setState === 6 ? [setNode('801', { setState: 6 })] : [] } } }));
  await tracker.postMatchCalls(channel);
  assert.equal(channel.sent.length, 1);
  assert.equal(channel.sent[0].content, `<@crew-discord> You're up`);
  assert.deepEqual(state.callPosts.map(({ setId, messageId, discordIds, text }) => [setId, messageId, discordIds, text]), [['801', 'm1', ['crew-discord'], `You're up`]]);

  // start.gg can leave a set called after play starts, so a called set never gets another ping
  await tracker.followCalls(channel);
  assert.equal(channel.sent.length, 1);

  state.callPosts[0].calledAt = now - 6 * 60;
  await tracker.followCalls(channel);
  assert.equal(channel.sent.length, 1);

  // uncalled: the ping gets crossed out, and calling it again pings again
  setState = 1;
  await tracker.followCalls(channel);
  assert.deepEqual(channel.edits, [['m1', { content: `<@crew-discord> ~~You're up~~ Uncalled by the TO, wait for the next call`, allowedMentions: { parse: [] } }]]);
  assert.deepEqual(state.callPosts, []);
  assert.ok(!state.called.includes('801'));
  setState = 6;
  await tracker.postMatchCalls(channel);
  assert.equal(channel.sent.length, 2);
  assert.match(channel.sent[1].content, /You're up/);

  // started, so there's nothing left to say
  setState = 2;
  await tracker.followCalls(channel);
  assert.equal(channel.edits.length, 1);
  assert.equal(channel.sent.length, 2);
  assert.deepEqual(state.callPosts, []);

  // a 15 minute old call isn't asked about
  state.callPosts = [{ setId: '801', channelId: 'c1', messageId: 'm3', calledAt: now - 16 * 60, discordIds: [] }];
  mockStartgg(() => assert.fail('nothing to check'));
  await tracker.followCalls(channel);
  assert.deepEqual(state.callPosts, []);
});

test('crossing out an uncalled set tries again when discord turns the edit down, and the set can be called again', async () => {
  state.callPosts = [{ setId: '802', channelId: 'c1', messageId: 'm1', calledAt: now - 60, discordIds: ['123'] }];
  state.called = ['802'];
  mockStartgg(() => ({ s802: { state: 1 } }));
  const messages = { edit: async () => { throw Object.assign(new Error('discord is down'), { code: 500 }); } };
  await tracker.followCalls({ client: { channels: { fetch: async () => ({ messages }) } } });
  assert.equal(state.callPosts.length, 1);
  assert.deepEqual(state.called, []);
});

test('placements that went out projected get edited once start.gg has them final', async () => {
  state.players = { 1: crew };
  state.messages = {};
  const channel = fakeChannel();
  const entry = { userId: 1, eventId: 50, event: 'Ultimate Singles', eventSlug: event.slug, entrants: 32, started: true, done: false, final: false, placement: 5 };
  const tournament = { id: 5, name: 'Local', slug: 'tournament/local', startAt: now - 30 * 3600, endAt: now - 26 * 3600, entries: [entry], userIds: [1] };
  await tracker.postResults(tournament, channel);
  assert.equal(channel.sent.length, 1);
  assert.match(channel.sent[0].embeds[0].data.description, /5th .*\(projected\)/);
  assert.deepEqual(tournament.projected.results, [{ channelId: 'c1', messageId: 'm1' }]);
  assert.deepEqual(tournament.projected.top8, []);

  // looked at hourly
  mockStartgg(() => assert.fail('too soon'));
  await tracker.correctPlacements(tournament, channel);

  // still not final, so it waits
  let standing = { placement: 5, isFinal: false };
  let eventState = 'ACTIVE';
  mockStartgg(() => ({ tournament: { ...tournament, entries: undefined, events: [{ id: 50, name: 'Ultimate Singles', slug: event.slug, state: eventState, numEntrants: 32, u1: { id: 9, isDisqualified: false, standing } }] } }));
  tournament.projected.checkedAt = now - 3601;
  await tracker.correctPlacements(tournament, channel);
  assert.equal(channel.edits.length, 0);
  assert.ok(tournament.projected);

  standing = { placement: 4, isFinal: true };
  eventState = 'COMPLETED';
  tournament.projected.checkedAt = now - 3601;
  await tracker.correctPlacements(tournament, channel);
  assert.equal(channel.edits.length, 1);
  const [[id, { embeds: [card] }]] = channel.edits;
  assert.equal(id, 'm1');
  assert.match(card.data.description, /4th/);
  assert.doesNotMatch(card.data.description, /projected/);
  assert.equal(tournament.projected, undefined);

  // after 3 days it stops looking
  tournament.projected = { at: now - 4 * 86400, results: [{ channelId: 'c1', messageId: 'm1' }], top8: [] };
  mockStartgg(() => assert.fail('given up'));
  await tracker.correctPlacements(tournament, channel);
  assert.equal(tournament.projected, undefined);
});

test('an event named for Melee but tagged as Ultimate counts as Melee, and the other way around', async () => {
  const tagged = (name, id, displayName) => ({ name, videogame: { id, displayName } });
  assert.deepEqual(startgg.namedGame(tagged('Melee Singles', 1386, 'Ultimate')).videogame, { id: 1, displayName: 'Melee' });
  assert.deepEqual(startgg.namedGame(tagged('SSBU Singles', 1, 'Melee')).videogame, { id: 1386, displayName: 'Ultimate' });
  // naming both, naming neither, or another game's event is left the way the TO tagged it
  for (const event of [tagged('Melee + Ultimate Doubles', 1386, 'Ultimate'), tagged('Singles', 1386, 'Ultimate'), tagged('Project+ (Melee rules)', 33602, 'Project+')]) {
    assert.deepEqual(startgg.namedGame(event), event);
  }

  mockStartgg(() => ({ player: { sets: { pageInfo: { totalPages: 1 }, nodes: [{ ...setNode('901'), event: { ...event, name: 'Melee Singles' } }] } } }));
  const { sets } = await startgg.getSetHistory(10, 1);
  assert.ok(startgg.isMelee(sets[0]));
  assert.equal(sets[0].event.videogame.displayName, 'Melee');
  assert.match(asked[0], /event \{ name slug videogame/);
});

// a slash command run by someone with Manage Server, recording what it answers
const command = (commandName, { group, subcommand, values, user = 'runner', guildId = null } = {}) =>
  fakeInteraction([commandName, group, subcommand].filter(Boolean).join(' '), { values, user, guildId, id: `command-${++commandsRun}` });
let commandsRun = 0;

// pressing a button on the message something answered with
async function press(message, label, user = 'runner', guildId = null, { to = true, guild = null } = {}) {
  const button = message.components.flatMap((row) => row.toJSON().components).find((each) => each.label === label);
  assert.ok(button, `no ${label} button`);
  const calls = [];
  const click = {
    calls, customId: button.custom_id, user: { id: user }, guildId, guild, isButton: () => true, memberPermissions: { has: () => to },
    reply: async (result) => calls.push(['reply', result]),
    update: async (result) => calls.push(['update', result]),
    editReply: async (result) => calls.push(['edit', result]),
    followUp: async (result) => calls.push(['followUp', result]),
  };
  await handleButton(click);
  return click;
}

const labels = (message) => message.components.flatMap((row) => row.toJSON().components).map((button) => button.label);

async function refusedWithoutTO(message, label = 'Undo') {
  const { calls } = await press(message, label, 'runner', null, { to: false });
  assert.deepEqual(calls.map(([kind]) => kind), ['reply'], 'leave the button on the original message');
  assert.equal(calls[0][1].flags, MessageFlags.Ephemeral);
  assert.match(calls[0][1].content, /not a TO anymore/);
}

test('/player-track remove asks first, only whoever ran it can answer, and Undo puts them back with their settings', async () => {
  const rival = { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', setResults: true, streamAlerts: false, callPings: true, lastCheck: now };
  state.players = { 2: rival };
  const ask = () => {
    const run = command('player-track', { subcommand: 'remove', values: { player: '2' } });
    return handleCommand(run).then(() => run.calls[0][1]);
  };

  let asked = await ask();
  assert.equal(asked.content, 'Stop tracking Rival? Their set result and stream alert settings go with them.');
  assert.deepEqual(labels(asked), ['Stop tracking', 'Cancel']);
  assert.deepEqual(asked.allowedMentions, { parse: [] });
  assert.ok(state.players[2], 'removed before anyone answered');

  const stranger = await press(asked, 'Stop tracking', 'someone-else');
  assert.deepEqual(stranger.calls.map(([kind]) => kind), ['reply']);
  assert.equal(stranger.calls[0][1].content, 'Only whoever ran `/player-track remove` can press this.');
  assert.equal(stranger.calls[0][1].flags, MessageFlags.Ephemeral);
  assert.ok(state.players[2]);

  const cancelled = await press(asked, 'Cancel');
  assert.deepEqual(cancelled.calls, [['update', { content: 'Still tracking Rival.', components: [], allowedMentions: { parse: [] } }]]);
  assert.ok(state.players[2]);

  asked = await ask();
  await refusedWithoutTO(asked, 'Stop tracking');
  assert.equal(state.players[2], rival);
  const removed = (await press(asked, 'Stop tracking')).calls[0][1];
  assert.equal(removed.content, 'Stopped tracking Rival.');
  assert.deepEqual(labels(removed), ['Undo']);
  assert.equal(state.players[2], undefined);

  await refusedWithoutTO(removed);
  assert.equal(state.players[2], undefined);
  const undone = (await press(removed, 'Undo')).calls[0][1];
  assert.equal(undone.content, 'Tracking Rival again, with the same settings as before.');
  assert.deepEqual(state.players[2], rival);

  // a second press of the same Undo has nothing to put back
  const again = await press(removed, 'Undo');
  assert.deepEqual(again.calls.map(([kind]) => kind), ['update', 'followUp']);
  assert.deepEqual(again.calls[0][1], { components: [] });
  assert.match(again.calls[1][1].content, /^Too late to undo\./);
  assert.equal(again.calls[1][1].flags, MessageFlags.Ephemeral);
});

test('a player without the TO role can confirm and undo their own removal', async () => {
  state.players = { 1: crew };
  const run = command('player-track', { subcommand: 'remove', user: crew.discordId });
  run.memberPermissions.has = () => false;
  await handleCommand(run);
  const removed = await press(run.calls[0][1], 'Stop tracking', crew.discordId, null, { to: false });
  assert.equal(state.players[1], undefined);
  await press(removed.calls[0][1], 'Undo', crew.discordId, null, { to: false });
  assert.equal(state.players[1], crew);
});

test('Undo comes off after a minute, and pressing it then puts nothing back', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  state.players = { 2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', lastCheck: now } };
  const run = command('player-track', { subcommand: 'remove', values: { player: '2' } });
  await handleCommand(run);
  const confirmed = await press(run.calls[0][1], 'Stop tracking');
  const removed = confirmed.calls[0][1];

  t.mock.timers.tick(60_001);
  await new Promise(setImmediate);
  assert.deepEqual(confirmed.calls.at(-1), ['edit', { components: [] }]);
  const late = await press(removed, 'Undo');
  assert.equal(late.calls[1][1].content, 'Too late to undo. Use `/player-track add` to track them again.');
  assert.equal(state.players[2], undefined);
});

test('/slippi remove has an Undo that brings back their rank history and lets the code search find them again', async () => {
  const entry = { uid: 'fan-uid', code: 'FAN#1', name: 'FAN', rank: 'Gold 2', season: 's9', lastSeason: { name: 'Season 8', rating: 1700 }, discordId: 'runner' };
  state.slippi = { 'fan-uid': entry };
  state.slippiSkipped = [];
  const remove = async () => {
    const run = command('slippi', { subcommand: 'remove', values: { player: 'fan-uid' } });
    await handleCommand(run);
    return run.calls[0][1];
  };

  let reply = await remove();
  assert.equal(reply.content, 'Took FAN (FAN#1) off the Slippi watchlist.');
  assert.deepEqual(labels(reply), ['Undo']);
  assert.equal(state.slippi['fan-uid'], undefined);
  assert.deepEqual(state.slippiSkipped, ['fan-uid']);

  // someone else can't put a TO's removal back
  const stranger = await press(reply, 'Undo', 'someone-else');
  assert.equal(stranger.calls[0][1].content, 'Only whoever ran `/slippi remove` can press this.');
  assert.equal(state.slippi['fan-uid'], undefined);

  assert.equal((await press(reply, 'Undo', 'runner', null, { to: false })).calls[0][1].content, 'Put FAN (FAN#1) back on the Slippi watchlist, with the same rank history as before.');
  assert.deepEqual(state.slippi['fan-uid'], entry);
  assert.deepEqual(state.slippiSkipped, []);

  state.slippi['fan-uid'] = { ...entry, discordId: 'someone-else' };
  reply = await remove();
  await refusedWithoutTO(reply);
  assert.equal(state.slippi['fan-uid'], undefined);
  // added back some other way in the minute, so Undo leaves that one alone
  const readded = { ...entry, rank: 'Silver 1' };
  state.slippi['fan-uid'] = readded;
  assert.equal((await press(reply, 'Undo')).calls[0][1].content, 'FAN is already back on the Slippi watchlist.');
  assert.equal(state.slippi['fan-uid'], readded);
});

test('/t-o socials remove has an Undo that puts a link back where it was, once', async () => {
  // a link long enough that it couldn't go in the button id
  const long = `https://example.com/${'a'.repeat(78)}`;
  state.socials = [{ name: 'Twitch', url: 'https://twitch.tv/a' }, { name: 'Site', url: long }, { name: 'X', url: 'https://x.com/a' }];
  const run = command('t-o', { group: 'socials', subcommand: 'remove', values: { link: long } });
  await handleCommand(run);
  const reply = run.calls[0][1];
  assert.equal(reply.content, `Removed ${long} from Site.`);
  assert.equal(reply.flags, MessageFlags.Ephemeral);
  assert.deepEqual(labels(reply), ['Undo']);
  assert.ok(reply.components[0].toJSON().components[0].custom_id.length <= 100);
  assert.deepEqual(state.socials.map((each) => each.name), ['Twitch', 'X']);
  await refusedWithoutTO(reply);
  assert.equal(state.socials.length, 2);

  assert.equal((await press(reply, 'Undo')).calls[0][1].content, `Put ${long} back under Site.`);
  assert.deepEqual(state.socials.map((each) => each.name), ['Twitch', 'Site', 'X']);
  assert.match((await press(reply, 'Undo')).calls[1][1].content, /^Too late to undo\. `\/t-o socials add` it again\.$/);
  assert.equal(state.socials.length, 3);

  // added again by hand within the minute, so Undo doesn't list it twice
  const again = command('t-o', { group: 'socials', subcommand: 'remove', values: { link: long } });
  await handleCommand(again);
  state.socials.push({ name: 'Site', url: long });
  assert.equal((await press(again.calls[0][1], 'Undo')).calls[0][1].content, 'That link is back in `/socials` already.');
  assert.equal(state.socials.filter((each) => each.url === long).length, 1);
});

test('confirming both weekly standings switches keeps the recap and tournament standings on', async () => {
  state.messages = { recap: true, weekly_results: true, saved_weekly: true, saved_results: true };
  const run = command('t-o', { subcommand: 'standings', values: { weekly_results: false, saved_weekly: false } });
  await handleCommand(run);
  const asked = run.calls[0][1];
  assert.match((await press(asked, 'Turn them off', 'someone-else')).calls[0][1].content, /t-o standings/);
  assert.equal(state.messages.saved_weekly, true);
  assert.match((await press(asked, 'Turn them off')).calls[0][1].content, /t-o standings/);
  assert.deepEqual([state.messages.weekly_results, state.messages.saved_weekly, state.messages.recap, state.messages.saved_results], [false, false, true, true]);
  state.messages = {};
});

test('/t-o auto-posts asks before turning off two or more kinds of post, and one at a time goes straight through', async () => {
  const settings = (values) => {
    const run = command('t-o', { subcommand: 'auto-posts', values });
    return handleCommand(run).then(() => run.calls[0][1]);
  };
  state.messages = {};
  const one = await settings({ sets: false });
  assert.equal(one.components, undefined);
  assert.equal(state.messages.sets, false);

  state.messages = {};
  const asked = await settings({ sets: false, streams: false, calls: false });
  assert.equal(asked.content, 'Turn off **Set results**, **Stream alerts**, and **Match calls**? They stay off until a TO turns them back on, and what comes due meanwhile is skipped.');
  assert.deepEqual(labels(asked), ['Turn them off', 'Cancel']);
  assert.deepEqual(state.messages, {}, 'changed before anyone answered');
  assert.equal((await press(asked, 'Turn them off', 'someone-else')).calls[0][1].content, 'Only whoever ran `/t-o auto-posts` can press this.');
  assert.equal((await press(asked, 'Cancel')).calls[0][1].content, 'Nothing changed.');
  // a cancelled question can't be confirmed after
  assert.equal((await press(asked, 'Turn them off')).calls[0][1].content, 'That button doesn\'t work anymore. Run `/t-o auto-posts` again.');
  assert.deepEqual(state.messages, {});

  // confirmed, the rest of the same command goes through with it
  const again = await settings({ sets: false, streams: false, calls: false, event_length: 6 });
  const done = (await press(again, 'Turn them off')).calls[0][1];
  assert.equal(done.content, 'Turned off **Set results**, **Stream alerts**, and **Match calls**.\n-# Run `/t-o auto-posts` without options to see the switches.');
  assert.deepEqual(done.components, []);
  assert.deepEqual([state.messages.sets, state.messages.streams, state.messages.calls, state.messages.eventLength], [false, false, false, 6]);
  // a second press of the same button has nothing left to do
  assert.match((await press(again, 'Turn them off')).calls[0][1].content, /doesn't work anymore/);

  // a language change in the same command goes for the whole answer
  state.messages = {};
  const spanish = (await press(await settings({ sets: false, streams: false, language: 'es' }), 'Turn them off')).calls[0][1];
  assert.match(spanish.content, /^Apagué/);

  // one already off doesn't count, and turning others on alongside doesn't either
  state.messages = { sets: false };
  const mixed = await settings({ sets: false, streams: false, calls: true });
  assert.equal(mixed.components, undefined);
  assert.equal(state.messages.streams, false);
  state.messages = {};
});

test('a TO who loses the role between asking and pressing can\'t confirm the change', async () => {
  state.messages = {};
  const run = command('t-o', { subcommand: 'auto-posts', values: { sets: false, streams: false, calls: false } });
  await handleCommand(run);
  const asked = run.calls[0][1];
  const refused = await press(asked, 'Turn them off', 'runner', null, { to: false });
  assert.match(refused.calls[0][1].content, /not a TO anymore/);
  assert.deepEqual(state.messages, {}, 'nothing changed for someone who is no longer a TO');
  // still a TO: the same button goes through
  const done = await press(asked, 'Turn them off');
  assert.match(done.calls[0][1].content, /Turned off/);
  assert.deepEqual([state.messages.sets, state.messages.streams, state.messages.calls], [false, false, false]);
  state.messages = {};
});

test('/tournament remove asks first, Undo puts it back, and auto-track leaves a stopped one alone', async () => {

  // Undo puts back its switches and reminder progress
  const switches = { by: 'manual', at: now, posts: {} };
  state.tournaments = { 6: { id: 6, slug: 'tournament/soon', name: 'Soon', entries: [], userIds: [], tracked: switches, reminder: { next: 1 } } };
  const remove = command('t-o', { group: 'tournament', subcommand: 'remove', values: { tournament: 'soon' } });
  await handleCommand(remove);
  const question = remove.calls[0][1];
  assert.equal(question.content, 'Stop tracking Soon? Everything it posts stops.');
  assert.equal((await press(question, 'Cancel')).calls[0][1].content, 'Still tracking Soon.');
  assert.ok(state.tournaments[6].tracked);
  const stopped = (await press(question, 'Stop tracking')).calls[0][1];
  assert.equal(stopped.content, 'Stopped tracking Soon.');
  assert.deepEqual(labels(stopped), ['Undo']);
  assert.equal(state.tournaments[6].tracked, undefined);
  // stopped by a TO, so auto-track doesn't pick it back up
  assert.equal(state.tournaments[6].autoSkip, true);
  // the prompt's still there, so a late press finds it gone
  assert.equal((await press(question, 'Stop tracking')).calls[0][1].content, 'It isn\'t tracked anymore.');
  assert.equal((await press(stopped, 'Undo')).calls[0][1].content, 'Tracking Soon again, with the same settings as before.');
  assert.deepEqual(state.tournaments[6].tracked, switches);
  assert.deepEqual(state.tournaments[6].reminder, { next: 1 });
  assert.equal(state.tournaments[6].autoSkip, undefined);
});

// a server with one discord event in it, 60 for tournament 6. edit can be made to fail
function eventServer(event, edit = async (each, changes) => Object.assign(each, changes)) {
  const store = new Map(event ? [[event.id, event]] : []);
  return {
    id: 'guild-1', members: { me: { permissions: { has: () => true } } },
    scheduledEvents: {
      fetch: async () => store, edit,
      create: async (options) => ({ id: '61', url: 'https://discord.com/events/guild-1/61', ...options }),
    },
  };
}

// stops tracking tournament 6, whose discord event is saved as saved, and gives the question and the press
async function stopWithEvent(guild, saved = { eventId: '60', startAt: now + 86400, endAt: now + 90000 }) {
  state.tournaments = { 6: { id: 6, slug: 'tournament/soon', name: 'Soon', startAt: now + 86400, entries: [], userIds: [], tracked: { by: 'manual', at: now, posts: {} } } };
  state.discordEvents = { 6: saved };
  const remove = command('t-o', { group: 'tournament', subcommand: 'remove', values: { tournament: 'soon' } });
  await handleCommand(remove);
  return { question: remove.calls[0][1], stopped: await press(remove.calls[0][1], 'Stop tracking', 'runner', null, { guild }) };
}

test('stopping a tournament cancels its Discord event, and Undo makes it again', async () => {
  const event = { id: '60', status: 1 };
  const guild = eventServer(event);
  const { question, stopped } = await stopWithEvent(guild);
  assert.equal(question.content, 'Stop tracking Soon? Everything it posts stops, and its Discord event gets cancelled.');
  assert.deepEqual(stopped.calls.map(([kind, { content }]) => [kind, content]), [
    ['update', 'Stopped tracking Soon.'], ['edit', 'Stopped tracking Soon and cancelled its Discord event.'],
  ]);
  assert.equal(event.status, 4);
  // forgotten, so tracking it again can make another
  assert.equal(state.discordEvents[6], undefined);

  const found = { id: 6, name: 'Soon', slug: 'tournament/soon', startAt: now + 86400, endAt: now + 90000, events: [], images: [] };
  let tournament = found;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { tournament } }) });
  try {
    const undone = await press(stopped.calls[0][1], 'Undo', 'runner', null, { guild });
    assert.equal(undone.calls[0][1].content, 'Tracking Soon again, with the same settings as before.');
    assert.equal(undone.calls[1][1].content, `Tracking Soon again, with the same settings as before.\nMade a Discord event for Soon on <t:${now + 86400}:F>: https://discord.com/events/guild-1/61`);
    assert.equal(state.discordEvents[6].eventId, '61');

    // deleted on start.gg since, so there's nothing to make one from
    tournament = null;
    const again = await stopWithEvent(eventServer({ id: '60', status: 1 }));
    assert.deepEqual((await press(again.stopped.calls[0][1], 'Undo', 'runner', null, { guild })).calls.map(([kind]) => kind), ['update']);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('stopping a tournament ends an event that is going, skips one a mod took down, and says when Discord refuses', async (t) => {
  const going = { id: '60', status: 2 };
  await stopWithEvent(eventServer(going));
  assert.equal(going.status, 3, 'discord ends a live event instead of cancelling it');

  const gone = await stopWithEvent(eventServer(null));
  assert.deepEqual(gone.stopped.calls.map(([, { content }]) => content), ['Stopped tracking Soon.']);
  assert.ok(state.discordEvents[6], 'a deleted one stays remembered, so it isn\'t made again');

  const over = await stopWithEvent(eventServer({ id: '60', status: 1 }), { eventId: '60', startAt: now - 90000, endAt: now - 80000 });
  assert.equal(over.question.content, 'Stop tracking Soon? Everything it posts stops.');
  assert.deepEqual(over.stopped.calls.map(([kind]) => kind), ['update']);

  const errors = t.mock.method(console, 'error', () => {});
  const refused = await stopWithEvent(eventServer({ id: '60', status: 1 }, async () => { throw new Error('Missing Permissions'); }));
  assert.equal(refused.stopped.calls[1][1].content, 'Stopped tracking Soon, but I couldn\'t cancel its Discord event. Check that I have Create Events, and Manage Events if a mod made it, or cancel it in Discord.');
  assert.ok(state.discordEvents[6], 'still followed, since it is still up');
  assert.equal(errors.mock.callCount(), 1);
  state.discordEvents = {};
});

test('/notification-settings player:all asks first and changes every tracked player with Discord', async () => {
  state.players = {
    1: crew,
    2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', discordId: 'rival-discord' },
    3: { userId: 3, playerId: 30, tag: 'No Discord', slug: 'user/no-discord' },
  };
  state.callPings = [];
  state.streamPings = ['old-discord'];
  state.regPings = [];
  state.regDmPings = [];
  state.startDmPings = [];

  const run = command('notification-settings', { values: { player: 'all', calls: 'on', streams: 'off' } });
  await handleCommand(run);
  const asked = run.calls[0][1];
  assert.equal(asked.content, 'Change /notification-settings for 2 tracked players? Match calls on and stream alerts off. 1 tracked player without Discord on start.gg will be skipped.');
  assert.deepEqual(labels(asked), ['Change pings', 'Cancel']);
  assert.deepEqual(state.callPings, []);

  const changed = (await press(asked, 'Change pings')).calls[0][1];
  assert.equal(changed.content, 'Updated /notification-settings for 2 tracked players. Skipped 1 without Discord on start.gg.');
  assert.deepEqual(state.callPings.toSorted(), ['crew-discord', 'rival-discord']);
  assert.deepEqual(state.streamPings, ['old-discord']);
});

test('a stale notification confirmation cannot overwrite preferences for a disabled post', async () => {
  state.players = { 1: crew };
  state.callPings = [];
  state.messages = {};
  const run = command('notification-settings', { values: { player: 'all', calls: 'on' } });
  await handleCommand(run);
  state.messages.calls = false;
  const changed = (await press(run.calls[0][1], 'Change pings')).calls[0][1];
  assert.match(changed.content, /notifications are off/);
  assert.deepEqual(state.callPings, []);
  state.messages = {};
});

test('/notification-settings player:all all:on fits discord\'s button limit and changes all six', async () => {
  state.players = {
    1: crew,
    2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', discordId: 'rival-discord' },
    3: { userId: 3, playerId: 30, tag: 'No Discord', slug: 'user/no-discord' },
  };
  state.callPings = [];
  state.nextPings = [];
  state.streamPings = [];
  state.regPings = [];
  state.regDmPings = [];
  state.startDmPings = [];

  const run = command('notification-settings', { values: { player: 'all', all: 'on' }, user: 'runner-with-a-long-discord-id-1234567890' });
  await handleCommand(run);
  const asked = run.calls[0][1];
  assert.match(asked.content, /Change \/notification-settings for 2 tracked players\?.*Match calls on.*next opponents on.*stream alerts on.*reg reminders on\. .*DMs are theirs to turn on/);
  const onlyDms = command('notification-settings', { values: { player: 'all', dm_start: 'on' }, user: 'runner' });
  await handleCommand(onlyDms);
  assert.equal(onlyDms.calls[0][1].content, 'DMs are theirs to turn on, with `/notification-settings`.');
  for (const row of asked.components) {
    for (const button of row.toJSON().components) assert.ok(button.custom_id.length <= 100, `button id too long: ${button.custom_id.length}`);
  }
  const changed = (await press(asked, 'Change pings', 'runner-with-a-long-discord-id-1234567890')).calls[0][1];
  assert.equal(changed.content, 'Updated /notification-settings for 2 tracked players. Skipped 1 without Discord on start.gg.');
  assert.deepEqual(state.callPings.toSorted(), ['crew-discord', 'rival-discord']);
  assert.deepEqual(state.nextPings.toSorted(), ['crew-discord', 'rival-discord']);
  assert.deepEqual(state.streamPings.toSorted(), ['crew-discord', 'rival-discord']);
  assert.deepEqual(state.regPings.toSorted(), ['crew-discord', 'rival-discord']);
  assert.deepEqual([state.regDmPings, state.startDmPings], [[], []]);
});

test('a Change pings button from before next opponents still changes what it said', async () => {
  state.players = { 1: crew, 2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', discordId: 'rival-discord' } };
  Object.assign(state, { callPings: [], nextPings: ['crew-discord'], streamPings: ['crew-discord', 'rival-discord'] });
  // five chars: match calls on, stream alerts off, the rest left alone
  const calls = [];
  await handleButton({
    calls, customId: 'confirm:notify_all:10---:runner', user: { id: 'runner' }, guildId: null, isButton: () => true, memberPermissions: { has: () => true },
    reply: async (result) => calls.push(['reply', result]),
    update: async (result) => calls.push(['update', result]),
    editReply: async (result) => calls.push(['edit', result]),
    followUp: async (result) => calls.push(['followUp', result]),
  });
  assert.equal(calls[0][1].content, 'Updated /notification-settings for 2 tracked players.');
  assert.deepEqual(state.callPings.toSorted(), ['crew-discord', 'rival-discord']);
  assert.deepEqual(state.streamPings, []);
  assert.deepEqual(state.nextPings, ['crew-discord']);
  Object.assign(state, { callPings: [], nextPings: [], streamPings: [] });
});

test('/t-o cleanup untracks players whose start.gg discord is not in the server, keeps ones with none unless asked, and Undo puts them back', async () => {
  state.players = {
    1: { ...crew },
    2: { userId: 2, playerId: 20, tag: 'Away', slug: 'user/away', discordId: 'away-discord' },
    3: { userId: 3, playerId: 30, tag: 'Unknown', slug: 'user/unknown' },
  };
  const cleanup = async (values = {}) => {
    const run = command('t-o', { subcommand: 'cleanup', values });
    run.guild = { members: { fetch: async ({ user: ids }) => new Map(ids.filter((id) => id === 'crew-discord').map((id) => [id, {}])) } };
    await handleCommand(run);
    return run.calls.find(([kind]) => kind === 'edit')[1];
  };

  const asked = await cleanup();
  assert.equal(asked.content, 'Untrack 1 player whose start.gg Discord isn\'t in this server? Away.\n-# 1 player has no Discord on start.gg and stays. `no_discord:True` untracks them too');
  assert.deepEqual(asked.allowedMentions, { parse: [] });
  assert.ok(state.players[2], 'removed before anyone answered');
  const removed = (await press(asked, 'Untrack them')).calls[0][1];
  assert.equal(removed.content, 'Untracked 1 player.');
  assert.deepEqual(Object.keys(state.players).sort(), ['1', '3']);
  // revoked between removing and undoing: the undo is refused and its record kept for when they're a TO again
  await refusedWithoutTO(removed);
  assert.equal(state.players[2], undefined);
  assert.equal((await press(removed, 'Undo')).calls[0][1].content, 'Tracking 1 player again, with the same settings as before.');
  assert.equal(state.players[2].discordId, 'away-discord');

  const both = await cleanup({ no_discord: true });
  assert.equal(both.content, 'Untrack 2 players whose start.gg Discord isn\'t in this server or who have none? Away and Unknown.');
  assert.equal((await press(both, 'Cancel')).calls[0][1].content, 'Everyone stays tracked.');
  assert.equal(Object.keys(state.players).length, 3);
  // cancelled, so a press after has nothing to go on
  assert.match((await press(both, 'Untrack them')).calls[0][1].content, /doesn't work anymore/);

  state.players = { 1: { ...crew } };
  assert.equal((await cleanup()).content, 'Everyone tracked has their start.gg Discord in this server.');

  // it untracks other people, so someone who isn't a TO is turned away before it looks
  const refused = command('t-o', { subcommand: 'cleanup' });
  refused.memberPermissions = { has: () => false };
  await handleCommand(refused);
  assert.equal(refused.calls[0][1].content, 'Only TOs can clean up the track list.');
});

// the website sends whatever button id it's asked to, so an id seen in another server or under someone else's name
// can't be allowed to do what that question asked
test('a question only takes its answer from the server and the person it was asked', async (t) => {
  t.after(() => { state.messages = {}; });
  state.players = { 1: { ...crew }, 2: { userId: 2, playerId: 20, tag: 'Away', slug: 'user/away', discordId: 'away-discord' } };
  state.messages = {};
  const guild = { members: { fetch: async () => new Map([['crew-discord', {}]]) } };
  const questions = [
    [{ subcommand: 'cleanup' }, 'Untrack them', () => state.players[2] === undefined],
    [{ subcommand: 'auto-posts', values: { sets: false, streams: false } }, 'Turn them off', () => state.messages.sets === false],
  ];
  for (const [options, label, done] of questions) {
    const run = Object.assign(command('t-o', { ...options, guildId: 'here' }), { guild });
    await handleCommand(run);
    const asked = answer(run).components ? answer(run) : run.calls.at(-1)[1];
    const button = asked.components[0].toJSON().components.find((each) => each.label === label);
    const pressed = async (id, user, guildId) => {
      const { calls } = await press({ components: [{ toJSON: () => ({ components: [{ ...button, custom_id: id }] }) }] }, label, user, guildId);
      return calls[0][1].content;
    };
    const mine = button.custom_id;
    assert.match(await pressed(mine, 'runner', 'elsewhere'), /doesn't work anymore/);
    assert.match(await pressed(mine.replace(/runner$/, 'someone-else'), 'someone-else', 'here'), /doesn't work anymore/);
    assert.equal(done(), false);
    assert.doesNotMatch(await pressed(mine, 'runner', 'here'), /doesn't work anymore/);
    assert.equal(done(), true);
  }
});

test('a name that matches nobody suggests the closest tracked, linked or watchlisted one', async () => {
  state.players = { 1: { ...crew, tag: 'Tea | Leo' }, 2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival' } };
  state.links = {};
  state.slippi = { 'crew-uid': { uid: 'crew-uid', code: 'CREW#1', name: 'Crew', userId: 1, rank: 'Gold 2' } };
  const answer = async (name, options) => {
    const run = command(name, options);
    await handleCommand(run);
    return run.calls[0][1].content;
  };

  // part of the name, or a typo or two away
  assert.equal(await answer('stats', { values: { player: 'leo' } }), 'Nobody tracked or linked goes by `leo`. Did you mean **Tea | Leo**?');
  assert.equal(await answer('stats', { values: { player: 'Tea Loe' } }), 'Nobody tracked or linked goes by `Tea Loe`. Did you mean **Tea | Leo**?');
  assert.equal(await answer('player-track', { subcommand: 'remove', values: { player: 'Rivl' } }), 'Nobody tracked goes by `Rivl`. Did you mean **Rival**?');
  // nothing close, or an id from a list that's changed since
  assert.equal(await answer('stats', { values: { player: 'zzzz' } }), 'Nobody tracked or linked goes by `zzzz`. Paste their start.gg profile link or ID, like start.gg/user/abcd1234.');
  assert.match(await answer('stats', { values: { player: '12345' } }), /^Nobody tracked or linked goes by `12345`. Paste their start.gg profile link/);
  // the matchup commands answer a typo the same way, without asking start.gg
  assert.equal(await answer('h2h', { values: { player: '1', opponent: 'Rivl' } }), 'Nobody tracked or linked goes by `Rivl`. Did you mean **Rival**?');
  assert.equal(await answer('predict', { values: { player: 'Rivl', opponent: '1' } }), 'Nobody tracked or linked goes by `Rivl`. Did you mean **Rival**?');

  assert.equal(await answer('slippi', { subcommand: 'remove', values: { player: 'Crw' } }), 'They aren\'t on the Slippi watchlist. Did you mean **Crew (CREW#1)**?');
  assert.equal(await answer('slippi', { subcommand: 'remove', values: { player: 'CREW#2' } }), 'They aren\'t on the Slippi watchlist. Did you mean **Crew (CREW#1)**?');
  assert.match(await answer('slippi', { subcommand: 'remove', values: { player: 'Falco' } }), /Pick someone from the list\./);
  assert.equal(await answer('slippi', { subcommand: 'rank', values: { player: 'Crewe' } }), 'Nobody on the watchlist goes by that. Did you mean **Crew (CREW#1)**?');
});

test('an Undo pressed in another server finds nothing to put back', async () => {
  state.players = { 2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', lastCheck: now } };
  const run = command('player-track', { subcommand: 'remove', values: { player: '2' }, guildId: 'g1' });
  await handleCommand(run);
  const removed = (await press(run.calls[0][1], 'Stop tracking', 'runner', 'g1')).calls[0][1];
  assert.equal(removed.content, 'Stopped tracking Rival.');
  assert.equal(state.players[2], undefined);

  // the same person pressing the same Undo in another server gets the too-late answer, and nothing comes back
  const elsewhere = await press(removed, 'Undo', 'runner', 'g2');
  assert.deepEqual(elsewhere.calls.map(([kind]) => kind), ['update', 'followUp']);
  assert.match(elsewhere.calls[1][1].content, /^Too late to undo/);
  assert.equal(elsewhere.calls[1][1].flags, MessageFlags.Ephemeral);
  assert.equal(state.players[2], undefined);

  // back in its own server the Undo still puts them back
  const home = (await press(removed, 'Undo', 'runner', 'g1')).calls[0][1];
  assert.equal(home.content, 'Tracking Rival again, with the same settings as before.');
  assert.ok(state.players[2]);
});

test('a confirm pressed twice at once in two servers runs once per server', async () => {
  let runs = 0;
  confirmable('server-lock-kind', {
    command: '/server-lock',
    run: () => { runs++; return { content: 'ran' }; },
    cancel: () => 'cancelled',
  });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const pressAs = (guildId) => handleChoice({
    customId: 'confirm:server-lock-kind:target:runner', guildId, user: { id: 'runner' },
    update: async () => { await gate; return 'updated'; },
    reply: async (result) => result,
  });
  const first = pressAs('g1');
  assert.equal(runs, 1);
  // the same press in another server is a different lock, so it runs too instead of hearing one press is enough
  const second = pressAs('g2');
  assert.equal(runs, 2);
  release();
  assert.equal(await first, 'updated');
  assert.equal(await second, 'updated');
  assert.equal(runs, 2);

  // in the same server the double still runs once
  runs = 0;
  let releaseSame;
  const gateSame = new Promise((resolve) => { releaseSame = resolve; });
  const one = handleChoice({
    customId: 'confirm:server-lock-kind:target:runner', guildId: 'g1', user: { id: 'runner' },
    update: async () => { await gateSame; return 'updated'; },
    reply: async (result) => result,
  });
  assert.equal(runs, 1);
  const two = await handleChoice({
    customId: 'confirm:server-lock-kind:target:runner', guildId: 'g1', user: { id: 'runner' },
    update: async () => 'updated',
    reply: async (result) => result,
  });
  assert.match(two.content, /one press is enough/);
  releaseSame();
  assert.equal(await one, 'updated');
  assert.equal(runs, 1);
});

test('a confirm pressed by the wrong user leaves the lock free for whoever ran it', async () => {
  let runs = 0;
  confirmable('lock-kind', {
    command: '/lock',
    run: () => { runs++; return { content: 'ran' }; },
    cancel: () => 'cancelled',
  });
  const pressAs = (user) => handleChoice({
    customId: 'confirm:lock-kind:target:runner', guildId: 'g1', user: { id: user },
    update: async () => assert.fail('a wrong press never updates'),
    reply: async (result) => result,
  });
  const refused = await pressAs('someone-else');
  assert.equal(refused.content, 'Only whoever ran `/lock` can press this.');
  const home = await handleChoice({
    customId: 'confirm:lock-kind:target:runner', guildId: 'g1', user: { id: 'runner' },
    update: async (result) => result,
    reply: async (result) => result,
  });
  assert.equal(home.content, 'ran');
  assert.equal(runs, 1);
});

test('a target with colons in it reaches the command whole', async () => {
  let target;
  confirmable('colon-kind', { command: '/colon', run: (whole) => { target = whole; return { content: 'ok' }; }, cancel: () => 'cancelled' });
  await handleChoice({ customId: 'confirm:colon-kind:a:b:c:runner', user: { id: 'runner' }, update: async () => 'ok' });
  assert.equal(target, 'a:b:c');
});

test('/notification-settings player:all registration hands out the reminders role and takes it back', async () => {
  state.players = { 1: crew, 2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', discordId: 'rival-discord' } };
  Object.assign(state, { regPings: ['outsider'], regRole: 'r1' });
  const roles = new Map([['r1', { id: 'r1', name: 'Reg Reminders', mentionable: true }]]);
  roles.find = (fn) => [...roles.values()].find(fn);
  const holders = new Set(['rival-discord']);
  const members = new Map(['crew-discord', 'rival-discord'].map((id) => [id, {
    id, roles: { cache: { has: () => holders.has(id) }, add: async () => holders.add(id), remove: async () => holders.delete(id) },
  }]));
  const guild = { id: 'g', roles: { cache: roles }, members: { fetch: async () => members } };
  const pressBulk = (bits) => handleButton({
    customId: `confirm:notify_all:${bits}:runner`, user: { id: 'runner' }, guildId: null, guild, isButton: () => true, memberPermissions: { has: () => true },
    reply: async () => {}, update: async () => {}, editReply: async () => {}, followUp: async (payload) => assert.fail(payload.content),
  });
  await pressBulk('---1--');
  assert.deepEqual([...holders].toSorted(), ['crew-discord', 'rival-discord']);
  await pressBulk('---0--');
  assert.deepEqual([...holders], []);
  assert.deepEqual(state.regPings, ['outsider']);
  Object.assign(state, { regPings: [], regRole: null });
});
