// a click on a header sorts its table, and another turns it around. a cell's data-v sorts in place of its text, for cells
// like "57% 4/7" or a 13–13 record
export function sortTables(document, window) {
  const valueOf = (cell) => cell.dataset.v ?? cell.textContent.trim();
  const looksNumeric = (text) => text === '' || /^-?[0-9.,%]+$/.test(text);
  const numberOf = (text) => (text === '' ? -Infinity : parseFloat(text.replace(/,/g, '')));

  function sortRows(table, column, direction) {
    const rows = [...table.rows].slice(1);
    const textOf = (row) => valueOf(row.cells[column]);
    const compare = rows.every((row) => looksNumeric(textOf(row)))
      ? (a, b) => numberOf(textOf(a)) - numberOf(textOf(b))
      : (a, b) => textOf(a).localeCompare(textOf(b));
    rows.sort((a, b) => compare(a, b) * direction);
    // back into the part of the table each came from
    for (const row of rows) row.parentNode.append(row);
  }

  // on the window, since the matchup picker builds its table later
  window.makeSortable = (table) => {
    let sorted = null;
    [...table.rows[0].cells].forEach((header, column) => {
      header.style.cursor = 'pointer';
      header.title = 'click to sort';
      header.onclick = () => {
        sorted = { column, direction: sorted?.column === column ? -sorted.direction : 1 };
        table.sortAgain();
        table.showRows?.();
      };
    });
    // for a table whose rows change under a header someone sorted by
    table.sortAgain = () => {
      if (sorted) sortRows(table, sorted.column, sorted.direction);
    };
  };
  document.querySelectorAll('table').forEach(window.makeSortable);
}
