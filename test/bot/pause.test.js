import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { Collection, MessageFlags, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { fakeInteraction, replies } from '../helpers/interaction.js';
import '../helpers/bot.js';

process.env.MASTER_KEY = 'test-key';
process.env.GUILD_ID = 'guild-1';

const { state } = await import('../../src/store.js');
const { handleAutocomplete } = await import('../../src/commands/autocomplete.js');
const { handleButton } = await import('../../src/commands/buttons.js');
const { handleCommand } = await import('../../src/commands/index.js');
const { activePause, commandsPaused, messageEnabled, switchedOn } = await import('../../src/message-settings.js');
const { registeredCommands } = await import('../../src/commands/definitions.js');
const { masterAction, masterSnapshot, setMasterClient } = await import('../../src/master/index.js');

const now = () => Math.floor(Date.now() / 1000);
const MOD = PermissionFlagsBits.ManageGuild;
beforeEach(() => { state.messages = {}; state.toRole = { id: 'gone', members: [] }; state.channelId = 'bots'; });

async function run(command, { values, permissions = 0n, roles = [], channelId = 'bots', master = false } = {}) {
  const guild = { id: 'guild-1', roles: { cache: new Collection([['to', { id: 'to', name: 'TO' }]]) } };
  const interaction = fakeInteraction(command, {
    values, user: 'sam', guildId: 'guild-1', guild, channelId, channel: { id: channelId, isThread: () => false }, master,
    member: { roles: { cache: new Map(roles.map((id) => [id, { id }])) } }, memberPermissions: new PermissionsBitField(permissions), client: { user: { id: 'bot' } },
  });
  await handleCommand(interaction);
  return replies(interaction)[0];
}

test('Manage Server or the TO role pauses a server from any channel, and nobody else can', async () => {
  assert.match((await run('t-o pause', { values: { what: 'all' } })).content, /pause the bot/);
  assert.equal(activePause(), null);
  // Manage Server is enough even once the server has a TO role
  state.toRole = { id: 'to', members: [] };
  const reply = await run('t-o pause', { values: { what: 'all' }, permissions: MOD, channelId: 'general' });
  assert.match(reply.content, /Commands and automatic posts are off.*turns it back on/);
  assert.equal(reply.flags, MessageFlags.Ephemeral);
  assert.deepEqual(state.messages.pause, { what: 'all', until: null });
  state.messages = {};
  await run('t-o pause', { values: { what: 'posts', for: '24h' }, roles: ['to'] });
  assert.equal(state.messages.pause.what, 'posts');
  assert.ok(Math.abs(state.messages.pause.until - now() - 86400) < 5);
  assert.match((await run('t-o pause', { values: { what: 'sideways' }, permissions: MOD })).content, /Pick everything/);
});

test('a full pause stops commands, buttons, pickers and posts, says why once, and leaves every switch alone', async () => {
  state.messages = { pause: { what: 'all', until: now() + 3600 } };
  const before = registeredCommands().map(({ name }) => name);
  assert.match((await run('help')).content, /paused in this server until <t:\d+:f>.*Manage Server/);
  state.messages.pause.until = null;
  assert.match((await run('help')).content, /paused in this server\. A TO/);
  const pressed = [];
  await handleButton({ customId: 'report:h2h', guild: { id: 'guild-1' }, user: { id: 'sam' }, reply: async (body) => pressed.push(body) });
  assert.match(pressed[0].content, /paused in this server/);
  const choices = [];
  await handleAutocomplete({ commandName: 'stats', guild: { id: 'guild-1' }, user: { id: 'sam' }, respond: async (list) => choices.push(list), options: { getFocused: () => ({ name: 'player', value: '' }), getSubcommandGroup: () => null, getSubcommand: () => null } });
  assert.deepEqual(choices, [[]]);
  assert.equal(messageEnabled('sets'), false);
  assert.equal(switchedOn('sets'), true);
  assert.deepEqual(registeredCommands().map(({ name }) => name), before);
  // the owner's page still answers
  assert.match(JSON.stringify(await run('help', { master: true })), /Sama-tracker|\/help/);
});

test('pausing only the posts leaves commands working', async () => {
  state.messages = { pause: { what: 'posts', until: null } };
  assert.equal(commandsPaused(), false);
  assert.equal(messageEnabled('sets'), false);
  assert.doesNotMatch(JSON.stringify(await run('help')), /paused in this server/);
});

test('what comes due during a pause stays skipped after it, timed or resumed by hand', async () => {
  const at = now();
  state.messages = { pause: { what: 'all', until: at - 60 } };
  assert.equal(activePause(), null, 'a timed one ends on its own');
  assert.equal(messageEnabled('sets', at - 90), false);
  assert.equal(messageEnabled('sets', at - 30), true);
  state.messages = { pause: { what: 'posts', until: null } };
  assert.match((await run('t-o pause', { values: { what: 'resume' }, permissions: MOD })).content, /stay skipped/);
  assert.equal(messageEnabled('sets', at - 1), false);
  assert.equal(messageEnabled('sets', now() + 1), true);
  assert.equal((await run('t-o pause', { values: { what: 'resume' }, permissions: MOD })).content, 'Nothing is paused.');
});

test('a trial that ran out pauses everything until someone resumes it', async () => {
  state.messages = { trialEnds: now() + 60 };
  assert.equal(activePause(), null);
  state.messages.trialEnds = now() - 1;
  assert.deepEqual(activePause(), { what: 'all', until: null, trial: true });
  await run('t-o pause', { values: { what: 'resume' }, permissions: MOD });
  assert.equal(activePause(), null);
  assert.equal('trialEnds' in state.messages, false);
});

test('pausing again after a trial ended replaces the trial pause', async () => {
  state.messages = { trialEnds: now() - 1 };
  assert.deepEqual(activePause(), { what: 'all', until: null, trial: true });
  await run('t-o pause', { values: { what: 'posts' }, permissions: MOD });
  assert.deepEqual(activePause(), { what: 'posts', until: null });
  assert.equal(commandsPaused(), false, 'commands work again, as the reply said');
  // and a timed everything pause really ends on its own instead of the trial holding it forever
  state.messages = { trialEnds: now() - 1 };
  const at = now();
  await run('t-o pause', { values: { what: 'all', for: '1h' }, permissions: MOD });
  assert.equal(activePause(at + 3601), null);
});

test('/master says it\'s paused and won\'t post into a paused server', async (t) => {
  setMasterClient({ guilds: { cache: new Map([['guild-1', { id: 'guild-1', name: 'Here', channels: { cache: new Map() }, roles: { cache: new Map() }, members: { cache: new Map(), fetch: async () => { throw new Error('unknown member'); } } }]]) }, application: { owner: { id: 'owner' } }, user: { id: 'bot', displayAvatarURL: () => '' }, users: { fetch: async () => ({ id: 'owner' }) } });
  t.after(() => setMasterClient(null));
  state.messages = { pause: { what: 'posts', until: null } };
  assert.deepEqual(masterSnapshot('guild-1').pause, { what: 'posts', until: null });
  assert.match((await masterAction('guild-1', 'force', { type: 'sets' })).error, /paused/);
  state.messages.pause.what = 'all';
  assert.match((await masterAction('guild-1', 'command', { name: 'buffalo-data', discord: true })).error, /paused/);
  assert.equal((await masterAction('guild-1', 'command', { name: 'buffalo-data', discord: false })).ok, true);
});
