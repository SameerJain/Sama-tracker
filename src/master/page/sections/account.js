import { markup } from '../markup.js';
import { actionButton, actions, dateTime, facts, folded, section, table } from '../parts.js';

// someone's own page

export function profile({ me: { viewer } }) {
  const logOut = markup`<button type="button" data-logout>Log out</button>`;
  if (viewer.recovery) return markup`<p>You're in with the recovery key, so there's no Discord account here.</p>${actions(logOut)}`;
  const role = (viewer.owner && "Bot's owner") || (viewer.admin && 'Bot admin');
  return markup`
    ${facts(
      ['Discord account', markup`${viewer.name}<small>${viewer.id}</small>`],
      role && ['Role', role],
      ['Two-factor', viewer.twoFactor ? 'On in Discord' : 'Off in Discord. Turning it on there protects your servers here too.'],
      ['Logged in', dateTime(viewer.at)],
    )}
    ${actions(markup`<a class="button" href="/login/start?again&next=/account">Switch account</a>`, logOut)}`;
}

export function sessions({ me: { viewer }, snap }) {
  const others = snap.sessions.filter(({ current }) => !current);
  const row = ({ id, at, seenAt, browser, current }) => [
    browser,
    dateTime(at),
    dateTime(seenAt),
    current ? 'This browser' : actionButton('end-session', 'Log out', { id, about: browser }),
  ];
  return section(
    "Where you're logged in",
    `Log out anything you don't recognize, then change ${viewer.recovery ? 'the recovery key' : 'your Discord password'}.`,
    markup`
      ${table(['Browser', 'Logged in', 'Last used', ''], snap.sessions.map(row))}
      ${others.length > 0 && actions(actionButton('end-others', 'Log out everywhere else'))}`,
  );
}

// what the bot has saved about them, in every server together
export function data({ me: { viewer }, snap }) {
  return (
    !viewer.recovery &&
    section(
      'Your data',
      markup`What the bot saved about you, in every server together. <a href="/privacy">How it's used</a>`,
      markup`
      ${table(
        ['What', 'How many'],
        snap.data.map(({ label, count }) => [label, count]),
        'Nothing but this login.',
      )}
      ${actions(
        actionButton('download-data', 'Download it'),
        actionButton('delete-data', 'Delete it', {
          ask:
            "Delete everything the bot saved about you? You won't get pinged anywhere, and you get logged out everywhere. " +
            "This can't be undone.",
        }),
      )}
      ${folded('What deleting leaves', markup`<ul>${snap.stays.map((each) => markup`<li>${each}</li>`)}</ul>`)}`,
    )
  );
}
