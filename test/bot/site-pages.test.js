// the rest of the website in a fake browser: getting around, someone's account, the admin pages, the theme and the
// recovery key. a server's own pages are in master-page.test.js
import { fakeDocument, blockedStorage, fakeStorage } from '../helpers/fake-dom.js';
import { openPage } from '../helpers/master-page.js';
import {
  BOT_CHANNEL, KEY, MEMBER, OWNER, TO_ROLE, asOwner, fakeServer, logIn, request, signInToBuffalo, trackedCrew,
} from '../helpers/website.js';
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { forgetMembers } from '../../src/master/access.js';
import { forGuild, state } from '../../src/store.js';

let server;
let client;
beforeEach(() => {
  ({ server, client } = signInToBuffalo());
  state.channelId = BOT_CHANNEL;
});

const offline = async () => { throw new Error('offline'); };
const LOST = 'Can\'t reach the bot. It may be restarting, so try again in a minute.';
const HOME = [{ id: 'home', name: 'Buffalo Smash', manages: false }];

// opens the site as the member, who isn't staff, with what discord lets them do in the server
function openAsMember(path, { permission = 0n, isTO = false, guilds = HOME } = {}) {
  const member = server.members.cache.get(MEMBER);
  member.permissions = new PermissionsBitField(permission);
  if (isTO) {
    state.toRole = { id: TO_ROLE, members: [MEMBER] };
    member.roles.cache.add(TO_ROLE);
  }
  return openPage(path, { cookie: logIn(MEMBER, { name: 'Crew', guilds }) });
}
const menuOf = (page) => page.$('nav').querySelectorAll('a').map((link) => link.textContent);

test('someone logged out goes to the login page and comes back to the page they wanted', async () => {
  const page = await openPage('/servers/home/players', { cookie: null });
  assert.equal(page.wentTo, '/login?next=%2Fservers%2Fhome%2Fplayers');
});

test('a page that won\'t load says why, offers another try, and keeps what was open when it was only a refresh', async () => {
  const page = await openPage('/servers/nope');
  assert.deepEqual([page.title(), page.$('menu').hidden], ['Can\'t open this page', true]);
  assert.match(page.view(), /role="alert">[^<]+<\/p>[\s\S]*href="\/servers">Your servers/);
  const { fetch } = page;
  page.fetch = offline;
  await page.visit('/servers/home');
  assert.match(page.view(), new RegExp(LOST));
  page.fetch = fetch;
  await page.click('[data-again]');
  assert.equal(page.title(), 'Overview');
  // the bot went away between a save and the refresh after it
  await page.visit('/servers/home/features');
  page.fetch = async (path, options) => (options ? fetch(path, options) : offline());
  await page.choose('[data-setting="help-replies"]', 'private');
  assert.deepEqual([page.said(), page.title(), state.messages.privateHelp], [LOST, 'Features', true]);
});

test('the menu folds away on a phone and closes once a page is picked', async () => {
  const page = await openPage();
  const { $ } = page;
  const isOpen = () => [$('layout').classList.contains('menu-open'), $('menu').getAttribute('aria-expanded')];
  $('menu').click();
  assert.deepEqual(isOpen(), [true, 'true']);
  $('menu').click();
  assert.deepEqual(isOpen(), [false, 'false']);
  $('menu').click();
  await page.visit('/servers/home/usage');
  assert.deepEqual(isOpen(), [false, 'false']);
  assert.equal($('nav').querySelector('[aria-current]').textContent, 'Usage');
  // a page of its own has nothing to list
  await page.visit('/account');
  assert.deepEqual([$('menu').hidden, $('layout').classList.contains('alone')], [true, true]);
});

test('Log out ends the login, and says so when it couldn\'t', async () => {
  const page = await openPage();
  const { fetch } = page;
  const press = () => {
    page.$('account').querySelector('[data-logout]').click();
    return page.settle();
  };
  page.fetch = offline;
  await press();
  assert.deepEqual([page.said(), page.wentTo], [LOST, null]);
  page.fetch = fetch;
  await press();
  assert.equal(page.wentTo, '/');
  await page.visit('/account');
  assert.match(page.wentTo, /^\/login/);
});

test('each person only sees the pages and buttons their level can use', async () => {
  state.usage = {};
  state.messages = { commandsOff: ['setup'] };
  const everything = [
    'Overview', 'Features', 'Posts and channels', 'Players', 'Tournaments', 'Pings', 'Commands', 'Activity', 'Questions', 'Usage', 'Settings',
  ];
  const seen = async (options) => {
    const page = await openAsMember('/servers/home/features', options);
    const features = page.view();
    const notices = page.$('notices').innerHTML;
    const menu = menuOf(page);
    const isStaff = /Admin/.test(page.$('account').innerHTML);
    await page.visit('/servers/home/posts');
    const posts = page.view();
    await page.visit('/servers/home/settings');
    return { features, menu, notices, isStaff, posts, settings: page.view() };
  };
  const to = await seen({ isTO: true });
  // what's only for Buffalo sits apart, so a server anywhere else can skip it
  assert.match(to.features, /What it does here[\s\S]*Matchmaking[\s\S]*Buffalo extras[\s\S]*Buffalo data[\s\S]*Sabres game results/);
  assert.ok(to.menu.length < everything.length && to.menu.every((name) => everything.includes(name)), to.menu.join());
  assert.match(to.notices, /Setup is switched off here for TOs/);
  assert.doesNotMatch(to.features, /Start from a preset|Website-only controls|Fun post limits/);
  assert.match(to.features, /data-group-switch="setup"[^>]* disabled[\s\S]*?Only someone with Manage Server can switch this one/);
  assert.match(to.settings, /<dt>Role<\/dt><dd>@TO<\/dd>/);
  assert.match(to.posts, /Smash helper mentions[\s\S]*?Main bot channel<\/td>/);
  assert.doesNotMatch(to.posts, /data-setting="mention-channel"/);
  assert.doesNotMatch(to.settings, /Server data|data-picker="to-role"/);

  const manager = await seen({ permission: PermissionFlagsBits.ManageGuild });
  assert.deepEqual([manager.menu, manager.notices, manager.isStaff], [everything, '', false]);
  assert.match(manager.features, /Start from a preset/);
  assert.doesNotMatch(manager.features, /Trial Mode|Fun post limits/);
  assert.match(manager.settings, /Reset settings[\s\S]*Only the server's owner can delete everything/);
  assert.match(manager.settings, /TOs can change who the bot tracks\. Switch on TO setup under Features[^<]*Anyone with Manage Server can do both/);
  assert.doesNotMatch(manager.settings, /Download a copy/);

  server.ownerId = MEMBER;
  const head = await seen();
  assert.match(head.settings, /Delete everything/);
  assert.doesNotMatch(head.settings, /Download a copy|Only the server's owner/);

  const page = await openPage('/servers/home/settings');
  assert.match(page.view(), /Download a copy[\s\S]*Discord IDs in it, so keep it private/);
  await page.visit('/servers/home/features');
  assert.match(page.view(), /Trial Mode[\s\S]*Fun post limits/);
});

test('Your servers lists the ones someone can open and the ones they could add the bot to', async (t) => {
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  const guilds = [...HOME, { id: '500', name: 'Friends', manages: true }];
  let page = await openAsMember('/servers', { isTO: true, guilds });
  assert.match(page.view(), /href="\/servers\/home">[\s\S]*<b>Buffalo Smash<\/b><small>TO<\/small>/);
  assert.match(page.view(), /Friends<\/td>[\s\S]*href="\/login\/add\?server=500" aria-label="Add the bot: Friends"/);
  server.iconURL = () => 'https://cdn.example/icon.png';
  await page.reload();
  assert.match(page.view(), /<img class="face" src="https:\/\/cdn\.example\/icon\.png" alt=""/);
  // nobody anywhere yet
  server.members.cache.get(MEMBER).roles.cache.clear();
  state.toRole = { id: null, members: [] };
  page = await openAsMember('/servers');
  assert.match(page.view(), /None of your servers have the bot yet/);
  // discord down reads as unsure, not as gone
  forgetMembers();
  server.members.fetch = async () => { throw Object.assign(new Error('down'), { status: 503 }); };
  page = await openAsMember('/servers', { guilds: [{ id: 'home', name: 'Buffalo Smash', manages: true }] });
  assert.match(page.$('notices').innerHTML, /Discord didn't answer about every server/);
});

test('an account page shows where someone is logged in and logs any of them out', async () => {
  logIn(MEMBER, { name: 'Crew' });
  logIn(MEMBER, { name: 'Crew' });
  const page = await openAsMember('/account');
  const rows = () => page.all('[data-act="end-session"]').length;
  assert.match(page.view(), /<dt>Discord account<\/dt><dd>Crew<small>300000000000000002<\/small>/);
  assert.doesNotMatch(page.view(), /<dt>Role<\/dt>/);
  assert.match(page.view(), /This browser/);
  assert.equal(rows(), 2);
  await page.click('[data-act="end-session"]');
  assert.deepEqual([rows(), page.said()], [1, 'Logged out Chrome on Windows.']);
  await page.click('[data-act="end-others"]');
  assert.deepEqual([rows(), page.said(), page.all('[data-act="end-others"]').length], [0, 'Logged out everywhere else.', 0]);
});

test('someone can download what the bot saved about them, or delete it once they\'re sure', async () => {
  state.links = { [MEMBER]: trackedCrew };
  const page = await openAsMember('/account');
  assert.match(page.view(), /start\.gg account[^<]*<\/td><td data-label="How many">1/);
  assert.match(page.view(), /What deleting leaves<\/summary><ul><li>/);
  await page.click('[data-act="download-data"]');
  assert.equal(page.said(), 'Downloaded everything saved about you.');
  assert.equal(JSON.parse(await page.files[0].text()).discordId, MEMBER);
  await page.click('[data-act="delete-data"]');
  assert.match(page.$('out').innerHTML, /This can't be undone/);
  assert.ok(state.links[MEMBER]);
  await page.click('[data-confirmed="yes"]');
  assert.deepEqual([state.links[MEMBER], page.wentTo], [undefined, '/login?problem=deleted']);

  // the login page is all they see next, so it says when the reminder role is still on them
  const REMINDERS = '200000000000000009';
  server.roles.cache.set(REMINDERS, { id: REMINDERS, name: 'Reg Reminders', mentionable: true });
  const { roles } = await server.members.fetch(MEMBER);
  roles.cache.add(REMINDERS);
  state.regPings = [MEMBER];
  roles.remove = async () => { throw Object.assign(new Error('Missing Permissions'), { code: 50013 }); };
  const again = await openAsMember('/account');
  await again.click('[data-act="delete-data"]');
  await again.click('[data-confirmed="yes"]');
  assert.equal(again.wentTo, '/login?problem=reminders');
  assert.match((await request(again.wentTo)).body, /role="alert">[^<]*ask a mod to take it off/);
});

test('what needs a newer login says so, with a button that brings them back to the same page', async (t) => {
  const page = await openAsMember('/account');
  const later = Date.now() + 3 * 3600_000;
  t.mock.method(Date, 'now', () => later);
  await page.click('[data-act="delete-data"]');
  await page.click('[data-confirmed="yes"]');
  assert.equal(page.$('msg').className, 'err');
  assert.match(page.$('out').innerHTML, /href="\/login\/start\?again&amp;next=\/account">Log in again</);
});

test('admins look after accounts, and the bot\'s owner looks after admins', async (t) => {
  t.after(() => { delete process.env.MULTI_GUILD; });
  logIn(MEMBER, { name: 'Crew' });
  logIn('300000000000000009', { name: 'No Codes', twoFactor: false });
  const page = await openPage('/admin');
  const has = (action, id) => page.all(`[data-act="${action}"]`).some(({ dataset }) => dataset.id === id);
  assert.match(page.view(), /Everyone who logged in \(3\)/);
  assert.deepEqual([has('block', OWNER), has('make-admin', MEMBER), has('make-admin', '300000000000000009')], [false, true, false]);
  const press = async (action, id) => {
    page.all(`[data-act="${action}"]`).find(({ dataset }) => dataset.id === id).click();
    await page.settle();
  };
  await press('make-admin', MEMBER);
  await page.click('[data-confirmed="yes"]');
  assert.deepEqual([page.said(), state.users[MEMBER].admin], ['Crew is an admin now.', true]);
  // another admin can't touch one, and has no page only the owner has
  const asAdmin = await openPage('/admin', { cookie: logIn(MEMBER, { name: 'Crew' }) });
  assert.deepEqual(menuOf(asAdmin).filter((name) => ['Controls', 'Log'].includes(name)), []);
  assert.equal(asAdmin.all('[data-act="make-admin"]').length, 0);
  await asAdmin.visit('/account');
  assert.match(asAdmin.view(), /<dt>Role<\/dt><dd>Bot admin/);
  await asAdmin.visit('/admin/servers');
  assert.doesNotMatch(asAdmin.view(), /AI answers|No limits/, 'the bot\'s only server has everything');
  process.env.MULTI_GUILD = 'true';
  forGuild('home').perks = { ai: true, unlimited: false };
  await asAdmin.reload();
  assert.match(asAdmin.view(), /<td data-label="AI answers">Yes<\/td><td data-label="No limits">No<\/td>/);
  delete process.env.MULTI_GUILD;

  await press('remove-admin', MEMBER);
  await page.click('[data-confirmed="yes"]');
  await press('end-sessions', '300000000000000009');
  assert.equal(page.said(), 'Logged No Codes out everywhere.');
  await press('block', MEMBER);
  page.find('[data-field="reason"]').value = 'Spam';
  await page.click('[data-confirmed="yes"]');
  assert.deepEqual([page.said(), state.users[MEMBER].blocked.reason], ["Blocked Crew and logged them out. The bot won't join a server they own from now on.", 'Spam']);
  assert.match(page.view(), /Blocked<\/span><small>By Sammy on [^<]*: Spam/);
  await press('unblock', MEMBER);
  assert.equal(state.users[MEMBER].blocked, null);
  await page.visit('/admin/log');
  assert.match(page.view(), /Sammy<\/td><td data-label="What">Unblocked an account<\/td><td data-label="About">Crew/);
});

test('the owner opens AI answers to one server from the list of them all', async (t) => {
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  forGuild('home');
  forGuild('gone').left = { at: Math.floor(Date.now() / 1000) - 86_400, name: 'Old Server' };
  forGuild('older');
  client.guilds.cache.set('rochester', fakeServer({ id: 'rochester', name: 'Rochester' }));
  const soon = Math.floor(Date.now() / 1000) + 86_400;
  forGuild('rochester').tournaments = {
    7: { id: 7, name: 'Outgrew It', slug: 'tournament/outgrew-it', startAt: soon, tracked: { by: 'manual' }, events: [{ id: 1, numEntrants: 257 }] },
  };
  const page = await openPage('/servers/rochester/features');
  // what isn't open to a server reads as off, whatever its switch says
  assert.match(page.view(), /data-group-switch="ask" disabled>[\s\S]*?Not open to this server yet/);
  await page.visit('/servers/rochester/tournaments');
  assert.match(page.view(), /Outgrew It[\s\S]*One event got too big for this server's limits/);
  await page.visit('/admin/servers');
  assert.match(page.view(), /Every server \(4\)/);
  const leftOn = () => page.all('small').map((small) => small.textContent).filter((text) => text.startsWith('Left')).sort();
  assert.deepEqual(leftOn().map((text) => text.replace(/ on .*/, ' on')), ['Left', 'Left on']);
  const toggle = (name) => page.all(`[data-setting="perks ${name}"]`).find(({ dataset }) => dataset.server === 'rochester');
  for (const [name, said] of [['ai', 'Saved whether AI answers there.'], ['unlimited', 'Saved whether the limits count there.']]) {
    Object.assign(toggle(name), { checked: true }).dispatch('change');
    await page.settle();
    assert.deepEqual([page.said(), toggle(name).checked], [said, true]);
  }
  assert.deepEqual([forGuild('rochester').perks, Boolean(forGuild('home').perks?.ai)], [{ ai: true, unlimited: true }, false]);
  client.guilds.cache.get('rochester').commands = { set: async () => { throw new Error('too many today'); } };
  t.mock.method(console, 'error', () => {});
  Object.assign(toggle('ai'), { checked: false }).dispatch('change');
  await page.settle();
  assert.match(page.said(), /Discord didn't take the new command list/);

  assert.match((await request('/privacy')).body, /server's data is deleted after 90 days/);
  await page.visit('/admin/controls');
  page.find('[data-field="days"]').value = '30';
  await page.click('[data-act="retention"]');
  assert.equal(state.retention.days, 30);
  assert.match((await request('/privacy')).body, /server's data is deleted after 30 days/);
  await page.visit('/admin/servers');
  assert.match(leftOn()[1], /^Left on [^,]+, .*deleted on \S/);
  await page.visit('/admin/controls');
  page.find('[data-field="dollars"]').value = '7';
  await page.click('[data-act="ai-limits"]');
  assert.equal(state.aiLimits.dollars, 7);
});

test('the owner blocks a server, which takes the bot out, and can let it back in', async (t) => {
  assert.match((await asOwner('home', 'block-server', { id: 'home', confirmed: true })).error, /isn't in the list/, 'not the bot\'s only server');
  process.env.MULTI_GUILD = 'true';
  t.after(() => { delete process.env.MULTI_GUILD; });
  forGuild('home');
  forGuild('gone').left = { at: 1, name: 'Old Server' };
  const spam = fakeServer({ id: 'spam', name: 'Spam Server' });
  const left = t.mock.method(spam, 'leave');
  client.guilds.cache.set('spam', spam);
  const page = await openPage('/admin/servers');
  const block = (name) => page.labelled(`Block: ${name}`);
  assert.doesNotMatch(page.view(), /Blocked servers/);
  block('Spam Server').click();
  await page.settle();
  assert.equal(left.mock.callCount(), 0, 'it asks first');
  page.find('[data-field="reason"]').value = ' Harassment ';
  await page.click('[data-confirmed="yes"]');
  assert.equal(left.mock.callCount(), 1);
  assert.match(page.said(), /^Blocked Spam Server\. If someone adds the bot back/);
  assert.deepEqual({ ...state.blockedServers.spam, at: 0 }, { at: 0, by: 'Sammy', name: 'Spam Server', reason: 'Harassment' });
  assert.match(page.view(), /Blocked servers \(1\)[\s\S]*Spam Server<small>spam<\/small>[\s\S]*By Sammy on [^<]*<small>Harassment/);
  assert.equal(block('Spam Server'), undefined);
  // one the bot already left only gets remembered
  await asOwner('home', 'block-server', { id: 'gone', confirmed: true });
  assert.equal(state.blockedServers.gone.reason, null);
  // nothing's saved when discord won't let it leave
  spam.leave = async () => { throw new Error('down'); };
  delete state.blockedServers.spam;
  await assert.rejects(asOwner('home', 'block-server', { id: 'spam', confirmed: true }), /down/);
  assert.deepEqual(Object.keys(state.blockedServers), ['gone']);

  await page.reload();
  await page.click('[data-act="unblock-server"]');
  assert.deepEqual([page.said().split('.')[0], state.blockedServers], ['Unblocked Old Server', {}]);
  assert.match((await asOwner('home', 'unblock-server', { id: 'gone' })).error, /isn't blocked anymore/);
  // a bot admin sees neither
  const cookie = logIn(MEMBER, { name: 'Crew' });
  state.users[MEMBER].admin = true;
  const asAdmin = await openPage('/admin/servers', { cookie });
  assert.deepEqual([asAdmin.title(), asAdmin.all('[data-act="block-server"]').length], ['Servers', 0]);
});

test('staff without two-factor, or with an old login, are only members until they log in again', async (t) => {
  let page = await openPage('/servers', { cookie: logIn(OWNER, { name: 'Sammy', twoFactor: false }) });
  assert.match(page.$('notices').innerHTML, /until your Discord account has two-factor on/);
  const cookie = logIn(OWNER, { name: 'Sammy' });
  const open = await openPage('/admin/controls', { cookie });
  assert.equal(open.$('notices').innerHTML, '');
  const later = Date.now() + 2 * 86400_000;
  t.mock.method(Date, 'now', () => later);
  page = await openPage('/servers', { cookie });
  assert.match(page.$('notices').innerHTML, /need a login from the last day[\s\S]*href="\/login\/start\?again&amp;next=\/servers">Log in again/);
  // a page left open since yesterday says so too, once it asks for something
  await open.reload();
  assert.match(open.view(), /need a login from the last day/);
  assert.match(open.$('notices').innerHTML, /Log in again/);
});

test('a long list can be narrowed down, and a change keeps the filter, what was unfolded and the keyboard\'s place', async () => {
  state.players = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [i + 1, { userId: i + 1, tag: `Player ${i + 1}`, slug: `user/${i}` }]));
  const page = await openPage('/servers/home/players');
  const shown = () => page.$('view').querySelector('tbody').querySelectorAll('tr').filter((row) => !row.hidden).length;
  const box = page.all('[data-filter]')[0];
  Object.assign(box, { value: ' player 2' }).dispatch('input');
  assert.equal(shown(), 7);
  page.$('view').querySelector('details').open = true;
  // a box that isn't a filter narrows nothing
  page.$('view').querySelector('[data-run]').dispatch('input');
  const release = page.$('view').querySelector('[data-list-switch="recap"]');
  release.focus();
  Object.assign(release, { checked: true }).dispatch('change');
  await page.settle();
  assert.deepEqual([shown(), page.$('view').querySelector('details').open], [7, true]);
  assert.equal(page.doc.activeElement.getAttribute('data-list-switch'), 'recap');
});

test('the theme follows the device until someone picks the other one, and remembers only a pick that differs', async () => {
  let tries = 0;
  const openTheme = async ({ storage = fakeStorage(), dark = false } = {}) => {
    const doc = fakeDocument();
    doc.head.innerHTML = '<meta name="theme-color" content="#fff"><meta name="theme-color" content="#000">';
    const metas = doc.head.children.map((meta) => Object.assign(meta, { content: meta.getAttribute('content') }));
    const device = { matches: dark, addEventListener: (_, listener) => { device.changed = listener; } };
    Object.assign(globalThis, { document: doc, window: { localStorage: storage, matchMedia: () => device } });
    await import(`../../src/master/page/theme.js?try=${tries += 1}`);
    for (const ready of doc.listeners.DOMContentLoaded) ready();
    const press = () => doc.getElementById('theme').click();
    return { device, press, storage, look: () => [doc.dataset.theme, doc.getElementById('theme-name').textContent, metas.map(({ content }) => content)] };
  };
  const site = await openTheme();
  assert.deepEqual(site.look(), [undefined, 'Dark mode', ['#fff', '#000']]);
  site.press();
  assert.deepEqual([...site.look(), site.storage.getItem('theme')], ['dark', 'Light mode', ['#000', '#000'], 'dark']);
  const picked = fakeStorage({ theme: site.storage.getItem('theme') });
  site.press();
  assert.deepEqual([...site.look(), site.storage.getItem('theme')], [undefined, 'Dark mode', ['#fff', '#000'], null]);
  site.device.matches = true;
  site.device.changed();
  assert.equal(site.look()[1], 'Light mode');
  assert.deepEqual((await openTheme({ storage: picked })).look(), ['dark', 'Light mode', ['#000', '#000']]);
  // a pick still works where storage is blocked, and a made-up one is ignored
  const blocked = await openTheme({ storage: blockedStorage(), dark: true });
  blocked.press();
  assert.deepEqual(blocked.look(), ['light', 'Dark mode', ['#fff', '#fff']]);
  assert.equal((await openTheme({ storage: fakeStorage({ theme: 'pink' }) })).look()[0], undefined);
});

test('the recovery page trades the key for a login, and says when it\'s wrong or the bot is away', async () => {
  const doc = fakeDocument();
  const went = [];
  const win = {
    location: { replace: (to) => went.push(to) },
    fetch: async (url, { method, body }) => {
      const answer = await request(url, { method, body, ip: 'recovery-page' });
      return { ok: answer.status < 400, json: async () => answer.json() };
    },
  };
  Object.assign(globalThis, { document: doc, window: win });
  await import('../../src/master/page/recovery.js');
  const send = async (key) => {
    doc.getElementById('key').value = key;
    const event = { preventDefault() { event.stopped = true; } };
    await doc.getElementById('recovery').onsubmit(event);
    assert.ok(event.stopped);
    return doc.getElementById('said').textContent;
  };
  assert.match(await send('wrong'), /key/i);
  assert.deepEqual(went, []);
  await send(KEY);
  assert.deepEqual(went, ['/admin']);
  win.fetch = offline;
  assert.equal(await send(KEY), LOST);

  const page = await openPage('/account', { cookie: logIn('recovery', { recovery: true }) });
  assert.match(page.view(), /in with the recovery key, so there's no Discord account here[\s\S]*data-logout/);
  assert.match(page.view(), /then change the recovery key\./);
  assert.doesNotMatch(page.view(), /Your data/);
  assert.match(page.$('notices').innerHTML, /It lasts an hour/);
});
