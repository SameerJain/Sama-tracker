import { anyOf, pickFrom } from './pick.js';
import { INVENT_PROMPT, REWRITE_PROMPT, REWRITE_TO, RULES, SCENES, inLanguage } from './prompts.js';
import { orNull, sourceFinder } from './sources.js';

// has claude write one game's posts

// the shared list is longer than any game's own, so in one pool it would crowd them out and every
// game would read the same
const OWN_STYLE_CHANCE = 0.5;

// how often claude makes up a scenario of its own first, so the posts aren't limited to the lists
const INVENT_CHANCE = 0.25;
// a few of the shared ones show it the shape without the whole list to copy from
const INVENT_EXAMPLES = 5;
// a line of the scene's history takes one of the points this often, so it shows up now and then without taking over
const HISTORY_CHANCE = 1 / 7;

const withScene = (style) => style.replace('{scene}', () => anyOf(SCENES));

// one of the game's own styles or one of the shared scenarios it picked, with a scene filled in if it needs one
export function pickStyle(styles, shared) {
  return withScene(anyOf(Math.random() < OWN_STYLE_CHANCE || !shared.length ? styles : shared));
}

const bullets = (lines) => lines.map((line) => `- ${line}`).join('\n');

// what the scenario writer gets: the game's character, so what it makes up fits that game
function inventMessage(prompt, examples) {
  return `The character:\n${prompt}\n\nScenarios that already exist:\n${bullets(examples)}`;
}

async function ask(client, { model, system, content, maxTokens, effort }) {
  const response = await client.messages.create({
    model, max_tokens: maxTokens, output_config: { effort }, system, messages: [{ role: 'user', content }],
  });
  const text = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim();
  if (response.stop_reason === 'refusal' || !text) throw new Error(`Claude sent nothing back (${response.stop_reason})`);
  return text;
}

const compact = new Intl.NumberFormat('en', { notation: 'compact' });

// what claude gets: the style, a few of the game's own talking points, then whatever was found live.
// the article goes last since it runs over a few lines
export function funMessage({ style, points, video, article }) {
  const lines = [`Style: ${style}`, `Talking points: ${points.join('; ')}`];
  if (video) {
    const metrics = [`${compact.format(video.views)} views`];
    if (video.likes) metrics.push(`${compact.format(video.likes)} likes`);
    if (video.commentCount) metrics.push(`${compact.format(video.commentCount)} comments`);
    lines.push(`A YouTube video: "${video.title}" from ${video.channel}, ${video.year}, ${metrics.join(', ')}`);
    if (video.description) lines.push(`Creator description: ${video.description}`);
    if (video.tags?.length) lines.push(`Creator tags: ${video.tags.join(', ')}`);
    if (video.community?.length) lines.push(`What viewers highlight in top relevant comments:\n${bullets(video.community)}`);
  }
  if (article) lines.push(`From ${article.about} on SmashWiki:\n${article.text}`);
  return lines.join('\n');
}

// the same post in another language
export function rewriteText(client, text, lang, model) {
  return ask(client, { model, system: `${REWRITE_PROMPT}\n${REWRITE_TO[lang]}`, content: text, maxTokens: 4000, effort: 'low' });
}

// writes a post in character: a style, a few of the game's own talking points, and now and then something found live
export function postWriter(client, { name, prompt, styles, shared, points, history = [], articles = [], videos = [], focus }) {
  const findSource = sourceFinder({ name, articles, videos, focus });

  // examples from the game's own mix, so what it makes up leans the same way
  async function invent(lang, model) {
    const left = [...(shared.length ? shared : styles)];
    const examples = Array.from({ length: Math.min(INVENT_EXAMPLES, left.length) }, () => withScene(pickFrom(left)));
    const system = inLanguage(INVENT_PROMPT, lang);
    // low effort is fine for one line, which leaves no word limit to ignore
    const made = await ask(client, { model, system, content: inventMessage(prompt, examples), maxTokens: 2000, effort: 'low' });
    return made.split('\n')[0];
  }

  // a made up one that doesn't come back falls back to the lists
  async function chooseStyle(lang, model) {
    const made = Math.random() < INVENT_CHANCE && await orNull(`${name} made up scenario`, () => invent(lang, model));
    return made || pickStyle(styles, shared);
  }

  return async function write(lang, model) {
    const [{ video, article }, style] = await Promise.all([findSource(), chooseStyle(lang, model)]);
    const left = [...points];
    // what was found live stands in for one of the game's own
    const picks = Array.from({ length: video || article ? 2 : 3 }, () => pickFrom(left));
    if (history.length && Math.random() < HISTORY_CHANCE) picks[0] = anyOf(history);
    const system = inLanguage(`${prompt}\n${RULES}`, lang);
    const content = funMessage({ style, points: picks, video, article });
    // low effort ignores the word limit
    return ask(client, { model, system, content, maxTokens: 16000, effort: 'medium' });
  };
}
