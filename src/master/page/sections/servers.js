import { markup } from '../markup.js';
import { actionButton, actions, dateOnly, dateTime, face, folded, mute, section, table, toggle } from '../parts.js';
import { LEVELS } from './status.js';

// the servers someone can open. it's the first page after logging in
export function myServers({ me: { servers } }) {
  const item = ({ id, name, icon, level, here }) => markup`
    <li>
      <a href="/servers/${id}">${face(icon, name)}<span><b>${name}</b><small>${here ? LEVELS[level] : 'The bot left'}</small></span></a>
    </li>`;
  if (servers.length) return markup`<ul class="servers">${servers.map(item)}</ul>`;
  return markup`
    <p>None of your servers have the bot yet, or you can't manage it there. You need to own the server, have Manage Server, or
      have its TO role.</p>`;
}

// the ones they could put the bot in. discord gave the list when they logged in, and logging in again gets a new one
export function addServer({ me: { addable } }) {
  const rows = addable.map(({ id, name }) => [
    name,
    markup`<a class="button" href="/login/add?server=${id}" aria-label="Add the bot: ${name}">Add the bot</a>`,
  ]);
  return markup`
    ${addable.length > 0 && section('Add it to another server', 'You have Manage Server in these. Everything starts off until you switch it on.', table(['Server', ''], rows))}
    <section>
      <p class="mute">Missing one? The list is from when you logged in.</p>
      <p><a class="button" href="/login/start?next=/servers">Refresh the list</a></p>
    </section>`;
}

// what the owner can do about one server, from the easiest to undo to the one that can't be. a button about it leaves its
// managers no way around it
function controls({ id, name, here, off }, { isBlocked, keptDays }) {
  const reason = 'Why? Only you see it.';
  const about = name;
  return folded(
    markup`Controls<span class="unseen">: ${name}</span>`,
    actions(
      off
        ? actionButton('server-on', 'Switch back on', { id, about })
        : actionButton('server-off', 'Switch off', {
            id,
            about,
            reason,
            ask: `Switch the bot off in ${name}? It stays in the server, but no command, post or setting works there until you switch it back on.`,
          }),
      here &&
        actionButton('leave-server', 'Leave', {
          id,
          about,
          ask: `Take the bot out of ${name}? What's saved stays for ${keptDays} days, and they can add it back.`,
        }),
      !isBlocked &&
        actionButton('block-server', 'Block', {
          id,
          about,
          reason,
          ask: `Block ${name}? The bot leaves it, and leaves again if someone adds it back. What's saved for it stays.`,
        }),
      actionButton('erase-server', 'Delete everything', {
        id,
        about,
        ask: `Take the bot out of ${name} and delete everything saved for it? This can't be undone. They can still add the bot again, unless you block it.`,
      }),
    ),
  );
}

// every server for the people who run the bot, with how much each one uses it
export function everyServer({ snap: { servers, owner, multi, retention, blockedServers: blocked } }) {
  const gone = (left) => {
    if (!left) return 'Left';
    return `Left on ${dateOnly(left.at)}${retention?.days ? `, deleted on ${dateOnly(left.at + retention.days * 86_400)}` : ''}`;
  };
  const perk = (id, name, on, label) =>
    owner ? toggle({ 'data-setting': `perks ${name}`, 'data-server': id }, label, on) : on ? 'Yes' : 'No';
  const switchedOff = ({ at, by, reason }) => markup`
    <small class="err">Switched off by ${by} on ${dateTime(at)}${reason && `: ${reason}`}</small>`;
  const row = ({ id, name, icon, here, left, off, members, players, tournaments, runs, perks }) => [
    markup`
      <a class="named" href="/servers/${id}">${face(icon, name)}${name}</a>
      ${!here && markup`<small>${gone(left)}</small>`}
      ${Boolean(off) && switchedOff(off)}`,
    members ?? mute('Unknown'),
    players,
    tournaments,
    runs,
    ...(multi
      ? [perk(id, 'ai', perks.ai, `AI answers: ${name}`), perk(id, 'unlimited', perks.unlimited, `No tracking limits: ${name}`)]
      : []),
    ...(multi && owner
      ? [controls({ id, name, here, off }, { isBlocked: blocked.some((each) => each.id === id), keptDays: retention.days })]
      : []),
  ];
  return section(
    `Every server (${servers.length})`,
    multi
      ? "AI answers cost money, so they're off until you open them to a server. No limits lets one track more than the usual."
      : 'How much each one uses the bot.',
    table(
      [
        'Server',
        'Members',
        'Players',
        'Tournaments',
        'Commands in 30 days',
        ...(multi ? ['AI answers', 'No limits'] : []),
        ...(multi && owner ? [''] : []),
      ],
      servers.map(row),
      'None yet.',
    ),
  );
}

// the ones the bot's owner keeps it out of
export function blockedServers({ snap: { blockedServers: blocked } }) {
  if (!blocked?.length) return false;
  const rows = blocked.map(({ id, name, at, by, reason }) => [
    markup`${name}<small>${id}</small>`,
    markup`By ${by} on ${dateTime(at)}${reason && markup`<small>${reason}</small>`}`,
    actionButton('unblock-server', 'Unblock', { id, about: name }),
  ]);
  return section(
    `Blocked servers (${blocked.length})`,
    'The bot leaves these again if someone adds it.',
    table(['Server', 'Blocked', ''], rows),
  );
}
