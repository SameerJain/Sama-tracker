import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import '../helpers/bot.js';
import { articleExcerpt, categoryPages, excerpt, patchNotes } from '../../src/fun/smashwiki.js';
import { addCommunity, searchVideos } from '../../src/fun/youtube.js';
import { gifPool, imagePool } from '../../src/fun/team-pictures.js';
import { BILLS_PHOTOS, SABRES_PHOTOS } from '../../src/fun/photos.js';
import { MODEL, funModel, makeFun } from '../../src/fun/generated.js';
import { SCENARIOS } from '../../src/fun/prompts.js';
import { funMessage, pickStyle } from '../../src/fun/writer.js';
import { postQueue } from '../../src/fun/queue.js';
import { state } from '../../src/store.js';

const originalError = console.error;
beforeEach(async () => {
  delete process.env.YOUTUBE_API_KEY;
  // the last test's background prefetches land here, then get dropped with its queue,
  // so a fresh module never restores posts from another test
  console.error = () => {};
  try {
    for (let i = 0; i < 100; i++) await new Promise((resolve) => setImmediate(resolve));
  } finally {
    console.error = originalError;
  }
  // queued fun posts persist across restarts, so each test starts without the last one's
  if (state.funQueue) for (const key of Object.keys(state.funQueue)) delete state.funQueue[key];
  if (state.billsMeta) for (const key of Object.keys(state.billsMeta)) delete state.billsMeta[key];
  state.funModel = null;
});

// a picture the way any site sends one. the text is for GIPHY's page, which has no gifs on it here
const picture = (url) => {
  const gif = String(url).endsWith('.gif');
  return {
    ok: true, headers: new Headers({ 'content-type': gif ? 'image/gif' : 'image/jpeg' }),
    text: async () => '', arrayBuffer: async () => new TextEncoder().encode(gif ? 'GIF8' : 'JPEG').buffer,
  };
};
const json = (data, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => data, arrayBuffer: async () => new ArrayBuffer(4) });
const paragraph = (words) => `${words} ${'and then some more words about it '.repeat(4)}`.trim();

test('an excerpt starts after the opening line, leaves out the japanese, and stops at a sentence', () => {
  const text = [
    'Fox (フォックス, Fox) is a playable starter character in Super Smash Bros. Melee. He is fast.',
    'Gallery',
    paragraph('Fox is ranked 1st.'),
    paragraph('Fox has a shine.'),
  ].join('\n');
  // picks the last paragraph, then has to go back for more
  const picked = excerpt(text, { random: () => 0.99 });
  assert.equal(picked.split('\n')[0], 'Fox is a playable starter character in Super Smash Bros. Melee.');
  assert.match(picked, /Fox is ranked 1st\..*\nFox has a shine\./s);
  assert.doesNotMatch(picked, /フォックス|Gallery/);

  assert.equal(excerpt('A stub.\nToo short to say anything.'), null);
  const long = excerpt(`Opening line.\n${Array.from({ length: 60 }, (_, i) => `Sentence ${i} is about Super Smash Bros. Melee and goes on.`).join(' ')}`, { random: () => 0 });
  assert.ok(long.length <= 1800);
  assert.match(long, /goes on\.$/);
});

test('focus starts the excerpt at a paragraph about the right game', () => {
  const long = (words) => `${words} ${'and the bracket went on from there. '.repeat(12)}`.trim();
  const text = ['Supernova was a tournament.', long('In Ultimate, Miya won.'), long('In Brawl, Player-1 won his first major.'), long('In doubles a team won.'), long('In Melee someone won.'), long('Then it ended.')].join('\n');
  for (const random of [() => 0, () => 0.99]) {
    assert.match(excerpt(text, { focus: /Brawl\b/, random }), /^Supernova was a tournament\.\nIn Brawl, Player-1 won/);
  }
  // nothing about it, so anywhere
  assert.match(excerpt(text, { focus: /Smash 64/, random: () => 0 }), /^Supernova was a tournament\.\nIn Ultimate/);
});

test('patch notes come out as one fighter\'s changes in plain words', () => {
  const ultimate = [
    '{{#switch: {{{char|Universal}}}',
    '|Ness=',
    '*{{buff|[[Up tilt]] deals more damage (7% → 9%).}}',
    '**{{nerf|However, the [[knockback|launch]] was \'\'\'overcompensated\'\'\'.}}',
    '|Luigi=',
    '}}',
  ].join('\n');
  assert.equal(patchNotes(ultimate, () => 0), 'Ness:\nBuff: Up tilt deals more damage (7% → 9%).\nNerf: However, the launch was overcompensated.');
  // smash 4's go on the same line and can have the numbers after the sentence
  const sm4sh = '{{#switch: {{{char|Universal}}}\n|Kirby=*{{buff|Down throw deals 3.6% more damage|6.6%|10.2%}}\n*{{change|Inhale looks different{{GameIcon|SSB4}}.}}\n}}';
  assert.equal(patchNotes(sm4sh, () => 0), 'Kirby:\nBuff: Down throw deals 3.6% more damage\nChange: Inhale looks differentSSB4.');
  assert.equal(patchNotes('{| class="wikitable"\n|Forward smash||1||2\n|}'), null);
});

test('category pages leave out disambiguations and patch templates with a fighter after the version', async () => {
  const pages = [['Fox (SSBM)', 'Annie (disambiguation)'], ['Template:UpdateList (SSBU)/13.0.1', 'Template:UpdateList/1.0.8/Mario', 'Template:Navbox']];
  const asked = [];
  globalThis.fetch = async (url) => {
    const params = new URL(url).searchParams;
    asked.push(params.get('cmcontinue'));
    const page = params.get('cmcontinue') ? 1 : 0;
    return json({ query: { categorymembers: pages[page].map((title) => ({ title })) }, ...(page === 0 && { continue: { cmcontinue: 'next' } }) });
  };
  assert.deepEqual(await categoryPages('Trophies (SSBM)'), ['Fox (SSBM)', 'Template:UpdateList (SSBU)/13.0.1']);
  assert.deepEqual(asked, [null, 'next']);
});

test('a patch title reads the template, and an article title its text', async () => {
  globalThis.fetch = async (url) => {
    const params = new URL(url).searchParams;
    if (params.get('action') === 'parse') return json({ parse: { wikitext: '{{#switch: x\n|Peach=\n*{{buff|Peach Bomber grabs edges longer.}}\n}}' } });
    return json({ query: { pages: [{ extract: `Wavedash is a technique.\n${paragraph('In Melee it slides.')}` }] } });
  };
  assert.deepEqual(await articleExcerpt('Template:UpdateList (SSBU)/13.0.1'), { about: 'the version 13.0.1 patch notes', text: 'Peach:\nBuff: Peach Bomber grabs edges longer.' });
  const article = await articleExcerpt('Wavedash');
  assert.equal(article.about, 'the "Wavedash" article');
  assert.match(article.text, /^Wavedash is a technique\.\nIn Melee it slides/);
});

test('youtube search fills in each video\'s description and views, and keeps the well known ones', async () => {
  process.env.YOUTUBE_API_KEY = 'test-key';
  const asked = [];
  globalThis.fetch = async (url) => {
    const { pathname, searchParams } = new URL(url);
    asked.push([pathname.split('/').pop(), searchParams.get('key'), searchParams.get('q') ?? searchParams.get('id')]);
    if (pathname.endsWith('/search')) return json({ items: [{ id: { videoId: 'a' } }, { id: { videoId: 'b' } }, { id: { kind: 'youtube#channel' } }] });
    return json({ items: [
      { id: 'a', snippet: { title: 'Armada vs Mango', channelTitle: 'VGBootCamp', publishedAt: '2014-06-01T00:00:00Z', tags: ['melee', 'apex'], description: 'Grand finals of Apex.\nhttps://twitter.com/vgbootcamp\n#melee #ssbm\n0:00 Game 1' }, statistics: { viewCount: '3200000', likeCount: '120000', commentCount: '8400' } },
      { snippet: { title: 'my local', channelTitle: 'someone', publishedAt: '2024-01-01T00:00:00Z', description: '' }, statistics: { viewCount: '40' } },
    ] });
  };
  assert.deepEqual(await searchVideos('melee grand finals'), [
    { id: 'a', title: 'Armada vs Mango', channel: 'VGBootCamp', year: '2014', views: 3200000, likes: 120000, commentCount: 8400, tags: ['melee', 'apex'], description: 'Grand finals of Apex. 0:00 Game 1' },
  ]);
  assert.deepEqual(asked, [['search', 'test-key', 'melee grand finals'], ['videos', 'test-key', 'a,b']]);

  globalThis.fetch = async () => json({ error: { message: 'The request cannot be completed because you have exceeded your quota.' } }, false);
  await assert.rejects(searchVideos('melee'), /YouTube: The request cannot be completed/);
});

test('youtube adds top viewer reactions without treating them as video facts', async () => {
  process.env.YOUTUBE_API_KEY = 'test-key';
  globalThis.fetch = async (url) => {
    const { pathname, searchParams } = new URL(url);
    assert.ok(pathname.endsWith('/commentThreads'));
    assert.equal(searchParams.get('videoId'), 'a');
    assert.equal(searchParams.get('order'), 'relevance');
    return json({ items: [
      { snippet: { topLevelComment: { snippet: { textDisplay: 'The crowd pop here was unreal.' } } } },
      { snippet: { topLevelComment: { snippet: { textDisplay: 'This set changed how people saw the matchup.' } } } },
    ] });
  };
  const video = await addCommunity({ id: 'a', title: 'A set' });
  assert.deepEqual(video.community, ['The crowd pop here was unreal.', 'This set changed how people saw the matchup.']);
});

test('every Commons photo is one from the checked list, linked by its file name', async () => {
  globalThis.fetch = async (url) => assert.fail(`the list needs no request, asked ${url}`);
  const photos = await imagePool({ name: 'Bills', photos: BILLS_PHOTOS });
  assert.equal(photos.length, BILLS_PHOTOS.length);
  const fans = photos[BILLS_PHOTOS.indexOf('NFL2021 - Washington Football Team at. Buffalo Bills 6 (51530858275).jpg')];
  assert.deepEqual(fans, {
    name: 'NFL2021 - Washington Football Team at. Buffalo Bills 6 (51530858275)',
    image: 'https://commons.wikimedia.org/wiki/Special:FilePath/NFL2021%20-%20Washington%20Football%20Team%20at.%20Buffalo%20Bills%206%20(51530858275).jpg?width=1280',
    page: 'https://commons.wikimedia.org/wiki/File:NFL2021_-_Washington_Football_Team_at._Buffalo_Bills_6_(51530858275).jpg',
  });
  for (const list of [BILLS_PHOTOS, SABRES_PHOTOS]) {
    const files = list.filter((photo) => typeof photo === 'string');
    assert.ok(files.every((file) => /\.(jpe?g|png)$/i.test(file)), 'discord shows these types');
    const images = (await imagePool({ photos: list })).map(({ image }) => image);
    assert.equal(new Set(images).size, images.length, 'a photo listed twice comes up twice as often');
  }
});

test('a photo from another site keeps its name and links and credits the page it came from', async () => {
  const image = 'https://cdn.example.com/a1b2?width=1200';
  const page = 'https://www.example.com/josh-allen';
  assert.deepEqual(await imagePool({ photos: [['Josh Allen', image, page]] }), [{ name: 'Josh Allen', image, page, source: 'example.com' }]);
  for (const list of [BILLS_PHOTOS, SABRES_PHOTOS]) {
    const others = list.filter((photo) => Array.isArray(photo));
    assert.ok(others.length > 0);
    for (const [name, ...links] of others) {
      assert.ok(name && !/https?:|\.\w{3,4}$/.test(name), `${name} isn't a name`);
      assert.equal(links.length, 2, `${name} needs its photo and its page`);
      assert.ok(links.every((link) => new URL(link).protocol === 'https:' && link.length <= 2048), `${name} has a link discord won't take`);
    }
  }
});

test('a photo that is gone gives its place to another, and one with no file type in its link still uploads', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const errors = [];
  t.mock.method(console, 'error', (...said) => errors.push(said.join(' ')));
  state.billsMeta = {};
  const kept = BILLS_PHOTOS.splice(0);
  t.after(() => BILLS_PHOTOS.splice(0, Infinity, ...kept));
  const page = 'https://www.example.com/photos';
  BILLS_PHOTOS.push(['Gone', 'https://cdn.example.com/gone.jpg', page], ['Logo', 'https://cdn.example.com/v2.0/logos/BUF', page]);
  // a site that took a photo down often sends its home page instead of a 404
  const sent = { 'https://cdn.example.com/gone.jpg': 'text/html; charset=utf-8', 'https://cdn.example.com/v2.0/logos/BUF': 'image/png' };
  globalThis.fetch = async (url) => ({ ...picture(url), headers: new Headers({ 'content-type': sent[url] }) });
  const { bills } = await import('../../src/fun/sports.js?gone');
  const post = await bills.takePost();
  assert.equal(post.name, 'Logo');
  assert.equal(post.file.name, 'bills.png');
  assert.match(bills.format(post).embeds[0].data.footer.text, /Logo · example\.com$/);
  assert.equal(errors[0], 'bills image download failed: Bills image came back as text/html; charset=utf-8');
});

// the NHL's roster, with a shot for each id in tags. null is the redirect someone without a photo gets
function fakeRoster(url, options, tags) {
  if (url === 'https://api-web.nhle.com/v1/roster/BUF/current') {
    const player = (id) => ({ id, firstName: { default: 'Player' }, lastName: { default: String(id) } });
    const [one, ...rest] = Object.keys(tags).map(Number).map(player);
    return json({ forwards: [one], defensemen: rest, goalies: [] });
  }
  const id = String(url).match(/^https:\/\/assets\.nhle\.com\/mugs\/actionshots\/1296x729\/(\d+)\.jpg$/)?.[1];
  if (!id || options?.method !== 'HEAD') return null;
  assert.equal(options.redirect, 'manual');
  return { ok: tags[id] !== null, headers: new Headers(tags[id] ? { etag: tags[id] } : {}) };
}

test('bills gifs come live from the official Buffalo Bills GIPHY channel', async () => {
  globalThis.fetch = async (url) => {
    assert.equal(url, 'https://giphy.com/buffalobills');
    return {
      ok: true,
      text: async () => [
        String.raw`\"id\":\"liveOne123\",\"title\":\"Josh Allen Celebration GIF by Buffalo Bills\",\"images\":{\"downsized\":{\"url\":\"https://media1.giphy.com/media/liveOne123/giphy.gif\"}}`,
        String.raw`\"id\":\"liveTwo456\",\"title\":\"Bills Mafia Sticker by Buffalo Bills\",\"images\":{\"downsized\":{\"url\":\"https://media2.giphy.com/media/liveTwo456/giphy.gif\"}}`,
        String.raw`\"id\":\"otherTeam9\",\"title\":\"Chiefs Win GIF by NFL\",\"images\":{\"downsized\":{\"url\":\"https://media3.giphy.com/media/otherTeam9/giphy.gif\"}}`,
      ].join(','),
    };
  };
  assert.deepEqual(await gifPool({ name: 'Bills' }), [
    { name: 'Josh Allen Celebration', image: 'https://media1.giphy.com/media/liveOne123/giphy.gif', page: 'https://giphy.com/gifs/liveOne123', source: 'GIPHY' },
    { name: 'Bills Mafia', image: 'https://media2.giphy.com/media/liveTwo456/giphy.gif', page: 'https://giphy.com/gifs/liveTwo456', source: 'GIPHY' },
  ]);
});

test('bills uploads the image instead of hotlinking it', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { bills } = await import('../../src/fun/sports.js?upload');
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('https://commons.wikimedia.org/wiki/Special:FilePath/')) return picture(url);
    throw new Error(`no fake for ${url}`);
  };
  const post = await bills.takePost();
  assert.ok(Buffer.isBuffer(post.file.attachment));
  assert.equal(post.file.name, 'bills.jpg');
  const reply = bills.format(post);
  assert.equal(reply.embeds[0].data.image.url, 'attachment://bills.jpg');
  assert.deepEqual(reply.files, [post.file]);
  assert.match(reply.embeds[0].data.footer.text, /Wikimedia Commons/);
});

test('bills falls back to the image url when the download fails', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { bills } = await import('../../src/fun/sports.js?download-failure');
  console.error = () => {};
  try {
    globalThis.fetch = async () => { throw new Error('nope'); };
    const post = await bills.takePost();
    assert.equal(post.file, undefined);
    const reply = bills.format(post);
    assert.equal(reply.embeds[0].data.image.url, post.image);
    assert.match(post.image, /^https:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\//);
    assert.deepEqual(reply.files, []);
  } finally {
    console.error = originalError;
  }
});

test('bills rotates live photos and official Bills gifs, using each pool before repeating', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { bills } = await import('../../src/fun/sports.js?rotation');
  globalThis.fetch = async (url) => {
    if (url === 'https://giphy.com/buffalobills') return { ok: true, text: async () => Array.from({ length: 20 }, (_, i) => String.raw`\"id\":\"liveGif${i}\",\"title\":\"Bills Celebration ${i} GIF by Buffalo Bills\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/liveGif${i}/giphy.gif\"}}`).join(',') };
    return picture(url);
  };
  const posts = [];
  for (let i = 0; i < 39; i++) posts.push(await bills.takePost());
  // two photos to one gif each round
  for (let i = 0; i < posts.length; i++) {
    assert.match(posts[i].page, i % 3 === 2 ? /^https:\/\/giphy\.com\// : /^https:\/\/commons\.wikimedia\.org\//, `post ${i}`);
  }
  const photos = posts.filter((_, i) => i % 3 !== 2);
  assert.equal(new Set(photos.map(({ image }) => image)).size, 26);
  const gifs = posts.filter((_, i) => i % 3 === 2);
  assert.equal(new Set(gifs.map(({ image }) => image)).size, 13);
  assert.ok(gifs.every(({ image }) => !image.includes('P50teGDm254KLd1xMK')));
  const reply = bills.format(gifs[0]);
  assert.equal(reply.embeds[0].data.image.url, 'attachment://bills.gif');
  assert.match(reply.embeds[0].data.footer.text, /GIPHY/);
  assert.doesNotMatch(reply.embeds[0].data.footer.text, /Wikimedia Commons/);
  assert.equal(reply.files[0].attachment.toString(), 'GIF8');
});

test('bills starts over once every gif has been used, without sending one twice in a row', async (t) => {
  t.mock.method(Math, 'random', () => 0.99);
  const { bills } = await import('../../src/fun/sports.js?reload');
  let loads = 0;
  globalThis.fetch = async (url) => {
    if (url !== 'https://giphy.com/buffalobills') return picture(url);
    loads++;
    return { ok: true, text: async () => ['one', 'two'].map((id) => String.raw`\"id\":\"${id}\",\"title\":\"Bills GIF by Buffalo Bills\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/${id}/giphy.gif\"}}`).join(',') };
  };
  const posts = [];
  for (let i = 0; i < 15; i++) posts.push(await bills.takePost());
  const gifs = posts.filter(({ source }) => source === 'GIPHY').map(({ image }) => image);
  assert.equal(gifs.length, 5);
  assert.ok(loads >= 3, 'a used up pool loads again');
  assert.ok(gifs.every((image, at) => image !== gifs[at - 1]));
});

test('bills doesn\'t repeat the last image from before a restart', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const [first, second] = await imagePool({ name: 'Bills', photos: BILLS_PHOTOS });
  state.billsMeta = { lastImage: first.image, kinds: [] };
  globalThis.fetch = async (url) => picture(url);
  const { bills } = await import('../../src/fun/sports.js?restart-repeat');
  assert.equal((await bills.takePost()).image, second.image);
});

test('bills keeps posts queued so bursts reply right away', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { bills } = await import('../../src/fun/sports.js?queued');
  let giphy = 0;
  globalThis.fetch = async (url) => {
    if (url === 'https://giphy.com/buffalobills') {
      giphy++;
      return { ok: true, text: async () => Array.from({ length: 20 }, (_, i) => String.raw`\"id\":\"liveGif${i}\",\"title\":\"Bills Celebration ${i} GIF by Buffalo Bills\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/liveGif${i}/giphy.gif\"}}`).join(',') };
    }
    return picture(url);
  };
  const first = await bills.takePost();
  assert.ok(first.title);
  const second = await bills.takePost();
  assert.ok(second.title);
  assert.notEqual(second.image, first.image);
  // the gif pool loads at most once for the queued posts
  assert.ok(giphy <= 1);
});

test('bills starts filling its queue before the first command', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  globalThis.fetch = async (url) => {
    if (url === 'https://giphy.com/buffalobills') return { ok: true, text: async () => String.raw`\"id\":\"readyGif\",\"title\":\"Bills Ready GIF by Buffalo Bills\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/readyGif/giphy.gif\"}}` };
    return picture(url);
  };

  const { bills } = await import('../../src/fun/sports.js?startup-prefetch');
  bills.warmPosts();
  await untilSaved('bills', 5);
});

test('the message lists the game\'s points, then the video and article as more of them', () => {
  const message = funMessage({
    style: 'a copypasta',
    points: ['one', 'two'],
    video: { title: 'Armada vs Mango', channel: 'VGBootCamp', year: '2014', views: 3200000, likes: 120000, commentCount: 8400, tags: ['melee', 'apex'], description: 'Grand finals.', community: ['The crowd was electric.'] },
    article: { about: 'the "Fox (SSBM)" article', text: 'Fox is fast.\nFox has a shine.' },
  });
  assert.equal(message, [
    'Style: a copypasta',
    'Talking points: one; two',
    'A YouTube video: "Armada vs Mango" from VGBootCamp, 2014, 3.2M views, 120K likes, 8.4K comments',
    'Creator description: Grand finals.',
    'Creator tags: melee, apex',
    'What viewers highlight in top relevant comments:\n- The crowd was electric.',
    'From the "Fox (SSBM)" article on SmashWiki:\nFox is fast.\nFox has a shine.',
  ].join('\n'));
  assert.equal(funMessage({ style: 's', points: ['one', 'two', 'three'] }), 'Style: s\nTalking points: one; two; three');
});

// taking a post refills the queue, which has to finish before fetch goes back to the real one
async function nextPostWritten(sent) {
  while (sent.length < 4) await new Promise((resolve) => setImmediate(resolve));
}

// the shared scenarios the fake game picked
const MIX = ['candidate', 'scene', 'alien', 'pilot', 'subway', 'hostage'];

// a fun post with a fake Claude, so what Claude would get can be checked. posts go in sent, and the
// requests for a made up scenario go in invented, answered by scenario()
function funPost(sent, { invented = [], scenario = async () => 'a lighthouse keeper signaling ships about the take', history } = {}) {
  const client = { messages: { create: async (request) => {
    assert.equal(request.model, MODEL);
    const content = request.messages[0].content;
    if (!content.startsWith('Style: ')) {
      invented.push(content);
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: await scenario() }] };
    }
    sent.push(content);
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'post' }] };
  } } };
  return makeFun({
    name: 'melee', line: 'MELEE', category: 'Screenshots (SSBM)', prompt: 'p', styles: ['a rant'], scenarios: MIX, points: ['one', 'two', 'three'], history,
    articles: ['Techniques (SSBM)'], videos: ['melee combo video'], focus: /Melee/,
  }, client);
}

function fakeSites({ wikiDown = false } = {}) {
  globalThis.fetch = async (url) => {
    const { hostname, searchParams, pathname } = new URL(url);
    if (hostname === 'images.example') return json({});
    if (hostname === 'www.googleapis.com') {
      if (pathname.endsWith('/search')) return json({ items: [{ id: { videoId: 'a' } }] });
      if (pathname.endsWith('/commentThreads')) return json({ items: [] });
      return json({ items: [{ id: 'a', snippet: { title: 'Combo video', channelTitle: 'Someone', publishedAt: '2015-01-01T00:00:00Z', description: '' }, statistics: { viewCount: '50000' } }] });
    }
    if (searchParams.get('generator')) return json({ query: { pages: [{ title: 'File:Fox.png', imageinfo: [{ url: 'https://images.example/fox.png', descriptionurl: 'https://www.ssbwiki.com/File:Fox.png' }] }] } });
    if (wikiDown) return json({}, false);
    if (searchParams.get('list')) return json({ query: { categorymembers: [{ title: 'Wavedash' }] } });
    return json({ query: { pages: [{ extract: `Wavedash is a technique.\n${paragraph('In Melee it slides.')}` }] } });
  };
}

test('a post\'s style is one of the game\'s own half the time, or else one of its shared scenarios with a famous scene filled in', (t) => {
  // the first draw picks the game's styles or its shared ones, the rest pick from them
  let draws;
  t.mock.method(Math, 'random', () => draws.shift());
  const mix = [SCENARIOS.candidate, SCENARIOS.scene];
  const pick = (own, at, shared = mix) => {
    draws = [own ? 0.49 : 0.5, at, at];
    return pickStyle(['a rant', 'a copypasta'], shared);
  };
  assert.equal(pick(true, 0), 'a rant');
  assert.equal(pick(true, 0.99), 'a copypasta');
  assert.equal(pick(false, 0), SCENARIOS.candidate);
  assert.match(pick(false, 0.99), /^the .+, redone about the game: /);
  // a game with no shared ones always uses its own
  assert.equal(pick(false, 0, []), 'a rant');

  const every = Array.from({ length: 1000 }, (_, i) => pick(false, i / 1000, Object.values(SCENARIOS)));
  assert.ok(every.every((style) => !style.includes('{scene}')));
  assert.equal(new Set(every.map((style) => style.includes(', redone about the game: ') ? 'scene' : style)).size, Object.keys(SCENARIOS).length);
});

test('a game listing a shared scenario that doesn\'t exist fails at startup', () => {
  assert.throws(() => makeFun({ name: 'melee', line: 'MELEE', category: 'c', prompt: 'p', styles: ['a rant'], scenarios: ['candidate', 'mime'], points: ['one'] }, null),
    { message: '/melee lists scenarios that don\'t exist: mime' });
});

test('the smash commands go in release order with project+ sixth, and each one\'s scenarios exist', async () => {
  const { funCommands } = await import('../../src/fun/index.js');
  assert.deepEqual(Object.keys(funCommands), ['64', 'melee', 'brawl', 'sm4sh', 'ult', 'pplus', 'go-bills', 'go-sabres']);
});

test('brawl posts carry their own strip, not the results and top 8 yellow', async () => {
  const { fun } = await import('../../src/embeds/system.js');
  const { colors } = await import('../../src/embeds/shared.js');
  const card = fun('brawl', 'line', { text: 'post', screenshot: { name: 'Wiki', page: 'https://example.com' }, image: { name: 'pic.jpg' } });
  assert.equal(card.data.color, colors.brawl);
  assert.notEqual(colors.brawl, colors.results);
});

// the same value for every Math.random call. under 1/3 a post uses only the game's points,
// under 2/3 it tries a video first, and above that an article first. under 1/4 claude makes up the style
async function postWith(t, random, options) {
  t.mock.method(Math, 'random', () => random);
  const sent = [];
  const post = await funPost(sent, options).takePost();
  await nextPostWritten(sent);
  return { post, message: sent[0] };
}

test('some posts run on a scenario claude makes up first for the game\'s character, from a few in its mix', async (t) => {
  fakeSites();
  const invented = [];
  const { message } = await postWith(t, 0, { invented });
  assert.match(message, /^Style: a lighthouse keeper signaling ships about the take\n/);
  const [character, existing] = invented[0].split('\n\n');
  assert.equal(character, 'The character:\np');
  const [heading, ...examples] = existing.split('\n');
  assert.equal(heading, 'Scenarios that already exist:');
  assert.equal(examples.length, 5);
  const mix = MIX.map((each) => SCENARIOS[each]);
  assert.ok(examples.every((each) => mix.includes(each.slice(2)) || /^- the .+, redone about the game: /.test(each)));
});

test('a made up scenario that fails falls back to the lists', async (t) => {
  fakeSites();
  const errors = [];
  console.error = (...args) => errors.push(args.join(' '));
  const { post, message } = await postWith(t, 0, { scenario: async () => { throw new Error('overloaded'); } });
  console.error = originalError;
  assert.equal(post.text, 'post');
  assert.match(message, /^Style: a rant\n/);
  assert.deepEqual(errors, Array(6).fill('melee made up scenario failed: overloaded'));
});

test('most posts take their style from the lists', async (t) => {
  fakeSites();
  const invented = [];
  await postWith(t, 0.5, { invented });
  assert.deepEqual(invented, []);
});

test('a post can draw on a youtube video and two of the game\'s points', async (t) => {
  process.env.YOUTUBE_API_KEY = 'test-key';
  fakeSites();
  const { post, message } = await postWith(t, 0.5);
  assert.equal(post.text, 'post');
  assert.equal(post.image.name, 'melee.png');
  assert.match(message, /^Style: .+\nTalking points: [a-z]+; [a-z]+\nA YouTube video: "Combo video" from Someone, 2015, 50K views$/);
  assert.doesNotMatch(message, /SmashWiki/);
});

test('a post can draw on a smashwiki article instead, even with a youtube key', async (t) => {
  process.env.YOUTUBE_API_KEY = 'test-key';
  fakeSites();
  const { message } = await postWith(t, 0.9);
  assert.match(message, /^Style: .+\nTalking points: [a-z]+; [a-z]+\nFrom the "Wavedash" article on SmashWiki:\nWavedash is a technique\.\nIn Melee it slides/);
  assert.doesNotMatch(message, /YouTube/);
});

test('some posts use only three of the game\'s points', async (t) => {
  process.env.YOUTUBE_API_KEY = 'test-key';
  fakeSites();
  const { message } = await postWith(t, 0);
  assert.match(message, /^Style: .+\nTalking points: [a-z]+; [a-z]+; [a-z]+$/);
});

test('one post in seven trades one of the game\'s points for a line of its scene history', async (t) => {
  fakeSites();
  const { message } = await postWith(t, 0, { history: ['2013: melee came back'] });
  assert.match(message, /^Style: .+\nTalking points: 2013: melee came back; [a-z]+; [a-z]+$/);
});

test('the other posts leave the scene history out', async (t) => {
  fakeSites();
  const { message } = await postWith(t, 0.5, { history: ['2013: melee came back'] });
  assert.doesNotMatch(message, /2013/);
});

test('a post that would use a video uses an article without a youtube key', async (t) => {
  fakeSites();
  const { message } = await postWith(t, 0.5);
  assert.match(message, /\nFrom the "Wavedash" article on SmashWiki:\n/);
});

test('smashwiki articles down and no youtube key still makes a post, from three of the game\'s points', async (t) => {
  fakeSites({ wikiDown: true });
  const errors = [];
  console.error = (...args) => errors.push(args.join(' '));
  const { post, message } = await postWith(t, 0.9);
  console.error = originalError;
  assert.equal(post.text, 'post');
  assert.match(message, /^Style: .+\nTalking points: [a-z]+; [a-z]+; [a-z]+$/);
  // one for that post and the five queued ahead
  assert.deepEqual(errors, Array(6).fill('melee SmashWiki article failed: SmashWiki returned 500'));
});

test('more than one post stays queued so bursts reply right away', async (t) => {
  fakeSites();
  t.mock.method(Math, 'random', () => 0.5);
  const sent = [];
  const fun = funPost(sent);
  while (sent.length < 3) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(sent.length >= 3);
  assert.equal((await fun.takePost()).text, 'post');
  await nextPostWritten(sent);
  assert.equal((await fun.takePost()).text, 'post');
  await nextPostWritten(sent);
});

test('a fun queue can keep five finished posts ready', async () => {
  let made = 0;
  const queue = postQueue('five-ready', {
    size: 5,
    make: async () => ({ text: `post ${made++}` }),
    toSaved: ({ text }) => ({ text }),
    fromSaved: ({ text }) => Promise.resolve({ text }),
  });

  queue.fill();
  await untilSaved('five-ready', 5);

  assert.equal(state.funQueue['five-ready'].length, 5);
});

async function untilSaved(name, count) {
  for (let i = 0; i < 2000 && (state.funQueue?.[name]?.length ?? 0) < count; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.ok((state.funQueue?.[name]?.length ?? 0) >= count, `${name} queue never saved`);
}

// a fake Claude that numbers its posts, so a restored queue is told apart from fresh ones
function countingClient(sent, prefix) {
  let n = 0;
  return { messages: { create: async (request) => {
    assert.equal(request.model, MODEL);
    const content = request.messages[0].content;
    if (!content.startsWith('Style: ')) return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'a lighthouse keeper signaling ships about the take' }] };
    sent.push(content);
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: `${prefix}-${n++}` }] };
  } } };
}

function countingFun(name, sent, prefix) {
  return makeFun({
    name, line: 'LINE', category: 'Screenshots (SSBM)', prompt: 'p', styles: ['a rant'], scenarios: [], points: ['one', 'two', 'three'],
    articles: ['Techniques (SSBM)'], videos: [],
  }, countingClient(sent, prefix));
}

test('queued fun posts survive a restart instead of discarding paid-for Claude posts', async (t) => {
  fakeSites();
  t.mock.method(Math, 'random', () => 0.5);
  const sent1 = [];
  const first = countingFun('queue-test', sent1, 'saved');
  await untilSaved('queue-test', 5);
  const saved = state.funQueue['queue-test'].map((each) => each.text);
  assert.equal(new Set(saved).size, 5);

  // a new run for the same command serves the saved posts, without asking Claude again for them
  const sent2 = [];
  const second = countingFun('queue-test', sent2, 'fresh');
  const served = [];
  for (let i = 0; i < 5; i++) served.push(await second.takePost());
  assert.deepEqual(served.map((post) => post.text), saved);
  assert.ok(served.every((post) => Buffer.isBuffer(post.image.attachment)));
  // taking them consumes the saved queue
  assert.deepEqual(state.funQueue['queue-test'] ?? [], []);
});

test('posts queued under another model get remade on sonnet instead of served', async (t) => {
  fakeSites();
  t.mock.method(Math, 'random', () => 0.5);
  assert.equal(MODEL, 'claude-sonnet-5-5');
  const shot = (n) => ({ url: `https://images.example/old-${n}.png` });
  state.funQueue['model-test'] = [
    { id: 0, text: 'old post', screenshot: shot(0) },
    { id: 1, text: 'older post', screenshot: shot(1), model: 'claude-haiku-5-5' },
  ];
  const sent = [];
  countingFun('model-test', sent, 'fresh');
  await untilSaved('model-test', 5);
  assert.ok(sent.length >= 5);
  const saved = state.funQueue['model-test'];
  assert.ok(saved.every((each) => each.model === MODEL));
  assert.ok(saved.every((each) => each.text.startsWith('fresh-')));
});

test('the model picked on the website makes new posts, and the default model\'s queued ones get remade', async (t) => {
  fakeSites();
  t.mock.method(Math, 'random', () => 0.5);
  assert.equal(funModel(), MODEL);
  state.funModel = 'claude-haiku-5-5';
  t.after(() => { state.funModel = null; });
  assert.equal(funModel(), 'claude-haiku-5-5');
  const shot = (n) => ({ url: `https://images.example/picked-${n}.png` });
  state.funQueue['picked-model'] = [{ id: 0, text: 'sonnet post', screenshot: shot(0), model: MODEL }];
  let n = 0;
  const client = { messages: { create: async (request) => {
    assert.equal(request.model, 'claude-haiku-5-5');
    if (!request.messages[0].content.startsWith('Style: ')) return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'a scenario' }] };
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: `picked-${n++}` }] };
  } } };
  makeFun({
    name: 'picked-model', line: 'LINE', category: 'Screenshots (SSBM)', prompt: 'p', styles: ['a rant'], scenarios: [], points: ['one', 'two', 'three'],
    articles: ['Techniques (SSBM)'], videos: [],
  }, client);
  await untilSaved('picked-model', 5);
  const saved = state.funQueue['picked-model'];
  assert.ok(saved.every((each) => each.model === 'claude-haiku-5-5'));
  assert.ok(saved.every((each) => each.text.startsWith('picked-')));
});

test('clearing the queue throws the waiting posts away and makes fresh ones', async (t) => {
  fakeSites();
  t.mock.method(Math, 'random', () => 0.5);
  const sent = [];
  const fun = countingFun('clear-test', sent, 'fresh');
  await untilSaved('clear-test', 5);
  const before = state.funQueue['clear-test'].map((each) => each.text);
  const made = sent.length;
  fun.clearQueue();
  assert.deepEqual(state.funQueue['clear-test'] ?? [], [], 'the saved queue empties at once');
  await untilSaved('clear-test', 5);
  assert.ok(sent.length > made, 'fresh posts get made');
  assert.ok(state.funQueue['clear-test'].every((each) => !before.includes(each.text)));
});

test('a spanish server gets fun posts written in spanish, from a queue of its own', async (t) => {
  fakeSites();
  t.mock.method(Math, 'random', () => 0.5);
  state.messages = {};
  const made = [];
  const client = { messages: { create: async (request) => {
    if (!request.messages[0].content.startsWith('Style: ')) return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'a scenario' }] };
    const spanish = request.system.includes('Write it in Spanish');
    made.push(spanish ? 'es' : 'en');
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: spanish ? 'post en español' : 'english post' }] };
  } } };
  const fun = makeFun({
    name: 'language-test', line: 'LINE', category: 'Screenshots (SSBM)', prompt: 'p', styles: ['a rant'], scenarios: [], points: ['one', 'two', 'three'],
    articles: ['Techniques (SSBM)'], videos: [],
  }, client);
  await untilSaved('language-test', 5);
  assert.deepEqual([...new Set(made)], ['en'], 'nobody picked spanish, so nothing gets made in it');

  state.messages = { language: 'es' };
  assert.equal((await fun.takePost()).text, 'post en español');
  await untilSaved('language-test:es', 5);
  state.messages = {};
  assert.equal((await fun.takePost()).text, 'english post');
});

test('switching language rewrites the posts made ahead in the new one instead of throwing them away', async (t) => {
  fakeSites();
  t.mock.method(Math, 'random', () => 0.5);
  state.messages = {};
  let written = 0;
  const rewrites = [];
  const client = { messages: { create: async (request) => {
    const content = request.messages[0].content;
    if (content.startsWith('Style: ')) return { stop_reason: 'end_turn', content: [{ type: 'text', text: `post ${written++}` }] };
    rewrites.push(request.system);
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: `reescrito: ${content}` }] };
  } } };
  const fun = makeFun({
    name: 'switch-test', line: 'LINE', category: 'Screenshots (SSBM)', prompt: 'p', styles: ['a rant'], scenarios: [], points: ['one', 'two', 'three'],
    articles: ['Techniques (SSBM)'], videos: [],
  }, client);
  await untilSaved('switch-test', 5);
  const english = state.funQueue['switch-test'].map((each) => each.text);

  state.messages = { language: 'es' };
  fun.useLanguage('es');
  await untilSaved('switch-test:es', 5);
  assert.equal(written, 5, 'the same posts, rewritten, with nothing new written');
  assert.ok(rewrites.every((system) => system.includes('Write it in Spanish')));
  assert.deepEqual(state.funQueue['switch-test:es'].map((each) => each.text), english.map((text) => `reescrito: ${text}`));
  // they moved over, so english doesn't keep a copy nobody will see
  assert.deepEqual(state.funQueue['switch-test'], []);
  const served = await fun.takePost();
  assert.equal(served.text, `reescrito: ${english[0]}`);
  assert.ok(Buffer.isBuffer(served.image.attachment), 'the screenshot came along');

  // switching back rewrites them into english the same way
  state.messages = {};
  fun.useLanguage('en');
  await untilSaved('switch-test', 5);
  assert.ok(rewrites.at(-1).includes('Write it in English'));
});

test('a rewrite that fails gets a fresh post in the new language', async (t) => {
  fakeSites();
  t.mock.method(Math, 'random', () => 0.5);
  state.messages = {};
  const client = { messages: { create: async (request) => {
    if (!request.messages[0].content.startsWith('Style: ')) throw new Error('overloaded');
    const spanish = request.system.includes('Write it in Spanish');
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: spanish ? 'post nuevo' : 'english post' }] };
  } } };
  const fun = makeFun({
    name: 'rewrite-fails', line: 'LINE', category: 'Screenshots (SSBM)', prompt: 'p', styles: ['a rant'], scenarios: [], points: ['one', 'two', 'three'],
    articles: ['Techniques (SSBM)'], videos: [],
  }, client);
  await untilSaved('rewrite-fails', 5);
  state.messages = { language: 'es' };
  fun.useLanguage('es');
  assert.equal((await fun.takePost()).text, 'post nuevo');
  state.messages = {};
});

test('another server still on the old language keeps its posts while copies are rewritten for the new one', async (t) => {
  fakeSites();
  t.mock.method(Math, 'random', () => 0.5);
  process.env.MULTI_GUILD = 'true';
  state.guilds = { one: { messages: {} }, two: { messages: {} } };
  let rewrote = 0;
  const client = { messages: { create: async (request) => {
    if (!request.messages[0].content.startsWith('Style: ')) rewrote++;
    const spanish = request.system.includes('Write it in Spanish');
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: spanish ? 'post en español' : 'english post' }] };
  } } };
  try {
    const fun = makeFun({
      name: 'shared-test', line: 'LINE', category: 'Screenshots (SSBM)', prompt: 'p', styles: ['a rant'], scenarios: [], points: ['one', 'two', 'three'],
      articles: ['Techniques (SSBM)'], videos: [],
    }, client);
    await untilSaved('shared-test', 5);
    state.guilds.one.messages.language = 'es';
    fun.useLanguage('es');
    await untilSaved('shared-test:es', 5);
    assert.equal(state.funQueue['shared-test'].length, 5, 'server two still reads english');
    assert.ok(rewrote > 0);
    assert.ok(state.funQueue['shared-test:es'].every(({ text }) => text === 'post en español'));
  } finally {
    delete process.env.MULTI_GUILD;
    state.guilds = {};
  }
});

test('posts left in a language nobody reads anymore get rewritten on the next start', async (t) => {
  fakeSites();
  t.mock.method(Math, 'random', () => 0.5);
  state.messages = {};
  countingFun('stranded', [], 'old');
  await untilSaved('stranded', 5);
  const english = state.funQueue.stranded.map((each) => each.text);

  // the server switched to spanish before this version, then the bot restarted
  state.messages = { language: 'es' };
  let written = 0;
  const client = { messages: { create: async (request) => {
    const content = request.messages[0].content;
    if (content.startsWith('Style: ')) written++;
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: `reescrito: ${content}` }] };
  } } };
  makeFun({
    name: 'stranded', line: 'LINE', category: 'Screenshots (SSBM)', prompt: 'p', styles: ['a rant'], scenarios: [], points: ['one', 'two', 'three'],
    articles: ['Techniques (SSBM)'], videos: [],
  }, client);
  await untilSaved('stranded:es', 5);
  assert.equal(written, 0, 'nothing new written');
  assert.deepEqual(state.funQueue['stranded:es'].map((each) => each.text), english.map((text) => `reescrito: ${text}`));
  assert.deepEqual(state.funQueue.stranded, []);
  state.messages = {};
});

test('queued bills posts survive a restart without reloading the pools', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  globalThis.fetch = async (url) => {
    if (url === 'https://giphy.com/buffalobills') {
      return { ok: true, text: async () => Array.from({ length: 20 }, (_, i) => String.raw`\"id\":\"liveGif${i}\",\"title\":\"Bills Celebration ${i} GIF by Buffalo Bills\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/liveGif${i}/giphy.gif\"}}`).join(',') };
    }
    return picture(url);
  };
  const { bills: before } = await import('../../src/fun/sports.js?queue-before');
  const first = await before.takePost();
  assert.ok(first.title);
  await untilSaved('bills', 1);
  const saved = state.funQueue.bills.map((each) => each.image);
  const ids = state.funQueue.bills.map(({ id }) => id);
  assert.ok(saved.length >= 1);

  // a fresh module, as after a redeploy, serves the saved posts with the pools down.
  // only the image bytes download again, so the queued posts are not lost with the pools
  globalThis.fetch = async (url) => picture(url);
  console.error = () => {};
  let served;
  try {
    const { bills: afterRestart } = await import('../../src/fun/sports.js?queue-after');
    served = [];
    for (let i = 0; i < saved.length; i++) served.push(await afterRestart.takePost());
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(served.map((post) => post.image), saved);
  assert.ok(served.every((post) => Buffer.isBuffer(post.file.attachment)));
  // taking them consumes the saved queue, and the rotation spot is kept
  assert.ok(state.funQueue.bills.every(({ id }) => !ids.includes(id)));
  assert.equal(typeof state.billsMeta?.lastImage, 'string');
  // no repeat across the restart
  assert.notEqual(served[0]?.image, first.image);
});

test('go-sabres posts checked photos, whoever is on the Sabres today and official GIFs, without the Bills queue', async (t) => {
  t.mock.method(Math, 'random', () => 0.999);
  state.sabresMeta = {};
  state.billsMeta = { lastImage: 'football.jpg' };
  const { sabres } = await import('../../src/fun/sports.js?hockey');
  globalThis.fetch = async (url, options) => {
    // 2 and 3 have the empty arena the NHL gives anyone without a photo, and 4 gets its redirect
    const roster = fakeRoster(url, options, { 1: 'a', 2: 'arena', 3: 'arena', 4: null, 5: 'b' });
    if (roster) return roster;
    if (url === 'https://giphy.com/buffalosabres') return { ok: true, text: async () => [
      String.raw`\"id\":\"wrong\",\"title\":\"Celebration GIF by Buffalo Bills\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/wrong/giphy.gif\"}}`,
      String.raw`\"id\":\"right\",\"title\":\"Goal GIF by Buffalo Sabres\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/right/giphy.gif\"}}`,
    ].join(',') };
    return picture(url);
  };
  // the roster goes after the checked photos, so picking from the end starts with it
  const posts = [];
  for (let i = 0; i < 5; i++) posts.push(await sabres.takePost());
  const [gif, newest, other, , checked] = posts;
  assert.equal(gif.page, 'https://giphy.com/gifs/right');
  assert.deepEqual([newest, other].map(({ name, page }) => [name, page]), [['Player 5', 'https://www.nhl.com/player/5'], ['Player 1', 'https://www.nhl.com/player/1']]);
  assert.ok(SABRES_PHOTOS.some((photo) => photo[1] === checked.image));
  const card = sabres.format(newest);
  assert.equal(card.embeds[0].data.title, 'HERE COME THE SABRES! 🏒');
  assert.match(card.embeds[0].data.footer.text, /Player 5 · NHL\.com$/);
  assert.equal(card.embeds[0].data.image.url, 'attachment://sabres.jpg');
  assert.equal(sabres.format(gif).embeds[0].data.image.url, 'attachment://sabres.gif');
  assert.equal(state.billsMeta.lastImage, 'football.jpg');
  assert.equal(state.funQueue.bills, undefined);
});

test('go-sabres keeps to its checked photos while the NHL is down', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  state.sabresMeta = {};
  const errors = [];
  t.mock.method(console, 'error', (...said) => errors.push(said.join(' ')));
  globalThis.fetch = async (url) => (String(url).includes('nhle.com') ? json({}, false) : picture(url));
  const { sabres } = await import('../../src/fun/sports.js?nhl-down');
  assert.equal(SABRES_PHOTOS[0], 'Lalime.jpg');
  assert.equal((await sabres.takePost()).name, SABRES_PHOTOS[0].replace('.jpg', ''));
  assert.ok(errors.includes('Sabres live photos failed: the NHL returned 500'));
});

test('sabres gifs leave out the swipe-up frame templates', async () => {
  globalThis.fetch = async (url) => {
    assert.equal(url, 'https://giphy.com/buffalosabres');
    return { ok: true, text: async () => [
      String.raw`\"id\":\"frame1\",\"title\":\"Swipe Up Royal Blue Sticker by Buffalo Sabres\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/frame1/giphy.gif\"}}`,
      String.raw`\"id\":\"goal1\",\"title\":\"Goal Dancing Sticker by Buffalo Sabres\",\"images\":{\"downsized\":{\"url\":\"https://media.giphy.com/media/goal1/giphy.gif\"}}`,
    ].join(',') };
  };
  assert.deepEqual(await gifPool({ name: 'Sabres' }), [
    { name: 'Goal Dancing', image: 'https://media.giphy.com/media/goal1/giphy.gif', page: 'https://giphy.com/gifs/goal1', source: 'GIPHY' },
  ]);
});

test('saved posts with a picture that isn\'t allowed anymore are dropped on restart, not served', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  state.sabresMeta = {};
  const listed = await imagePool({ name: 'Sabres', photos: SABRES_PHOTOS });
  const [lalime] = listed;
  const web = listed.find(({ source }) => source === 'nhl.com');
  const title = 'HERE COME THE SABRES! 🏒';
  state.funQueue.sabres = [
    { id: 1, title, name: 'Swipe Up Royal Blue', image: 'https://media.giphy.com/media/frame1/giphy.gif', page: 'https://giphy.com/gifs/frame1', source: 'GIPHY' },
    // what /go-sabres used to find in whole categories, and someone traded since it was saved
    { id: 2, title, name: 'Buffalo Canalside flooding', image: 'https://upload.wikimedia.org/flood.jpg', page: 'https://commons.wikimedia.org/wiki/File:Flood.jpg' },
    { id: 3, title, name: 'Alex Tuch', image: 'https://assets.nhle.com/mugs/actionshots/1296x729/8477949.jpg', page: 'https://www.nhl.com/player/8477949', source: 'NHL.com' },
    { id: 4, title, name: 'Goal Dancing', image: 'https://media.giphy.com/media/goal1/giphy.gif', page: 'https://giphy.com/gifs/goal1', source: 'GIPHY' },
    { id: 5, title, ...lalime },
    { id: 6, title, ...web },
  ];
  globalThis.fetch = async (url) => picture(url);
  const { sabres } = await import('../../src/fun/sports.js?saved-pictures');
  assert.deepEqual(state.funQueue.sabres.map(({ id }) => id), [4, 5, 6]);
  assert.equal((await sabres.takePost()).name, 'Goal Dancing');
  assert.equal((await sabres.takePost()).name, lalime.name);
  const { name, page, source } = await sabres.takePost();
  assert.deepEqual({ name, page, source }, { name: web.name, page: web.page, source: 'nhl.com' });
});
