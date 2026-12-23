// the tools on a table: a search box, a button that shows all of a long one, and the switch that hides one-time players
export function wireTables(document) {
  const LONG = 30;
  const FIRST_ROWS = 15;
  const dataRows = (table) => [...table.rows].slice(1);
  const show = (element, on) => {
    element.style.display = on ? '' : 'none';
  };

  for (const table of document.querySelectorAll('.scroll > table')) {
    const total = dataRows(table).length;
    if (total <= LONG || table.hasAttribute('data-full')) continue;
    const button = document.createElement('button');
    button.className = 'rowsbtn';
    let collapsed = true;
    // sorting and an emptied search box come back to this
    table.showRows = () => {
      button.textContent = collapsed ? `show all ${total} rows` : 'show less';
      dataRows(table).forEach((row, i) => show(row, !collapsed || i < FIRST_ROWS));
    };
    button.onclick = () => {
      collapsed = !collapsed;
      table.showRows();
    };
    const bar = document.createElement('div');
    bar.append(button);
    table.parentNode.insertBefore(bar, table);
    table.showRows();
  }

  for (const box of document.querySelectorAll('input.tablefilter')) {
    const table = document.getElementById(box.dataset.table);
    box.addEventListener('input', () => {
      const query = box.value.trim().toLowerCase();
      if (!query && table.showRows) table.showRows();
      else for (const row of dataRows(table)) show(row, row.textContent.toLowerCase().includes(query));
    });
  }

  // hides players with 1 or 2 events, and swaps to the chart without them
  const fewToggle = document.getElementById('fewtoggle');
  if (!fewToggle) return;
  fewToggle.onchange = () => {
    document.getElementById('attended').classList.toggle('hide-few', fewToggle.checked);
    show(document.getElementById('attp-all'), !fewToggle.checked);
    show(document.getElementById('attp-regular'), fewToggle.checked);
  };
}
