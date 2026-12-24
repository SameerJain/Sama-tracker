// the buttons at the top of a page, the chart layer boxes, and what only shows for a while
export function wireControls(document, window) {
  // both buttons are remembered, and some in-app browsers block storage
  const rememberedButton = ({ id, bodyClass, key, onText, offText }) => {
    const button = document.getElementById(id);
    const set = (on) => {
      document.body.classList.toggle(bodyClass, on);
      button.textContent = on ? onText : offText;
      try {
        window.localStorage.setItem(key, on ? '1' : '0');
      } catch {
        /* it still works for this visit */
      }
    };
    try {
      if (window.localStorage.getItem(key) === '1') set(true);
    } catch {
      /* starts the normal way */
    }
    button.onclick = () => set(!document.body.classList.contains(bodyClass));
  };
  rememberedButton({ id: 'darkbtn', bodyClass: 'dark', key: 'dark', onText: 'Light', offText: 'Dark' });
  rememberedButton({ id: 'navtoggle', bodyClass: 'nav-hidden', key: 'navhidden', onText: 'Menu', offText: 'Hide menu' });

  for (const box of document.querySelectorAll('.toggles input')) {
    box.onchange = () => {
      for (const layer of document.querySelectorAll(`.attchart .${box.dataset.t}`)) layer.style.display = box.checked ? '' : 'none';
    };
  }

  // the next event comes off once it's started and Wrapped only shows in its season. the page can be days old, so it checks
  const now = Date.now() / 1000;
  for (const part of document.querySelectorAll('[data-until]')) {
    const { from = 0, until } = part.dataset;
    if (now >= Number(from) && now < Number(until)) part.hidden = false;
    else part.remove();
  }
}
