import { markup } from '../markup.js';
import { personName } from '../page.js';
import {
  actionButton,
  actions,
  button,
  dateTime,
  facts,
  folded,
  mute,
  openButton,
  plural,
  runButton,
  section,
  startggLink,
  table,
  toggle,
} from '../parts.js';

const profile = (player) => startggLink(player.slug, player.tag);

export function trackedPlayers(page) {
  const players = Object.values(page.snap.players);
  const rows = players.map((player) => [
    profile(player),
    player.discordId ? personName(page, player.discordId) : mute('Not connected'),
    runButton('player-track remove', 'Stop tracking', { player: player.userId }),
  ]);
  return section(
    `Tracked players (${players.length})`,
    'Their sets, streams and placements get posted from every tournament they enter.',
    markup`
      ${table(['Player', 'Discord', ''], rows, 'Nobody yet.')}
      ${actions(openButton('player-track add', 'Track a player'), openButton('t-o cleanup', "Untrack people who aren't in this server"))}
      ${folded(
        'Track players in bulk',
        markup`
        <p class="about">Find everyone at a tournament, or everyone in this server with Discord connected on start.gg.
          You see who before anyone is added.</p>
        ${actions(
          markup`<input id="tournament-link" aria-label="Tournament link or slug" placeholder="start.gg/tournament/…">`,
          button('Preview tournament', { 'data-preview': 'tournament' }),
          button('Preview server members', { 'data-preview': 'server' }),
        )}`,
      )}`,
  );
}

const nameAndStart = ({ slug, name, startAt }) => [startggLink(slug, name), startAt ? dateTime(startAt) : mute('Not set')];

// how a tournament got tracked: by a TO, or by an auto-track rule in /t-o auto-posts, which says which
function trackedBy({ by, because }) {
  if (by !== 'auto') return 'By a TO';
  if (because?.name) return `Auto-tracked, its name has ${because.name}`;
  return `Auto-tracked, ${plural(because?.players ?? 0, 'tracked player')} registered`;
}

function autoTrackRules({ autoTrackNames: names, autoTrackPlayers: players }) {
  const rules = [names.length && `Names with ${names.join(', ')}`, players && `When ${plural(players, 'tracked player')} register`];
  return rules.filter(Boolean).join(', or ') || mute('Off');
}

export function trackedTournaments({ snap }) {
  const tracked = snap.tournaments.filter((tournament) => tournament.tracked);
  const rows = tracked.map((tournament) => {
    const event = snap.discordEvents[tournament.id];
    return [
      ...nameAndStart(tournament),
      trackedBy(tournament.tracked),
      event?.eventId && !event.gone ? 'Made' : mute('None'),
      runButton('t-o tournament remove', 'Stop tracking', { tournament: tournament.id }),
    ];
  });
  return section(
    `Tracked tournaments (${tracked.length})`,
    'Every set at these gets posted, whoever is playing.',
    markup`
      ${table(['Tournament', 'Starts', 'Tracked', 'Discord event', ''], rows, 'None yet.')}
      ${facts([
        'Auto-track',
        markup`
        ${autoTrackRules(snap.settings)}
        <small>Tracks tournaments your players enter by itself, unless one of its events has 128 or more people.
          To change it, fill in auto_track or auto_track_players.</small>`,
      ])}
      ${actions(
        openButton('t-o tournament add', 'Track a tournament'),
        openButton('t-o auto-posts', 'Change auto-track'),
        openButton('t-o tournament event', 'Make a Discord event'),
      )}`,
  );
}

// the ones people miss: tracked players are in them, but only those players' sets post
export function untrackedTournaments({ snap }) {
  const untracked = snap.tournaments.filter((tournament) => tournament.untracked);
  const playersIn = ({ userIds }) =>
    userIds
      .map((id) => snap.players[id]?.tag)
      .filter(Boolean)
      .join(', ');
  const rows = untracked.map((tournament) => [
    ...nameAndStart(tournament),
    playersIn(tournament) || mute('Nobody now'),
    markup`
      ${runButton('t-o tournament add', 'Track it', { tournament: tournament.slug })} ${actionButton('archive-tournament', 'Archive', {
        id: tournament.id,
      })}`,
  ]);
  return section(
    `Not tracked (${untracked.length})`,
    markup`Tournaments your tracked players entered. Only their sets get posted.
      Track one to post every set, or archive one to park it out of the pickers.`,
    markup`
      ${table(['Tournament', 'Starts', 'Tracked players in it', ''], rows, 'None right now.')}
      ${actions(
        actionButton('archive-tournaments', 'Archive all shown', {
          ask: 'Archive every tournament shown above? Each one stays saved below and can be restored.',
        }),
      )}`,
  );
}

export function archivedTournaments({ snap }) {
  const archived = snap.tournaments.filter((tournament) => tournament.archivedAt);
  const rows = archived.map((tournament) => [
    ...nameAndStart(tournament),
    dateTime(tournament.archivedAt),
    actionButton('restore-tournament', 'Restore', { id: tournament.id }),
  ]);
  return section(
    `Archived tournaments (${archived.length})`,
    "Parked on purpose: out of Discord's pickers and the lists above, but still saved. Restore one and it comes back.",
    table(['Tournament', 'Starts', 'Archived', ''], rows, 'None archived yet.'),
  );
}

export function savedList({ snap }) {
  const { name, userIds, posts } = snap.savedList;
  const players = userIds
    .map((id) => snap.players[id])
    .filter(Boolean)
    .sort((a, b) => a.tag.localeCompare(b.tag));
  const rows = players.map((player) => [profile(player), runButton('t-o saved-list remove', 'Remove', { player: player.userId })]);
  const postSwitch = ([post, label]) => [
    label,
    markup`
    ${toggle({ 'data-list-switch': post }, `${label} only cover the saved list`, posts.includes(post))}
    <small data-scope>${posts.includes(post) ? 'Only the saved list' : 'Everyone tracked'}</small>`,
  ];
  return section(
    `${name ?? 'Saved list'} (${players.length})`,
    'A short list of tracked players. Turn on a switch and that post only covers them.',
    markup`
      ${table(['Player', ''], rows, 'Nobody on it yet.')}
      ${facts(...Object.entries(snap.listPosts).map(postSwitch))}
      ${actions(openButton('t-o saved-list add', 'Add a player'), openButton('t-o saved-list settings', 'Rename it'))}`,
  );
}

export function slippiWatchlist(page) {
  const watchlist = Object.values(page.snap.slippi);
  const rows = watchlist.map(({ name, code, rank, discordId, uid }) => [
    name,
    code,
    rank,
    discordId && personName(page, discordId),
    runButton('slippi remove', 'Remove', { player: uid }),
  ]);
  return section(
    `Slippi watchlist (${watchlist.length})`,
    'Melee netplay players. Their rank changes and season wrap-ups get posted.',
    markup`
      ${table(['Name', 'Code', 'Rank', 'Whose', ''], rows, 'Nobody yet.')}
      ${actions(openButton('slippi add', 'Add a connect code'), runButton('slippi leaderboard', 'Show the leaderboard'))}`,
  );
}
