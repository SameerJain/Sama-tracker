import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { nasbStats } from '../series/shared/misc.mjs';
import { playerMap } from '../series/shared/player-map.mjs';
import { placeTotals } from '../series/shared/locations.mjs';
import { tiedNames, topOf, topWithTies } from '../src/format.js';

const html = (name) => readFileSync(name, 'utf8');
const popups = (page) => {
  const table = JSON.parse(page.match(/const WINLINKS = (.*?);\n/)[1]);
  const info = JSON.parse(page.match(/const WININFO = (.*?);\n/)[1]);
  for (const entry of Object.values(info)) if (entry.links) entry.links = entry.links.map((i) => table[i]);
  return info;
};
const tile = (page, label) => {
  const m = page.match(new RegExp(`data-k="([^"]+)"><span>${label}</span><b>([^<]*)</b>`));
  return { key: m[1].replace(/&amp;/g, '&'), value: m[2] };
};

test('everyone level on top counts, and a list keeps whoever ties the last of it', () => {
  const rows = [{ n: 5 }, { n: 5 }, { n: 3 }, { n: 3 }, { n: 1 }];
  assert.equal(topOf(rows, (r) => r.n).length, 2);
  assert.deepEqual(topOf([], (r) => r.n), []);
  assert.equal(tiedNames(['A']), 'A');
  assert.equal(tiedNames(['A', 'B', 'C']), 'A, B, C');
  assert.equal(tiedNames(['A', 'B', 'C', 'D']), '4 tied');
  assert.deepEqual(topWithTies(rows, 3, (r) => r.n), rows.slice(0, 4));
  assert.deepEqual(topWithTies(rows, 4, (r) => r.n), rows.slice(0, 4));
  assert.deepEqual(topWithTies(rows, 9, (r) => r.n), rows);
  assert.deepEqual(topWithTies([], 3, (r) => r.n), []);
});

test('the most wins tile names both people level at the top, and its popup has both of their wins', () => {
  const page = html('monday-night-smashball/index.html');
  const { key, value } = tile(page, 'Most wins');
  assert.equal(value, 'Fresh, Phaethon (25)');
  const info = popups(page)[key];
  assert.equal(info.title, '2 players tied · 25 wins each');
  assert.equal(info.links.length, 50);
  assert.deepEqual([...new Set(info.links.map((link) => link.g))], ['Fresh', 'Phaethon']);
});

test('a clear winner reads as before, and a draw too wide for the tile reads as a count', () => {
  const ub = html('ub-smash-royale/index.html');
  const clear = tile(ub, 'Most wins');
  assert.equal(clear.value, 'MEGA CHAD (26)');
  assert.match(clear.key, /^p1:/);
  const misc = html('ub-smash-royale/one-offs.html');
  const wide = tile(misc, 'Most wins');
  assert.match(wide.value, /^\d+ tied \(1\)$/);
  const info = popups(misc)[wide.key];
  assert.equal(info.links.length, Number(wide.value.match(/^\d+/)[0]));
  assert.equal(new Set(info.links.map((link) => link.g)).size, info.links.length);
});

test('a year\'s most wins cell names everyone level, and its popup has all of them', () => {
  let ties = 0;
  for (const file of ['monday-night-smashball/index.html', 'ub-smash-royale/index.html', 'ub-smash-royale/royale.html', 'ub-smash-royale/online.html', 'ub-smash-royale/melee.html']) {
    const page = html(file), info = popups(page);
    for (const m of page.matchAll(/data-k="(top:ya?:[^"]+)">([^<]*)<\/button>/g)) {
      const [, key, text] = m;
      const wins = Number(text.match(/\((\d+)\)$/)[1]);
      const entry = info[key];
      const people = new Set(entry.links.map((link) => link.g ?? 'one'));
      assert.equal(entry.links.length, wins * people.size, `${file} ${key}`);
      if (people.size > 1) {
        ties++;
        assert.match(entry.title, new RegExp(`^${people.size} players tied · ${wins} tournament wins? each in `), `${file} ${key}`);
        if (people.size <= 3) for (const name of people) assert.ok(text.replace(/&amp;/g, '&').includes(name.replace(/&amp;/g, '&')), `${file} ${key}: ${name} in ${text}`);
      }
    }
  }
  // real data has some, or this checked nothing
  assert.ok(ties > 0);
});

test('month averages show one decimal, and only months exactly level are named together', () => {
  const seasonOf = (file) => {
    const page = html(file);
    const start = page.indexOf('id="season"');
    return page.slice(start, page.indexOf('</table>', start));
  };
  for (const file of ['monday-night-smashball/index.html', 'monday-night-smashball/melee.html', 'monday-night-smashball/sf6.html', 'monday-night-smashball/rivals.html', 'ub-smash-royale/index.html', 'ub-smash-royale/offline.html', 'ub-smash-royale/on-weeks.html', 'ub-smash-royale/melee.html']) {
    const card = seasonOf(file);
    const months = [...card.matchAll(/<tr><td>([A-Z][a-z]+)<\/td><td>(?:<button[^>]*>)?(\d+)(?:<\/button>)?<\/td><td>([\d.]+)<\/td><td[^>]*>(\d+)<\/td>/g)].map((m) => ({ name: m[1], events: Number(m[2]), shown: m[3], total: Number(m[4]) }));
    assert.ok(months.length > 0, file);
    for (const m of months) {
      assert.match(m.shown, /^\d+\.\d$/, `${file} ${m.name}`);
      assert.ok(Math.abs(Number(m.shown) - m.total / m.events) <= 0.0501, `${file} ${m.name}`);
    }
    const exact = months.map((m) => m.total / m.events);
    const named = (label) => card.match(new RegExp(`${label}[^:]*: <b>([^<]+)</b>`))[1];
    for (const [label, value] of [['Quietest', Math.min(...exact)], ['Biggest', Math.max(...exact)]]) {
      for (const m of months) assert.equal(named(label).includes(m.name), m.total / m.events === value, `${file} ${label} ${m.name}`);
    }
  }
  // the two the rounding used to tie, and one that really is
  assert.match(seasonOf('monday-night-smashball/melee.html'), /Biggest month: <b>May<\/b>, 9\.4 average over 5 events\. Quietest month with an event: <b>December<\/b>, 5\.0 over 1\./);
  assert.match(seasonOf('monday-night-smashball/sf6.html'), /Quietest months with an event: <b>February and August<\/b>, 4\.0 over 1 and 1\./);
});

test('the largest crowd names every night level with it', () => {
  // whichever pages have one, the popup holds that date's tournaments and the card names them
  for (const file of ['monday-night-smashball/index.html', 'monday-night-smashball/melee.html', 'ub-smash-royale/index.html', 'ub-smash-royale/melee.html', 'ub-smash-royale/royale-off-weeks.html']) {
    const page = html(file);
    const start = page.indexOf('id="crowds"');
    const card = page.slice(start, page.indexOf('</table>', start));
    const value = Number(card.match(/Largest Attendance: (\d+)/)[1]);
    const rows = [...card.matchAll(/<td>(\d+)<\/td><td>[\d-]+<\/td><td>.*?<\/td><td>(?:<button[^>]*>)?(\d+)/g)].map((m) => Number(m[2]));
    const level = rows.filter((n) => n === value).length;
    const links = card.slice(0, card.indexOf('<h3>Top 10 crowds')).match(/<p><a href=/g) ?? [];
    assert.equal(links.length, level, file);
    assert.ok(popups(page)['metric:attendance'].links.length >= level, file);
  }
});

test('a list of the top crowds or pairs keeps everyone level with its last row', () => {
  for (const file of ['monday-night-smashball/index.html', 'ub-smash-royale/index.html', 'ub-smash-royale/melee.html']) {
    const page = html(file);
    const start = page.indexOf('id="crowds"');
    const table = page.slice(start, page.indexOf('</table>', start));
    const shown = [...table.matchAll(/<td>(\d+)<\/td><td>[\d-]+<\/td><td>.*?<\/td><td>(?:<button[^>]*>)?(\d+)/g)].map((m) => Number(m[2]));
    assert.ok(shown.length >= 10, file);
    const all = popups(page);
    assert.ok(all, file);
    if (shown.length > 10) {
      assert.match(table, /Top 10 crowds, with ties/, file);
      assert.ok(shown.slice(10).every((n) => n === shown[9]), file);
    }
  }
});

test('a NASB draw names everyone, and the biggest bracket popup has every one that size', () => {
  const rows = [
    { eventId: 1, entrants: 8, tournamentId: 1, startAt: 10 }, { eventId: 2, entrants: 8, tournamentId: 2, startAt: 20 }, { eventId: 3, entrants: 4, tournamentId: 3, startAt: 30 },
  ];
  const standing = (id, placement) => ({ placement, name: `P${id}`, players: [{ id, tag: `P${id}` }] });
  const stats = nasbStats(rows, [{ eventId: 1, standings: [standing(1, 1), standing(2, 2)] }, { eventId: 2, standings: [standing(2, 1), standing(1, 2)] }, { eventId: 3, standings: [standing(3, 2)] }], (id) => id);
  assert.deepEqual(stats.leaders.map((p) => p.tag), ['P1', 'P2']);
  assert.equal(stats.biggest.entrants, 8);
  assert.equal(stats.biggestTied.length, 2);
  assert.deepEqual(nasbStats(rows, [], (id) => id).leaders, []);
});

test('two cities level at the top both read as the biggest', () => {
  const many = (n, city, state) => Array.from({ length: n }, () => ({ city, state, country: 'United States' }));
  const { html: card, info } = playerMap(placeTotals([...many(4, 'Buffalo', 'NY'), ...many(4, 'Rochester', 'NY')]));
  assert.match(card, /<span>Biggest city<\/span><b>(Buffalo, Rochester|Rochester, Buffalo)<\/b>/);
  assert.match(info['map:biggest'].title, /Buffalo, NY/);
  assert.match(info['map:biggest'].title, /Rochester, NY/);
});

test('the hub reads ties the same way', async () => {
  const { largestDates, mostWins } = await import('../web/stats.js');
  const players = [{ tag: 'A', totalWins: 5 }, { tag: 'B', totalWins: 5 }, { tag: 'C', totalWins: 1 }, { tag: 'D', totalWins: 0 }];
  assert.deepEqual(mostWins(players).map((p) => p.tag), ['A', 'B']);
  assert.deepEqual(mostWins([{ tag: 'D', totalWins: 0 }]), []);
  const { best, dates } = largestDates([{ largest: { numAttendees: 9 }, largestDates: ['x'] }, { largest: { attendees: 9 }, largestDates: ['y', 'z'] }, { largest: { numAttendees: 2 }, largestDates: ['w'] }, { largest: null }]);
  assert.equal(best, 9);
  assert.deepEqual([...dates].sort(), ['x', 'y', 'z']);
  assert.equal(largestDates([]).best, 0);
  const app = readFileSync('web/app.js', 'utf8');
  assert.match(app, /tiedNames\(champs\.map/);
  assert.match(app, /'most-wins'/);
});
