// the matchup matrix, and the list of one character's matchups over it

// green for a winning matchup and red for a losing one, fainter the closer to even. under 3 games is hardly shaded at all.
// the builder shades the matrix with this same function
export function winrateShade(winrate, games) {
  const strength = games < 3 ? 0.06 : Math.min(0.45, Math.abs(winrate - 0.5) * 1.6 + 0.05);
  return `background:rgba(${winrate >= 0.5 ? '44,160,42' : '228,87,86'},${strength.toFixed(2)})`;
}

// a click on a cell marks its row and column, and another click clears them
export function highlightMatrix(document) {
  document.addEventListener('click', (event) => {
    const cell = event.target.closest('.matrix td');
    if (!cell) return;
    const wasMarked = cell.classList.contains('hl-cell');
    const { cellIndex, parentNode } = cell;
    for (const row of cell.closest('table').rows) {
      [...row.cells].forEach((each, column) => {
        const inLine = row === parentNode || column === cellIndex;
        each.classList.toggle('hl-line', inLine && !wasMarked);
        each.classList.toggle('hl-cell', each === cell && !wasMarked);
      });
    }
  });
}

// matchups is { character: { opponent: [games, wins] } }
export function wireMatchups(document, window, matchups, shade) {
  const picker = document.getElementById('mu-pick');
  const list = document.getElementById('mu-list');
  const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

  const rowOf = ([opponent, [games, wins]]) => {
    const losses = games - wins;
    return (
      `<tr><td>${escape(opponent)}</td><td>${games}</td><td data-v="${wins - losses}">${wins}–${losses}</td>` +
      `<td style="${shade(wins / games, games)}">${Math.round((wins / games) * 100)}%</td></tr>`
    );
  };
  const show = () => {
    const opponents = Object.entries(matchups[picker.value]).sort(
      ([nameA, [gamesA]], [nameB, [gamesB]]) => gamesB - gamesA || nameA.localeCompare(nameB),
    );
    if (!opponents.length) {
      list.innerHTML = '<p><small>No reported games against another character.</small></p>';
      return;
    }
    // data-full: a rebuilt list has no show-all button, so none of them collapse
    list.innerHTML =
      '<table class="wr-1" data-full="1"><tr><th>Opponent</th><th>Games</th><th>Won–lost</th><th>Winrate</th></tr>' +
      `${opponents.map(rowOf).join('')}</table>`;
    // the first list is there before the page's sorting is, which picks it up with every other table
    window.makeSortable?.(list.querySelector('table'));
  };
  picker.onchange = show;
  show();
}
