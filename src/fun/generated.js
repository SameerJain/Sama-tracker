import { OverBudget, claudeClient, overBudget } from '../ai/claude.js';
import { LANGUAGES, language, languagesInUse } from '../i18n/index.js';
import { state } from '../store.js';
import { bag } from './pick.js';
import { SCENARIOS } from './prompts.js';
import { postQueue } from './queue.js';
import { fetchScreenshots, wiki } from './smashwiki.js';
import { postWriter, rewriteText } from './writer.js';

const defaultClient = claudeClient(20_000, 'fun');
// fun posts and the /samai spanish rewrite come from here, so old queued posts get remade on a switch; the smash helper stays on haiku
export const MODEL = 'claude-sonnet-5-5';
export const HELPER_MODEL = 'claude-haiku-5-5';
// the model new fun posts are made with. the website picks it, one setting for the whole bot like the queues. the /samai
// rewrite stays on MODEL either way
export const funModel = () => state.funModel ?? MODEL;

// discord can't always load smashwiki images, so upload the file
async function download(name, { url }) {
  const res = await wiki(url);
  return { attachment: Buffer.from(await res.arrayBuffer()), name: `${name}.${url.split('.').pop().toLowerCase()}` };
}

// a game's fun command: claude-written posts in character, each with a random SmashWiki screenshot from the game.
// scenarios name the shared ones that fit the character, and writer.js reads the rest
export function makeFun({ name, line, category, scenarios = [], ...character }, client = defaultClient) {
  const unknown = scenarios.filter((each) => !Object.hasOwn(SCENARIOS, each));
  if (unknown.length) throw new Error(`/${name} lists scenarios that don't exist: ${unknown.join(', ')}`);
  const shared = scenarios.map((each) => SCENARIOS[each]);
  const write = postWriter(client, { name, shared, ...character });
  const screenshots = bag(() => fetchScreenshots(category));

  // the model is picked once, when the make starts, and stamped on the post: a pick made while it's being
  // written doesn't turn the finished post over
  async function makePost(lang) {
    // here too, so nothing gets downloaded for a post claude won't write
    if (overBudget()) throw new OverBudget();
    const model = funModel();
    const screenshot = await screenshots();
    const [text, image] = await Promise.all([write(lang, model), download(name, screenshot)]);
    return { text, screenshot, image, model };
  }

  // the same post and screenshot in another language
  async function rewrite(post, lang) {
    const model = funModel();
    return { ...post, text: await rewriteText(client, post.text, lang, model), model };
  }

  // a post is written in one language, so each keeps its own made ahead, saved under the command's name and
  // name:es. only the languages servers use fill at startup, so nobody pays for posts no server will see
  const queues = Object.fromEntries(Object.keys(LANGUAGES).map((lang) => [lang, postQueue(lang === 'en' ? name : `${name}:${lang}`, {
    size: 5,
    // the first post taken on a day with budget left fills it again
    waits: overBudget,
    make: () => makePost(lang),
    toSaved: ({ image, ...rest }) => rest,
    // a screenshot that won't download again falls back to a fresh post when taken.
    // a post saved under another model gets remade, so a model switch turns the queue over
    fromSaved: ({ text, screenshot, model }) => {
      if (typeof text !== 'string' || typeof screenshot?.url !== 'string' || model !== funModel()) return null;
      return download(name, screenshot).then((image) => ({ text, screenshot, image }));
    },
  })]));

  // gets lang's posts ready: ones waiting in a language no server reads anymore, like the old one after a switch,
  // move over rewritten rather than going to waste, and the rest get made fresh. a language another server
  // still reads keeps its own
  function useLanguage(lang) {
    // out of budget, a rewrite would fail and lose the post it was for
    if (!client || !queues[lang] || overBudget()) return;
    const inUse = languagesInUse();
    for (const [other, queue] of Object.entries(queues)) {
      if (other !== lang) queues[lang].fillFrom(queue, (post) => rewrite(post, lang), inUse.includes(other));
    }
    queues[lang].fill();
  }

  if (client) {
    for (const queue of Object.values(queues)) queue.restore();
    // a switch made before this run still finds its old posts saved
    for (const lang of languagesInUse()) useLanguage(lang);
  }

  // throw every waiting post away and make fresh ones with the current model, for the website's clear button
  function clearQueue() {
    for (const queue of Object.values(queues)) queue.clear();
    if (client) for (const lang of languagesInUse()) queues[lang].fill();
  }

  return { name, line, enabled: Boolean(client), takePost: () => queues[language()].take(), useLanguage, clearQueue };
}
