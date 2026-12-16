import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { t } from '../i18n.js';
import { postQueue } from './queue.js';

const API = 'https://commons.wikimedia.org/w/api.php';
// wikimedia asks for a descriptive user agent, and a bare name reads as a generic scraper from a hosting ip
const USER_AGENT = 'Sama-tracker/1.0 (Buffalo Smash Discord bot)';
// selected player galleries add photos without pulling in every former Bill's other teams
const CATEGORIES = [
  'Bills Mafia', 'Buffalo Bills players', 'Buffalo Bills', 'Highmark Stadium (Orchard Park, New York)', 'New Highmark Stadium', 'Billy Buffalo',
  'Buffalo Bills coaches', 'War Memorial Stadium (Buffalo, New York)',
  'Josh Allen in 2018', 'Josh Allen in 2019', 'Josh Allen in 2021', 'Josh Allen in 2025',
  'James Cook (running back)', 'Terrel Bernard', 'Christian Benford', 'Dawson Knox', 'Greg Rousseau',
  'Dalton Kincaid', 'Khalil Shakir', 'Keon Coleman', 'Ed Oliver',
  'Dion Dawkins', 'Matt Milano', 'Taron Johnson',
  'Jim Kelly', 'Thurman Thomas', 'Andre Reed', 'Bruce Smith (defensive end)',
  'Marv Levy', 'Sean McDermott', 'Damar Hamlin', 'Tyler Bass',
];
// files in the categories that aren't Bills photos. the Damar Hamlin category holds a
// Miss Black Michigan pageant photo from a charity event he attended, so it gets blocked
const BLOCKED_FILES = new Set([`miss black michigan usa 2024 and chasing m's.jpg`]);
// the swipe-up frames are empty templates: a border around nothing, wasting a gif slot on no action
const BLOCKED_GIF = /swipe up royal blue/i;

// a commons File: title, description url or saved file name, to the blocked file name when it matches
function blockedFile(title) {
  const file = String(title).split('/').pop().replaceAll('_', ' ').toLowerCase().replaceAll('’', "'");
  return BLOCKED_FILES.has(file.startsWith('file:') ? file.slice(5) : file);
}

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
  name: 'Bills', titles: TITLES, categories: CATEGORIES, gifs: FALLBACK_GIFS,
  description: 'Live pro-Bills photos and official GIFs with a message',
};
const SABRES = {
  name: 'Sabres', titles: SABRES_TITLES,
  categories: ['Buffalo Sabres players', 'Buffalo Sabres', 'KeyBank Center', 'Rasmus Dahlin', 'Tage Thompson', 'Alex Tuch'],
  gifs: [['1bGhM9gFRG5Hl0VK3l', 'Sabres goal dance'], ['VGVIMHWyLgI5vOfOgp', 'Sabres hockey'], ['tnl8lhHVtQ8EVMashk', 'Sabres celebration']],
  description: 'Buffalo Sabres photos and official GIFs with a cheer',
};

export async function imagePool(team = BILLS) {
  const pages = [];
  // one category at a time to avoid a burst of requests on the first post. the timeout is per category,
  // so slow early ones don't starve the later ones and leave the pool to gifs alone
  for (const category of team.categories) {
    const signal = AbortSignal.timeout(30_000);
    let next = {};
    try {
      while (next) {
        const params = new URLSearchParams({
          action: 'query', format: 'json', formatversion: '2', generator: 'categorymembers',
          gcmtitle: `Category:${category}`, gcmtype: 'file', gcmlimit: '500',
          prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: '1600', ...next,
        });
        const res = await fetch(`${API}?${params}`, { headers: { 'User-Agent': USER_AGENT }, signal });
        if (!res.ok) throw new Error(`Wikimedia Commons returned ${res.status}`);
        const data = await res.json();
        if (data.error) throw new Error(data.error.info);
        pages.push(...(data.query?.pages ?? []));
        next = data.continue;
      }
    } catch (err) {
      console.error(`${team.name} category ${category} failed:`, err.message);
    }
  }

  const images = pages.flatMap((page) => {
    const info = page.imageinfo?.[0];
    // the categories are the filter: requiring "Sabres" in the file name kept only a handful of the player photos
    if (blockedFile(page.title)) return [];
    if (!info?.mime?.startsWith('image/') || info.mime === 'image/svg+xml' || !info.thumburl) return [];
    return [{
      name: page.title.replace(/^File:/, '').replace(/\.[^.]+$/, '').replaceAll('_', ' '),
      image: info.thumburl,
      page: info.descriptionurl,
    }];
  });
  if (!images.length) throw new Error(`Wikimedia Commons found no ${team.name} images`);
  return [...new Map(images.map((image) => [image.page, image])).values()];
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

// each pool gets used up before it repeats, with no repeat across the refill either
function cycle(load) {
  let all;
  let unseen = [];
  let last;
  return async () => {
    all ??= load();
    let pool;
    try {
      pool = await all;
    } catch (err) {
      all = null;
      throw err;
    }
    if (!unseen.length) unseen = [...pool];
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
    const extension = new URL(image).pathname.split('.').pop().toLowerCase();
    return { attachment: Buffer.from(await res.arrayBuffer()), name: `${key}.${extension}` };
  }

  async function runPost() {
    // two photos to one gif per round, so the messages are mostly still pictures
    if (!kinds.length) kinds = [0, 0, 1];
    let kind = kinds.splice(Math.floor(Math.random() * kinds.length), 1)[0];
    let picked;
    try {
      picked = await pools[kind]();
    } catch (err) {
      console.error(`${key} media failed:`, err.message);
      kind = 1 - kind;
      picked = await pools[kind]();
    }
    if (picked.image === lastImage) picked = await pools[kind]();
    lastImage = picked.image;
    saveMeta();
    // a failed download falls back to the url, which discord usually still loads
    let file;
    try {
      file = await download(picked.image);
    } catch (err) {
      console.error(`${key} image download failed:`, err.message);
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
    fromSaved: ({ title, name, image, page, source }) => {
      if (typeof title !== 'string' || typeof image !== 'string' || blockedFile(page ?? image) || BLOCKED_GIF.test(name ?? '')) return null;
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
