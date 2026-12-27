// the owner's message to every server
import { openPage } from '../helpers/master-page.js';
import { MEMBER, asOwner, fakeChannel, fakeServer, owner, adminSees, signIn } from '../helpers/website.js';
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { botAction } from '../../src/master/actions.js';
import { adminSnapshot } from '../../src/master/snapshot.js';
import { forGuild, state } from '../../src/store.js';
import { sendAnnouncements } from '../../src/tracker/announcements.js';
import { forgetChannels, setBotClient } from '../../src/tracker/channels.js';

let client;
let sent;
let refusing;
beforeEach(() => {
  process.env.MULTI_GUILD = 'true';
  sent = [];
  refusing = new Set();
  const channels = new Map();
  const channelIn = (guildId, id) => {
    const channel = fakeChannel(id, { guildId, send: async (payload) => {
      if (refusing.has(guildId)) throw new Error('Missing Access');
      sent.push([id, payload]);
    } });
    channels.set(id, channel);
    return channel;
  };
  const servers = ['home', 'erie', 'quiet', 'off', 'new'].map((id) => fakeServer({ id, name: `${id} server`, channels: [channelIn(id, `${id}-bot`)] }));
  channelIn('erie', 'erie-updates');
  client = signIn(...servers);
  client.channels = { fetch: async (id) => channels.get(id) };
  client.application.owner = { id: owner.id };
  setBotClient(client);
  forgetChannels();
  for (const id of ['home', 'erie', 'quiet', 'off']) forGuild(id).channelId = `${id}-bot`;
  forGuild('erie').channels = { updates: 'erie-updates' };
  forGuild('erie').messages = { language: 'es', updates: false };
  forGuild('quiet').messages = { pause: { what: 'posts', until: null } };
  state.serversOff.off = { at: 1, by: 'Sammy', name: 'off server', reason: null };
});

const send = (text, extra) => asOwner('home', 'announce', { text, confirmed: true, ...extra });
const settle = () => new Promise((done) => { setTimeout(done, 20); });
const sentTo = () => sent.map(([id]) => id).sort();

test('a message goes once to every server that can get one, in its updates channel, and pings nobody', async () => {
  const preview = await asOwner('home', 'preview-announcement', { text: '  start.gg is down @everyone ' });
  assert.deepEqual([preview.servers, preview.skipped, preview.text], [2, 3, 'start.gg is down @everyone']);
  assert.deepEqual([sent, state.announcements], [[], []], 'looking sends nothing');
  assert.match((await send(preview.text)).said, /^Sending it to 2 servers/);
  await settle();
  assert.deepEqual(sentTo(), ['erie-updates', 'home-bot'], 'bot updates being off doesn\'t hold it back');
  for (const [, payload] of sent) assert.deepEqual(payload.allowedMentions, { parse: [] });
  const card = (id) => sent.find(([channel]) => channel === id)[1].embeds[0].data;
  assert.equal(card('home-bot').title, 'Message from the bot\'s owner');
  assert.equal(card('erie-updates').title, 'Mensaje del dueño del bot');
  assert.equal(card('erie-updates').description, preview.text);
  await sendAnnouncements();
  assert.equal(sent.length, 2);
  assert.ok(state.audit.some(({ what, about }) => what === 'Sent a message to every server' && about === '2 servers'));
});

test('a server that didn\'t take it is tried again for an hour, without sending the others another', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  refusing.add('home');
  await send('Slippi is off for now');
  await settle();
  assert.deepEqual([sentTo(), state.announcements[0].waiting], [['erie-updates'], ['home']]);
  assert.match(logged.mock.calls[0].arguments.join(' '), /failed in home/);
  assert.match((await send('Slippi is off for now')).error, /still going out/, 'a second press');
  // paused since, so it's left alone
  refusing.clear();
  state.guilds.home.messages = { pause: { what: 'all', until: null } };
  await sendAnnouncements();
  assert.equal(sent.length, 1);
  state.guilds.home.messages = {};
  // the owner stopping the bot doesn't hold it back, since that's what it may be about
  state.emergency = { killed: true, awaiting: null, at: 1 };
  await Promise.all([sendAnnouncements(), sendAnnouncements()]);
  assert.deepEqual(sentTo(), ['erie-updates', 'home-bot']);

  state.announcements[0].waiting = ['home'];
  state.announcements[0].at -= 3600;
  await sendAnnouncements();
  assert.equal(sent.length, 2, 'too old to still say');
  const [seen] = (await adminSees()).announcements;
  assert.deepEqual([seen.got, seen.servers, seen.goingOut], [1, 2, false]);
});

test('an empty or too long message, and one nobody could get, is turned down', async () => {
  assert.match((await send('  ')).error, /Write a message/);
  assert.match((await send(undefined)).error, /Write a message/);
  assert.match((await send('a'.repeat(2001))).error, /2001 characters/);
  for (const id of ['home', 'erie']) forGuild(id).channelId = null;
  assert.match((await send('hi')).error, /No server can get/);
  delete process.env.MULTI_GUILD;
  assert.match((await send('hi')).error, /only in one server/);
  assert.equal((await adminSees()).announcements, undefined);
  assert.deepEqual(state.announcements, []);
});

test('only the owner can send one, after a yes and with a recent login, and 20 are kept', async () => {
  const admin = { ...owner, id: MEMBER, owner: false, admin: true };
  const params = { text: 'hi', confirmed: true };
  for (const action of ['preview-announcement', 'announce']) assert.ok((await botAction(admin, action, params)).error);
  assert.ok((await botAction(owner, 'announce', { text: 'hi' })).error);
  assert.ok((await botAction({ ...owner, recent: false }, 'announce', params)).error);
  assert.equal((await adminSnapshot(admin)).announcements, undefined);
  assert.deepEqual([sent, state.announcements], [[], []]);
  for (let i = 0; i < 21; i++) await send(`message ${i}`);
  await settle();
  assert.deepEqual([state.announcements.length, state.announcements[0].text], [20, 'message 1']);
});

test('the page shows the card first, and sends exactly what it showed', async () => {
  const page = await openPage('/admin/message');
  assert.match(page.view(), /Nothing sent yet/);
  page.find('[data-field="text"]').value = 'Hello <b>all</b>';
  await page.press('Preview');
  assert.match(page.$('out').innerHTML, /Message from the bot[\s\S]*Hello &lt;b&gt;all[\s\S]*Send this to 2 servers\?[\s\S]*3 servers won/);
  assert.equal(sent.length, 0);
  await page.press('Cancel');
  assert.equal(page.labelled('Send it'), undefined);
  page.find('[data-field="text"]').value = 'Hello all';
  await page.press('Preview');
  page.find('[data-field="text"]').value = 'Something nobody looked at';
  await page.press('Send it');
  await settle();
  assert.deepEqual([...new Set(sent.map(([, { embeds }]) => embeds[0].data.description))], ['Hello all']);
  await page.reload();
  assert.match(page.view(), /Hello all[\s\S]*2 of 2 servers/);

  // still going out, then given up on
  state.announcements[0].waiting = ['home'];
  await page.reload();
  assert.match(page.view(), /1 of 2 servers[\s\S]*Still sending/);
  state.announcements[0].at -= 3600;
  await page.reload();
  assert.match(page.view(), /didn.*t take the rest/);

  // its answer belongs to a page they left
  page.find('[data-field="text"]').value = 'Later';
  const { fetch } = page;
  let answer;
  page.fetch = async (...asked) => {
    await new Promise((go) => { answer = go; });
    return fetch(...asked);
  };
  page.labelled('Preview').click();
  await new Promise(setImmediate);
  page.fetch = fetch;
  page.follow('/admin/feedback');
  answer();
  await page.settle();
  assert.doesNotMatch(page.$('out').innerHTML, /Send this to/);
});
