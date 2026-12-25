import { markup } from '../markup.js';
import { can, commandPath, serverName } from '../page.js';
import { actionButton, actions, button, mute, options, section, table } from '../parts.js';

export const forcePost = (page) =>
  can(page, 'force') &&
  section(
    'Post something now',
    "Posts the latest one of any kind right now, even if its switch is off. A weekly post counts as this week's.",
    actions(
      markup`<select id="force-type" aria-label="Which post">${options(Object.entries(page.snap.switches))}</select>`,
      button('Post now', { 'data-force': true }),
    ),
  );

export const checks = ({ snap }) =>
  section(
    'Run a check now',
    `The bot does these by itself every 5 minutes. Press one if you don't want to wait.${snap.multi ? ' It covers every server.' : ''}`,
    actions(
      actionButton('check', 'Check tournaments', { name: 'tournaments' }),
      actionButton('check', 'Send due registration reminders', { name: 'reminders' }),
      actionButton('check', 'Send due 1-hour DMs', { name: 'dms' }),
    ),
  );

// every command, each with a page of its own to run it from
export function commandList(page) {
  const { commands, off } = page.snap;
  const row = ({ name, description, area }) => [
    markup`<a href="${commandPath(page, name)}"><code>/${name}</code></a>`,
    // the first sentence, the same as /help
    markup`${description.split('. ')[0]} ${off.includes(name) && mute('Off in Discord')}`,
    area,
  ];
  return section(
    'Run a command',
    'Everything the bot can do in Discord works here too. The answer shows on this page.',
    table(['Command', 'What it does', 'Kind'], commands.map(row)),
  );
}

export function serverData(page) {
  const name = serverName(page);
  return (
    can(page, 'reset-settings') &&
    section(
      'Server data',
      'Everything saved for this server: its settings, who and what it tracks, pings and questions.',
      markup`
      ${actions(
        can(page, 'export-server') && actionButton('export-server', 'Download a copy'),
        actionButton('reset-settings', 'Reset settings', {
          ask:
            `Reset the settings of ${name}? Its switches, schedule, language and separate channels go back to how a new ` +
            'server starts. Tracked players, tournaments, roles and the main bot channel stay.',
        }),
        can(page, 'delete-server') &&
          actionButton('delete-server', 'Delete everything', {
            ask:
              `Delete everything saved for ${name}? Its settings, tracked players, tournaments, pings and history are gone ` +
              'for good, and nobody can bring them back.',
          }),
      )}
      ${can(page, 'export-server') && markup`<p class="mute">The copy has people's Discord IDs in it, so keep it private.</p>`}
      ${!can(page, 'delete-server') && markup`<p class="mute">Only the server's owner can delete everything.</p>`}`,
    )
  );
}
