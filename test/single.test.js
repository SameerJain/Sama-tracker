import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// single-server mode is the default: its channel setting and other data live on the root
const directory = mkdtempSync(join(tmpdir(), 'sama-single-'));
process.env.STATE_DIR = directory;
delete process.env.MULTI_GUILD;
delete process.env.ANTHROPIC_API_KEY;
const { isMultiGuild, state } = await import('../src/store.js');
const { commands } = await import('../src/commands/definitions.js');
const { registeredCommands, anywhereCommands } = await import('../src/commands/index.js');
const { help } = await import('../src/embeds/system.js');
const { MESSAGE_TYPES } = await import('../src/message-settings.js');
after(() => rmSync(directory, { recursive: true, force: true }));

test('single-server builds can pick one channel and read the root', async () => {
  assert.equal(isMultiGuild(), false);
  const settings = commands.find((command) => command.name === 't-o').options.find((option) => option.name === 'auto-posts');
  assert.equal(settings.options.some((option) => option.name === 'channel'), true, 'single-server builds can replace CHANNEL_ID with their saved channel');
  // registered to the one server, so they never show in DMs and need no contexts. /go-bills also goes globally for DMs
  assert.ok(commands.every((command) => command.contexts === undefined));
  assert.ok(registeredCommands().some((command) => command.name === 'go-bills'));
  assert.deepEqual(anywhereCommands().map((command) => [command.name, command.contexts]), [['go-bills', [1, 2]]]);
  assert.match(JSON.stringify(help(false)), /\/t-o auto-posts channel:/);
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
      state.messages = { commandsOff: off ? ['stats', 'matchmaking', 'slippi', 'fun', 'data', 'socials', 'samai', 'bills', 'tournaments'] : [], ...posts };
      const names = registeredCommands().map((command) => command.name);
      for (const name of ['stats', 'slippi', 'matchmaking', 'view_pfp', 'data', 'socials', 'samai', 'go-bills', 'upcoming']) {
        assert.equal(names.includes(name), !off, name);
        for (const verbose of [false, true]) {
          assert.equal(JSON.stringify(help(verbose)).includes(`\`/${name}`), !off, `${name} in help (verbose: ${verbose})`);
        }
      }
      assert.ok(names.includes('help'));
      assert.equal(JSON.stringify(help(true)).includes('**Set results.**'), !off);
      // the short card's run-on lines keep whatever is on, and a section with nothing on drops out whole
      const short = help(false)[0].data.description;
      assert.equal(short.includes('`/slippi leaderboard` netplay ranks · `/matchmaking role game:` get game pings'), !off);
      assert.match(short, /`\/t-o auto-posts` what posts here · `\/sama-status`/);
      assert.doesNotMatch(short, /^-# ?$/m);
      assert.equal(JSON.stringify(help(true)).includes('Posted here for tournaments'), !off);
    }
  } finally {
    state.messages = previous;
  }
});
