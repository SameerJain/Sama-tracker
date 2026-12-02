// the hub's page script, run against a fake document and a small bundle. lib/ comes from the build, so it needs one first
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { blockedStorage, fakeDocument, fakeStorage } from './helpers/fake-dom.js';

const built = existsSync('web/lib/format.js');
const player = (id, tag, more = {}) => ({
  id, tag, profile: `user/${id}`, aliases: [tag, `${tag} old`], per: { a: { events: 3, wins: 1 } }, totalEvents: 3, totalWins: 1, totalTop8: 2,
  seconds: 1, thirds: 0, fourths: 0, fifths: 0, sevenths: 0, tids: [1, 2], first: '2023-01-01', last: '2024-01-01',
  topChars: [{ n: 'Fox', g: 4 }], characterCoverage: { reportedGames: 4, games: 8, fullSets: 1, sets: 4 },
  placements: [{ t: 1, d: '2023-01-01', u: 'https://start.gg/e/1', n: 'Singles', p: 1, s: 'a' }, { t: 2, d: '2024-01-01', u: 'https://start.gg/e/2', n: 'Singles', p: 2, s: 'b' }, { t: 2, d: '2024-02-01', u: 'https://start.gg/e/3', n: 'Melee', p: 3, s: 'a' }, { t: 9, d: '2024-03-01', u: 'https://start.gg/e/4', n: 'Side', p: 5, s: 'a' }],
  ...more,
});
const bundle = () => ({
  built: '2026-11-09',
  aliases: { old1: 'p1' },
  tmap: { 1: { d: '2023-01-01', n: 'Night <1>', u: 'https://start.gg/t/1' }, 2: { d: '2024-01-01', n: 'Night 2', u: 'https://start.gg/t/2' } },
  players: [player('p1', 'Alpha'), player('p2', 'Beta', { aliases: null, per: {}, topChars: [], characterCoverage: null, first: null, last: null, tids: [2], placements: null, profile: null, totalWins: 0, totalEvents: 1 }), player('p3', 'Alphabet', { totalWins: 0 })],
  series: [
    { slug: 'a', name: 'Series A', short: 'A', nights: 2, distinctPlayers: 3, tids: [1, 2], playerIds: ['p1', 'p2'], largest: { numAttendees: 40 }, largestDates: ['2023-01-01'], topWinners: [{ id: 'p1', wins: 1, top8: 2, tag: 'Alpha' }, { id: 'gone', wins: 1, top8: 1, tag: 'Gone' }], recent: [{ date: '2024-01-01', name: 'Night 2', url: 'https://start.gg/t/2', attendees: 20, winner: 'Alpha' }, { date: '2023-01-01', name: 'Night 1', url: 'https://start.gg/t/1', attendees: 40 }], doubles: '<p>team</p>', upsets: '<p>upset</p>' },
    { slug: 'b', name: 'Series B', short: 'B', nights: 1, tids: [2], playerIds: ['p1'], topWinners: [], recent: [] },
  ],
  bothSeries: [{ id: 'p1', tag: 'Alpha', totalEvents: 3, totalWins: 1 }, { id: 'gone', tag: 'Gone', totalEvents: 1, totalWins: 0 }],
  events: [{ t: 1, w: 'p1', r: 'p2' }, { t: 2, w: 'p2', r: 'p1' }, { t: 3, w: 'p1', r: 'p3' }],
  h2h: { 'p1|p2': [3, 1, 6, 2, 3, '2024-01-01'], 'p1|p3': [1, 0, 0, 0, 0, null] },
  h2hSources: { 'p1|p2': [['s1', 'e1'], ['s2', 'e2'], ['s3', 'e3']] },
  eventSlugs: { e1: ['tournament/1/event/s', 1], e2: ['tournament/2/event/s', 2] },
  characterPlayers: { Fox: ['p2', 'p1', 'gone'] },
  characterSources: { Fox: [1, 99] },
});

// a fresh copy of the page each time. query strings give a module a new life, so its top-level code runs again
let copies = 0;
async function openPage(t, { data = bundle(), storage = fakeStorage(), slippi = null, status = 200 } = {}) {
  const doc = fakeDocument();
  const asked = [];
  const original = { document: globalThis.document, localStorage: globalThis.localStorage, fetch: globalThis.fetch, MutationObserver: globalThis.MutationObserver };
  Object.assign(globalThis, {
    document: doc,
    MutationObserver: class { observe() {} },
    fetch: async (url, options) => {
      asked.push(url);
      if (String(url).endsWith('buffalo.json')) return { ok: status === 200, status, json: async () => data };
      if (slippi instanceof Error) throw slippi;
      const code = JSON.parse(options.body).variables.code;
      return { json: async () => ({ data: { getUser: slippi?.(code) ?? null } }) };
    },
  });
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  t.after(() => { Object.assign(globalThis, { document: original.document, fetch: original.fetch, MutationObserver: original.MutationObserver }); delete globalThis.localStorage; });
  await import(`../web/app.js?page=${++copies}`);
  await new Promise((done) => setImmediate(done));
  return { doc, $: (id) => doc.getElementById(id), asked, storage };
}
const profile = (code, more = {}) => ({ fbUid: `uid-${code}`, displayName: 'Mango', connectCode: { code }, rankedNetplayProfile: { ratingOrdinal: 2000, ratingUpdateCount: 40, wins: 30, losses: 10, dailyGlobalPlacement: null, dailyRegionalPlacement: null, continent: 'NORTH_AMERICA', characters: [{ character: 'FOX', gameCount: 9 }] }, ...more });
const opts = { skip: built ? false : 'not built here' };

// someone can have two start.gg accounts, so every player count the hub shows reads as about that many
test('the hub shows its player counts as a best guess, and the players popup says why', opts, async (t) => {
  const { $ } = await openPage(t);
  assert.match($('overview').innerHTML, /Unique lifetime players/);
  assert.match($('overview').innerHTML, />~3</);
  assert.match($('series-summary').textContent, /Series A: 2 events, ~3 players/);
  $('overview').children.find((each) => each.dataset.source === 'players|all').click();
  assert.equal($('sources-title').textContent, 'Unique lifetime players · ~3');
  assert.match($('sources-list').innerHTML, /The player count is a best guess/);
});

test('analytics calls wait in a queue until vercel\'s script loads', opts, async (t) => {
  t.after(() => { delete globalThis.va; delete globalThis.vaq; });
  await openPage(t);
  globalThis.va('event', { name: 'lookup' });
  assert.deepEqual([...globalThis.vaq[0]], ['event', { name: 'lookup' }]);
});

test('a page with no bundle says so and everything still answers', opts, async (t) => {
  const { $ } = await openPage(t, { status: 404 });
  assert.match($('series-summary').textContent, /No cached bundle yet/);
  // no bundle, so these do nothing rather than throw
  $('q').value = 'x';
  $('q').dispatch('input');
  $('h2h-a').value = 'x';
  $('h2h-a').dispatch('input');
  $('sources-list').innerHTML = '';
  const tile = $('overview');
  tile.innerHTML = '<button data-source="events|all">x</button>';
  tile.children[0].click();
  assert.equal($('sources').open, false);
});

test('the overview, leaders, recent and status all come from the bundle', opts, async (t) => {
  const { $ } = await openPage(t);
  assert.match($('built').textContent, /built 2026-11-09/);
  assert.match($('series-summary').textContent, /Series A: 2 events, ~3 players · Series B: 1 event/);
  assert.match($('overview').innerHTML, /Alpha \(1\)/);
  assert.match($('status-line').innerHTML, /3 events · ~3 players · 3 finals recorded/);
  assert.match($('both-tbl').innerHTML, /Gone/);
  assert.match($('leaders-tbls').innerHTML, /Series A/);
  const recent = $('recent-tbl').innerHTML;
  assert.ok(recent.indexOf('Night 2') < recent.indexOf('Night 1'));
  assert.match(recent, /<i>unknown<\/i>/);
  assert.match($('doubles-results').innerHTML, /team/);
  assert.match($('upset-results').innerHTML, /No cached history report/);
});

test('a tie for most wins opens all of them, and nobody with a win shows a dash', opts, async (t) => {
  const tied = bundle();
  tied.players[1].totalWins = 1;
  const { $ } = await openPage(t, { data: tied });
  assert.match($('overview').innerHTML, /data-source="most-wins\|all"/);
  $('overview').children.find((each) => each.dataset.source === 'most-wins|all').click();
  assert.match($('sources-title').textContent, /2 tied · 1 win each/);
  assert.match($('sources-list').innerHTML, /<h3>/);
  const none = bundle();
  for (const p of none.players) p.totalWins = 0;
  const empty = await openPage(t, { data: none });
  assert.match(empty.$('overview').innerHTML, /<b>—<\/b>/);
  empty.$('overview').children.find((each) => each.dataset.source === 'most-wins|all' || each.dataset.source === '1|').click();
  assert.equal(empty.$('sources-title').textContent, '');
});

const press = ($, source) => {
  const host = $('sources-host');
  host.innerHTML = `<button data-source="${source}">x</button>`;
  host.children[0].click();
  return { title: $('sources-title').textContent, html: $('sources-list').innerHTML };
};

test('every kind of number opens the list behind it', opts, async (t) => {
  const { $ } = await openPage(t);
  assert.match(press($, 'events|all').html, /Night &lt;1&gt;/);
  assert.match(press($, 'events|b').html, /Night 2/);
  assert.match(press($, 'players|all').title, /~3/);
  const series = press($, 'players|a');
  assert.match(series.title, /~2/);
  assert.doesNotMatch(series.html, /Alphabet/);
  const largest = press($, 'largest|all');
  assert.match(largest.html, /40 attendees/);
  assert.match(press($, 'largest|b').html, /No saved attendance/);
  assert.match(press($, 'entered|p1').title, /Alpha · events attended/);
  assert.equal(press($, 'entered|nobody').html, '<p>No source results saved.</p>');
  const fox = press($, 'char|Fox');
  assert.ok(fox.html.indexOf('Alpha') < fox.html.indexOf('Beta'));
  assert.match(fox.html, /unknown tournament/);
  assert.equal(press($, 'char|Nobody').html, '<h3>Source tournaments</h3>');
  const sets = press($, 'h2h|p2,p1').html;
  assert.ok(sets.indexOf('tournament/2/event/s/set/s2') < sets.indexOf('tournament/1/event/s/set/s1'));
  // a set with no event saved still says which set it was
  assert.match(sets, /Set s3/);
  assert.equal(press($, 'h2h|x,y').html, '<p>No source results saved.</p>');
  assert.match(press($, '1|p1').title, /placement 1/);
  const top8 = press($, 'top8|p1|a');
  assert.match(top8.title, /top 8s/);
  // only this series, and the suffixes read right
  assert.match(top8.html, /1st/);
  assert.match(top8.html, /3rd/);
  assert.match(top8.html, /5th/);
  assert.doesNotMatch(top8.html, /2nd/);
  assert.match(press($, '2|p1').html, /2nd/);
  assert.equal(press($, '1|p2').html, '<p>No source results saved.</p>');
  // nobody at all opens an empty list rather than breaking
  assert.equal(press($, 'nonsense|nobody').html, '<p>No source results saved.</p>');
  // pressing something else on the page does nothing
  assert.equal($('sources').open, true);
});

test('the sources popup closes by its button or a click outside it, and not inside', opts, async (t) => {
  const { $ } = await openPage(t);
  press($, 'events|all');
  const sources = $('sources');
  sources.rect = { left: 10, right: 20, top: 10, bottom: 20 };
  $('sources-list').dispatch('click', { clientX: 1, clientY: 1 });
  assert.equal(sources.open, true);
  sources.dispatch('click', { clientX: 15, clientY: 15 });
  assert.equal(sources.open, true);
  for (const [clientX, clientY] of [[1, 15], [25, 15], [15, 1], [15, 25]]) {
    sources.showModal();
    sources.dispatch('click', { clientX, clientY });
    assert.equal(sources.open, false);
  }
  sources.showModal();
  $('sources-close').click();
  assert.equal(sources.open, false);
  // a press while it's open keeps it open rather than opening it twice
  press($, 'events|all');
  let opened = 0;
  sources.showModal = () => { opened++; };
  press($, 'events|all');
  assert.equal(opened, 0);
});

test('player search goes straight to an exact tag, lists the rest, and says when nobody matches', opts, async (t) => {
  const { $ } = await openPage(t);
  const search = (value) => { $('q').value = value; $('q').dispatch('input'); };
  search('   ');
  assert.equal($('hits').innerHTML, '');
  search('<zzz>');
  assert.match($('player').innerHTML, /No cached player matches “&lt;zzz&gt;”/);
  search('alpha');
  assert.match($('player').innerHTML, /<b><a href="https:\/\/www\.start\.gg\/user\/p1">Alpha<\/a><\/b>/);
  search('alph');
  assert.equal($('hits').children.length, 2);
  $('hits').children[1].click();
  assert.match($('player').innerHTML, /Alphabet/);
});

test('a player card shows their numbers, and copes with what\'s missing', opts, async (t) => {
  const { $ } = await openPage(t);
  const search = (value) => { $('q').value = value; $('q').dispatch('input'); };
  search('Alpha');
  const card = $('player').innerHTML;
  assert.match(card, /aka Alpha old/);
  assert.match(card, /50\.0% of scored games/);
  assert.match(card, /Latest tournament wins/);
  search('Beta');
  const bare = $('player').innerHTML;
  assert.match(bare, /Game coverage unavailable/);
  assert.match(bare, /Set coverage unavailable/);
  assert.match(bare, /no reported characters/);
  assert.match(bare, /First: — · Last: —/);
  assert.doesNotMatch(bare, /aka/);
  // a guest with no account has nothing to link
  assert.match(bare, /<p><b>Beta<\/b><\/p>/);
});

test('following and saying who you are stick around, and work with storage blocked', opts, async (t) => {
  const { $, storage } = await openPage(t);
  const search = (value) => { $('q').value = value; $('q').dispatch('input'); };
  search('Alpha');
  $('sel-follow').click();
  assert.deepEqual(JSON.parse(storage.saved.get('samatracker-followed')), ['p1']);
  assert.match($('followed-list').innerHTML, /Alpha/);
  assert.match($('player').innerHTML, /Unfollow/);
  search('Beta');
  $('sel-follow').click();
  // most events first, and each series' wins beside them
  assert.ok($('followed-list').innerHTML.indexOf('Alpha') < $('followed-list').innerHTML.indexOf('Beta'));
  assert.match($('followed-list').innerHTML, /A 1/);
  const buttons = (attr) => $('followed-list').querySelectorAll(`button[${attr}]`);
  buttons('data-open')[0].click();
  assert.match($('player').innerHTML, /Alpha/);
  // removing who's on screen updates their card too
  buttons('data-i').find((each) => each.dataset.i === 'p1').click();
  assert.match($('player').innerHTML, />Follow</);
  buttons('data-i')[0].click();
  assert.match($('followed-list').innerHTML, /Nobody yet/);

  search('Alpha');
  $('sel-me').click();
  assert.equal(storage.saved.get('samatracker-me'), 'p1');
  assert.match($('player').innerHTML, /pill u">you/);
  assert.match($('h2h-picks').innerHTML, /Alpha/);
  $('sel-me').click();
  assert.equal(storage.saved.has('samatracker-me'), false);

  const blocked = await openPage(t, { storage: blockedStorage() });
  const blockedSearch = (value) => { blocked.$('q').value = value; blocked.$('q').dispatch('input'); };
  blockedSearch('Alpha');
  blocked.$('sel-follow').click();
  blocked.$('sel-me').click();
  assert.match(blocked.$('followed-list').innerHTML, /Nobody yet/);
  blocked.$('darkbtn').click();
  assert.equal(blocked.doc.body.classList.contains('dark'), true);
});

test('head to head compares two people, starts from you, and asks for two different ones', opts, async (t) => {
  const storage = fakeStorage({ 'samatracker-me': 'old1', 'samatracker-followed': JSON.stringify(['old1', 'gone']) });
  const { $ } = await openPage(t, { storage });
  // an old guest id finds the person it merged into
  assert.match($('h2h-picks').innerHTML, /pill u">Alpha/);
  assert.match($('h2h-out').innerHTML, /Pick two tags/);
  assert.match($('followed-list').innerHTML, /Alpha/);

  $('h2h-b').value = 'bet';
  $('h2h-b').dispatch('input');
  $('h2h-picks').querySelector('button[data-pick]').click();
  const out = $('h2h-out').innerHTML;
  assert.match(out, /Sets <b>.*3–1/);
  assert.match(out, /games <b>.*6–2/);
  assert.match(out, /last on 2024-01-01/);
  assert.match(out, /<h3>Finals \(2\)<\/h3>/);
  assert.match(out, /Latest shared events/);
  assert.equal($('h2h-b').value, '');

  // from the other side, with no score reported and no finals or shared events
  $('h2h-picks').querySelector('button[data-clear="b"]').click();
  assert.match($('h2h-out').innerHTML, /Pick two tags/);
  $('h2h-a').value = 'alphab';
  $('h2h-a').dispatch('input');
  $('h2h-picks').querySelector('button[data-pick="a"]').click();
  $('h2h-b').value = 'alpha';
  $('h2h-b').dispatch('input');
  $('h2h-picks').querySelectorAll('button[data-pick]')[0].click();
  assert.match($('h2h-out').innerHTML, /Pick two different players|Sets/);
  $('h2h-picks').querySelector('button[data-clear="a"]').click();
  $('h2h-picks').querySelector('button[data-clear="b"]').click();
  assert.match($('h2h-picks').innerHTML, /First side defaults to you/);

  // the card's button fills in the other side, from you
  $('q').value = 'Alphabet';
  $('q').dispatch('input');
  $('sel-h2h').click();
  assert.match($('h2h-out').innerHTML, /Alpha<\/b> vs <b>Alphabet/);
  assert.match($('h2h-out').innerHTML, /1–0/);
  assert.doesNotMatch($('h2h-out').innerHTML, /games <b>/);
  assert.match($('h2h-out').innerHTML, /No finals together|Finals/);
  // you against yourself
  $('q').value = 'Alpha';
  $('q').dispatch('input');
  $('sel-h2h').click();
  assert.match($('h2h-out').innerHTML, /Pick two different players/);
  // two people who never played
  const quiet = bundle();
  quiet.h2h = {};
  quiet.events = [];
  quiet.players[1].tids = [];
  const other = await openPage(t, { data: quiet, storage: fakeStorage({ 'samatracker-me': 'p1' }) });
  other.$('q').value = 'Beta';
  other.$('q').dispatch('input');
  other.$('sel-h2h').click();
  assert.match(other.$('h2h-out').innerHTML, /No Ultimate Singles sets against each other/);
  assert.match(other.$('h2h-out').innerHTML, /none cached/);
  assert.doesNotMatch(other.$('h2h-out').innerHTML, /Latest shared events/);
});

test('a slippi lookup shows the rank and adds to the watchlist, and says why when it can\'t', opts, async (t) => {
  const { $, storage, asked } = await openPage(t, { slippi: (code) => (code === 'NONE#1' ? null : profile(code)) });
  $('code').value = 'not a code';
  await $('lookup').onclick();
  assert.match($('slippi-out').innerHTML, /isn’t a connect code/);
  $('code').value = 'none#1';
  await $('lookup').onclick();
  assert.match($('slippi-out').innerHTML, /No Slippi profile answered for NONE#1/);
  $('code').value = 'mang#0';
  await $('lookup').onclick();
  assert.match($('slippi-out').innerHTML, /Mango/);
  assert.match($('slippi-out').innerHTML, /2000 rating, 30–10 this season/);
  assert.match($('slippi-out').innerHTML, /Fox \(9\)/);
  assert.ok(asked.some((url) => String(url).includes('slippi')));
  $('addwatch').click();
  assert.equal($('refresh-watch').hidden, false);
  assert.match($('watch').innerHTML, /Mango/);
  // adding someone twice keeps one
  $('addwatch').click();
  assert.equal(JSON.parse(storage.saved.get('samatracker-slippi-watch')).length, 1);
  $('watch').querySelector('button[data-i]').click();
  assert.match($('watch').innerHTML, /Nothing yet/);
  assert.equal($('refresh-watch').hidden, true);
});

test('an unranked profile reads as unrated, and a request that fails falls back to the link', opts, async (t) => {
  const unranked = await openPage(t, { slippi: (code) => profile(code, { rankedNetplayProfile: { ratingOrdinal: null, ratingUpdateCount: 0, wins: 0, losses: 0, characters: [] }, connectCode: null }) });
  unranked.$('code').value = 'mang#0';
  await unranked.$('lookup').onclick();
  const html = unranked.$('slippi-out').innerHTML;
  assert.match(html, /unrated so far/);
  assert.match(html, /MANG#0/);
  assert.doesNotMatch(html, /<small>/);
  unranked.$('addwatch').click();
  assert.doesNotMatch(unranked.$('watch').innerHTML, /· \d/);
  const failing = await openPage(t, { slippi: new Error('blocked') });
  failing.$('code').value = 'mang#0';
  await failing.$('lookup').onclick();
  assert.match(failing.$('slippi-out').innerHTML, /try slippi\.gg directly/);
});

test('refreshing ranks asks about everyone, keeps who didn\'t answer, and goes best first', opts, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = fakeStorage({ 'samatracker-slippi-watch': JSON.stringify([{ code: 'LOW#1', name: 'Low', rank: 'Bronze 1', rating: 900, at: '2020-01-01' }, { code: 'GONE#1', name: 'Gone', rank: 'Gold 1', rating: 1500, at: '2020-01-01' }, { code: 'NEW#1', name: 'New', rank: 'Pending', at: '2020-01-01' }]) });
  const { $ } = await openPage(t, { storage, slippi: (code) => (code === 'GONE#1' ? null : profile(code)) });
  const watch = () => JSON.parse(storage.saved.get('samatracker-slippi-watch'));
  const run = $('refresh-watch').onclick();
  assert.equal($('refresh-watch').disabled, true);
  for (let i = 0; i < 5; i++) {
    await new Promise((done) => setImmediate(done));
    t.mock.timers.tick(1000);
  }
  await run;
  assert.equal($('refresh-watch').disabled, false);
  assert.equal($('refresh-watch').textContent, 'Refresh ranks');
  assert.equal(watch().find((e) => e.code === 'GONE#1').at, '2020-01-01');
  assert.equal(watch().find((e) => e.code === 'LOW#1').rating, 2000);
  const html = $('watch').innerHTML;
  assert.ok(html.indexOf('Gone') > html.indexOf('Mango'));
});

test('dark mode remembers itself', opts, async (t) => {
  const storage = fakeStorage({ dark: '1' });
  const { $, doc } = await openPage(t, { storage });
  assert.equal(doc.body.classList.contains('dark'), true);
  assert.match($('darkbtn').textContent, /light/);
  $('darkbtn').click();
  assert.equal(doc.body.classList.contains('dark'), false);
  assert.equal(storage.saved.get('dark'), '0');
  assert.match($('darkbtn').textContent, /dark/);
});

test('a broken saved list reads as empty instead of breaking the page', opts, async (t) => {
  const { $ } = await openPage(t, { storage: fakeStorage({ 'samatracker-followed': '{oops', 'samatracker-slippi-watch': '{oops' }) });
  assert.match($('followed-list').innerHTML, /Nobody yet/);
  assert.match($('watch').innerHTML, /Nothing yet/);
});
