import assert from 'node:assert/strict';
import test from 'node:test';
import '../helpers/bot.js';

// node scripts/spanish.js runs the same check and lists what's missing. multi-server, since its commands have
// everything the single-server ones do, plus /t-o auto-posts channel:
process.env.MULTI_GUILD = 'true';
const { check, constantKeysIn, dynamicKeys, keysIn, nounsIn } = await import('../../scripts/spanish.js');
const { es, nouns, parts } = await import('../../src/i18n/es/index.js');

test('every line the bot says has spanish, and every spanish line is still said', async () => {
  const { missing, missingNouns, unused, extra } = check(es, nouns, await dynamicKeys());
  assert.deepEqual(missing, [], `no spanish yet, run node scripts/spanish.js:\n${missing.join('\n')}`);
  assert.deepEqual(missingNouns, [], `count() words with no spanish:\n${missingNouns.join('\n')}`);
  assert.deepEqual(unused, [], `spanish nothing says anymore:\n${unused.join('\n')}`);
  assert.deepEqual(extra, [], `spanish with a value the english doesn't have:\n${extra.join('\n')}`);
});

test('each english line is in one dictionary file, so two files can\'t disagree on it', () => {
  const seen = new Map();
  for (const [part, dictionary] of Object.entries(parts)) {
    for (const key of Object.keys(dictionary)) {
      assert.ok(!seen.has(key), `${JSON.stringify(key)} is in both ${seen.get(key)} and ${part}`);
      seen.set(key, part);
    }
  }
});

test('the check finds lines in t``, t(\'\'), constants passed to t and count() words', () => {
  const source = [
    'const NOTE = \'-# A note\';',
    'const LIST = [\'One\', "Two"];',
    'reply(t`Hi ${name}, you have ${count(n, \'set\')} left`);',
    'reply(t(\'Plain\'), t(NOTE), t(LIST[i]), t(variable), don\'t`);',
    'count(list.filter((a, b) => a), \'singles set\', \'singles sets\');',
  ].join('\n');
  assert.deepEqual(keysIn(source), ['Hi {0}, you have {1} left', 'Plain']);
  assert.deepEqual(constantKeysIn(source), ['-# A note', 'One', 'Two']);
  assert.deepEqual(nounsIn(source), ['set', 'singles set']);
});

test('the check finds the same lines however the code is wrapped, quoted or spaced', () => {
  const source = `
    const NOTE =
      '-# A long note ' +
      "in two pieces";
    const LIST = [
      // don't trip on a comment; or its ;
      'One',
      \`Two\`,
      \`\${name}, not one\`,
    ];
    reply(
      t\`Hi \${shown(
        name,
        { bold: true },
      )}, you're "in"\`,
      t(
        "It's " +
          'on',
      ),
      t(
        NOTE,
      ),
      t( LIST[i] ),
      t(IMPORTED),
    );
    count(
      list.filter((a, b) => a),
      "singles set",
      'singles sets',
    );
    count(n);
    count(n, word);
  `;
  assert.deepEqual(keysIn(source), ['Hi {0}, you\'re "in"', 'It\'s on']);
  assert.deepEqual(constantKeysIn(source), ['-# A long note in two pieces', 'One', 'Two']);
  assert.deepEqual(nounsIn(source), ['singles set']);
});
