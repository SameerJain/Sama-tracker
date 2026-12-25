import { markup } from '../markup.js';
import { personName } from '../page.js';
import { actionButton, actions, dateTime, dropdown, facts, link, options, section, table } from '../parts.js';
import { dollars } from './usage.js';

// what only the bot's owner can do, all of it for the whole bot

export function emergency({ snap }) {
  const { killed, awaiting } = snap.emergency;
  const rolledBack = awaiting === 'rollback';
  const [latest] = snap.deployments ?? [];
  const status = killed
    ? markup`<b>Stopped.</b> Nothing runs until you start it again.`
    : rolledBack
      ? 'Rolled back. Deploy the newest version when it works again.'
      : 'Running';
  return section(
    'Emergency',
    'Stopping the bot stops every command and automatic post on every server.',
    markup`
      ${facts(
        ['Status', status],
        latest && ['Last deploy', `${dateTime(Date.parse(latest.createdAt) / 1000)} (${latest.status.toLowerCase()})`],
      )}
      ${!snap.railwayReady && markup`<p class="mute">To roll back or restart from here, set <code>RAILWAY_TOKEN</code> in Railway.</p>`}
      ${actions(
        killed
          ? actionButton('emergency', 'Start it again', { op: 'restart' })
          : actionButton('emergency', 'Stop the bot', {
              op: 'kill',
              ask: 'Stop the bot on every server? Commands and automatic posts stop until you start it again here.',
            }),
        snap.railwayReady &&
          actionButton('emergency', 'Roll back', {
            op: 'rollback',
            ask: 'Roll back to the version before this one? Saved data stays. Deploying brings the newest version back.',
          }),
        snap.railwayReady &&
          (rolledBack
            ? actionButton('emergency', 'Deploy the newest version', { op: 'deploy' })
            : actionButton('emergency', 'Restart the bot', { op: 'restart-service' })),
      )}`,
  );
}

export const funPosts = ({ snap }) =>
  section(
    'Fun posts',
    'They are made ahead, so a new model only counts for the ones made after it.',
    markup`
      ${facts([
        'Model for new fun posts',
        dropdown(
          { 'data-setting': 'fun-model', 'aria-label': 'Model for new fun posts' },
          snap.funModels.map((name) => [name, name]),
          snap.funModel,
        ),
      ])}
      ${actions(
        actionButton('clear-fun-queue', 'Clear the queue', {
          ask: 'Clear every fun post made ahead? They are thrown away and made again, which costs Claude answers.',
        }),
      )}`,
  );

export function aiLimits({ snap: { aiLimits: limits, spentToday } }) {
  const box = (name, label, unit) => [
    label,
    markup`<input type="number" data-field="${name}" aria-label="${label}" min="0" max="1000" value="${limits[name]}"> ${unit}`,
  ];
  return section(
    'AI limits',
    "How much Claude can cost across every server. Once it hits the day's limit, the Smash helper says to come back tomorrow.",
    markup`
      ${facts(['Spent today', dollars(spentToday)], box('dollars', 'Most a day', 'dollars'), box('questions', 'Questions a person', 'a day'))}
      ${actions(actionButton('ai-limits', 'Save limits'))}`,
  );
}

export const retention = ({ snap }) =>
  snap.multi &&
  section(
    'When a server removes the bot',
    'One that adds the bot back before then picks up where it left off.',
    actions(
      markup`<select data-field="days" aria-label="How long to keep its data">
        ${options(Object.entries(snap.retentionChoices), snap.retention.days)}
      </select>`,
      actionButton('retention', 'Save'),
    ),
  );

export const backup = () =>
  section(
    'Backup',
    "A copy of every server's data, for if the host ever loses it. To go back to it, save it as state.json where the bot keeps its data.",
    markup`
      ${actions(actionButton('download-everything', 'Download everything'))}
      <p class="mute">It has people's Discord IDs and questions in it, so keep it private.</p>`,
  );

export function developerStats({ snap: { uptime, deploy, railwayProject, siteUrl } }) {
  const railway = railwayProject ? `https://railway.com/project/${encodeURIComponent(railwayProject)}` : 'https://railway.com/dashboard';
  return section(
    'Running now',
    'For setting things up.',
    facts(
      ['Uptime', `${Math.floor(uptime / 3600)}h ${Math.floor(uptime / 60) % 60}m`],
      ['Version', deploy ? (deploy.message ?? deploy.id) : 'Not on Railway'],
      ['Hosting', link(railway, 'Open Railway')],
      ["Discord's redirect address", markup`<code>${siteUrl}/login/callback</code>`],
    ),
  );
}

// logins, and what the people who run the bot did
export function log(page) {
  const row = ({ at, by, name, what, about }) => [dateTime(at), name ?? personName(page, by), what, about];
  return section(
    'What happened',
    'Staff logins and everything staff did, newest first. Keeps the last 1,000. The same lines go in the log on Railway.',
    table(['When', 'Who', 'What', 'About'], [...page.snap.audit].reverse().map(row), 'Nothing yet.'),
  );
}
