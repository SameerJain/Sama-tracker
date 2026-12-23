import { pictureType } from '../startgg/media.js';

// where the Bills and Sabres posts get their pictures: the photos listed in photos.js, the NHL's own, and GIPHY

const NHL_ROSTER = 'https://api-web.nhle.com/v1/roster/BUF/current';
// wikimedia asks for a descriptive user agent, and a bare name reads as a generic scraper from a hosting ip
const USER_AGENT = 'Sama-tracker/1.0 (Buffalo Smash Discord bot)';
// the swipe-up frames are empty templates: a border around nothing, wasting a gif slot on no action
const BLOCKED_GIF = /swipe up royal blue/i;
const gif = (id, name, image) => ({ name, image, page: `https://giphy.com/gifs/${id}`, source: 'GIPHY' });

const get = (url) => fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });

// a photo from outside Commons comes with its own name and page, and is credited to that page's site
const listedPhoto = (photo) => {
  if (Array.isArray(photo)) {
    const [name, image, page] = photo;
    return { name, image, page, source: new URL(page).hostname.replace('www.', '') };
  }
  return {
    name: photo.replace(/\.[^.]+$/, ''),
    image: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(photo)}?width=1280`,
    page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(photo.replaceAll(' ', '_'))}`,
  };
};

// the NHL's action shot of everyone on the Sabres today, so a trade takes the player's photo with it
export async function rosterPhotos() {
  const signal = AbortSignal.timeout(30_000);
  const res = await fetch(NHL_ROSTER, { headers: { 'User-Agent': USER_AGENT }, signal });
  if (!res.ok) throw new Error(`the NHL returned ${res.status}`);
  const { forwards, defensemen, goalies } = await res.json();
  const photos = await Promise.all([...forwards, ...defensemen, ...goalies].map(async ({ id, firstName, lastName }) => {
    const image = `https://assets.nhle.com/mugs/actionshots/1296x729/${id}.jpg`;
    const shot = await fetch(image, { method: 'HEAD', redirect: 'manual', signal });
    return {
      name: `${firstName.default} ${lastName.default}`, image, page: `https://www.nhl.com/player/${id}`, source: 'NHL.com',
      tag: shot.ok && shot.headers.get('etag'),
    };
  }));
  // someone with no photo yet gets a redirect, or the same empty arena as everyone else without one
  const uses = Map.groupBy(photos, ({ tag }) => tag);
  return photos.filter(({ tag }) => tag && uses.get(tag).length === 1).map(({ tag, ...photo }) => photo);
}

export async function imagePool(team) {
  const photos = team.photos.map(listedPhoto);
  try {
    if (team.live) photos.push(...await team.live());
  } catch (err) {
    console.error(`${team.name} live photos failed:`, err.message);
  }
  return photos;
}

async function officialGifs(team) {
  const res = await get(`https://giphy.com/buffalo${team.name.toLowerCase()}`);
  if (!res.ok) throw new Error(`GIPHY returned ${res.status}`);
  const html = await res.text();
  const listed = /\\"id\\":\\"([A-Za-z0-9]+)\\",\\"title\\":\\"([^"\\]+) (?:GIF|Sticker) by Buffalo (Bills|Sabres)\\",\\"images\\":.*?\\"downsized\\":\{\\"url\\":\\"([^"\\]+\.gif)\\"/gs;
  const gifs = [...html.matchAll(listed)]
    .filter((match) => match[3] === team.name && !BLOCKED_GIF.test(match[2]))
    .map(([, id, name, , image]) => gif(id, name, image));
  if (!gifs.length) throw new Error(`GIPHY found no official ${team.name} GIFs`);
  return [...new Map(gifs.map((gif) => [gif.image, gif])).values()];
}

// the team's own short list stands in when the official channel is down
export async function gifPool(team) {
  try {
    return await officialGifs(team);
  } catch (err) {
    console.error(`${team.name.toLowerCase()} gifs failed:`, err.message);
    return team.gifs.map(([id, name]) => gif(id, name, `https://media.giphy.com/media/${id}/giphy.gif`));
  }
}

// only a gif or a listed photo comes back after a restart, since a saved roster photo can be of someone traded since
export function stillAllowed(team, { name, image, source }) {
  return source === 'GIPHY' ? !BLOCKED_GIF.test(name ?? '') : team.photos.some((photo) => listedPhoto(photo).image === image);
}

// upload the original bytes so gifs keep their animation
export async function download(team, image) {
  const res = await get(image);
  if (!res.ok) throw new Error(`${team.name} image returned ${res.status}`);
  const extension = pictureType(res);
  // a site that took its photo down can send a page instead
  if (!extension) throw new Error(`${team.name} image came back as ${res.headers.get('content-type')}`);
  return { attachment: Buffer.from(await res.arrayBuffer()), name: `${team.name.toLowerCase()}.${extension}` };
}
