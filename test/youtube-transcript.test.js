import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-transcript-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const { youtubeTranscript } = await import('../src/youtube-transcript.js');
after(() => rmSync(directory, { recursive: true, force: true }));

function fakeYouTube({ captionUrl, xml, status = 200, watch } = {}) {
  const requests = [];
  const fetch = async (input, options) => {
    const url = new URL(input);
    requests.push({ url, options });
    if (url.pathname === '/watch') return new Response(watch ?? '"INNERTUBE_API_KEY":"public-page-key"', { status });
    if (url.pathname === '/youtubei/v1/player') return Response.json({
      videoDetails: { title: 'A real guide', author: 'Specialist' },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: 'en', baseUrl: captionUrl ?? 'https://www.youtube.com/api/timedtext' }] } },
    });
    return new Response(xml ?? '<transcript><text start="0" dur="3">Neutral &amp; spacing</text><text start="8" dur="2">Punish the landing.</text></transcript>');
  };
  return { fetch, requests };
}

test('captions are actually downloaded, decoded, timestamped and shared between excerpts', async () => {
  const real = globalThis.fetch;
  const fake = fakeYouTube();
  globalThis.fetch = fake.fetch;
  try {
    const result = await youtubeTranscript('https://www.youtube.com/watch?v=aaaaaaaaaaa', { lang: 'en' });
    assert.equal(result.available, true);
    assert.equal(result.title, 'A real guide');
    assert.equal(result.author, 'Specialist');
    assert.equal(result.segments[0].text, 'Neutral & spacing');
    assert.match(result.segments[1].source, /&t=8s$/);
    assert.equal(fake.requests.length, 3, 'watch page, player and actual captions are read');
    assert.equal(fake.requests[1].options.method, 'POST');
    assert.equal(fake.requests[0].options.redirect, 'error');
    assert.ok(fake.requests[0].options.signal);
    const excerpt = await youtubeTranscript('https://youtu.be/aaaaaaaaaaa', { lang: 'en', from: 8 });
    assert.equal(excerpt.segments.length, 1);
    assert.equal(fake.requests.length, 3, 'the transcript is cached, not fetched again for another excerpt');
    assert.equal((await youtubeTranscript('https://m.youtube.com/shorts/aaaaaaaaaaa', { lang: 'en', from: 100 })).segments.length, 0);
    assert.equal((await youtubeTranscript('https://www.youtube.com/live/aaaaaaaaaaa', { lang: 'en' })).available, true);
  } finally { globalThis.fetch = real; }
});

test('hostile URLs and invalid ranges never make a request', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => { throw Error('must not fetch'); };
  try {
    for (const video of ['not a url', 'x'.repeat(2050), 'http://youtube.com/watch?v=aaaaaaaaaaa',
      'https://youtube.com.evil/watch?v=aaaaaaaaaaa', 'https://www.youtube.com:444/watch?v=aaaaaaaaaaa',
      'https://u:p@youtube.com/watch?v=aaaaaaaaaaa', 'https://localhost/watch?v=aaaaaaaaaaa']) {
      assert.equal((await youtubeTranscript(video)).available, false, video.slice(0, 80));
    }
    for (const options of [{ from: -1 }, { from: NaN }, { from: 86401 }, { lang: '../../.env' }]) {
      assert.equal((await youtubeTranscript('aaaaaaaaaaa', options)).available, false);
    }
  } finally { globalThis.fetch = real; }
});

test('a caption URL supplied by YouTube cannot reach another host, and failures stay honest', async () => {
  const real = globalThis.fetch;
  try {
    const malicious = fakeYouTube({ captionUrl: 'https://127.0.0.1/private' });
    globalThis.fetch = malicious.fetch;
    assert.equal((await youtubeTranscript('eeeeeeeeeee')).available, false);
    assert.equal(malicious.requests.length, 2, 'the hostile third request is blocked');
    globalThis.fetch = fakeYouTube({ status: 429 }).fetch;
    assert.match((await youtubeTranscript('bbbbbbbbbbb')).reason, /unavailable, blocked/);
    globalThis.fetch = fakeYouTube({ watch: new Uint8Array(4 * 1024 * 1024 + 1) }).fetch;
    assert.equal((await youtubeTranscript('ccccccccccc')).available, false);
    globalThis.fetch = async () => { throw new DOMException('Aborted', 'AbortError'); };
    assert.equal((await youtubeTranscript('ddddddddddd')).available, false);
  } finally { globalThis.fetch = real; }
});

test('long captions return a bounded excerpt and a continuation, never an invented full transcript', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = fakeYouTube({
    xml: `<transcript>${Array.from({ length: 250 }, (_, i) => `<text start="${i * 3}" dur="2">${'caption '.repeat(30)}</text>`).join('')}</transcript>`,
  }).fetch;
  try {
    const result = await youtubeTranscript('fffffffffff');
    assert.equal(result.available, true);
    assert.ok(result.segments.length < 200);
    assert.ok(result.nextFrom > 0);
    assert.ok(result.segments.reduce((sum, s) => sum + s.text.length, 0) <= 16000);
    assert.match(result.note, /not visual analysis/);
    const rest = await youtubeTranscript('fffffffffff', { from: result.nextFrom });
    assert.equal(rest.segments[0].seconds, result.nextFrom);
  } finally { globalThis.fetch = real; }
});
