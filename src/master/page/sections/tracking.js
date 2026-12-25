import { markup } from '../markup.js';
import { can, personName, serverPath } from '../page.js';
import {
  actionButton,
  actions,
  button,
  commandLink,
  dateTime,
  facts,
  folded,
  mute,
  plural,
  runButton,
  section,
  startggLink,
  table,
  toggle,
} from '../parts.js';

// tracking alone posts nothing
const allOff = (page, tracked) =>
  page.snap.postsOff[tracked] &&
  markup`<p class="warn">Those posts are all off, so nothing gets posted yet. <a href="${serverPath(page, 'features')}">Turn some on</a></p>`;

const profile = (player) => startggLink(player.slug, player.tag);

const bulkTrack = folded(
  'Track players in bulk',
  markup`
    <p class="about">Find everyone at a tournament, or everyone in this server with Discord connected on start.gg.
      You see who before anyone is added.</p>
    ${actions(
      markup`<input id="tournament-link" aria-label="Tournament link or slug" placeholder="start.gg/tournament/…">`,
      button('Preview tournament', { 'data-preview': 'tournament' }),
      button('Preview server members', { 'data-preview': 'server' }),
    )}`,
);

export function trackedPlayers(page) {
  const players = Object.values(page.snap.players);
  const rows = players.map((player) => [
    profile(player),
    player.discordId ? personName(page, player.discordId) : mute('Not connected'),
    runButton('player-track remove', 'Stop tracking', { player: player.userId }, player.tag),
  ]);
  return section(
    `Tracked players (${players.length})`,
    'Their sets, streams and placements get posted from every tournament they enter.',
    markup`
      ${allOff(page, 'players')}
      ${table(['Player', 'Discord', ''], rows, 'Nobody yet.')}
      ${actions(
        commandLink(page, 'player-track add', 'Track a player'),
        commandLink(page, 't-o cleanup', "Untrack people who aren't in this server"),
      )}
      ${can(page, 'track-players') && bulkTrack}`,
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

export function trackedTournaments(page) {
  const { snap } = page;
  const tracked = snap.tournaments.filter((tournament) => tournament.tracked);
  const rows = tracked.map((tournament) => {
    const event = snap.discordEvents[tournament.id];
    return [
      ...nameAndStart(tournament),
      markup`${trackedBy(tournament.tracked)}${
        tournament.tooBig &&
        markup`<small>One event got too big for this server's limits, so only your players' sets in it get posted.</small>`
      }`,
      event?.eventId && !event.gone ? 'Made' : mute('None'),
      runButton('t-o tournament remove', 'Stop tracking', { tournament: tournament.id }, tournament.name),
    ];
  });
  return section(
    `Tracked tournaments (${tracked.length})`,
    'Every set at these gets posted, whoever is playing.',
    markup`
      ${allOff(page, 'tournaments')}
      ${table(['Tournament', 'Starts', 'Tracked', 'Discord event', ''], rows, 'None yet.')}
      ${facts([
        'Auto-track',
        markup`
        ${autoTrackRules(snap.settings)}
        <small>Tracks tournaments your players enter by itself, unless one of its events has 128 or more people.
          To change it, fill in auto_track or auto_track_players.</small>`,
      ])}
      ${actions(
        commandLink(page, 't-o tournament add', 'Track a tournament'),
        commandLink(page, 't-o auto-posts', 'Change auto-track'),
        commandLink(page, 't-o tournament event', 'Make a Discord event'),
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
    actions(
      runButton('t-o tournament add', 'Track it', { tournament: tournament.slug }, tournament.name),
      actionButton('archive-tournament', 'Archive', { id: tournament.id, about: tournament.name }),
    ),
  ]);
  return section(
    `Not tracked (${untracked.length})`,
    markup`Tournaments your tracked players entered. Only their sets get posted.
      Track one to post every set, or archive one to park it out of the pickers.`,
    markup`
      ${table(['Tournament', 'Starts', 'Tracked players in it', ''], rows, 'None right now.')}
      ${
        untracked.length > 0 &&
        actions(
          actionButton('archive-tournaments', 'Archive all of these', {
            ask: 'Archive every tournament in this list? Each one stays saved below and can be restored.',
          }),
        )
      }`,
  );
}

export function archivedTournaments({ snap }) {
  const archived = snap.tournaments.filter((tournament) => tournament.archivedAt);
  const rows = archived.map((tournament) => [
    ...nameAndStart(tournament),
    dateTime(tournament.archivedAt),
    actionButton('restore-tournament', 'Restore', { id: tournament.id, about: tournament.name }),
  ]);
  return section(
    `Archived tournaments (${archived.length})`,
    "Parked on purpose: out of Discord's pickers and the lists above, but still saved. Restore one and it comes back.",
    table(['Tournament', 'Starts', 'Archived', ''], rows, 'None archived yet.'),
  );
}

export function savedList(page) {
  const { snap } = page;
  const { name, userIds, posts } = snap.savedList;
  const players = userIds
    .map((id) => snap.players[id])
    .filter(Boolean)
    .sort((a, b) => a.tag.localeCompare(b.tag));
  const rows = players.map((player) => [
    profile(player),
    runButton('t-o saved-list remove', 'Remove', { player: player.userId }, player.tag),
  ]);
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
      ${actions(commandLink(page, 't-o saved-list add', 'Add a player'), commandLink(page, 't-o saved-list settings', 'Rename it'))}`,
  );
}

export function slippiWatchlist(page) {
  const watchlist = Object.values(page.snap.slippi);
  const rows = watchlist.map(({ name, code, rank, discordId, uid }) => [
    name,
    code,
    rank,
    discordId && personName(page, discordId),
    runButton('slippi remove', 'Remove', { player: uid }, name),
  ]);
  return section(
    `Slippi watchlist (${watchlist.length})`,
    'Melee netplay players. Their rank changes and season wrap-ups get posted.',
    markup`
      ${table(['Name', 'Code', 'Rank', 'Whose', ''], rows, 'Nobody yet.')}
      ${actions(commandLink(page, 'slippi add', 'Add a connect code'), runButton('slippi leaderboard', 'Show the leaderboard'))}`,
  );
}
