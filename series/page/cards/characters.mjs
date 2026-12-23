// which characters get played, how they do and what they do against each other
import { wilson } from '../../stats/characters.mjs';
import { ROSTERS } from '../../stats/rosters.mjs';
import { gamesBars, MIN_CHAR_GAMES, winrateBars } from '../bars.mjs';
import { winrateShade, wireMatchups } from '../browser/matchups.mjs';
import { characterPicker } from '../character-picker.mjs';
import { foldedBars } from '../charts.mjs';
import { movers } from '../history.mjs';
import { card, charHead, coverageNote, esc, scrollTable, trunc } from '../page.mjs';
import { call, inlineScript } from '../scripts.mjs';

const whole = (share) => `${Math.round(share * 100)}%`;

function statsTable({ game, characters, playersOf, opens }) {
  const rows = characters.map(({ name, games, wins, winrate }, i) => {
    // narrow on hundreds of games, wide on a handful
    const { low, high } = wilson(wins, games);
    return `<tr${games < MIN_CHAR_GAMES ? ' class="few"' : ''}><td>${i + 1}</td>`
      + `<td>${opens(`c:${name}`, name)} ${charHead(game, name)}</td><td>${games}</td>`
      + `<td>${opens(`c:${name}`, playersOf[name] ?? 0)}</td><td>${wins}</td><td>${(Math.round(winrate * 1000) / 10).toFixed(1)}%</td>`
      + `<td data-v="${low.toFixed(4)}"><span class="nw">${whole(low)}–${whole(high)}</span></td></tr>`;
  });
  return scrollTable('<th class="lo">#</th><th class="wr">Character</th><th>Games</th><th>Players</th><th class="lo">Game wins</th>'
    + '<th>Winrate</th><th>95% range</th>', rows.join('\n'));
}

function characterStats(page) {
  const { game, period, over } = page;
  const picker = over.counted.length < 2 ? '' : characterPicker({
    roster: ROSTERS[game], characters: over.characters, periods: over.counted, labels: over.counted.map(period.label),
    selected: movers(over.characters, over.counted),
  });
  // the game count rides in the value, so a phone cutting a long name short still shows the sample size
  const winrates = winrateBars(page).map((bar) => ({ ...bar, shown: `${bar.value.toFixed(1)}% (${bar.games})` }));
  return `${picker}<h3>Most games played</h3><div class="scroll">${foldedBars(gamesBars(page), { labelW: 150 })}</div>`
    + (winrates.length ? `<h3>Winrate (${MIN_CHAR_GAMES}+ games)</h3><p><small>The number in brackets is games played. `
      + 'Characters with fewer games only show up in the table, greyed out.</small></p>'
      + `<div class="scroll">${foldedBars(winrates, { labelW: 150, valueW: 6.5 })}</div>` : '')
    + '<p><small>Players is how many different people picked the character, so if only one or two people play it, '
    + 'the numbers are mostly about them. The 95% range is where the winrate would probably end up with a lot more games. '
    + `Fewer games means a wider range.</small></p>${statsTable(page)}`;
}

function matrixCell(name, opponent, cell) {
  if (name === opponent) return '<td style="text-align:center">—</td>';
  if (!cell) return '<td style="text-align:center">·</td>';
  const { games, wins, winrate } = cell;
  const title = `${esc(name)} vs ${esc(opponent)}: ${wins}–${games - wins} in ${games} games`;
  return `<td style="text-align:center;${winrateShade(winrate, games)}" title="${title}">`
    + `${(winrate * 100).toFixed(0)}% <small>(${games})</small></td>`;
}

function matchupStats({ game, matchups: { chars, cells } }) {
  const headers = `<th>vs</th>${chars.map((name) => `<th title="${esc(name)}">${esc(trunc(name, 11))}</th>`).join('')}`;
  const rows = chars.map((name) => `<tr><th>${esc(name)} ${charHead(game, name)}</th>`
    + `${chars.map((opponent) => matrixCell(name, opponent, cells[name]?.[opponent])).join('')}</tr>`);
  const swatches = [0.1, 0.3, 0.4, 0.5, 0.6, 0.7, 0.9].map((winrate) =>
    `<span style="display:inline-block;padding:0 6px;border:1px solid var(--line);${winrateShade(winrate, 99)}">${whole(winrate)}</span>`);
  // each character's record against the others, for the list a phone reads instead of the matrix
  const recordOf = ([name, against]) => [name, Object.fromEntries(Object.entries(against)
    .filter(([opponent]) => opponent !== name)
    .map(([opponent, { games, wins }]) => [opponent, [games, wins]]))];
  const records = Object.fromEntries(Object.entries(cells).map(recordOf));
  const options = chars.map((name) => `<option>${esc(name)}</option>`).join('');
  return `<h3>Matchup matrix (${chars.length} characters, every matchup in the data)</h3><h4>One character's matchups</h4>`
    + `<p><label>Character: <select id="mu-pick" class="picker">${options}</select></label></p>`
    + '<div class="scroll" id="mu-list"></div>'
    + `<h4>Full matrix</h4><p><small>Color is the row character's winrate: ${swatches.join(' ')}</small></p>`
    + `<div class="matrix" id="matrix-series">${scrollTable(headers, rows.join('\n'), { full: true })}</div>`
    + inlineScript(call(wireMatchups, records, winrateShade));
}

function sharesByYear({ game, period, over: { counted, characters } }) {
  if (counted.length < 2) return '';
  const cell = (share) => `<td style="background:rgba(76,120,168,${Math.min(0.55, share * 3).toFixed(2)})" data-v="${share.toFixed(4)}">`
    + `${(share * 100).toFixed(1)}%</td>`;
  const rows = characters.map(({ name, shares }) =>
    `<tr><td>${esc(name)} ${charHead(game, name)}</td>${counted.map((year) => cell(shares[year])).join('')}</tr>`);
  const headers = `<th class="wr">Character</th>${counted.map((year) => `<th>${period.label(year)}</th>`).join('')}`;
  return `<h3>Characters over time</h3>${scrollTable(headers, rows.join('\n'))}`;
}

// nobody has reported a character for some games on start.gg, so the roster stands in until someone does
function rosterCard({ game, series }) {
  if (!series.extraGames?.some(({ name }) => name === game)) return null;
  const names = ROSTERS[game].toSorted((a, b) => a.localeCompare(b)).map((name) => `<span>${charHead(game, name)} ${esc(name)}</span>`);
  return {
    id: 'characters', label: 'Characters',
    html: card('characters', 'Characters',
      "<p><small>Nobody has reported characters for these brackets on start.gg, so there's nothing to count yet.</small></p>"
      + `<div class="rostergrid">${names.join('')}</div>`),
  };
}

export function charactersCard(page) {
  const { game, characters, coverage } = page;
  if (!characters.length) return rosterCard(page);
  const covered = coverage.gamePercent == null
    ? `${coverage.setPercent.toFixed(1)}% of sets include character data`
    : `${coverage.gamePercent.toFixed(1)}% of scored games include both characters`;
  return {
    id: 'characters', label: 'Characters',
    html: card('characters', `Characters (${game}) — ${covered}`,
      coverageNote(coverage) + characterStats(page) + matchupStats(page) + sharesByYear(page), '#4c78a8'),
  };
}
