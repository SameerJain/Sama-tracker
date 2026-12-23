import { markup } from '../markup.js';
import { channelTag, serverName } from '../page.js';
import { actionButton, actions, button, dateTime, facts, folded, link, runButton, section, table } from '../parts.js';

function developerStats({ snap }) {
  const { uptime, deploy, railwayProject } = snap;
  const railway = railwayProject ? `https://railway.com/project/${encodeURIComponent(railwayProject)}` : 'https://railway.com/dashboard';
  return folded(
    'Developer stats',
    facts(
      ['Server ID', markup`<code>${snap.current}</code>`],
      ['Bot channel ID', markup`<code>${snap.channelId ?? 'Not set'}</code>`],
      ['Bot ID', markup`<code>${snap.botId ?? 'Offline'}</code>`],
      ['Members', snap.memberCount ?? 'Unknown'],
      ['Uptime', `${Math.floor(uptime / 3600)}h ${Math.floor(uptime / 60) % 60}m`],
      [
        'Deployment',
        markup`
      ${link(railway, 'Open Railway')}
      ${deploy && markup`<small>${deploy.message ?? deploy.id}</small>`}`,
      ],
    ),
  );
}

export const heading = (page) => markup`
  <h2>${serverName(page)}</h2>
  ${facts([
    'Bot channel',
    page.snap.channelId
      ? channelTag(page, page.snap.channelId)
      : markup`<span class="warn">Not picked yet. Pick one under Channels.</span>`,
  ])}
  ${developerStats(page)}`;

const CONFIRM = {
  kill: ['Kill the bot on every server? Commands and automatic posts stop until you turn it back on here.', 'Confirm kill'],
  rollback: [
    'Roll back to the version before this one? Saved data stays. Deploy latest returns to the newest version.',
    'Confirm rollback',
  ],
};

function confirmEmergency(op) {
  const [question, yes] = CONFIRM[op];
  return markup`
    <div class="confirm" role="alert">
      <p>${question}</p>
      ${button(yes, { 'data-emergency': `${op}-confirm`, class: 'danger' })} ${button('Cancel', { 'data-emergency': 'cancel' })}
    </div>`;
}

export function emergency({ snap, confirming }) {
  const { killed, awaiting } = snap.emergency;
  const rolledBack = awaiting === 'rollback';
  const [latest] = snap.deployments ?? [];
  const status = killed
    ? markup`<b>Killed.</b> Nothing runs until you turn it back on.`
    : rolledBack
      ? 'Rolled back. Deploy latest returns to the newest version.'
      : 'Running';
  const railwayButtons = snap.railwayReady && [
    button('Roll back', { 'data-emergency': 'rollback-open' }),
    rolledBack
      ? button('Deploy latest', { 'data-emergency': 'deploy', class: 'primary' })
      : button('Restart the bot', { 'data-emergency': 'restart-service' }),
  ];
  return section(
    'Emergency',
    `Kill the bot stops every command and automatic post on every server.${
      snap.railwayReady ? ' Roll back returns to the version before this one.' : ''
    }`,
    markup`
      ${facts(
        ['Status', status],
        latest && ['Last deploy', `${new Date(latest.createdAt).toLocaleString()} (${latest.status.toLowerCase()})`],
      )}
      ${
        !snap.railwayReady &&
        markup`
        <p class="mute">To roll back or restart from here, set <code>RAILWAY_TOKEN</code> in Railway.</p>`
      }
      ${Boolean(confirming) && confirmEmergency(confirming)}
      ${actions(
        killed
          ? button('Turn it back on', { 'data-emergency': 'restart', class: 'primary' })
          : button('Kill the bot', { 'data-emergency': 'kill-open', class: 'danger' }),
        railwayButtons,
      )}`,
  );
}

function pauseStatus(pause) {
  if (!pause) return 'Running';
  const what = pause.trial
    ? 'The trial ended, so everything is paused.'
    : pause.what === 'all'
      ? 'Everything is paused.'
      : 'Automatic posts are paused.';
  return markup`<b>${what}</b> ${pause.until ? `Until ${dateTime(pause.until)}.` : 'Until someone resumes it.'}`;
}

// the server's own stop button, which anyone with Manage Server has too
export function pauseServer({ snap: { pause, settings } }) {
  const pauseButton = (label, values) => runButton('t-o pause', label, values);
  return section(
    'Pause this server',
    markup`Stops the bot in this server only. Anyone with Manage Server can do the same in Discord with <code>/t-o pause</code>.
      What comes due meanwhile is skipped.`,
    markup`
      ${facts(
        ['Status', pauseStatus(pause)],
        settings.trialEnds && !pause?.trial && ['Trial', `Everything pauses on ${dateTime(settings.trialEnds)}.`],
      )}
      ${actions(
        pause && pauseButton('Resume', { what: 'resume' }),
        pauseButton('Pause for 1 hour', { what: 'all', for: '1h' }),
        pauseButton('Pause for 24 hours', { what: 'all', for: '24h' }),
        pauseButton('Pause until resumed', { what: 'all' }),
        pauseButton('Pause automatic posts', { what: 'posts' }),
      )}`,
  );
}

const VERDICTS = { true: ['ok', 'Ready'], false: ['err', 'Fix this'], null: ['warn', 'Check this'] };

export function readyCheck({ snap }) {
  const verdict = (ok) => {
    const [look, word] = VERDICTS[ok];
    return markup`<span class="${look}">${word}</span>`;
  };
  const checks = snap.readiness.map(({ label, ok, say }) => [label, verdict(ok), say]);
  return section(
    'Ready check',
    'What to look at before giving the bot to a server.',
    markup`
    ${table(['Check', 'Status', 'Details'], checks)}
    ${actions(actionButton('copy-summary', 'Copy server summary'))}`,
  );
}
