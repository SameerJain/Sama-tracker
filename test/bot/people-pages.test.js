// how a server's pages name people and say what tracking them posts, in a fake browser
import { openPage } from '../helpers/master-page.js';
import { BOT_CHANNEL, signInToBuffalo } from '../helpers/website.js';
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { Collection } from 'discord.js';
import { state } from '../../src/store.js';

let server;
beforeEach(() => {
  ({ server } = signInToBuffalo());
  state.channelId = BOT_CHANNEL;
});

test('a box for a person looks up members the bot hasn\'t met, and sends the id of the one picked', async () => {
  const asked = [];
  server.members.search = async (query) => {
    asked.push(query);
    return new Collection([['300000000000000055', { id: '300000000000000055', displayName: 'Newcomer' }]]);
  };
  const page = await openPage();
  await page.openCommand('notification-settings');
  assert.deepEqual(asked, [], 'nothing to look for before they type');
  const box = page.$('opts').querySelector('[data-opt="user"]');
  Object.assign(box, { value: ' newc' }).dispatch('input');
  await page.settle();
  assert.deepEqual(asked, [{ query: 'newc', limit: 100 }]);
  assert.match(page.$('people').innerHTML, /"Sammy"[\s\S]*"Newcomer"/);
  box.value = 'Newcomer';
  page.$('here').click();
  await page.settle();
  assert.equal(page.sent.at(-1).params.values.user, '300000000000000055');
});

test('someone saved before the last restart shows by name once discord answers', async (t) => {
  t.mock.method(console, 'error', () => {});
  const late = '300000000000000077';
  state.callPings = [late];
  const { cache, fetch } = server.members;
  let answers = false;
  const asked = t.mock.method(server.members, 'fetch', async (wanted) => {
    if (!Array.isArray(wanted.user)) return fetch(wanted);
    if (!answers) throw new Error('down');
    cache.set(late, { id: late, displayName: 'Late', user: { id: late, username: 'late', bot: false } });
    return cache.filter(({ id }) => wanted.user.includes(id));
  });
  const lookups = () => asked.mock.calls.filter(({ arguments: [wanted] }) => Array.isArray(wanted.user)).length;
  const page = await openPage('/servers/home/pings');
  assert.match(page.view(), new RegExp(late));
  // a lookup that failed gets another go, and one that worked doesn't
  answers = true;
  await page.reload();
  assert.match(page.view(), /Their match gets called<\/td><td data-label="Who">Late/);
  await page.reload();
  assert.equal(lookups(), 2);
});

test('with every post off, what\'s tracked says that nothing gets posted', async () => {
  const page = await openPage('/servers/home/players');
  assert.doesNotMatch(page.view(), /Those posts are all off/);
  state.messages = { sets: false, streams: false, placements: false };
  await page.reload();
  assert.match(page.view(), /Those posts are all off[^<]*<a href="\/servers\/home\/features">Turn some on/);
  // a tournament posts more than that
  await page.visit('/servers/home/tournaments');
  assert.doesNotMatch(page.view(), /Those posts are all off/);
  Object.assign(state.messages, { calls: false, next: false, starting: false, top8: false, registration: false });
  await page.reload();
  assert.match(page.view(), /Those posts are all off/);
});
