import { markup } from '../markup.js';
import { actionButton, actions, avatarOf, dateTime, face, plural, section, table } from '../parts.js';

function standing({ isOwner, admin, blocked }) {
  if (isOwner) return 'Owner';
  if (blocked) {
    return markup`<span class="err">Blocked</span><small>By ${blocked.by} on ${dateTime(blocked.at)}${blocked.reason && `: ${blocked.reason}`}</small>`;
  }
  return admin ? 'Admin' : 'Member';
}

// what can be done about an account. the bot turns down the rest, and only its owner decides about admins
function changes({ me: { viewer }, snap: { owner } }, { id, name, admin, blocked, isOwner, sessions, twoFactor }) {
  if (isOwner || id === viewer.id || (admin && !owner)) return false;
  if (blocked) return actionButton('unblock', 'Unblock', { id, about: name });
  return actions(
    actionButton('block', 'Block', {
      id,
      about: name,
      ask: `Block ${name} from the website? It logs them out everywhere. They can still use the bot in Discord.`,
      reason: 'Why? Only admins see it.',
    }),
    sessions > 0 && actionButton('end-sessions', 'Log out everywhere', { id, about: name }),
    owner && admin && actionButton('remove-admin', 'Remove admin', { id, about: name, ask: `Take admin away from ${name}?` }),
    owner &&
      !admin &&
      twoFactor &&
      actionButton('make-admin', 'Make admin', {
        id,
        about: name,
        ask: `Make ${name} an admin? They could open every server, read feedback and block accounts.`,
      }),
  );
}

// everyone who logged in to the website
export function users(page) {
  const row = (user) => [
    markup`<span class="named">${face(avatarOf(user), user.name)}${user.name}</span><small>${user.id}</small>`,
    standing(user),
    user.twoFactor ? 'On' : 'Off',
    dateTime(user.lastAt),
    user.sessions ? plural(user.sessions, 'browser') : 'Nowhere',
    changes(page, user),
  ];
  const { users: everyone } = page.snap;
  return section(
    `Everyone who logged in (${everyone.length})`,
    'An account goes by itself 90 days after its last login. An admin needs two-factor on in Discord.',
    table(['Account', 'Role', 'Two-factor', 'Last login', 'Logged in on', ''], everyone.map(row), 'Nobody yet.'),
  );
}
