// every tournament on the page, with what each one ran and who won
import { count } from '../../../src/format.js';
import { MAIN_BRACKET_RE } from '../../shared/brackets.mjs';
import { isOnline, peopleByNight, REDEMPTION_RE } from '../load.mjs';
import { card, dateHtml, esc, filterInput, pill, scrollTable, startggLink } from '../page.mjs';

const WINNERS = {
  ultimate: { headClass: 'tx', kind: 'u' },
  redemption: { headClass: 'lo', kind: 'r', label: 'Redemption', nameRe: REDEMPTION_RE },
  melee: { headClass: 'lo', kind: 'm', label: 'Melee', nameRe: /melee/i },
};

// the banners after a tournament's name: its week, the games it ran and where it was
function marksOf({ view, place, everyEvent, folder, casualIds, offweekIds, shownDoubles, standings }) {
  const nightsOf = (rows) => new Set(rows.map((row) => row.tournamentId));
  const doubles = nightsOf(shownDoubles);
  const melee = nightsOf(standings.filter((row) => row.game === 'Melee'));
  const isMain = ({ eventName }) => MAIN_BRACKET_RE.test(eventName) || (folder && !REDEMPTION_RE.test(eventName));
  const ultimate = nightsOf(standings.filter(isMain));
  // on and off weeks only mean something where a page has them: Misc, Melee and MNSB don't
  const hasWeeks = view?.nights !== undefined || place === 'online';
  const weekOf = (id) => {
    if (casualIds.has(id)) return pill('s', 'one-off');
    return offweekIds.has(id) ? pill('s', 'off week') : pill('onw', 'on week');
  };
  return (t) => [
    hasWeeks && weekOf(t.id),
    doubles.has(t.id) && pill('d', 'Doubles'),
    melee.has(t.id) && pill('m', 'Melee'),
    ultimate.has(t.id) && pill('u', 'Ultimate'),
    everyEvent && place === 'both' && (isOnline(t) ? pill('r', 'online') : pill('off', 'Offline')),
  ].filter(Boolean).map((mark) => ` ${mark}`).join('');
}

export function allEventsCard(page) {
  const { cfg, view, game, otherGame, tournaments, crowds, meleeLists, standings, redemptionBrackets } = page;
  const { entrantsOf, winnerOfNight, bracketWinner, opensAttendees } = page;
  // on a phone the table keeps the main winner only: melee and redemption have their own views and card
  const ran = { ultimate: true, redemption: redemptionBrackets.length, melee: standings.some((row) => row.game === 'Melee') };
  const columns = (otherGame ? ['ultimate'] : cfg.allWinners).filter((column) => ran[column]);
  // melee entrants per tournament, when more than one entered. a series with a melee page of its own keeps them there
  const hasMelee = !otherGame && !cfg.meleePage;
  const meleePeople = peopleByNight(meleeLists);
  const marks = marksOf(page);

  const winnerCell = (t, column) => {
    const night = winnerOfNight.get(t.id);
    const tag = column === 'ultimate' ? night?.tag : bracketWinner(t.id, WINNERS[column].nameRe).tag;
    const bracket = column === 'ultimate' && night?.bracket ? ` <small>${esc(night.bracket)}</small>` : '';
    return `<td>${tag ? startggLink(t.slug, tag) : ''}${bracket}</td>`;
  };
  const rows = tournaments.map((t) => {
    const melee = meleePeople.get(t.id)?.size ?? 0;
    return `<tr><td>${dateHtml(t.startAt)}</td><td>${startggLink(t.slug, t.name)}${marks(t)}</td>`
      + `<td>${opensAttendees(t, t.numAttendees)}</td><td>${entrantsOf.get(t.id) ?? ''}</td>`
      + `${hasMelee ? `<td>${melee > 1 ? melee : ''}</td>` : ''}${columns.map((column) => winnerCell(t, column)).join('')}</tr>`;
  });
  const winnerHeads = columns.map((column) => {
    const { headClass, kind, label = game } = WINNERS[column];
    return `<th class="${headClass}">${pill(kind, label)} winner</th>`;
  });
  const headers = `<th>Date</th><th class="tx">Tournament</th><th>Att.</th><th class="lo">${game} entrants</th>`
    + `${hasMelee ? '<th class="lo">Melee entrants</th>' : ''}${winnerHeads.join('')}`;
  const shared = crowds.length < tournaments.length ? ' Two tournaments on one date are one event, and each has its own row.' : '';
  return {
    id: 'all', label: `All ${crowds.length}`,
    html: card('all', `All ${count(crowds.length, 'event')}`,
      `<p><small>${esc(view?.listNote ?? cfg.allNote)}${shared}</small></p>${filterInput('all-q', 'all-tbl', 'Search tournaments…')}`
      + scrollTable(headers, rows.join('\n'), { full: true, class: 'wrap2', id: 'all-tbl' })),
  };
}
