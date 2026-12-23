// lists every line the bot says in src that has no spanish yet, and spanish nothing says anymore:
//   node scripts/spanish.js
// test/scripts/spanish.test.js runs the same check. the keys are what t`` in src/i18n/index.js looks up: the english, with
// {0}, {1} where the ${} values go
import { globSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../series/shared/files.mjs';
import { asScript } from '../series/shared/script.mjs';

const QUOTES = '\'"`';

// a literal's text with its escapes applied, the way t receives it
const cook = (literal) => new Function(`return ${literal};`)();

// a string or template from its opening quote: the text between its ${}s, and where it ends
function readText(source, start) {
  const quote = source[start];
  const parts = [];
  let raw = '';
  let i = start + 1;
  while (source[i] !== quote) {
    if (quote === '`' && source.startsWith('${', i)) {
      parts.push(raw);
      raw = '';
      i = skipTo(source, i + 2, '}') + 1;
    } else {
      const length = source[i] === '\\' ? 2 : 1;
      raw += source.slice(i, i + length);
      i += length;
    }
  }
  parts.push(raw);
  return { parts: parts.map((part) => cook(quote + part + quote)), end: i + 1 };
}

// past a whole string, template or comment, or one character of anything else
function step(source, i) {
  if (QUOTES.includes(source[i])) return readText(source, i).end;
  return source.startsWith('//', i) ? source.indexOf('\n', i) : i + 1;
}

// on to the first of these characters that isn't inside brackets
function skipTo(source, i, stops) {
  let depth = 0;
  while (depth || !stops.includes(source[i])) {
    if ('([{'.includes(source[i])) depth++;
    if (')]}'.includes(source[i])) depth--;
    i = step(source, i);
  }
  return i;
}

const skipSpace = (source, i) => i + source.slice(i).search(/\S/);

// the plain text at i, with any more joined to it by a +, and where it ends. null when it's anything else
function plainText(source, i) {
  const start = skipSpace(source, i);
  if (!QUOTES.includes(source[start])) return null;
  const { parts, end } = readText(source, start);
  if (parts.length > 1) return null;
  const next = skipSpace(source, end);
  const rest = source[next] === '+' ? plainText(source, next + 1) : null;
  return rest ? { text: parts[0] + rest.text, end: rest.end } : { text: parts[0], end };
}

// every key a t`` or t('') in this source looks up
export function keysIn(source) {
  // not the t in don't` at the end of a template
  return [...source.matchAll(/(?<![\w$.'\\])t(?=[`(])/g)].flatMap((match) => {
    const at = match.index + 1;
    if (source[at] === '(') return plainText(source, at + 1)?.text ?? [];
    return readText(source, at).parts.reduce((text, part, i) => `${text}{${i - 1}}${part}`);
  });
}

// t(NOT_LINKED) or t(WARNINGS[i]) looks up text kept in a constant, so every line in its value counts. only names
// in caps, the way the code names constants, and only ones made in the same file
export function constantKeysIn(source) {
  const keys = [];
  const names = [...source.matchAll(/(?<![\w$.'\\])t\(\s*([A-Z][A-Z0-9_]*)\b/g)].map((match) => match[1]);
  for (const name of new Set(names)) {
    const declared = source.search(new RegExp(`\\bconst ${name}\\s*=`));
    if (declared === -1) continue;
    const start = source.indexOf('=', declared) + 1;
    const end = skipTo(source, start, ';');
    for (let i = start; i < end;) {
      const said = plainText(source, i);
      if (said) keys.push(said.text);
      i = said?.end ?? step(source, i);
    }
  }
  return keys;
}

// every word a count(n, 'word') in this source needs a spanish singular and plural for
export function nounsIn(source) {
  return [...source.matchAll(/(?<![\w$.])count\(/g)].flatMap((match) => {
    const comma = skipTo(source, match.index + match[0].length, ',)');
    return (source[comma] === ',' && plainText(source, comma + 1)?.text) || [];
  });
}

// every key and noun in src, by the file it's in
function scan() {
  const files = globSync('src/**/*.js', { cwd: ROOT }).map((file) => file.replaceAll('\\', '/'));
  return files.filter((file) => !file.startsWith('src/i18n/')).map((file) => {
    const source = readFileSync(join(ROOT, file), 'utf8');
    return { file, keys: [...keysIn(source), ...constantKeysIn(source)], nouns: nounsIn(source) };
  });
}

// what's missing, what's unused, and spanish that adds a value the english doesn't have. dynamic is the keys
// t gets from a variable, like the /t-o settings labels, which no t`` in src spells out
export function check(es, nouns, dynamic) {
  const files = scan();
  const lacking = (dictionary, file, texts) => texts.filter((text) => !Object.hasOwn(dictionary, text)).map((text) => `${file}: ${text}`);
  const unusedIn = (dictionary, used) => Object.keys(dictionary).filter((text) => !used.has(text));
  const missing = files.flatMap(({ file, keys }) => lacking(es, file, keys));
  const missingNouns = files.flatMap(({ file, nouns: words }) => lacking(nouns, file, words));
  const usedKeys = new Set([...files.flatMap(({ keys }) => keys), ...dynamic]);
  const usedNouns = new Set(files.flatMap(({ nouns: words }) => words));
  const placeholders = (text) => new Set(text.match(/\{\d+\}/g));
  return {
    missing: [...new Set([...missing, ...lacking(es, '(dynamic)', dynamic)])],
    missingNouns: [...new Set(missingNouns)],
    unused: [...unusedIn(es, usedKeys), ...unusedIn(nouns, usedNouns).map((word) => `noun: ${word}`)],
    extra: Object.keys(es).filter((key) => !placeholders(es[key]).isSubsetOf(placeholders(key))),
  };
}

// what t and commandsFor get from variables: every description and choice in the commands, the Apps menu
// names, the /t-o settings labels, discord's permission names, the fun commands' lines and the Bills and Sabres post titles.
// the multi-server commands, which have everything the single-server ones do
export async function dynamicKeys() {
  const { AREAS, commands } = await import('../src/commands/definitions.js');
  const { CHANNEL_AREAS, MESSAGE_TYPES, STAT_REPLY_MODES, THREAD_MODES, WEEKDAYS } = await import('../src/message-settings.js');
  const { POSTING_PERMISSIONS, THREAD_PERMISSIONS } = await import('../src/tracker/shared.js');
  const { funCommands } = await import('../src/fun/index.js');
  const { TITLES, SABRES_TITLES } = await import('../src/fun/sports.js');
  const textsOf = (item) => [
    item.description ?? item.name,
    ...(item.choices ?? []).map((choice) => choice.name),
    ...(item.options ?? []).flatMap(textsOf),
  ];
  const labels = [MESSAGE_TYPES, THREAD_MODES, STAT_REPLY_MODES, POSTING_PERMISSIONS, THREAD_PERMISSIONS];
  return [...new Set([
    ...commands.flatMap(textsOf),
    ...AREAS.map(([area]) => area),
    ...labels.flatMap(Object.values),
    ...Object.values(CHANNEL_AREAS).flatMap(({ label, about }) => [label, about]),
    ...WEEKDAYS,
    ...Object.values(funCommands).map((fun) => fun.line),
    ...TITLES,
    ...SABRES_TITLES,
  ])];
}

async function run() {
  // the commands file reads these at import. multi-server has every command and option single-server does
  process.env.STATE_DIR = mkdtempSync(join(tmpdir(), 'sama-spanish-'));
  process.env.MULTI_GUILD = 'true';
  // the fun commands would start making posts with claude
  delete process.env.ANTHROPIC_API_KEY;
  const { es, nouns } = await import('../src/i18n/es/index.js');
  const { missing, missingNouns, unused, extra } = check(es, nouns, await dynamicKeys());
  const found = [
    ['No spanish yet', missing],
    ['No spanish count() word yet', missingNouns],
    ['Spanish nothing uses', unused],
    ['Spanish with a {n} the english lacks', extra],
  ].filter(([, lines]) => lines.length);
  for (const [title, lines] of found) console.log(`${title} (${lines.length}):\n${lines.map((line) => `  ${line}`).join('\n')}\n`);
  if (!found.length) console.log('Everything has spanish.');
}

asScript(import.meta.url, run);
