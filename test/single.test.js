import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// single-server mode is the default: its channel setting and other data live on the root
const directory = mkdtempSync(join(tmpdir(), 'sama-single-'));
process.env.STATE_DIR = directory;
delete process.env.MULTI_GUILD;
delete process.env.MASTER_KEY;
delete process.env.ADMIN_SECRET;
delete process.env.ANTHROPIC_API_KEY;
const { isMultiGuild, state } = await import('../src/store.js');
const { COMMAND_GROUPS, commands, groupOf } = await import('../src/commands/definitions.js');
const { registeredCommands, anywhereCommands } = await import('../src/commands/index.js');
const { help } = await import('../src/commands/help.js');
const { MESSAGE_TYPES, messageEnabled } = await import('../src/message-settings.js');
after(() => rmSync(directory, { recursive: true, force: true }));

test('single-server builds can pick one channel and read the root', async () => {
  assert.equal(isMultiGuild(), false);
  const settings = commands.find((command) => command.name === 't-o').options.find((option) => option.name === 'auto-posts');
  assert.equal(settings.options.some((option) => option.name === 'channel'), true, 'single-server builds can replace CHANNEL_ID with their saved channel');
  // registered to the one server, so they never show in DMs and need no contexts. team commands also go globally for DMs
  assert.ok(commands.every((command) => command.contexts === undefined));
  assert.ok(registeredCommands().some((command) => command.name === 'go-bills'));
  assert.deepEqual(anywhereCommands().map((command) => [command.name, command.contexts]), [['go-bills', [1, 2]], ['go-sabres', [1, 2]]]);
  assert.match(JSON.stringify(help(false)), /\*\*\/t-o auto-posts\*\*/);
});


test('the saved single-server channel overrides the environment default', async () => {
  const { state, postsChannelId } = await import('../src/store.js');
  const previous = process.env.CHANNEL_ID;
  try {
    process.env.CHANNEL_ID = 'default';
    state.channelId = null;
    assert.equal(postsChannelId(), 'default');
    state.channelId = 'picked';
    assert.equal(postsChannelId(), 'picked');
  } finally {
    state.channelId = null;
    if (previous === undefined) delete process.env.CHANNEL_ID;
    else process.env.CHANNEL_ID = previous;
  }
});

test('off groups are omitted from registration and both help views until enabled again', () => {
  const previous = state.messages;
  try {
    for (const off of [true, false]) {
      const posts = Object.fromEntries(Object.keys(MESSAGE_TYPES).map((type) => [type, !off]));
      state.messages = { commandsOff: off ? ['stats', 'matchmaking', 'slippi', 'fun', 'data', 'socials', 'samai', 'bills', 'sabres', 'tournaments'] : [], ...posts };
      const names = registeredCommands().map((command) => command.name);
      for (const name of ['stats', 'slippi', 'matchmaking', 'view_pfp', 'buffalo-data', 'socials', 'samai', 'go-bills', 'go-sabres', 'tracked-upcoming']) {
        assert.equal(names.includes(name), !off, name);
        for (const verbose of [false, true]) {
          assert.equal(JSON.stringify(help(verbose)).includes(`**/${name}`), !off, `${name} in help (verbose: ${verbose})`);
        }
      }
      assert.ok(names.includes('help'));
      const text = help(true).map((card) => card.data.description).join('\n');
      assert.equal(text.includes('**Set results**'), !off);
      // a section with nothing on drops out whole
      for (const area of ['Slippi', 'Matchmaking', 'Fun', 'Options on stat commands']) assert.equal(text.includes(`### ${area}\n`), !off, area);
      assert.match(text, /### Automatic posts\n[^]*\*\*Back online\*\*/);
      state.messages.backOnline = false;
      const quiet = help(true).map((card) => card.data.description).join('\n');
      assert.doesNotMatch(quiet, /\*\*Back online\*\*/);
      assert.equal(quiet.includes('### Automatic posts'), !off);
    }
  } finally {
    state.messages = previous;
  }
});

// every command and subcommand discord would list, by its full name
const registeredNames = () => {
  const names = [];
  const walk = (path, { options = [] }) => {
    const subs = options.filter(({ type }) => type <= 2);
    if (!subs.length) names.push(path);
    for (const sub of subs) walk(`${path} ${sub.name}`, sub);
  };
  for (const command of registeredCommands()) walk(command.name, command);
  return names;
};
const SETUP = [
  'help', 't-o role add', 't-o role set', 't-o role set-reminders', 't-o role remove', 't-o role list',
  't-o auto-posts', 't-o standings', 't-o schedule', 't-o feature-select', 't-o channels',
];

test('with every switch off only /help is left, and /t-o setup too when there is no web page to change things on', (t) => {
  t.after(() => { delete process.env.MASTER_KEY; });
  const previous = state.messages;
  try {
    state.messages = { commandsOff: Object.keys(COMMAND_GROUPS) };
    assert.deepEqual(registeredNames().sort(), [...SETUP].sort());
    process.env.MASTER_KEY = 'test-key';
    assert.deepEqual(registeredNames(), ['help']);
    for (const verbose of [false, true]) assert.doesNotMatch(JSON.stringify(help(verbose)), /\/t-o|TO commands/);
    state.messages = {};
    // everything else has a switch, and a command nobody gave a group to fails here
    assert.deepEqual(registeredNames().filter((name) => !groupOf(name)), ['help']);
  } finally {
    state.messages = previous;
  }
});

test('each switch takes its own commands out of Discord and out of both help views, and nothing else', (t) => {
  process.env.MASTER_KEY = 'test-key';
  t.after(() => { delete process.env.MASTER_KEY; });
  const previous = state.messages;
  const posts = Object.fromEntries(Object.keys(MESSAGE_TYPES).map((type) => [type, true]));
  try {
    state.messages = { ...posts };
    const all = registeredNames();
    for (const group of Object.keys(COMMAND_GROUPS)) {
      state.messages = { ...posts, commandsOff: [group] };
      assert.deepEqual(registeredNames(), all.filter((name) => groupOf(name) !== group), group);
      for (const verbose of [false, true]) {
        // the one /t-o role command that's on the matchmaking switch
        let text = help(verbose).map((card) => card.data.description).join('\n');
        if (group === 'setup') text = text.replaceAll('/t-o role set-matchmaking', '');
        const named = COMMAND_GROUPS[group].commands.filter((name) => new RegExp(`${name.includes(' ') && !name.startsWith('t-o ') ? '' : '/'}${name}(?![\\w-])`).test(text));
        assert.deepEqual(named, [], `${group} is off, but /help verbose:${verbose} still names it`);
      }
    }
  } finally {
    state.messages = previous;
  }
});

test('/go-bills and /go-sabres and the two automatic final scores are four separate switches', () => {
  const previous = state.messages;
  const teams = ['bills', 'sabres'];
  try {
    for (const on of ['/bills', '/sabres', 'bills', 'sabres', null]) {
      state.messages = {
        commandsOff: teams.filter((team) => `/${team}` !== on),
        ...Object.fromEntries(teams.map((team) => [team, team === on])),
      };
      const names = registeredNames();
      assert.deepEqual(teams.filter((team) => names.includes(`go-${team}`)).map((team) => `/${team}`), on?.startsWith('/') ? [on] : [], `${on} command`);
      assert.deepEqual(teams.filter((team) => messageEnabled(team)), teams.includes(on) ? [on] : [], `${on} results`);
    }
  } finally {
    state.messages = previous;
  }
});

test('notification and post options follow live switches without changing the full definitions', (t) => {
  const previous = state.messages;
  t.after(() => { state.messages = previous; });
  const options = () => registeredCommands().find((cmd) => cmd.name === 'notification-settings')?.options.map(({ name }) => name);
  const setup = () => registeredCommands().find((cmd) => cmd.name === 't-o').options.find((sub) => sub.name === 'auto-posts').options.map(({ name }) => name);
  for (const language of ['en', 'es']) {
    state.messages = { language, calls: false, next: true, streams: false, registration: false, events: false, starting: false, sets: false };
    assert.deepEqual(options(), ['user', 'player', 'next']);
    assert.ok(setup().includes('threads'));
    state.messages.next = false;
    assert.equal(options(), undefined);
    for (const verbose of [true, false]) assert.doesNotMatch(help(verbose).map((card) => card.data.description).join(''), /notification-settings/);
    for (const option of ['threads', 'starting_list', 'starting_max', 'event_length', 'set_colors']) assert.ok(!setup().includes(option), option);
    for (const option of ['events', 'starting', 'sets', 'streams', 'calls', 'next', 'registration']) assert.ok(setup().includes(option), option);
    Object.assign(state.messages, { registration: true, events: true, starting: true, sets: true });
    assert.deepEqual(options(), ['user', 'player', 'registration', 'dm_registration', 'dm_start', 'all']);
    for (const option of ['threads', 'starting_list', 'starting_max', 'event_length', 'set_colors']) assert.ok(setup().includes(option));
    state.messages.commandsOff = ['pings'];
    assert.equal(options(), undefined);
  }
});

test('the private option is only offered when the server gives members a choice', (t) => {
  const previous = state.messages;
  t.after(() => { state.messages = previous; });
  for (const statReplies of ['both', 'private', 'public']) {
    state.messages = { statReplies };
    const options = registeredCommands().find((cmd) => cmd.name === 'stats').options;
    assert.equal(options.some((option) => option.name === 'private'), statReplies === 'both');
    const text = help(true).map((card) => card.data.description).join('');
    assert.equal(text.includes('private:True'), statReplies === 'both');
    if (statReplies !== 'both') assert.ok(text.includes(`Stat replies here are ${statReplies}`));
  }
});
