import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { t } from '../i18n.js';
import { postQueue } from './queue.js';
import { BILLS_PHOTOS, SABRES_PHOTOS } from './photos.js';
import { pictureType } from '../startgg/media.js';

const NHL_ROSTER = 'https://api-web.nhle.com/v1/roster/BUF/current';
// wikimedia asks for a descriptive user agent, and a bare name reads as a generic scraper from a hosting ip
const USER_AGENT = 'Sama-tracker/1.0 (Buffalo Smash Discord bot)';
// the swipe-up frames are empty templates: a border around nothing, wasting a gif slot on no action
const BLOCKED_GIF = /swipe up royal blue/i;

// a small fallback if the official Bills channel is down
const FALLBACK_GIFS = [
  ['zw3lIgxdVc0I6JMJ1x', 'Josh Allen hello'],
  ['Y3xviAHFL6GykaRu6B', 'Josh Allen finger guns'],
  ['elqUYc9nQYRCEuL2Gq', 'Josh Allen thumbs up'],
  ['2t9lXRcMnr2Wt8D1LU', 'Josh Allen dancing'],
  ['WVWAcn33b93kO6hNvX', 'Bills dancing'],
  ['TgmwKWhG18tcOqJhN7', 'Josh Allen reaction'],
  ['J6205HegEoe5VPdpPk', 'Josh Allen celebration'],
  ['VhPxOrVh5ps5ExWtPJ', 'Josh Allen game day'],
  ['ElWkVF5A4A0SiMabcd', 'Bills reaction'],
  ['gTAXtUgxmE6yebkumf', 'Bills celebration'],
  ['DJzagZbyMa8wpxqc7o', 'Josh Allen touchdown reaction'],
  ['MG4xPu5dZpU3vxJxfL', 'Josh Allen says lets go'],
  ['3McruKxflKTnKT7P8Q', 'Josh Allen celebration dance'],
  ['xT39DfijnPhLm7RYw8', 'Bills touchdown celebration'],
  ['l0CLT3OZ5eHOWcJiM', 'LeSean McCoy touchdown'],
  ['JIX5lShrgLatcKhU4q', 'Bills playoff celebration'],
  ['3o6fJa7A2t8oZ8XuqQ', 'Bills end zone celebration'],
  ['hqTvpwsFCHHLiaHXUh', 'Bills touchdown'],
  ['3o7TKW5SaCnLmbj5OU', 'Sammy Watkins touchdown'],
];
const gifFallback = (gifs) => gifs.map(([id, name]) => ({ name, image: `https://media.giphy.com/media/${id}/giphy.gif`, page: `https://giphy.com/gifs/${id}`, source: 'GIPHY' }));
export const TITLES = [
  'GO BILLS! 🦬🔥',
  'BILLS MAFIA! ❤️💙',
  'LET\'S GO BUFFALO! 🦬',
  'BILLS BY A BILLION! 🔥',
  'CIRCLE THE WAGONS! 🦬',
  'ONE BUFFALO! ❤️💙',
  'SQUISH THE FISH! 🦬',
  'HEY-EY-EY-EY! ❤️💙',
  'THE BILLS MAKE ME WANNA SHOUT! 🦬',
  'WHERE ELSE WOULD YOU RATHER BE? ❤️💙',
  'BUFFALO ALL THE WAY! 🦬🔥',
  'JOSH ALLEN IS OUR QUARTERBACK! ❤️💙',
  'NOBODY CIRCLES THE WAGONS LIKE BUFFALO! 🦬',
  'WELCOME TO BUFFALO! ❄️🦬',
  'THE MAFIA IS EVERYWHERE! ❤️💙',
  'THIS TEAM, THIS CITY! 🦬',
  'BLUE CHEESE ONLY! ❤️💙',
  'BREAK OUT THE FOLDING TABLES! 🦬🔥',
  '17 LOOKING GOOD! ❤️💙',
  'BUFFALO VS EVERYBODY! 🦬',
  'STAMPEDE INCOMING! 🔥🦬',
  'KEEP THE WAGONS MOVING! ❤️💙',
  'ANOTHER DAY IN BILLS COUNTRY! 🦬',
  'RED, WHITE AND BUFFALO BLUE! ❤️💙',
  'THE HERD IS HERE! 🦬🔥',
  'BILLS FOOTBALL IS BACK! ❤️💙',
  'PLAY THE SHOUT SONG! 🦬',
  'BUFFALO STANDS TOGETHER! ❤️💙',
];

export const SABRES_TITLES = [
  'GO SABRES! 🏒',
  'LET’S GO BUFFALO! 💙💛',
  'SWORDS UP! ⚔️',
  'LIGHT THE LAMP! 🚨',
  'BLUE AND GOLD! 💙💛',
  'HERE COME THE SABRES! 🏒',
];

const BILLS = {
  name: 'Bills', titles: TITLES, photos: BILLS_PHOTOS, gifs: FALLBACK_GIFS,
  description: 'Buffalo Bills photos and official GIFs with a message',
};
const SABRES = {
  name: 'Sabres', titles: SABRES_TITLES,
  photos: SABRES_PHOTOS, live: rosterPhotos,
  gifs: [['1bGhM9gFRG5Hl0VK3l', 'Sabres goal dance'], ['VGVIMHWyLgI5vOfOgp', 'Sabres hockey'], ['tnl8lhHVtQ8EVMashk', 'Sabres celebration']],
  description: 'Buffalo Sabres photos and official GIFs with a cheer',
};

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
async function rosterPhotos() {
  const signal = AbortSignal.timeout(30_000);
  const res = await fetch(NHL_ROSTER, { headers: { 'User-Agent': USER_AGENT }, signal });
  if (!res.ok) throw new Error(`the NHL returned ${res.status}`);
  const { forwards, defensemen, goalies } = await res.json();
  const photos = await Promise.all([...forwards, ...defensemen, ...goalies].map(async ({ id, firstName, lastName }) => {
    const image = `https://assets.nhle.com/mugs/actionshots/1296x729/${id}.jpg`;
    const shot = await fetch(image, { method: 'HEAD', redirect: 'manual', signal });
    return { name: `${firstName.default} ${lastName.default}`, image, page: `https://www.nhl.com/player/${id}`, source: 'NHL.com', tag: shot.ok && shot.headers.get('etag') };
  }));
  // someone with no photo yet gets a redirect, or the same empty arena as everyone else without one
  const uses = Map.groupBy(photos, ({ tag }) => tag);
  return photos.filter(({ tag }) => tag && uses.get(tag).length === 1).map(({ tag, ...photo }) => photo);
}

export async function imagePool(team = BILLS) {
  const photos = team.photos.map(listedPhoto);
  try {
    if (team.live) photos.push(...await team.live());
  } catch (err) {
    console.error(`${team.name} live photos failed:`, err.message);
  }
  return photos;
}

export async function gifPool(team = BILLS) {
  const res = await fetch(`https://giphy.com/buffalo${team.name.toLowerCase()}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`GIPHY returned ${res.status}`);
  const html = await res.text();
  const gifs = [...html.matchAll(/\\"id\\":\\"([A-Za-z0-9]+)\\",\\"title\\":\\"([^"\\]+) (?:GIF|Sticker) by Buffalo (Bills|Sabres)\\",\\"images\\":.*?\\"downsized\\":\{\\"url\\":\\"([^"\\]+\.gif)\\"/gs)]
    .filter((match) => match[3] === team.name && !BLOCKED_GIF.test(match[2]))
    .map(([, id, name, , image]) => ({ name, image, page: `https://giphy.com/gifs/${id}`, source: 'GIPHY' }));
  if (!gifs.length) throw new Error(`GIPHY found no official ${team.name} GIFs`);
  return [...new Map(gifs.map((gif) => [gif.image, gif])).values()];
}

// each pool gets used up before it loads again, with no repeat across the reload either
function cycle(load) {
  let unseen = [];
  let last;
  return async () => {
    if (!unseen.length) unseen = await load();
    const choices = unseen.length > 1 ? unseen.filter(({ image }) => image !== last) : unseen;
    const picked = choices[Math.floor(Math.random() * choices.length)];
    unseen.splice(unseen.indexOf(picked), 1);
    last = picked.image;
    return picked;
  };
}

function teamCommand(team) {
  const key = team.name.toLowerCase();
  const meta = `${key}Meta`;
  async function officialGifPool() {
    try {
      return await gifPool(team);
    } catch (err) {
      console.error(`${key} gifs failed:`, err.message);
      return gifFallback(team.gifs);
    }
  }

  const pools = [cycle(() => imagePool(team)), cycle(officialGifPool)];
  let kinds = [];
  let lastImage;

  // the rotation across restarts, so the no-repeat and even photo/gif split survive one.
  // pools still reload live, only the queued posts and this spot in the rotation are kept
  try {
    if (typeof state[meta].lastImage === 'string') lastImage = state[meta].lastImage;
    if (Array.isArray(state[meta].kinds) && state[meta].kinds.every((kind) => kind === 0 || kind === 1)) kinds = [...state[meta].kinds];
  } catch {
    // a corrupt entry just restarts the rotation
  }

  function saveMeta() {
    try {
      state[meta] = { lastImage: lastImage ?? null, kinds: [...kinds] };
      save();
    } catch (err) {
      console.error(`${key} queued post save failed:`, err.message);
    }
  }

  // upload the original bytes so gifs keep their animation
  async function download(image) {
    const res = await fetch(image, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${team.name} image returned ${res.status}`);
    const extension = pictureType(res);
    // a site that took its photo down can send a page instead
    if (!extension) throw new Error(`${team.name} image came back as ${res.headers.get('content-type')}`);
    return { attachment: Buffer.from(await res.arrayBuffer()), name: `${key}.${extension}` };
  }

  async function runPost() {
    // two photos to one gif per round, so the messages are mostly still pictures
    if (!kinds.length) kinds = [0, 0, 1];
    const kind = kinds.splice(Math.floor(Math.random() * kinds.length), 1)[0];
    // one that won't download may be gone for good, so another takes its place.
    // if that fails too it falls back to the url, which discord usually still loads
    let picked, file;
    for (let tries = 0; tries < 2 && !file; tries++) {
      picked = await pools[kind]();
      if (picked.image === lastImage) picked = await pools[kind]();
      lastImage = picked.image;
      saveMeta();
      try {
        file = await download(picked.image);
      } catch (err) {
        console.error(`${key} image download failed:`, err.message);
      }
    }
    // saved in english and translated when it's shown, since a post gets made ahead for whichever server asks next
    return { ...picked, file, title: team.titles[Math.floor(Math.random() * team.titles.length)] };
  }

  // one at a time, so the round-robin and the no-repeat check see each finished post
  let tail = Promise.resolve();
  function makePost() {
    const next = tail.then(runPost, runPost);
    tail = next.catch(() => {}); // the chain keeps going, failures are handled in takePost
    return next;
  }

  const queue = postQueue(key, {
    size: 5,
    make: makePost,
    toSaved: ({ file, ...rest }) => rest,
    // the pools stay unloaded. a file that won't download again falls back to the url, the way a fresh post does
    // only a gif or a listed photo comes back, since a saved roster photo can be of someone traded since
    fromSaved: ({ title, name, image, page, source }) => {
      const allowed = source === 'GIPHY' ? !BLOCKED_GIF.test(name ?? '') : team.photos.some((photo) => listedPhoto(photo).image === image);
      if (typeof title !== 'string' || typeof image !== 'string' || !allowed) return null;
      const post = { title, name, image, page, source };
      return download(image).then((file) => ({ ...post, file }), () => ({ ...post, file: undefined }));
    },
  });
  queue.restore();

  return {
    name: `go-${key}`,
    line: team.titles[0],
    description: team.description,
    enabled: true,
    takePost: queue.take,
    warmPosts: queue.fill,
    format: ({ title, image, file, page, name, source }) => ({
      embeds: [embeds.funImage(t(title), file ? `attachment://${file.name}` : image, page, name, source, key)],
      files: file ? [file] : [],
    }),
  };
}

export const bills = teamCommand(BILLS);
export const sabres = teamCommand(SABRES);
