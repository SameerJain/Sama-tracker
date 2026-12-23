// the box that follows the mouse over a chart. a line shows the date and value under the mouse, and a dot shows what a click
// on it would open. touch screens only get the popup
export function chartTips(document, window, popups) {
  const SNAP_PX = 6;
  const tip = document.createElement('div');
  tip.id = 'linetip';
  document.body.append(tip);
  const hideTip = () => {
    tip.style.display = 'none';
  };

  // beside the point, on its other side when it's near the right or bottom of the window
  function showTip(text, x, y) {
    tip.textContent = text;
    tip.style.display = 'block';
    const { offsetWidth: width, offsetHeight: height } = tip;
    tip.style.left = `${x + 16 + width > window.innerWidth - 8 ? x - width - 16 : x + 16}px`;
    tip.style.top = `${y + 16 + height > window.innerHeight - 8 ? y - height - 16 : y + 16}px`;
  }

  // the points a line is drawn through, whichever shape draws it
  function pointsOf(shape) {
    const number = (name) => Number(shape.getAttribute(name));
    if (shape.matches('line'))
      return [
        { x: number('x1'), y: number('y1') },
        { x: number('x2'), y: number('y2') },
      ];
    if (shape.matches('polyline')) {
      return shape
        .getAttribute('points')
        .split(' ')
        .map((pair) => {
          const [x, y] = pair.split(',').map(Number);
          return { x, y };
        });
    }
    // a path is steps: M x,y to start, then H x V y for each night
    const points = [];
    let x = 0;
    let y = 0;
    for (const [, command, first, second] of shape.getAttribute('d').matchAll(/([MHV]) ([\d.]+)(?:,([\d.]+))?/g)) {
      if (command !== 'V') x = Number(first);
      if (command !== 'H') y = Number(second ?? first);
      points.push({ x, y });
    }
    return points;
  }

  // the nearest point on the drawn line, and how far off it is
  function closestOnLine(mouse, points) {
    let best = { distance: Infinity };
    for (let i = 0; i + 1 < points.length; i++) {
      const [from, to] = [points[i], points[i + 1]];
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const along = ((mouse.x - from.x) * dx + (mouse.y - from.y) * dy) / (dx * dx + dy * dy || 1);
      const share = Math.max(0, Math.min(1, along));
      const x = from.x + share * dx;
      const y = from.y + share * dy;
      const distance = Math.hypot(mouse.x - x, mouse.y - y);
      if (distance < best.distance) best = { x, y, distance };
    }
    return best;
  }

  // the axis scale rides on the svg
  function readOut(svg, point) {
    const { x0, x1, ymax, padl, padr, padt, padb } = svg.dataset;
    const { width, height } = svg.viewBox.baseVal;
    const across = (point.x - padl) / (width - padl - padr);
    const up = 1 - (point.y - padt) / (height - padt - padb);
    const date = new Date((Number(x0) + across * (x1 - x0)) * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    return `X: ${date}\nY: ${Math.round(Math.max(0, up * ymax))}`;
  }

  // the marker on the line where the tip reads from
  function addMarker(svg) {
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    const look = { class: 'snapdot', r: '4.5', fill: '#fff', stroke: '#222', 'stroke-width': '2' };
    for (const [name, value] of Object.entries(look)) dot.setAttribute(name, value);
    dot.style.pointerEvents = 'none';
    svg.append(dot);
    return dot;
  }

  const converted = (svg, { x, y }, matrix) => Object.assign(svg.createSVGPoint(), { x, y }).matrixTransform(matrix);

  for (const line of document.querySelectorAll('svg .hit')) {
    const svg = line.closest('svg');
    const points = pointsOf(line);
    const marker = () => svg.querySelector('.snapdot');
    const hide = () => {
      hideTip();
      if (marker()) marker().style.display = 'none';
    };
    line.addEventListener('mousemove', (event) => {
      const mouse = converted(svg, { x: event.clientX, y: event.clientY }, svg.getScreenCTM().inverse());
      const snap = closestOnLine(mouse, points);
      if (snap.distance > SNAP_PX) return hide();
      const dot = marker() ?? addMarker(svg);
      dot.setAttribute('cx', snap.x.toFixed(1));
      dot.setAttribute('cy', snap.y.toFixed(1));
      dot.style.display = '';
      const at = converted(svg, snap, svg.getScreenCTM());
      showTip(`${line.dataset.series}\n${readOut(svg, snap)}`, at.x, at.y);
    });
    line.addEventListener('mouseleave', hide);
  }

  for (const dot of document.querySelectorAll('svg .dot')) {
    const show = (event) => {
      const { k, x, y, name } = dot.dataset;
      const text = [popups[k]?.title, `X: ${x} · Y: ${y}`, name].filter(Boolean).join('\n');
      showTip(text, event.clientX, event.clientY);
    };
    dot.addEventListener('mouseenter', show);
    dot.addEventListener('mousemove', show);
    dot.addEventListener('mouseleave', hideTip);
  }
}
