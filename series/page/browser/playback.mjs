// Play for a chart: a button, a slider and a speed box that step it through its nights, with numbers that build up beside it

// a count of people is a best guess, so it always reads as one. the builder writes the starting numbers with this too
export function tallyNumber(key, value) {
  return `${key === 'uniqueEntrants' || key === 'players' ? '~' : ''}${value.toLocaleString('en-US')}`;
}

// id is what the controls' ids start with, numbers is what the tally says at each step, and show draws the rest of a step
export function playback(document, window, tallyNumber, { id, numbers, everyMs, show }) {
  const [play, slider, speed] = ['play', 'slider', 'speed'].map((part) => document.getElementById(`${id}-${part}`));
  const last = numbers.length - 1;
  let timer = null;

  const showStep = (step) => {
    slider.value = String(step);
    for (const cell of document.querySelectorAll(`#${id}-tally [data-stat]`)) {
      cell.textContent = tallyNumber(cell.dataset.stat, numbers[step][cell.dataset.stat]);
    }
    show(step);
  };
  const stop = () => {
    window.clearInterval(timer);
    timer = null;
    play.textContent = 'Play';
  };
  const start = () => {
    window.clearInterval(timer);
    timer = window.setInterval(
      () => {
        const next = Math.min(Number(slider.value) + 1, last);
        showStep(next);
        if (next === last) stop();
      },
      everyMs / Number(speed.value),
    );
    play.textContent = 'Pause';
  };

  play.addEventListener('click', () => {
    if (timer !== null) return stop();
    if (Number(slider.value) === last) showStep(0);
    start();
  });
  speed.addEventListener('change', () => {
    if (timer !== null) start();
  });
  slider.addEventListener('input', () => {
    stop();
    showStep(Number(slider.value));
  });
  window.addEventListener('pagehide', stop);
  return showStep;
}

// attendance over time shows everything until someone presses Play, which clips the chart's layers at a date.
// steps are [startAt, date, attendees, name], and numbers what's run up by each
export function playAttendance(document, window, playback, tallyNumber, steps, numbers) {
  document.addEventListener('DOMContentLoaded', () => {
    const last = steps.length - 1;
    const clipAt = (svg, at) => {
      const { x0, x1, padl, padr } = svg.dataset;
      const width = svg.viewBox.baseVal.width;
      return Number(padl) + ((at - x0) / Math.max(1, x1 - x0)) * (width - padl - padr) + 5;
    };
    const show = (step) => {
      const [at, date, people, name] = steps[step];
      for (const svg of document.querySelectorAll('.attchart svg')) {
        const width = step === last ? svg.viewBox.baseVal.width : clipAt(svg, at);
        svg.querySelector('clipPath rect').setAttribute('width', String(width));
      }
      document.getElementById('att-now').textContent = `${date} · ${name} · ${people} attendees`;
    };
    playback(document, window, tallyNumber, { id: 'att', numbers, everyMs: 100, show });
  });
}

// the numbered series: the chart fills in dot by dot, over running totals and the top winners so far.
// steps are [series, number, date, attendees, starts a new series, color]
export function playRuns(document, window, playback, tallyNumber, steps, snapshots) {
  document.addEventListener('DOMContentLoaded', () => {
    const marks = [...document.querySelectorAll('#runs-chart [data-i]')];
    const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });

    const showWinners = (game, winners) => {
      const body = document.getElementById(`runs-winners-${game.toLowerCase()}`);
      const top = winners.filter((winner) => winner.game === game).slice(0, 5);
      body.replaceChildren(
        ...top.map((winner) => {
          const row = document.createElement('tr');
          row.append(element('td', winner.tag), element('td', String(winner.wins)));
          return row;
        }),
      );
      document.getElementById(`runs-empty-${game.toLowerCase()}`).hidden = top.length > 0;
      body.closest('table').sortAgain();
    };

    const show = (step) => {
      for (const mark of marks) mark.style.display = Number(mark.dataset.i) <= step ? '' : 'none';
      const [series, number, date, people, isNew, color] = steps[step];
      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.backgroundColor = color;
      const attendees = people == null ? '' : ` · ${people} attendees`;
      const fresh = isNew ? ` · New series, starting at #${number}` : '';
      document.getElementById('runs-now').replaceChildren(swatch, element('span', ` ${series} #${number} · ${date}${attendees}${fresh}`));
      for (const game of ['Ultimate', 'Melee']) showWinners(game, snapshots[step].winners);
    };
    const showStep = playback(document, window, tallyNumber, { id: 'runs', numbers: snapshots, everyMs: 140, show });
    showStep(steps.length - 1);
  });
}
