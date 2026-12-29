import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { spawn } from 'node:child_process';
import { text } from 'node:stream/consumers';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// the real src/index.js in its own process, so its exits and its signal handlers are the real ones. discord and
// every website are faked by helpers/fake-discord.mjs, and the env is only what's here, so no real token can get in
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const FLAGS = ['--import', new URL('../helpers/fake-discord.mjs', import.meta.url).href, 'src/index.js'];
const TOKENS = { DISCORD_TOKEN: 'test-discord', STARTGG_TOKEN: 'test-startgg' };
const SINGLE = { ...TOKENS, GUILD_ID: 'guild', CHANNEL_ID: 'posts' };

async function runBot(t, env, scenario = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sama-bot-entry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const inherited = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'NODE_V8_COVERAGE'].filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
  const child = spawn(process.execPath, FLAGS, {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000,
    env: { ...inherited, STATE_DIR: dir, PORT: String(30000 + Math.floor(Math.random() * 20000)), FAKE_BOT: JSON.stringify(scenario), ...env },
  });
  const [out, err, [status]] = await Promise.all([text(child.stdout), text(child.stderr), once(child, 'close')]);
  return { status, out, err };
}

// each start is its own process and mostly loading, so they go side by side
describe('the real bot', { concurrency: 4 }, () => {
for (const name of ['DISCORD_TOKEN', 'STARTGG_TOKEN']) {
  test(`with no ${name} it says so and stops`, async (t) => {
    const { [name]: _left, ...env } = TOKENS;
    const { status, err } = await runBot(t, env);
    assert.equal(status, 1);
    assert.match(err, new RegExp(`${name} isn't set`));
  });
}

for (const name of ['GUILD_ID', 'CHANNEL_ID']) {
  test(`a single-server build with no ${name} says so and stops`, async (t) => {
    const { [name]: _left, ...env } = SINGLE;
    const { status, err } = await runBot(t, env);
    assert.equal(status, 1);
    assert.match(err, new RegExp(`${name} isn't set`));
  });
}

const ALERTS = { ALERT_WEBHOOK: 'https://discord.example/hook' };

test('a token start.gg turns down gets an alert and start.gg being down gets logged, and both still start', async (t) => {
  const bad = await runBot(t, { ...SINGLE, ...ALERTS }, { startgg: 'bad-token', settle: 10 });
  assert.equal(bad.status, 0);
  assert.match(bad.err, /bad STARTGG_TOKEN .*nothing from start\.gg works/);
  assert.match(bad.out, /FAKE alert "\*\*start\.gg turned down the bot's token/);
  assert.match(bad.out, /logged in as Bot#0, posting in #posts/);
  const down = await runBot(t, SINGLE, { startgg: 'down', settle: 10 });
  assert.equal(down.status, 0);
  assert.match(down.err, /couldn't check STARTGG_TOKEN .*starting anyway/);
  assert.match(down.out, /logged in as Bot#0, posting in #posts/);
  // one that never answers doesn't hold up the login
  const hangs = await runBot(t, SINGLE, { startgg: 'hangs', settle: 10 });
  assert.match(hangs.out, /logged in as Bot#0, posting in #posts/);
});

test('a login discord turns down stops it, right away for a bad token and after a minute for anything else', async (t) => {
  const bad = await runBot(t, { ...SINGLE, ...ALERTS }, { login: { message: 'An invalid token was provided', code: 'TokenInvalid' } });
  assert.equal(bad.status, 1);
  assert.match(bad.err, /discord login failed: An invalid token was provided/);
  assert.match(bad.out, /FAKE alert "\*\*The bot stopped\*\*\\ndiscord login failed/);
  assert.doesNotMatch(bad.out, /FAKE waits/);
  const down = await runBot(t, SINGLE, { login: { message: 'fetch failed' } });
  assert.equal(down.status, 1);
  assert.match(down.out, /FAKE waits 60000/);
  assert.match(down.err, /discord login failed: fetch failed/);
});

test('a connection discord won\'t take back stops the bot, so the host starts it again', async (t) => {
  const { status, err, out } = await runBot(t, { ...SINGLE, ...ALERTS }, { disconnect: 4004, settle: 500 });
  assert.equal(status, 1);
  assert.match(err, /discord closed the connection for good \(4004\), check DISCORD_TOKEN/);
  assert.match(out, /FAKE alert "\*\*The bot stopped/);
});

test('a single-server start says what\'s wrong with the server or channel, and stops', async (t) => {
  const cases = [
    [{ guildFetch: { code: 10004, message: 'Unknown Guild' } }, /bot isn't in server guild/],
    [{ guildFetch: { message: 'Discord is out' } }, /couldn't load server guild from Discord \(Discord is out\)/],
    [{ register: { code: 50001, message: 'Missing Access' } }, /re-invite the bot with the applications\.commands scope/],
    [{ register: { message: 'Invalid Form Body' } }, /couldn't register the commands \(Invalid Form Body\)/],
    [{ channelFetch: { code: 10003, message: 'Unknown Channel' } }, /can't see a text channel with id posts/],
    [{ channelFetch: { message: 'Discord is out' } }, /couldn't load channel posts from Discord \(Discord is out\)/],
    [{ channels: [{ id: 'posts', text: false }] }, /can't see a text channel with id posts/],
    [{ channels: [{ id: 'posts', denied: ['SendMessages'] }] }, /missing permissions in #posts: SendMessages/],
  ];
  await Promise.all(cases.map(async ([scenario, message]) => {
    const { status, err } = await runBot(t, SINGLE, scenario);
    assert.equal(status, 1, String(message));
    assert.match(err, message);
  }))
});

test('a good start warns about what posts can\'t do, goes live, and a shutdown saves and signs off once', async (t) => {
  const { status, out, err } = await runBot(t, SINGLE, { channels: [{ id: 'posts', denied: ['AttachFiles'], noThreads: true }] });
  assert.equal(status, 0, err);
  assert.match(err, /missing Attach Files in #posts/);
  // the start carries on past a crash halfway, which only shows in the logs
  assert.doesNotMatch(err, /TypeError|ReferenceError/);
  assert.match(out, /FAKE registered \d+/);
  assert.match(out, /logged in as Bot#0, posting in #posts/);
  assert.doesNotMatch(out, /FAKE looked up a start.gg profile/);
  assert.equal(out.match(/got \w+, saving and signing off/g).length, 1);
  assert.match(out, /FAKE destroyed/);
});

test('a save that fails on the way out is logged and it still signs off', async (t) => {
  const { status, out, err } = await runBot(t, SINGLE, { saveFails: true });
  assert.equal(status, 0, err);
  assert.match(err, /couldn't save state on shutdown/);
  assert.match(out, /FAKE destroyed/);
});

test('threads on with no way to start them gets a warning at startup', async (t) => {
  // saved settings come in through the state file, so a first run saves them
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'sama-bot-threads-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ messages: { threads: 'tournament' } }));
  const denied = await runBot(t, { ...SINGLE, STATE_DIR: dir }, { channels: [{ id: 'posts', denied: ['CreatePublicThreads'] }] });
  assert.match(denied.err, /threads are on but can't be started in #posts, missing/);
  const none = await runBot(t, { ...SINGLE, STATE_DIR: dir }, { channels: [{ id: 'posts', noThreads: true }] });
  assert.match(none.err, /threads are on but can't be started in #posts\n/);
});

test('anything from outside a server gets no answer, and neither does what isn\'t a command', async (t) => {
  const { status, out } = await runBot(t, SINGLE, { interactions: [{ inGuild: false }, { kind: 'modal' }] });
  assert.equal(status, 0);
  assert.doesNotMatch(out, /FAKE (reply|defer|edit|followUp)/);
});

test('a command gets its answer, autocomplete gets choices, and a button runs its report', async (t) => {
  const { status, out } = await runBot(t, SINGLE, {
    interactions: [
      { command: 'help', wait: 60 },
      { kind: 'autocomplete', command: 'stats', wait: 60 },
      { kind: 'button', customId: 'choice:nothing', wait: 60 },
    ],
  });
  assert.equal(status, 0);
  assert.match(out, /FAKE (reply|edit|defer)/);
  assert.match(out, /FAKE respond/);
});

test('the real mention listener answers and logs a refused reply without crashing', async (t) => {
  const good = await runBot(t, SINGLE, { messages: [{ content: 'who made you' }] });
  assert.equal(good.status, 0);
  assert.match(good.out, /FAKE mention .*don't answer that/);
  const denied = await runBot(t, SINGLE, { messages: [{ content: 'who made you', fails: true }] });
  assert.equal(denied.status, 0);
  assert.match(denied.err, /mention failed: missing reply permission/);
});

test('AI answers replace their progress message in both mentions and slash commands', async (t) => {
  const result = await runBot(t, { ...SINGLE, ANTHROPIC_API_KEY: 'test-key' }, {
    messages: [{ content: 'How do I beat Palutena as Joker?' }],
    interactions: [{ command: 'ask-me', strings: { prompt: 'Should I attend Monday Night SmashBall?' }, wait: 100 }],
  });
  assert.equal(result.status, 0, result.err);
  assert.match(result.out, /FAKE typing/);
  assert.match(result.out, /FAKE mention .*Direct helper answer/);
  assert.doesNotMatch(result.out, /Checking your question/);
  assert.doesNotMatch(result.out, /FAKE mention edit/);
  assert.match(result.out, /FAKE edit .*Direct helper answer/);
  assert.doesNotMatch(result.out, /Buffalo file covers|Wait 30 seconds/);
});

test('a command that fails hears why however far it got, and a button goes back the way it was', async (t) => {
  // discord refusing the answer is what makes each of these fail, so the error reply has somewhere else to go
  const { status, out, err } = await runBot(t, SINGLE, {
    interactions: [
      // nothing went out yet, so it replies
      { command: 'help', failing: ['reply'], wait: 40 },
      // deferred, so it edits the thinking reply. replied, so it follows up. those being refused too only gets logged
      { command: 'help', failing: ['reply', 'edit', 'followUp'], deferred: true, wait: 40 },
      { command: 'help', failing: ['reply', 'edit', 'followUp'], replied: true, wait: 40 },
      { kind: 'button', customId: 'more:stats:nobody::::', failing: ['defer'], wait: 60 },
    ],
  });
  assert.equal(status, 0, err);
  assert.equal(err.match(/\/help failed:/g).length, 3);
  assert.match(err, /\/stats button failed:/);
  assert.match(out, /FAKE edit/);
  assert.match(out, /FAKE followUp/);
});

test('every command gets a line in the logs with its start.gg requests and its time', async (t) => {
  const { status, out } = await runBot(t, { ...SINGLE }, {
    pages: 30,
    interactions: [{ command: 'stats', booleans: { verbose: true }, strings: { player: 'user/deadbeef' }, untilLogged: 'start.gg requests in' }],
  });
  assert.equal(status, 0);
  assert.match(out, /\/stats verbose: \d+ start\.gg requests in \d+\.\ds/);
  const quick = await runBot(t, { ...SINGLE }, { interactions: [{ command: 'help', untilLogged: 'start.gg requests in' }] });
  assert.match(quick.out, /\/help: 0 start\.gg requests in \d+\.\ds/);
});

test('with a website, commands, buttons and mentions get counted, and the owner\'s don\'t', async (t) => {
  const { readFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'sama-bot-usage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { status, err } = await runBot(t, { ...SINGLE, STATE_DIR: dir, MASTER_KEY: 'test-key', ANTHROPIC_API_KEY: 'test-key' }, {
    owner: { id: 'samatron' },
    interactions: [
      { command: 'help', wait: 60 }, { command: 'help', failing: ['reply'], wait: 60 }, { command: 'help', user: 'samatron', wait: 60 },
      { kind: 'button', customId: 'more:stats:nobody::::', failing: ['defer'], wait: 60 },
    ],
    messages: [{ content: 'How do I beat Palutena as Joker?' }, { content: 'who made you', fails: true }],
  });
  assert.equal(status, 0, err);
  const { usage, ops } = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  const [day] = Object.values(usage);
  assert.deepEqual(Object.fromEntries(Object.entries(day.commands).map(([name, { runs, failed }]) => [name, [runs, failed]])), {
    help: [2, 1], 'stats button': [1, 1], '@mention': [2, 1],
  });
  assert.equal(day.people.length, 2);
  // the answer, and the check that it fits the question
  assert.equal(Object.values(ops.days)[0].ai['claude-haiku-5-5'].answers, 2);
});

const MULTI = { ...TOKENS, MULTI_GUILD: 'true' };

test('a multi-server start with no servers yet says to invite it, and still goes live', async (t) => {
  const { status, out, err } = await runBot(t, MULTI);
  assert.equal(status, 0, err);
  assert.match(err, /bot isn't in any server yet/);
  assert.match(out, /FAKE registered \d+/);
});

test('a rejected team DM registration logs a warning and falls back to server-only commands', async (t) => {
  const { status, out, err } = await runBot(t, MULTI, {
    register: { once: true, message: 'User Install disabled' }, guilds: [{ id: 'guild' }],
  });
  assert.equal(status, 0, err);
  assert.match(err, /couldn't register \/help, \/go-bills and \/go-sabres for DMs and group chats/);
  assert.match(out, /FAKE registered \d+/);
});

test('a multi-server start goes live before every server\'s commands are sent, and splits its connection when discord says to', async (t) => {
  const { status, out, err } = await runBot(t, MULTI, { guilds: [{ id: 'slow', register: { never: true } }, { id: 'good' }] });
  assert.equal(status, 0, err);
  assert.match(out, /FAKE shards "auto"/);
  assert.doesNotMatch(out, /never went live/);
});

test('a multi-server start goes through each server\'s channel, skipping what it can\'t use', async (t) => {
  const { readFileSync, writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'sama-bot-multi-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const saved = (channelId) => ({ channelId });
  writeFileSync(join(dir, 'state.json'), JSON.stringify({
    guilds: { left: saved('c-left'), back: { ...saved('c-back'), left: { at: 1, name: 'Back' } }, none: {}, broken: saved('c-broken'), gone: saved('c-gone'), voice: saved('c-voice'), locked: saved('c-locked'), good: saved('c-good') },
  }));
  const { status, out, err } = await runBot(t, { ...MULTI, STATE_DIR: dir }, {
    guilds: [
      { id: 'none', name: 'No Channel', register: { message: 'Registration unavailable' } }, { id: 'broken', name: 'Broken' }, { id: 'gone', name: 'Gone' },
      { id: 'voice', name: 'Voice' }, { id: 'locked', name: 'Locked' }, { id: 'good', name: 'Good' }, { id: 'back', name: 'Back' },
    ],
    channels: [
      { id: 'c-broken', fails: { message: 'Discord is out' } }, { id: 'c-gone', fails: { code: 10003, message: 'Unknown Channel' } },
      { id: 'c-voice', text: false }, { id: 'c-locked', name: 'locked', denied: ['SendMessages'] }, { id: 'c-good', name: 'good' },
    ],
    joins: [{ id: 'new', name: 'New Server' }, { id: 'good', name: 'Good' }],
    leaves: [{ id: 'good', name: 'Good' }, { id: 'nameless', name: null }],
    settle: 60,
  });
  assert.equal(status, 0, err);
  assert.match(err, /could not register commands for none/);
  assert.match(err, /no posts channel set in No Channel/);
  assert.match(err, /couldn't load posts channel for Broken \(Discord is out\)/);
  // a channel that's just gone isn't worth a second line
  assert.doesNotMatch(err, /couldn't load posts channel for Gone/);
  assert.match(err, /no posts channel set in Gone/);
  assert.match(err, /can't see a text channel for Voice/);
  assert.match(err, /missing permissions in #locked \(Locked\): SendMessages/);
  assert.match(out, /posting in #good \(Good\)/);
  assert.match(out, /joined New Server, run \/t-o auto-posts/);
  assert.doesNotMatch(out, /FAKE looked up a start.gg profile/);
  const { guilds } = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  assert.ok(guilds.new.messages.commandsOff.includes('stats'));
  assert.equal(guilds.new.messages.sets, false);
  assert.equal(guilds.new.messages.backOnline, false);
  assert.equal(guilds.good.messages.commandsOff, undefined);
  assert.match(out, /left Good, keeping its saved entry/);
  // one that removed the bot counts from when it left, or from this start if that was while it was off
  assert.equal(guilds.good.left.name, 'Good');
  assert.ok(guilds.left.left.at > 1);
  assert.equal(guilds.back.left, null);
  assert.match(out, /left nameless, keeping its saved entry/);
});

test('a blocked server gets no commands and no hello, only the bot leaving again', async (t) => {
  const { writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'sama-bot-blocked-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const entry = { at: 1, by: 'Sammy', name: 'Bad', reason: null };
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ blockedServers: { bad: entry, back: entry, stuck: entry } }));
  const { status, out, err } = await runBot(t, { ...MULTI, STATE_DIR: dir }, {
    guilds: [{ id: 'bad', name: 'Bad' }, { id: 'stuck', name: 'Stuck', leave: { message: 'Discord is out' } }],
    joins: [{ id: 'back', name: 'Back', systemChannel: { id: 'system-back', name: 'general' } }],
    settle: 60,
  });
  assert.equal(status, 0, err);
  assert.deepEqual(out.match(/FAKE left .*/g), ['FAKE left "bad"', 'FAKE left "back"']);
  assert.match(err, /couldn't leave Stuck, which is blocked \(Discord is out\)/);
  assert.doesNotMatch(out, /FAKE sent|joined Back/);
});

test('a server that just added the bot gets one hello in its system channel, where the bot can post', async (t) => {
  const hello = (id) => ({ id: `system-${id}`, name: 'general' });
  const { status, out, err } = await runBot(t, { ...MULTI, DISCORD_CLIENT_SECRET: 'not-a-real-one', SITE_URL: 'https://bot.example' }, {
    guilds: [{ id: 'here', name: 'Here', systemChannel: hello('here') }],
    joins: [
      { id: 'new', name: 'New', systemChannel: hello('new') }, { id: 'here', name: 'Here', systemChannel: hello('here') }, { id: 'quiet', name: 'Quiet' },
      { id: 'locked', name: 'Locked', systemChannel: { ...hello('locked'), denied: ['SendMessages'] } },
      { id: 'refusing', name: 'Refusing', systemChannel: { ...hello('refusing'), refuses: { message: 'Discord is out' } } },
    ],
    settle: 60,
  });
  assert.equal(status, 0, err);
  const sent = out.match(/FAKE sent .*/g);
  assert.equal(sent.length, 1, sent.join('\n'));
  assert.match(sent[0], /Thanks for adding me\..*Manage Server.*https:\/\/bot\.example\/servers\/new/);
  assert.match(out, /joined Refusing/);
  assert.doesNotMatch(err, /Discord is out/);

  const noSite = await runBot(t, MULTI, { joins: [{ id: 'new', name: 'New', systemChannel: hello('new') }], settle: 60 });
  assert.match(noSite.out, /FAKE sent .*pick a channel with `\/t-o auto-posts channel:`/);
});

test('switching to multi-server keeps the old server\'s data, moved over on its first start', async (t) => {
  const { readFileSync, writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'sama-bot-migrate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ players: { 1: { userId: 1, playerId: 10, tag: 'Kept', slug: 'user/kept' } } }));
  const { status, err } = await runBot(t, { ...MULTI, STATE_DIR: dir, GUILD_ID: 'old', CHANNEL_ID: 'c-old' }, {
    guilds: [{ id: 'old', name: 'Old' }], channels: [{ id: 'c-old', name: 'old' }],
  });
  assert.equal(status, 0, err);
  const saved = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  assert.equal(saved.guilds.old.players[1].tag, 'Kept');
});

});
