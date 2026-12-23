// the brackets that ran next to the main one: melee, redemption and the rest
import { count } from '../../../src/format.js';
import { byStart } from '../../stats/dates.mjs';
import { standingTag, winnerOf } from '../../stats/entrants.mjs';
import { winnersFromStandings } from '../../stats/winners.mjs';
import { redemptionBars } from '../bars.mjs';
import { foldedBars } from '../charts.mjs';
import { card, dateHtml, esc, pill, scrollTable, startggLink, trunc } from '../page.mjs';

// start.gg holds brackets nobody finished, so a saved one doesn't always have a result
const finished = (brackets) => brackets.filter(winnerOf).length;

// who won a group of brackets, each number opening the results behind it
function winnersTable({ people, groupResults }, { prefix, label, wins, brackets, winners }) {
  const results = groupResults(prefix, label, brackets);
  const rows = winners.map((winner, i) => `<tr><td>${i + 1}</td><td>${people.personLink(winner.id, winner.tag)}</td>`
    + `<td>${results(winner, 'win')}</td><td>${results(winner, 'top8')}</td></tr>`);
  return scrollTable(`<th>#</th><th class="tx">Player</th><th>${wins}</th><th>Top 8s</th>`, rows.join('\n'));
}

function bracketList(name, brackets, cellOf) {
  const rows = brackets.map((row) => `<tr><td>${dateHtml(row.startAt)}</td><td>${cellOf(row)}</td><td>${row.numEntrants}</td>`
    + `<td>${winnerOf(row) ? esc(standingTag(winnerOf(row))) : '<i>unknown</i>'}</td></tr>`);
  const headers = `<th>Date</th><th class="tx">${name}</th><th>Entrants</th><th class="tx">Winner</th>`;
  return scrollTable(headers, rows.join('\n'), { class: 'wrap2' });
}

export function meleeCard(page) {
  const { cfg, otherGame, meleeBrackets, meleeWinners } = page;
  // on a melee page the winners card already is the melee ranking
  if (!cfg.extras.includes('melee') || otherGame) return null;
  const brackets = meleeBrackets.toSorted(byStart);
  return {
    id: 'melee', label: 'Melee',
    html: card('melee', `Melee (${count(brackets.length, 'bracket')}, ${finished(brackets)} with a reported winner)`,
      `<p><small>${esc(cfg.meleeNote)}</small></p>`
      + winnersTable(page, { prefix: 'melee', label: 'Melee', wins: '1st', brackets, winners: meleeWinners })
      + `<h3>All ${brackets.length} Melee brackets</h3>`
      + bracketList('Tournament', brackets, (row) => startggLink(row.slug, trunc(row.tournamentName, 55))), '#2ca02a'),
  };
}

export function redemptionCard(page) {
  const { cfg, redemptionBrackets: brackets, redemptionWinners: winners, nightOf, runLink, addPopup } = page;
  if (!cfg.extras.includes('redemption') || !brackets.length) return null;
  for (const { id, tag, wins } of winners.filter((winner) => winner.wins)) {
    const won = brackets.filter((row) => winnerOf(row)?.players.some((player) => String(player.id) === id));
    addPopup(`r:${id}`, { title: `${tag} · ${count(wins, 'redemption win')}`, links: won.map((row) => runLink(nightOf(row))) });
  }
  return {
    id: 'redemption', label: 'Redemption',
    html: card('redemption', `Redemption brackets (${count(finished(brackets), 'event')} with a reported winner)`,
      '<p><small>Redemption is another name for an amateur bracket. Click a bar for the results.</small></p>'
      + `<div class="scroll">${foldedBars(redemptionBars(winners), { labelW: 170 })}</div>`
      + winnersTable(page, { prefix: 'red', label: 'redemption', wins: 'Redemption wins', brackets, winners }), '#8c564b'),
  };
}

// side brackets are ultimate nights' extras, so a melee page leaves them out
export function sidesCard(page) {
  const { cfg, otherGame, sideGroups, otherSides } = page;
  if (!cfg.extras.includes('sides') || otherGame || !(sideGroups.length || otherSides.length)) return null;
  const groups = sideGroups.map(({ cls, label, rows: brackets }, i) =>
    `<h3>${pill(cls, label)} ${count(brackets.length, 'event')}</h3>`
    + winnersTable(page, { prefix: `side${i}`, label, wins: 'Wins', brackets, winners: winnersFromStandings(brackets) }));
  const others = otherSides.length ? `<h3>Other side events</h3>${bracketList('Event', otherSides, (row) => esc(row.eventName))}` : '';
  const html = `<p><small>${esc(cfg.sidesNote)}</small></p>${groups.join('\n')}${others}`;
  return { id: 'sides', label: 'Sides', html: card('sides', 'Side brackets', html) };
}
