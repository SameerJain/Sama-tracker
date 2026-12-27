import { settingNames } from '../changes.js';
import { markup } from '../markup.js';
import { actionButton, facts, meter, plural, section, table } from '../parts.js';

// what every server has on, picks and uses, for the bot's owner, with a way to switch one feature off in all of them

const KINDS = {
  commands: { what: 'commands stop answering', used: 'Used in 30 days' },
  posts: { what: 'posts stop', used: 'Posted in 30 days' },
};

function offSwitch(kind, name, label, isOff) {
  if (isOff) return actionButton('feature-on', 'Switch back on', { kind, name, about: label });
  return actionButton('feature-off', 'Switch off', {
    kind,
    name,
    about: label,
    ask: `Switch ${label} off in every server? Its ${KINDS[kind].what} until you switch it back on here. Each server's own switch stays how it is.`,
  });
}

function featureTable({ snap: { popular, offEverywhere } }, kind, rows) {
  const most = Math.max(...rows.map(({ used }) => used));
  const row = ({ name, label, on, used }) => {
    const isOff = offEverywhere[kind]?.includes(name);
    return [
      markup`${label}${isOff && markup`<small class="err">Off in every server</small>`}`,
      meter(on, popular.servers, `${on} of ${popular.servers}`),
      meter(used, most),
      offSwitch(kind, name, label, isOff),
    ];
  };
  return table(['Feature', 'Servers with it on', KINDS[kind].used, ''], rows.map(row));
}

export const commandFeatures = (page) =>
  section(
    'Commands',
    'Most used first. Switching one off works right away in every server, for when something breaks. Its commands then say you switched them off.',
    featureTable(page, 'commands', page.snap.popular.groups),
  );

export const postFeatures = (page) =>
  section(
    'Automatic posts',
    'Most posted first. One that takes several messages counts once, and Post now never counts.',
    featureTable(page, 'posts', page.snap.popular.posts),
  );

export function pickedSettings({ snap }) {
  const { picks, servers } = snap.popular;
  if (!picks.length) return false;
  const names = settingNames(snap);
  const row = ({ key, values }) => {
    const [name, reads] = names[key];
    return [name, values.map(([value, count]) => markup`<div>${meter(count, servers)} ${reads(value)}</div>`)];
  };
  return section('Settings', 'How many servers have each one set to what.', facts(...picks.map(row)));
}

const percent = (part, whole) => `${Math.floor((part / whole) * 100)}%`;

export function mostUsed({ snap: { popular } }) {
  const { commands, unused } = popular;
  const row = ({ name, runs, failed, servers }) => [
    markup`<code>${name}</code>`,
    meter(runs, commands[0].runs),
    percent(runs - failed, runs),
    plural(servers, 'server'),
  ];
  return markup`
    ${section(
      'Most used commands',
      "The last 30 days, every server together. Your own don't count, and neither do the ones run on this website.",
      table(['Command', 'Runs', 'Worked', 'Used in'], commands.map(row), 'Nothing run yet.'),
    )}
    ${
      unused.length > 0 &&
      section(
        `Not used once (${unused.length})`,
        'Nobody ran these in the last 30 days.',
        markup`<p class="names">${unused.map((name) => markup`<code>/${name}</code> `)}</p>`,
      )
    }`;
}
