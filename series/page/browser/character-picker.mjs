// the boxes that pick whose line is on the characters over time chart
export function wirePicker(document, window, initial, most) {
  const picker = document.querySelector('.character-picker');
  const part = (role) => picker.querySelector(`[data-role="${role}"]`);
  const legend = part('legend');
  const search = part('search');
  const boxes = [...picker.querySelectorAll('input[type="checkbox"]')];
  const lines = [...picker.querySelectorAll('.character-series')];
  const chosen = new Set(initial);

  const span = (className, text) => Object.assign(document.createElement('span'), { className, textContent: text });

  // a picked character's button in the legend, which takes them off the chart
  function legendButton(name) {
    const swatch = span('character-swatch', '');
    swatch.style.background = boxes.find((box) => box.value === name).dataset.color;
    swatch.setAttribute('aria-hidden', 'true');

    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', `Remove ${name} from the chart`);
    button.append(swatch, span('', name));
    button.addEventListener('click', () => {
      const index = [...chosen].indexOf(name);
      chosen.delete(name);
      draw();
      // the button that was pressed is gone, so its neighbor gets the focus
      const next = legend.children[Math.min(index, legend.children.length - 1)] ?? picker.querySelector('summary');
      next.focus();
    });
    return button;
  }

  function draw() {
    const full = chosen.size >= most;
    for (const box of boxes) {
      box.checked = chosen.has(box.value);
      box.disabled = full && !box.checked;
    }
    for (const line of lines) {
      const visible = chosen.has(line.dataset.character);
      line.setAttribute('display', visible ? 'inline' : 'none');
      line.setAttribute('aria-hidden', String(!visible));
    }
    part('status').textContent = `${chosen.size} of ${most} picked.${full ? ' Uncheck one to pick another.' : ''}`;
    legend.replaceChildren(...[...chosen].map(legendButton));
    if (!chosen.size) legend.textContent = 'No characters picked.';
  }

  for (const box of boxes) {
    box.addEventListener('change', () => {
      if (box.checked) chosen.add(box.value);
      else chosen.delete(box.value);
      draw();
    });
  }
  search.addEventListener('input', () => {
    const query = search.value.trim().toLowerCase();
    const matches = boxes.filter((box) => box.value.toLowerCase().includes(query));
    for (const box of boxes) box.closest('label').hidden = !matches.includes(box);
    part('no-matches').hidden = matches.length > 0;
  });
  draw();
}
