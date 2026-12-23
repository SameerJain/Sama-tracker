// public captions only. no cookies, login, arbitrary hosts or audio downloads.
import { fetchTranscript } from 'youtube-transcript-plus';
import { keptPromises } from '../commands/lookup-cache.js';

const cached = keptPromises(60, 10);
const ID = /^[\w-]{11}$/;

function videoId(input) {
  const text = String(input ?? '').trim();
  if (ID.test(text)) return text;
  if (text.length > 2048) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    let id;
    if (url.hostname === 'youtu.be') id = url.pathname.slice(1);
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
      id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{11})$/)?.[1];
    }
    return ID.test(id ?? '') ? id : null;
  } catch { return null; }
}

async function youtubeFetch({ url, method = 'GET', body, headers, lang, userAgent, signal }) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.port || target.username || target.password
    || !['www.youtube.com', 'youtube.com', 'video.google.com'].includes(target.hostname)) throw Error('Untrusted caption host');
  const response = await fetch(target, {
    method, body, headers: { 'User-Agent': userAgent, ...(lang && { 'Accept-Language': lang }), ...headers },
    signal, redirect: 'error',
  });
  if (!response.ok) throw Error(`YouTube HTTP ${response.status}`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 4 * 1024 * 1024) throw Error('YouTube reply is too large');
    chunks.push(chunk);
  }
  return new Response(Buffer.concat(chunks), { headers: response.headers });
}

export async function youtubeTranscript(video, { from = 0, lang = 'en' } = {}) {
  const id = videoId(video);
  if (!id || !Number.isFinite(from) || from < 0 || from > 86400 || (lang && !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(lang))) {
    return { available: false, reason: 'Use a YouTube video link or 11-character id, a valid language, and a start time from 0 to 86400 seconds.' };
  }
  const source = `https://www.youtube.com/watch?v=${id}`;
  try {
    const data = await cached(`${id}:${lang ?? ''}`, () => fetchTranscript(id, {
      lang, videoDetails: true, signal: AbortSignal.timeout(15_000), retries: 0,
      videoFetch: youtubeFetch, playerFetch: youtubeFetch, transcriptFetch: youtubeFetch,
    }));
    const rows = data.segments.filter((s) => Number.isFinite(s.offset) && s.offset >= from && s.duration >= 0 && s.text?.trim());
    const segments = [];
    let size = 0;
    for (const row of rows) {
      const text = row.text.slice(0, 800);
      if (size + text.length > 16000 || segments.length >= 200) break;
      size += text.length;
      segments.push({ seconds: row.offset, text, source: `${source}&t=${Math.floor(row.offset)}s` });
    }
    return {
      available: true, source, title: data.videoDetails.title, author: data.videoDetails.author,
      language: rows[0]?.lang, segments, nextFrom: rows[segments.length]?.offset ?? null,
      note: 'Caption text, which may be auto-generated or inaccurate. This is not visual analysis. Long captions are excerpted; nextFrom continues the transcript.',
    };
  } catch {
    return { available: false, source, reason: 'Captions are unavailable, blocked by YouTube, or did not load in time. Do not claim to have read or watched this video.' };
  }
}
