import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// the fun posts when something's off: a save that fails, a saved rotation that's corrupt, sources with nothing to give
const directory = mkdtempSync(join(tmpdir(), 'sama-fun-edges-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.YOUTUBE_API_KEY;
const { state, save } = await import('../src/store.js');
const { makeFun } = await import('../src/fun/generated.js');
const { postQueue } = await import('../src/fun/queue.js');
const { post } = await import('../src/fun/index.js');
const { searchVideos } = await import('../src/fun/youtube.js');
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; delete process.env.YOUTUBE_API_KEY; rmSync(directory, { recursive: true, force: true }); });

const json = (data, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => data, arrayBuffer: async () => new ArrayBuffer(4) });
const settle = async () => { for (let i = 0; i < 100; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

// a folder where the temp file goes makes every save throw
// a minute further on each time, past the second a save waits out after the last write, so the next one writes, and
// fails, right away. the same minute twice would land the second test's save milliseconds after the first's
let movedOn = 0;
function savesFail(t) {
  const blocked = join(directory, 'state.json.tmp');
  mkdirSync(blocked);
  t.after(() => rmSync(blocked, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 60_000 * ++movedOn });
}

function logs(t) {
  const said = [];
  t.mock.method(console, 'error', (...line) => said.push(line.join(' ')));
  return said;
}

// smashwiki for the screenshot and an article, youtube for a video whose comments are the failing part
function fakeSites({ comments = true } = {}) {
  globalThis.fetch = async (url) => {
    const { hostname, searchParams, pathname } = new URL(url);
    if (hostname === 'images.example') return json({});
    if (hostname === 'www.googleapis.com') {
      if (pathname.endsWith('/search')) return json({ items: [{ id: { videoId: 'a' } }] });
      if (pathname.endsWith('/commentThreads')) return comments ? json({ items: [] }) : json({ error: { message: 'comments are off' } }, false);
      return json({ items: [{ id: 'a', snippet: { title: 'Combo video', channelTitle: 'Someone', publishedAt: '2015-01-01T00:00:00Z', description: '' }, statistics: { viewCount: '50000' } }] });
    }
    return json({ query: { pages: [{ title: 'File:Fox.png', imageinfo: [{ url: 'https://images.example/fox.png', descriptionurl: 'https://www.ssbwiki.com/File:Fox.png' }] }] } });
  };
}

function funWith(overrides) {
  const sent = [];
  const client = { messages: { create: async (request) => { sent.push(request.messages[0].content); return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'post' }] }; } } };
  const fun = makeFun({ name: 'edge', line: 'EDGE', category: 'Screenshots', prompt: 'p', styles: ['a rant'], points: ['one', 'two', 'three'], ...overrides }, client);
  return { fun, sent };
}

test('with no articles or videos to draw on a post still goes out, from three of its own points', async (t) => {
  logs(t);
  fakeSites();
  // the order that looks for a video and then an article, and neither has anything
  t.mock.method(Math, 'random', () => 0.5);
  const { fun, sent } = funWith({});
  const made = await fun.takePost();
  await settle();
  assert.equal(made.text, 'post');
  assert.match(sent[0], /^Style: .+\nTalking points: [a-z]+; [a-z]+; [a-z]+$/);
});

test('youtube comments that won\'t load keep the video and lose only the comments', async (t) => {
  const said = logs(t);
  process.env.YOUTUBE_API_KEY = 'test-key';
  t.after(() => { delete process.env.YOUTUBE_API_KEY; });
  fakeSites({ comments: false });
  t.mock.method(Math, 'random', () => 0.5);
  const { fun, sent } = funWith({ videos: ['melee combo video'] });
  await fun.takePost();
  await settle();
  assert.match(said.join('\n'), /edge YouTube comments failed: YouTube: comments are off/);
  assert.match(sent[0], /A YouTube video: "Combo video"/);
  assert.doesNotMatch(sent[0], /top relevant comments/);
});

test('a long description gets cut at a word, or mid-word with no space to cut at', async () => {
  process.env.YOUTUBE_API_KEY = 'test-key';
  const description = `${'word '.repeat(200)}`;
  const unbroken = 'x'.repeat(800);
  const video = (videoId, text) => ({ id: videoId, snippet: { title: videoId, channelTitle: 'c', publishedAt: '2015-01-01T00:00:00Z', description: text }, statistics: { viewCount: '50000' } });
  globalThis.fetch = async (url) => (new URL(url).pathname.endsWith('/search')
    ? json({ items: [{ id: { videoId: 'a' } }] })
    : json({ items: [video('spaced', description), video('solid', unbroken)] }));
  const [spaced, solid] = await searchVideos('anything');
  delete process.env.YOUTUBE_API_KEY;
  assert.ok(spaced.description.length <= 501);
  assert.match(spaced.description, /word…$/);
  assert.equal(solid.description, `${'x'.repeat(500)}…`);
});

test('a post that can\'t be made falls back to the command\'s line', async (t) => {
  const said = logs(t);
  const answers = [];
  const interaction = { deferReply: async () => {}, editReply: async (body) => answers.push(body), reply: async (body) => answers.push(body) };
  await post(interaction, { name: 'edge', line: 'EDGE', enabled: true, takePost: async () => { throw new Error('the wiki is down'); } });
  assert.match(said.join('\n'), /edge failed: the wiki is down/);
  assert.deepEqual(answers, ['EDGE']);
});

test('a queue that can\'t save its posts still hands them out, and says so', async (t) => {
  const said = logs(t);
  save();
  savesFail(t);
  const queue = postQueue('edge-queue', { make: async () => ({ text: 'made' }), toSaved: (made) => made, fromSaved: (entry) => Promise.resolve(entry), size: 1 });
  queue.fill();
  assert.deepEqual(await queue.take(), { text: 'made' });
  await settle();
  assert.match(said.join('\n'), /edge-queue queued post save failed/);
});

test('/bills starts its rotation over from a corrupt save, and a save that fails only costs the rotation', async (t) => {
  const said = logs(t);
  state.billsMeta = null;
  fakeSitesForBills();
  const { default: bills } = await import('../src/fun/bills.js?corrupt');
  assert.equal(bills.name, 'go-bills');
  state.billsMeta = {};
  savesFail(t);
  const made = await bills.takePost();
  await settle();
  assert.ok(made.image);
  assert.match(said.join('\n'), /bills queued post save failed/);
});

function fakeSitesForBills() {
  globalThis.fetch = async (url) => {
    if (String(url).includes('commons.wikimedia.org')) {
      return json({ query: { pages: [{ title: 'File:Bills fan.jpg', imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://images.example/fan.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Bills_fan.jpg' }] }] } });
    }
    return { ok: true, status: 200, json: async () => ({ data: [] }), arrayBuffer: async () => new ArrayBuffer(4) };
  };
}
