import { anyOf, bag } from './pick.js';
import { articleExcerpt, categoryPages } from './smashwiki.js';
import * as youtube from './youtube.js';

// what's found live for a post, past the game's own talking points

// new videos go up all the time, and a search's results are kept this long
const VIDEO_REFRESH_HOURS = 24;
// stubs come back empty, so it tries a few articles before going without
const ARTICLE_TRIES = 3;

// a video and an article every time made every post about them, so a post gets one, the other or neither.
// the first is the one it tries, the second is if that comes up empty
const SOURCE_ORDERS = [[], ['video', 'article'], ['article', 'video']];

// either site being down shouldn't cost the post
export async function orNull(what, find) {
  try {
    return await find();
  } catch (err) {
    console.error(`${what} failed:`, err.message);
    return null;
  }
}

// a video or an article to draw on, or neither. articles are SmashWiki categories and videos are YouTube searches, one
// bag each, picked from evenly so 270 trophies don't drown out 31 glitches. focus matches a paragraph about this game,
// for articles that cover several
export function sourceFinder({ name, articles, videos, focus }) {
  const categories = articles.map((each) => bag(() => categoryPages(each)));
  const searches = videos.map((each) => bag(() => youtube.searchVideos(each), VIDEO_REFRESH_HOURS));

  async function findArticle() {
    for (let i = 0; i < ARTICLE_TRIES && categories.length; i++) {
      const title = await anyOf(categories)();
      const found = title && await articleExcerpt(title, focus);
      if (found) return found;
    }
    return null;
  }

  async function findVideo() {
    if (!youtube.enabled() || !searches.length) return null;
    const video = await anyOf(searches)();
    if (!video) return null;
    return await orNull(`${name} YouTube comments`, () => youtube.addCommunity(video)) ?? video;
  }

  const finders = {
    video: () => orNull(`${name} YouTube search`, findVideo),
    article: () => orNull(`${name} SmashWiki article`, findArticle),
  };

  return async function findSource() {
    for (const kind of anyOf(SOURCE_ORDERS)) {
      const found = await finders[kind]();
      if (found) return { [kind]: found };
    }
    return {};
  };
}
