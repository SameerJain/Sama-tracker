import { markup } from '../markup.js';
import { channelTag, serverPath } from '../page.js';
import { actionButton, actions, dateTime, facts, folded, plural, runButton, section, table } from '../parts.js';

// what each level is in a server, the way discord calls it
export const LEVELS = { to: 'TO', manager: 'Manage Server', head: 'Server owner', admin: 'Bot admin', owner: "Bot's owner" };

export function heading(page) {
  const { snap } = page;
  const tracked = snap.tournaments.filter((tournament) => tournament.tracked);
  const at = (tab, text) => markup`<a href="${serverPath(page, tab)}">${text}</a>`;
  return facts(
    [
      'Bot channel',
      snap.channelId ? channelTag(page, snap.channelId) : markup`<span class="warn">Not picked yet.</span> ${at('posts', 'Pick one')}`,
    ],
    [
      'Tracking',
      markup`${at('players', plural(Object.keys(snap.players).length, 'player'))} and ${at('tournaments', plural(tracked.length, 'tournament'))}`,
    ],
    ['Members', snap.memberCount ?? 'Unknown'],
    ['Your access', LEVELS[snap.level]],
  );
}

function pauseStatus(pause) {
  if (!pause) return 'Running';
  if (pause.off) return markup`<b>The bot's owner switched it off here.</b>`;
  const what = pause.trial
    ? 'The trial ended, so everything is paused.'
    : pause.what === 'all'
      ? 'Everything is paused.'
      : 'Automatic posts are paused.';
  return markup`<b>${what}</b> ${pause.until ? `Until ${dateTime(pause.until)}.` : 'Until someone resumes it.'}`;
}

// the server's own stop button, which anyone with Manage Server has in discord too
export function pauseServer({ snap: { pause, settings } }) {
  const pauseButton = (label, values) => runButton('t-o pause', label, values);
  return section(
    'Pause',
    markup`Stops the bot in this server only, the same as <code>/t-o pause</code> in Discord. What comes due meanwhile is skipped.`,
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

export function readyCheck({ snap }) {
  const ready = snap.readiness.filter(({ ok }) => ok);
  // what's broken comes before what's only worth knowing
  const others = snap.readiness.filter(({ ok }) => !ok).sort((a, b) => (a.ok === null) - (b.ok === null));
  const row = ({ label, ok, say }) => [
    label,
    ok === null ? markup`<span class="warn">Check\u00a0this</span>` : markup`<span class="err">Fix\u00a0this</span>`,
    say,
  ];
  return section(
    'Ready check',
    'What the bot needs to work well here.',
    markup`
    ${table(['Check', 'Status', 'Details'], others.map(row), 'Nothing to fix.')}
    ${
      ready.length > 0 &&
      folded(
        `${plural(ready.length, 'check')} passed`,
        table(
          ['Check', 'Details'],
          ready.map(({ label, say }) => [label, say]),
        ),
      )
    }
    ${actions(actionButton('copy-summary', 'Copy a summary'))}
    <p class="mute">The summary is for asking for help. It has no names or ids in it.</p>`,
  );
}
