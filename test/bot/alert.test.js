// messages to whoever runs the bot when something broke
import '../helpers/bot.js';
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { alertBug, alertOwner } from '../../src/alert.js';
import { ApiError } from '../../src/errors.js';

const ADDRESS = 'https://discord.example/webhooks/1/secret';
const HOUR = 3_600_000;
let posts;
beforeEach((t) => {
  posts = [];
  process.env.ALERT_WEBHOOK = ADDRESS;
  t.after(() => { delete process.env.ALERT_WEBHOOK; });
  globalThis.fetch = async (url, { body }) => {
    posts.push([url, JSON.parse(body)]);
    return { ok: true };
  };
});

test('an alert goes to the webhook once an hour for each problem, and can\'t ping', async () => {
  await alertOwner('Saves fail', 'disk full', HOUR);
  await alertOwner('Saves fail', 'disk full', HOUR * 2 - 1);
  await alertOwner('Login fails', undefined, HOUR);
  await alertOwner('Saves fail', '@everyone '.repeat(500), HOUR * 2);
  assert.deepEqual(posts.map(([url, { content }]) => [url, content.split('\n')[0]]), [
    [ADDRESS, '**Saves fail**'], [ADDRESS, '**Login fails**'], [ADDRESS, '**Saves fail**'],
  ]);
  assert.match(posts[0][1].content, /\ndisk full\n/);
  assert.equal(posts[2][1].content.length, 2000);
  assert.deepEqual(posts[2][1].allowed_mentions, { parse: [] });
});

test('with no webhook nothing goes out', async () => {
  delete process.env.ALERT_WEBHOOK;
  await alertOwner('Nobody to tell');
  assert.deepEqual(posts, []);
});

test('an alert that won\'t send is logged without its address, and never throws', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (line) => said.push(line));
  globalThis.fetch = async () => ({ ok: false, status: 404 });
  await alertOwner('Webhook gone');
  globalThis.fetch = async (url) => { throw new TypeError(`Failed to parse URL from ${url}`); };
  await alertOwner('Webhook mistyped');
  assert.deepEqual(said, ['couldn\'t send an alert (HTTP 404)', 'couldn\'t send an alert (no answer)']);
});

test('only a bug in the bot is worth an alert, not start.gg or discord saying no', async () => {
  await alertBug('A check failed', new ApiError('start.gg', 'down', 502));
  await alertBug('A check failed', Object.assign(new Error('Missing Access'), { name: 'DiscordAPIError[50001]' }));
  await alertBug('A check failed', undefined);
  assert.equal(posts.length, 1, 'something odd thrown still counts');
  await alertBug('Another check failed', new TypeError('x is not a function'));
  assert.match(posts[1][1].content, /x is not a function/);
});
