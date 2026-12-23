import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { t } from '../i18n/index.js';
import { BILLS_PHOTOS, SABRES_PHOTOS } from './photos.js';
import { anyOf, pickFrom } from './pick.js';
import { postQueue } from './queue.js';
import { download, gifPool, imagePool, rosterPhotos, stillAllowed } from './team-pictures.js';

// /go-bills and /go-sabres. a team's gifs are a small fallback for when its official GIPHY channel is down

const BILLS_GIFS = [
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

const SABRES_GIFS = [
  ['1bGhM9gFRG5Hl0VK3l', 'Sabres goal dance'],
  ['VGVIMHWyLgI5vOfOgp', 'Sabres hockey'],
  ['tnl8lhHVtQ8EVMashk', 'Sabres celebration'],
];

const BILLS = {
  name: 'Bills', titles: TITLES, photos: BILLS_PHOTOS, gifs: BILLS_GIFS,
  description: 'Buffalo Bills photos and official GIFs with a message',
};
const SABRES = {
  name: 'Sabres', titles: SABRES_TITLES, photos: SABRES_PHOTOS, live: rosterPhotos, gifs: SABRES_GIFS,
  description: 'Buffalo Sabres photos and official GIFs with a cheer',
};

// each pool gets used up before it loads again, with no repeat across the reload either
function cycle(load) {
  let unseen = [];
  let last;
  return async () => {
    if (!unseen.length) unseen = await load();
    const picked = anyOf(unseen.length > 1 ? unseen.filter(({ image }) => image !== last) : unseen);
    unseen.splice(unseen.indexOf(picked), 1);
    last = picked.image;
    return picked;
  };
}

// photos and gifs taking turns. its spot is saved, so the no-repeat and even photo/gif split survive a restart
function pictureRotation(team, key) {
  const pools = [cycle(() => imagePool(team)), cycle(() => gifPool(team))];
  // a corrupt entry just restarts the rotation
  const saved = state[`${key}Meta`] ?? {};
  let lastImage = typeof saved.lastImage === 'string' ? saved.lastImage : null;
  let kinds = Array.isArray(saved.kinds) && saved.kinds.every((kind) => kind === 0 || kind === 1) ? [...saved.kinds] : [];

  function saveSpot() {
    try {
      state[`${key}Meta`] = { lastImage, kinds: [...kinds] };
      save();
    } catch (err) {
      console.error(`${key} queued post save failed:`, err.message);
    }
  }

  // two photos to one gif per round, so the messages are mostly still pictures
  function nextPool() {
    if (!kinds.length) kinds = [0, 0, 1];
    return pools[pickFrom(kinds)];
  }

  async function draw(pool) {
    let picked = await pool();
    if (picked.image === lastImage) picked = await pool();
    lastImage = picked.image;
    saveSpot();
    return picked;
  }

  return { nextPool, draw };
}

function teamCommand(team) {
  const key = team.name.toLowerCase();
  const rotation = pictureRotation(team, key);

  async function runPost() {
    const pool = rotation.nextPool();
    // one that won't download may be gone for good, so another takes its place.
    // if that fails too it falls back to the url, which discord usually still loads
    let picked, file;
    for (let tries = 0; tries < 2 && !file; tries++) {
      picked = await rotation.draw(pool);
      try {
        file = await download(team, picked.image);
      } catch (err) {
        console.error(`${key} image download failed:`, err.message);
      }
    }
    // saved in english and translated when it's shown, since a post gets made ahead for whichever server asks next
    return { ...picked, file, title: anyOf(team.titles) };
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
      if (typeof title !== 'string' || typeof image !== 'string' || !stillAllowed(team, { name, image, source })) return null;
      const post = { title, name, image, page, source };
      return download(team, image).then((file) => ({ ...post, file }), () => post);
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
