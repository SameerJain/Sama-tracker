import { isDoubles } from './compute.mjs';

const dated = (value) => typeof value === 'number' && Number.isFinite(value);
const recorded = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const fields = [
  ['brackets', 'Brackets'], ['nights', 'Events'], ['uniqueEntrants', 'Unique lifetime players'],
  ['sets', 'Recorded sets'], ['games', 'Games played'],
];
const emptySnapshot = () => ({ brackets: 0, nights: 0, uniqueEntrants: 0, sets: 0, games: 0, winners: [] });

// folded ids come from the caller; a known name is a fallback, never an anonymous person
const peopleOf = (entrant) => {
  const people = entrant.players?.length ? entrant.players : entrant.name ? [{ tag: entrant.name }] : [];
  return people.flatMap((p) => {
    const tag = p.tag ?? entrant.name;
    if (p.id == null && !tag) return [];
    return [{ id: p.id != null ? String(p.id) : 'name:' + tag, tag: tag ?? String(p.id) }];
  });
};

// boardOnly rows reach the winners board and no count, for a chart showing more than its page counts
function cumulativeSnapshots({ moments, tournaments = [], rows = [], standings = [], boardOnly = [], charRows = [], brackets: bracketRows = [], startAtOf = (r) => r.startAt, dayOf = (ts) => new Date(ts * 1000).toISOString().slice(0, 10) }) {
  const changes = [];
  for (const row of tournaments) if (dated(row.startAt)) changes.push({ at: row.startAt, kind: 'tournament', row });
  for (const row of bracketRows) if (dated(row.startAt) && row.eventId != null) changes.push({ at: row.startAt, kind: 'bracket', row });
  for (const row of rows) {
    const at = startAtOf(row);
    if (dated(at)) changes.push({ at, kind: 'attendance', row });
  }
  for (const row of standings) if (!isDoubles(row) && dated(row.startAt)) changes.push({ at: row.startAt, kind: 'standing', row });
  for (const row of boardOnly) if (!isDoubles(row) && dated(row.startAt)) changes.push({ at: row.startAt, kind: 'standing', row, onBoardOnly: true });
  for (const row of charRows) if (!isDoubles(row) && dated(row.startAt)) changes.push({ at: row.startAt, kind: 'characters', row });
  changes.sort((a, b) => a.at - b.at);

  const totals = emptySnapshot(), brackets = new Set(), nights = new Set(), people = new Set();
  const wonEvents = new Set(), recordedEvents = new Set(), doublesEvents = new Set(), winners = new Map();
  const snapshots = new Array(moments.length);
  let cursor = 0;
  // sweep in time order, then put answers back in the caller's chart order
  const ordered = moments.map((at, i) => ({ at, i })).sort((a, b) => a.at - b.at);
  for (const { at, i } of ordered) {
    if (!dated(at)) {
      snapshots[i] = emptySnapshot();
      continue;
    }
    while (cursor < changes.length && changes[cursor].at <= at) {
      const { at: when, kind, row, onBoardOnly } = changes[cursor++];
      if (kind === 'tournament') {
        const day = dayOf(when);
        if (day != null) nights.add(day);
      } else if (kind === 'bracket') {
        brackets.add(String(row.eventId));
        // doubles sets ride on their own rows, not with the singles
        if (row.recordedSets && !doublesEvents.has(String(row.eventId))) {
          doublesEvents.add(String(row.eventId));
          totals.sets += recorded(row.recordedSets);
        }
      } else if (kind === 'attendance') {
        // the same key attendanceRanking counts by, so the tally and the tiles can never disagree.
        // entries with neither id nor tag are junk, not people
        for (const entrant of row.entrants ?? []) for (const p of entrant.players ?? []) {
          if (p.id == null && (entrant.name ?? p.tag) == null) continue;
          people.add(p.id != null ? String(p.id) : 'name:' + (entrant.name ?? p.tag));
        }
      } else if (kind === 'standing') {
        // every swept bracket counts, whatever the game or format; husks with no game or no
        // placements are data junk, not brackets. the winners filter below stays untouched
        if (!onBoardOnly && row.eventId != null && row.game != null && (row.standings ?? []).length) brackets.add(String(row.eventId));
        if (/redemption/i.test(row.eventName ?? '') || !['Ultimate', 'Melee'].includes(row.game) || row.eventId == null) continue;
        const key = String(row.eventId);
        const champions = (row.standings ?? []).filter((p) => p.placement === 1).flatMap(peopleOf);
        if (wonEvents.has(key) || !champions.length) continue;
        wonEvents.add(key);
        const counted = new Set();
        for (const p of champions) {
          if (counted.has(p.id)) continue;
          counted.add(p.id);
          const key = JSON.stringify([row.game, p.id]);
          const winner = winners.get(key) ?? { ...p, game: row.game, wins: 0 };
          winner.tag = p.tag;
          winner.wins++;
          winners.set(key, winner);
        }
      } else if (row.eventId != null && !recordedEvents.has(String(row.eventId))) {
        recordedEvents.add(String(row.eventId));
        // a DQ was never played, so it counts the way the page's other set numbers do
        totals.sets += Array.isArray(row.sets) ? row.sets.filter((s) => !s.dq && !isDoubles(s)).length : recorded(row.totalSets);
        // character picks are only a subset of scored games, not a substitute for scores
        totals.games += recorded(row.gamesPlayed);
      }
    }
    snapshots[i] = {
      ...totals, brackets: brackets.size, nights: nights.size, uniqueEntrants: people.size,
      winners: [...winners.values()].map((w) => ({ ...w })).sort((a, b) => b.wins - a.wins || a.tag.localeCompare(b.tag) || a.game.localeCompare(b.game) || a.id.localeCompare(b.id)),
    };
  }
  return snapshots;
}

const SPEEDS = [0.25, 0.5, 1, 2];
const speedPicker = (id) => `<label class="playspeed">Speed <select id="${id}" aria-label="Playback speed">${SPEEDS.map((speed) => `<option value="${speed}"${speed === 1 ? ' selected' : ''}>${speed}x</option>`).join('')}</select></label>`;

function timelinePlayer({ nights, steps, snapshots }) {
  const length = nights.length;
  const last = length ? snapshots[length - 1] ?? emptySnapshot() : emptySnapshot();
  // the player count is a best guess, so it reads as one here too
  const shown = (key, value) => (key === 'uniqueEntrants' ? '~' : '') + Number(value).toLocaleString('en-US');
  const tally = fields.map(([key, label]) => `<div><dt>${label}</dt><dd data-stat="${key}">${esc(shown(key, last[key]))}</dd></div>`).join('');
  // top 5 per game, side by side, instead of one searchable list: the full
  // winners table with its search lives in its own card
  const board = (game) => {
    const rows = last.winners.filter((w) => w.game === game).slice(0, 5)
      .map((w) => `<tr><td>${esc(w.tag)}</td><td>${esc(w.wins)}</td></tr>`).join('');
    return `<div><h4>${game}</h4><div class="scroll"><table style="width:100%;table-layout:fixed;overflow-wrap:anywhere;white-space:normal">`
      + '<thead><tr><th scope="col">Player</th><th scope="col" class="wr">Tournament wins</th></tr></thead>'
      + `<tbody id="runs-winners-${game.toLowerCase()}" class="runs-winners">${rows}</tbody></table></div>`
      + `<p id="runs-empty-${game.toLowerCase()}"${rows ? ' hidden' : ''}><small>No ${game} wins recorded yet.</small></p></div>`;
  };
  return `<div class="playbar" style="max-width:100%;min-width:0"><button type="button" id="runs-play"${length ? '' : ' disabled'}>Play</button>`
    + `<input type="range" id="runs-slider" min="0" max="${Math.max(0, length - 1)}" value="${Math.max(0, length - 1)}" aria-label="Move through the events"${length ? '' : ' disabled'}>${speedPicker('runs-speed')}<span id="runs-now" aria-live="polite"></span></div>`
    + '<h3>Running totals, all games</h3>'
    + `<dl id="runs-tally" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(110px,100%),1fr));gap:8px 16px;margin:12px 0">${tally}</dl>`
    + '<h3>Top winners so far</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:0 24px">'
    + board('Ultimate') + board('Melee') + '</div>'
    + `<script>(()=>{
      const steps=${json(steps)},snapshots=${json(snapshots)},length=${length};
      const init=()=>{
        const box=document.getElementById('runs-chart');
        const marks=box?[...box.querySelectorAll('[data-i]')]:[];
        const slider=document.getElementById('runs-slider'),play=document.getElementById('runs-play'),speed=document.getElementById('runs-speed');
        const now=document.getElementById('runs-now'),tally=document.getElementById('runs-tally');
        let timer=null,index=Math.max(0,length-1);
        const stop=()=>{clearInterval(timer);timer=null;play.textContent='Play';};
        const run=()=>{timer=setInterval(()=>{const next=Number(slider.value)+1;show(Math.min(next,length-1));if(next>=length-1)stop();},140/Number(speed.value));};
        const leaders=()=>{
          const winners=snapshots[index]?.winners??[];
          for(const game of ['Ultimate','Melee']){
            const body=document.getElementById('runs-winners-'+game.toLowerCase());
            if(!body)continue;
            const top=winners.filter(w=>w.game===game).slice(0,5);
            const fragment=document.createDocumentFragment();
            for(const w of top){
              const row=document.createElement('tr');
              for(const value of [w.tag,w.wins]){
                const cell=document.createElement('td');cell.textContent=String(value);row.appendChild(cell);
              }
              fragment.appendChild(row);
            }
            body.replaceChildren(fragment);
            const empty=document.getElementById('runs-empty-'+game.toLowerCase());
            if(empty)empty.hidden=top.length>0;
            // a header someone sorted by stays sorted as the rows change under it
            const sorted=body.closest('table').querySelector('th[data-dir]');
            if(sorted){
              const at=sorted.cellIndex,dir=Number(sorted.dataset.dir);
              const value=row=>row.cells[at].textContent;
              body.append(...[...body.rows].sort((a,b)=>(at===1?Number(value(a))-Number(value(b)):value(a).localeCompare(value(b)))*dir));
            }
          }
        };
        const show=i=>{
          index=i;slider.value=String(i);
          for(const mark of marks)mark.style.display=Number(mark.dataset.i)<=i?'':'none';
          const [series,number,date,people,reset,color]=steps[i]??[];
          now.replaceChildren();
          if(series!=null){
            const swatch=document.createElement('span');swatch.className='swatch';swatch.style.backgroundColor=color;now.appendChild(swatch);
            const text=document.createElement('span');
            text.textContent=' '+series+' #'+number+' · '+date+(people==null?'':' · '+people+' attendees')+(reset?' · New series, starting at #'+number:'');now.appendChild(text);
          }else now.textContent='No events recorded.';
          for(const node of tally.querySelectorAll('[data-stat]'))node.textContent=(node.dataset.stat==='uniqueEntrants'?'~':'')+Number(snapshots[i]?.[node.dataset.stat]??0).toLocaleString('en-US');
          leaders();
        };
        play.addEventListener('click',()=>{
          if(timer!==null)return stop();
          if(!length)return;
          if(Number(slider.value)>=length-1)show(0);
          if(length===1)return;
          play.textContent='Pause';
          run();
        });
        speed.addEventListener('change',()=>{if(timer!==null){clearInterval(timer);run();}});
        slider.addEventListener('input',()=>{stop();show(Math.max(0,Math.min(length-1,Number(slider.value))));});
        window.addEventListener('pagehide',stop);
        show(index);
      };
      if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
    })();</script>`;
}

// an optional Play for a line chart that normally shows everything: it clips the chart's layers at a date, and goes
// back to the whole chart at the end. numbers beside it build up as it goes. steps are [startAt, date, attendees, name,
// different people so far] in date order
function attendancePlayer({ chartId, steps }) {
  const last = steps.length - 1;
  const off = steps.length > 1 ? '' : ' disabled';
  // what's run up by each step, ending on the whole chart's numbers
  let total = 0, biggest = 0;
  const running = steps.map(([, , people, , players], i) => {
    total += people;
    biggest = Math.max(biggest, people);
    return { events: i + 1, total, average: Math.round(total / (i + 1)), biggest, players: players ?? 0 };
  });
  const end = running.at(-1) ?? { events: 0, total: 0, average: 0, biggest: 0, players: 0 };
  const number = (key, value) => (key === 'players' ? '~' : '') + Number(value).toLocaleString('en-US');
  const numbers = [['events', 'Events'], ['total', 'Total attendance'], ['average', 'Average'], ['biggest', 'Biggest crowd'], ['players', 'Unique players']]
    .map(([key, label]) => `<div><dt>${label}</dt><dd data-stat="${key}">${number(key, end[key])}</dd></div>`).join('');
  return `<div class="playbar" style="max-width:100%;min-width:0"><button type="button" class="playbtn" id="att-play"${off}>Play</button>`
    + `<input type="range" class="playrange" id="att-slider" min="0" max="${Math.max(0, last)}" value="${Math.max(0, last)}" aria-label="Move through the events"${off}>${speedPicker('att-speed')}<span class="playnow" id="att-now" aria-live="polite"></span></div>`
    + `<dl id="att-tally" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(110px,100%),1fr));gap:8px 16px;margin:12px 0">${numbers}</dl>`
    + `<script>(()=>{
      const steps=${json(steps)},running=${json(running)},last=${last};
      const init=()=>{
        const charts=[...document.querySelectorAll(${json('#' + chartId + ' svg')})].map((svg)=>({rect:svg.querySelector('clipPath rect'),x0:Number(svg.dataset.x0),x1:Number(svg.dataset.x1),left:Number(svg.dataset.padl),right:Number(svg.dataset.padr),width:svg.viewBox.baseVal.width}));
        const slider=document.getElementById('att-slider'),play=document.getElementById('att-play'),speed=document.getElementById('att-speed'),now=document.getElementById('att-now'),tally=document.getElementById('att-tally');
        let timer=null;
        const stop=()=>{clearInterval(timer);timer=null;play.textContent='Play';};
        const show=(i)=>{
          slider.value=String(i);
          const [at,date,people,name]=steps[i];
          for(const c of charts)c.rect.setAttribute('width',String(i>=last?c.width:c.left+((at-c.x0)/Math.max(1,c.x1-c.x0))*(c.width-c.left-c.right)+5));
          now.textContent=date+' · '+name+' · '+people+' attendees';
          for(const node of tally.querySelectorAll('[data-stat]'))node.textContent=(node.dataset.stat==='players'?'~':'')+Number(running[i][node.dataset.stat]).toLocaleString('en-US');
        };
        const run=()=>{timer=setInterval(()=>{const next=Number(slider.value)+1;show(Math.min(next,last));if(next>=last)stop();},100/Number(speed.value));};
        play.addEventListener('click',()=>{
          if(timer!==null)return stop();
          if(last<1)return;
          if(Number(slider.value)>=last)show(0);
          play.textContent='Pause';
          run();
        });
        speed.addEventListener('change',()=>{if(timer!==null){clearInterval(timer);run();}});
        slider.addEventListener('input',()=>{stop();show(Math.max(0,Math.min(last,Number(slider.value))));});
        window.addEventListener('pagehide',stop);
      };
      if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
    })();</script>`;
}

export { cumulativeSnapshots, timelinePlayer, attendancePlayer };
