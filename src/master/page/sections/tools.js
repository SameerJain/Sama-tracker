import { markup } from '../markup.js';
import { serverName } from '../page.js';
import { actionButton, actions, button, facts, options, section } from '../parts.js';

const DAY = 86400;

export const forcePost = ({ snap }) =>
  section(
    'Force a post',
    "Posts the latest one of any kind right now, even if its switch is off. A weekly post counts as this week's.",
    actions(
      markup`<select id="force-type" aria-label="Which post">${options(Object.entries(snap.switches))}</select>`,
      button('Post now', { 'data-force': true }),
    ),
  );

export const checks = ({ snap }) =>
  section(
    'Run a check now',
    `The bot does these by itself every 5 minutes. Press one if you don't want to wait.${snap.multi ? ' It covers every server.' : ''}`,
    actions(
      button('Check tournaments', { 'data-check': 'tournaments' }),
      button('Send due registration reminders', { 'data-check': 'reminders' }),
      button('Send due 1-hour DMs', { 'data-check': 'dms' }),
    ),
  );

function whenItLeft({ left, retention }) {
  const date = (at) => new Date(at * 1000).toLocaleDateString();
  const next = retention.days ? `This gets deleted on ${date(left.at + retention.days * DAY)}.` : 'This stays until you delete it.';
  return markup`<p>The bot left on ${date(left.at)}. ${next}</p>`;
}

const retentionPicker = ({ retentionChoices, retention }) =>
  facts([
    'When a server removes the bot',
    markup`
  <select data-field="days" aria-label="When a server removes the bot">
    ${options(Object.entries(retentionChoices), retention.days)}
  </select> ${actionButton('retention', 'Save')}
  <small>For every server. One that adds the bot back before then picks up where it left off.</small>`,
  ]);

export function serverData(page) {
  const { snap } = page;
  const name = serverName(page);
  return section(
    'Server data',
    markup`Everything saved for this server: its settings, who and what it tracks, pings and questions.
      The copy has people's Discord ids in it, so keep it private.`,
    markup`
      ${snap.left && whenItLeft(snap)}
      ${actions(
        actionButton('export-server', 'Download a copy'),
        actionButton('reset-settings', 'Reset settings', {
          ask:
            `Reset the settings of ${name}? Its switches, schedule, language and separate channels go back to how a new ` +
            'server starts. Tracked players, tournaments, roles and the main bot channel stay.',
        }),
        actionButton('delete-server', 'Delete everything', {
          ask:
            `Delete everything saved for ${name}? Its settings, tracked players, tournaments, pings and history are gone ` +
            'for good. Download a copy first if you might want them.',
        }),
      )}
      ${snap.multi && retentionPicker(snap)}`,
  );
}
