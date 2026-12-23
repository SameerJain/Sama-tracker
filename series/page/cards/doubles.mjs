// the Doubles card, with each game's events, teams and partner wins
import { card, esc, scrollTable } from '../page.mjs';
import { dstr } from '../../stats/dates.mjs';
import { doublesTeams } from '../../stats/doubles-teams.mjs';

const link = (slug, name) => (slug ? `<a href="https://www.start.gg/${esc(slug)}">${esc(name)}</a>` : esc(name));
const resultLink = (row, name) => link(row.eventSlug ?? row.tournamentSlug, name);
const dateOf = (row) => (row.startAt == null ? 'Date not listed' : dstr(row.startAt));

function eventRow(row) {
  const top8 = row.standings.filter((standing) => standing.placement <= 8)
    .map((standing) => resultLink(row, `${standing.placement}. ${standing.name}`)).join('<br>');
  const winner = row.winners.length ? resultLink(row, row.winners[0].name) : 'Winner not saved';
  const sets = row.setsCollected ? resultLink(row, row.recordedSets) : 'Not collected';
  return `<tr><td>${dateOf(row)}</td>`
    + `<td>${link(row.tournamentSlug, row.tournamentName)}</td><td>${link(row.eventSlug, row.eventName)}</td>`
    + `<td>${winner}</td><td>${top8 || 'Placements not saved'}</td><td>${sets}</td></tr>`;
}

function teamRow(team, rows) {
  const played = rows.filter((row) => team.eventIds.includes(row.eventId));
  const events = played.map((row) => resultLink(row, `${dateOf(row)} · ${row.eventName}`)).join('<br>');
  return `<tr><td>${esc(team.name)}</td><td>${team.wins}</td><td>${team.events}</td>`
    + `<td>${team.setWins}–${team.setLosses}</td><td>${team.recordedSets}</td><td>${events}</td></tr>`;
}

function partnerRows(rows) {
  const partners = new Map();
  for (const row of rows) for (const winner of row.winners) for (const { id, tag } of winner.players) {
    if (!partners.has(id)) partners.set(id, { tag, wins: [] });
    partners.get(id).wins.push(row);
  }
  return [...partners.values()].sort((a, b) => b.wins.length - a.wins.length || String(a.tag).localeCompare(String(b.tag)))
    .map(({ tag, wins }) => {
      const teams = wins.map((row) => resultLink(row, `${dateOf(row)} · ${row.winners[0].name}`)).join('<br>');
      return `<tr><td>${esc(tag)}</td><td>${wins.length}</td><td>${teams}</td></tr>`;
    }).join('');
}

// the two games share nothing, so each gets its own tables. rows come in date order
function gameTables(game, rows) {
  const teams = doublesTeams(rows).map((team) => teamRow(team, rows)).join('');
  const partners = partnerRows(rows);
  return `<h3>${game} doubles</h3>`
    + scrollTable('<th>Date</th><th class="tx">Tournament</th><th class="lo">Event</th><th class="tx">Winning team</th>'
      + '<th class="lo">Saved placements (top 8)</th><th class="lo">Recorded sets</th>', rows.map(eventRow).join(''))
    + (teams && '<h4>Team wins and set records</h4>'
      + scrollTable('<th class="tx">Team</th><th>Team wins</th><th class="lo">Events recorded</th><th>Set W–L</th>'
        + '<th class="lo">Recorded sets</th><th class="wr">Sources</th>', teams))
    + (partners && '<h4>Doubles wins by partner</h4>'
      + scrollTable('<th class="tx">Player</th><th>Doubles wins</th><th class="wr">Winning teams / sources</th>', partners));
}

export function doublesCard(rows) {
  const tables = ['Ultimate', 'Melee'].map((game) => {
    const inGame = rows.filter((row) => row.game === game);
    return inGame.length ? gameTables(game, inGame) : '';
  }).join('');
  return card('doubles', 'Doubles',
    '<p>Doubles stays separate from singles. A win goes to the team and not to either player’s singles record, '
    + 'and a new partner counts as a new team.</p>'
    + '<p>Team records leave out DQs, but the set counts include them. A team missing one of its players still shows in placements, '
    + 'but doesn’t get a team record.</p>'
    + (tables || '<p>No saved doubles events listed.</p>'));
}
