// what the website's usage pages count, and what they must never keep
import { openPage } from '../helpers/master-page.js';
import { KEY, fakeServer, signIn } from '../helpers/website.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { claudeClient } from '../../src/ai/claude.js';
import { HELPER_MODEL, MODEL } from '../../src/fun/generated.js';
import { adminSnapshot } from '../../src/master/snapshot.js';
import { PRICES, botUsage, countAnswer, countMinute, countRun, dayOf, ownerId, spentToday, usageReport } from '../../src/master/usage.js';
import { forGuild, state } from '../../src/store.js';

const client = { application: { owner: { id: 'samatron' } } };
const HOUR = 3_600_000;
// 8pm in buffalo, which is already the next day in utc
const EVENING = Date.parse('2026-12-10T01:00:00Z');
const run = (extra, now = EVENING) => countRun({ client, guildId: 'home', userId: 'sam', name: 'stats', ms: 900, ...extra }, now);

// this took 40 seconds before, and nothing else in the bot ran while it did
test('the admin pages open in about a second with a thousand servers and five thousand accounts', async () => {
  signIn();
  for (let i = 0; i < 1000; i++) {
    const { usage } = forGuild(`s${i}`);
    for (let day = 0; day < 30; day++) usage[dayOf(Date.now() - day * 24 * HOUR)] = { commands: { h2h: { runs: 1 } }, within: {}, people: ['a'] };
  }
  const at = Math.floor(Date.now() / 1000);
  for (let i = 0; i < 5000; i++) {
    state.users[`u${i}`] = { name: `u${i}`, firstAt: 1, lastAt: i };
    state.webSessions[`h${i}`] = { user: `u${i}`, at, seenAt: at };
  }
  const began = performance.now();
  const { users } = await adminSnapshot({ owner: true, id: 'samatron', sessionId: 'none' });
  assert.ok(performance.now() - began < 8000, `took ${performance.now() - began}ms`);
  assert.deepEqual([users.length, users[0].sessions], [5000, 1]);
});

test('commands, people and how long 95% took add up over days, without anyone\'s id', () => {
  for (let i = 0; i < 18; i++) run({ requests: 2 });
  run({ ms: 7500, requests: 4 });
  run({ userId: 'tea', ms: 2_000_000, failed: true });
  run({ userId: 'tea', name: 'h2h' }, EVENING + 24 * HOUR);
  const report = usageReport(EVENING + 24 * HOUR);
  assert.deepEqual([report.runs, report.failed, report.returning], [21, 1, 1]);
  assert.deepEqual(report.active, { today: 1, week: 2, month: 2 });
  assert.equal(report.within, 8);
  assert.deepEqual(report.commands.map(({ name, runs, requests }) => [name, runs, requests]), [['stats', 20, 40], ['h2h', 1, 0]]);
  assert.deepEqual(report.days.slice(0, 3).map(({ day, runs, people }) => [day, runs, people]), [
    ['2026-12-10', 1, 1], ['2026-12-09', 20, 2], ['2026-12-08', 0, 0],
  ]);
  assert.doesNotMatch(JSON.stringify([state.usage, report]), /"sam"|"tea"|samatron/);
  const [code] = state.usage['2026-12-09'].people;
  assert.ok(!JSON.stringify(report).includes(code), 'the codes for people stay off the page too');
});

test('the owner, DMs and a bot with no website don\'t count, but what claude costs always does', (t) => {
  run({ userId: 'samatron' });
  run({ guildId: null });
  assert.equal(ownerId({ application: { owner: { id: 'team', ownerId: 'captain' } } }), 'captain');
  t.after(() => Object.assign(process.env, { MASTER_KEY: KEY, DISCORD_CLIENT_SECRET: 'client-secret' }));
  delete process.env.MASTER_KEY;
  delete process.env.DISCORD_CLIENT_SECRET;
  run();
  countMinute({ online: true, limited: 1 });
  assert.deepEqual([state.usage, state.ops], [{}, {}]);
  // the daily limit goes by it
  countAnswer(MODEL, { input_tokens: 1_000_000 });
  assert.equal(spentToday(), PRICES[MODEL].input);
});

test('counting that fails only gets logged', (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  state.usage = null;
  run();
  assert.equal(logged.mock.calls[0].arguments[0], 'couldn\'t count a command:');
});

test('old days go, and a slow server says so', () => {
  run({}, EVENING - 40 * 24 * HOUR);
  run({ ms: 1_000_000 });
  assert.deepEqual(Object.keys(state.usage), ['2026-12-09']);
  assert.equal(usageReport(EVENING).within, 'more');
  // reading the totals drops them too, for a server nobody runs anything in
  const nothing = { commands: {}, within: {}, people: [] };
  state.usage = { '2020-01-01': nothing, '2026-12-01': nothing };
  usageReport(EVENING);
  assert.deepEqual(Object.keys(state.usage), ['2026-12-01']);
});

test('uptime is the share of minutes since counting started, across midnight and both kinds of day', () => {
  // counting starts 2 hours before midnight in buffalo. the first hour is up, then nothing until midnight
  const start = Date.parse('2026-12-10T03:00:00Z');
  for (let minute = 0; minute < 60; minute++) countMinute({ online: true, limited: 0 }, start + minute * 60_000);
  for (let minute = 120; minute < 180; minute++) {
    countMinute({ online: minute < 150, limited: minute === 130 ? 3 : 0 }, start + minute * 60_000);
  }
  const report = botUsage(start + 3 * HOUR);
  assert.deepEqual(report.days.slice(0, 3).map(({ uptime }) => uptime), [0.5, 0.5, null]);
  assert.equal(report.uptime, 0.5);
  assert.equal(report.limited, 3);
  // the 23 hour day in march and the 25 hour one in november are both whole
  for (const [day, minutes] of [['2026-03-08', 23 * 60], ['2026-11-01', 25 * 60]]) {
    state.ops = { since: 0, days: { [day]: { up: minutes, limited: 0, ai: {} } } };
    const { days } = botUsage(Date.parse(day) + 36 * HOUR);
    assert.equal(days.find((each) => each.day === day).uptime, 1, day);
  }
  state.ops = {};
  assert.equal(botUsage(EVENING).uptime, null);
});

const cost = () => botUsage(EVENING).cost.toFixed(4);
const kinds = () => botUsage(EVENING).kinds.map((each) => [each.kind, each.answers, each.cost.toFixed(4)]);

test('AI cost follows each model\'s prices, long haiku prompts and web searches', () => {
  for (const model of [MODEL, HELPER_MODEL]) assert.ok(PRICES[model], `${model} has no price`);
  const million = { input_tokens: 1_000_000, output_tokens: 1_000_000 };
  countAnswer('claude-sonnet-5-5', { ...million, cache_creation_input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 }, EVENING);
  assert.equal(cost(), '14.6000');
  state.ops = {};
  countAnswer('claude-haiku-5-5', { input_tokens: 100_000, output_tokens: 10_000 }, EVENING);
  assert.equal(cost(), '0.0150');
  const searched = { server_tool_use: { web_search_requests: 2 } };
  countAnswer('claude-haiku-5-5', { input_tokens: 100_001, output_tokens: 10_000, ...searched }, EVENING);
  assert.equal(cost(), '0.1100');
  countAnswer('claude-next', million, EVENING);
  assert.deepEqual(botUsage(EVENING).models.map(({ model, answers, priced }) => [model, answers, priced]), [
    ['claude-haiku-5-5', 2, true], ['claude-next', 1, false],
  ]);
});

test('AI cost is split into fun posts and everything else, where days saved before the split go', () => {
  const prompt = { input_tokens: 100_000 };
  const forgetKinds = () => { delete Object.values(state.ops.days)[0].ai[HELPER_MODEL].kinds; };
  countAnswer(HELPER_MODEL, prompt, EVENING);
  countAnswer(MODEL, prompt, EVENING, 'fun');
  assert.deepEqual(kinds(), [['fun', 1, '0.2000'], ['other', 1, '0.0100']]);
  forgetKinds();
  assert.deepEqual(kinds(), [['fun', 1, '0.2000'], ['other', 1, '0.0100']]);
  assert.equal(cost(), '0.2100');
  // and they stay there when a new kind lands on that day
  countAnswer(HELPER_MODEL, prompt, EVENING, 'fun');
  assert.deepEqual(kinds(), [['fun', 2, '0.2100'], ['other', 1, '0.0100']]);
});

test('every answer from a claude client gets counted', async (t) => {
  assert.equal(claudeClient(1000), null);
  t.after(() => delete process.env.ANTHROPIC_API_KEY);
  process.env.ANTHROPIC_API_KEY = 'fake';
  globalThis.fetch = async () => Response.json({
    content: [{ type: 'text', text: 'hi' }], usage: { input_tokens: 1000, output_tokens: 100 },
  });
  const answer = await claudeClient(1000).messages.create({ model: MODEL, max_tokens: 10, messages: [] });
  assert.equal(answer.content[0].text, 'hi');
  assert.equal(botUsage().models[0].cost.toFixed(4), '0.0030');
  // a client made for one kind counts there instead
  await claudeClient(1000, 'fun').messages.create({ model: HELPER_MODEL, max_tokens: 10, messages: [] });
  assert.deepEqual(botUsage().kinds.map(({ kind, answers }) => [kind, answers]), [['fun', 1], ['other', 1]]);
});

test('the page shows the totals, and says when there\'s nothing yet', async () => {
  signIn(fakeServer());
  const page = await openPage('/servers/home/usage');
  const { view } = page;
  assert.match(view(), /<dt>Commands<\/dt><dd>0<\/dd>[\s\S]*Nothing run yet/);
  await page.visit('/admin/usage');
  assert.match(view(), /<dt>Uptime<\/dt><dd><span class="mute">Not counted/);
  assert.match(view(), /\$0\.00, estimated<small>No answers yet/);

  const now = Date.now();
  for (let i = 0; i < 11; i++) run({ name: `command${i}` }, now);
  run({ name: 'command0', failed: true }, now);
  countAnswer(MODEL, { input_tokens: 100 }, now);
  countAnswer(MODEL, { input_tokens: 100 }, now, 'fun');
  countAnswer('claude-<next>', {}, now);
  await page.visit('/servers/home/usage');
  assert.match(view(), /<dt>People<\/dt><dd>\s*1 today, 1 this week, 1 this month\s*<small>0 came back/);
  assert.match(view(), /<code>command0<\/code>[\s\S]*And 1 more command\./);
  assert.match(view(), /<dd>12\s*<small>91\.6% worked/);
  assert.match(view(), /0\.9s on average\s*<small>95% within 1s/);
  await page.visit('/admin/usage');
  const ai = [
    'claude-sonnet-5-5: 2 answers, Under $0.01', 'claude-&lt;next&gt;: 1 answer, no price saved for it',
    'Fun posts: 1 answer, Under $0.01', 'Everything else: 2 answers, Under $0.01',
  ];
  assert.ok(view().includes(`Under $0.01, estimated<small>${ai.join('<br>')}</small>`));

  state.usage = {};
  run({ ms: 1_000_000 }, now);
  await page.visit('/servers/home/usage');
  assert.match(view(), /Over 1 in 20 took more than 15 minutes/);
});
