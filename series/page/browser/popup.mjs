// a click on a bar, dot, cell or tile opens a popup with what's behind it: a list of tournaments, sets or names. the
// builder escaped the text in popups and links, and anything read off the page goes in as plain text
export function wirePopup(document, window, popups, links) {
  // a finger can't land on a dot a few pixels wide, so on a touch screen a tap takes the nearest one
  const TAP_PX = 24;
  const popup = document.getElementById('winmodal');
  const list = document.getElementById('winmodal-list');
  const closeButton = document.getElementById('winmodal-x');
  let openedFrom = null;

  function nearestDot(event) {
    const svg = event.target.closest('svg');
    if (!svg || !window.matchMedia('(pointer:coarse)').matches) return null;
    let nearest = null;
    let closest = TAP_PX;
    for (const dot of svg.querySelectorAll('.dot')) {
      const box = dot.getBoundingClientRect();
      if (!box.width) continue; // hidden
      const distance = Math.hypot(box.left + box.width / 2 - event.clientX, box.top + box.height / 2 - event.clientY);
      if (distance < closest) [nearest, closest] = [dot, distance];
    }
    return nearest;
  }

  const row = (html, indented) => `<div style="padding:3px 0${indented ? ';margin-left:14px' : ''}">${html}</div>`;
  const linkTo = (link, path = '') => `<a href="${link.u}${path}">${link.n}</a>`;

  // links in a series group go under a header in its color
  function linkRows(numbers) {
    let group;
    return numbers
      .map((number) => {
        const link = links[number];
        const header =
          link.g && link.g !== group
            ? `<div style="padding:6px 0 2px"><span class="swatch" style="background:${link.c}"></span> <b>${link.g}</b></div>`
            : '';
        group = link.g;
        // a link can bring others from the same row, like two tournaments that were one event
        const also = (link.also ?? []).map((other) => ` + ${linkTo(other)}`).join('');
        return header + row(`${linkTo(link)}${also} <small>${link.d}</small>`, link.g);
      })
      .join('');
  }

  // a set shares its event's link, and start.gg only opens a set under its event's path
  const setRow = ([number, id, text]) => {
    const link = links[number];
    return row(`${linkTo(link, id ? `/set/${id}` : '')} <small>${link.d} · ${text}</small>`);
  };

  function contentOf({ items = [], html = '', links: own = [], from, sets = [] }) {
    // from names other lists to show together, so a total's popup can't drift from the numbers beside it
    const numbers = from ? from.flatMap((key) => popups[key]?.links ?? []) : own;
    return items.map((item) => row(item)).join('') + html + linkRows(numbers) + sets.map(setRow).join('');
  }

  function open(source) {
    const { k, x, y, name } = source.dataset;
    const info = popups[k];
    if (!info && x === undefined) return;
    openedFrom = source;
    document.getElementById('winmodal-title').textContent = info ? info.title : name || x;
    list.innerHTML = info ? contentOf(info) : '';
    for (const text of info ? [] : [`X: ${x} · Y: ${y}`, name]) {
      if (!text) continue;
      const line = document.createElement('div');
      line.style.padding = '3px 0';
      line.textContent = text;
      list.append(line);
    }
    popup.style.display = 'block';
    document.documentElement.classList.toggle('popup-open', true);
    closeButton.focus();
  }

  function close() {
    popup.style.display = 'none';
    document.documentElement.classList.toggle('popup-open', false);
    openedFrom.focus();
  }

  document.addEventListener('click', (event) => {
    const source = event.target.closest('.clickable, .dot') ?? nearestDot(event);
    if (source && !event.target.closest('a')) open(source);
  });
  closeButton.onclick = close;
  popup.onclick = (event) => {
    if (event.target === popup) close();
  };
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && popup.style.display !== 'none') close();
  });
}
