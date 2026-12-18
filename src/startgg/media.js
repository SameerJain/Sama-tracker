import { ApiError } from '../errors.js';
import { query } from './queue.js';

// rosters don't change, so each game's only gets fetched once
const rosters = new Map();

function roster(videogameId) {
  if (!rosters.has(videogameId)) {
    const characters = query('query ($id: ID!) { videogame(id: $id) { characters { name images(type: "icon") { url } } } }', { id: videogameId })
      .then((data) => data.videogame?.characters ?? []);
    characters.catch(() => rosters.delete(videogameId));
    rosters.set(videogameId, characters);
  }
  return rosters.get(videogameId);
}

// discord caps an upload at 8MB, so anything bigger never posts. the length up front
// drops the obvious ones, the one after covers a reply that lies about it
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

async function download(res, source) {
  const length = Number(res.headers?.get('content-length'));
  if (Number.isInteger(length) && length > MAX_IMAGE_BYTES) throw new ApiError(source, 'start.gg image is too big to post');
  const attachment = Buffer.from(await res.arrayBuffer());
  if (attachment.length > MAX_IMAGE_BYTES) throw new ApiError(source, 'start.gg image is too big to post');
  return attachment;
}

// art doesn't change either, so each character's is downloaded once and shared by every report and post.
// a failed one gets tried again next time. past the limit the one used longest ago goes
const ARTS_KEPT = 60;
const arts = new Map();

export function getCharacterArt(name, videogameId) {
  const key = `${videogameId}:${name}`;
  const art = arts.get(key) ?? downloadArt(name, videogameId);
  // map order is least recently used first
  arts.delete(key);
  arts.set(key, art);
  art.catch(() => {
    if (arts.get(key) === art) arts.delete(key);
  });
  for (const old of [...arts.keys()].slice(0, -ARTS_KEPT)) arts.delete(old);
  return art;
}

// start.gg's icon for an ultimate character is its render, older games get a smaller portrait.
// discord can't always load images.start.gg, so this downloads it to upload with the message
async function downloadArt(name, videogameId) {
  const url = (await roster(videogameId)).find((character) => character.name === name)?.images?.[0]?.url;
  if (!url) return null;

  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new ApiError('start.gg', `start.gg image returned ${res.status}`, res.status);
  const extension = new URL(url).pathname.split('.').pop();
  // one per game, a verbose reply has several
  return { attachment: await download(res, 'start.gg'), name: `character-${videogameId}.${extension}` };
}

// discord goes by the file's extension, so it comes from what the site says it sent. undefined isn't a picture
const PICTURE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
export const pictureType = (res) => PICTURE_TYPES[res.headers.get('content-type')?.split(';')[0].trim()];

export function isStartggImage(url) {
  try {
    return new URL(url).hostname === 'images.start.gg';
  } catch {
    return false;
  }
}

// a profile or tournament picture, downloaded to upload with the message for the same reason as the art.
// name is the file's name without its extension
export async function getImage(url, name, timeout) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new ApiError('start.gg', `start.gg image returned ${res.status}`, res.status);
  const extension = pictureType(res);
  if (!extension) throw new ApiError('start.gg', `start.gg image came back as ${res.headers.get('content-type')}`);
  return { attachment: await download(res, 'start.gg'), name: `${name}.${extension}` };
}
