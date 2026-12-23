// UB's page comes in a view for each set of options, so these check which nights each one counts
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { VIEWER } from '../../series/configs.mjs';
import {
  cardIdsOf, cardOf, numberIn, popupsOf, readPage, readSaved, rowsOf, sectionsOf, textOf, tilesOf, UB, UB_PAGES,
} from '../helpers/built-pages.js';

const { views, viewAxes } = VIEWER['ub-smash-royale'];
const pageOf = (view) => readPage(`${UB}/${view}.html`);
const nightsOf = (view) => rowsOf(pageOf(view), 'all-tbl').map((cells) => cells.join(' '));
const nightIn = (rows, name) => rows.find((row) => row.includes(`>${name}</a>`));
// a page without the card, or the words on it
const wordsOf = (view, id) => {
  const card = cardOf(pageOf(view), id);
  return card && textOf(card.replace(/<(script|style)[\s\S]*?<\/\1>/g, ''));
};

test('every view is built, into a data folder of its own', () => {
  assert.deepEqual(UB_PAGES.map((file) => file.split('/').at(-1)).sort(), views.map((view) => view.file).sort());
  // royale.html writes the ones the hub reads, straight into data/
  const folders = readdirSync(`${UB}/data`, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  assert.equal(folders.length, views.length - 1);
});

test('an option on any view changes that one and keeps the others', () => {
  const byFile = new Map(views.map((view) => [view.file, view]));
  for (const view of views) {
    const box = readPage(`${UB}/${view.file}`).split('id="viewswitch"')[1].split('class="viewtiles"')[0];
    const [rows, axes] = [box.split('class="viewrow"').slice(1), Object.keys(viewAxes).filter((axis) => view[axis] !== undefined)];
    assert.equal(rows.length, axes.length, view.file);
    for (const [i, axis] of axes.entries()) {
      assert.match(rows[i], new RegExp(`aria-current="page">${viewAxes[axis].options[view[axis]].label}<`), view.file);
      const targets = [...rows[i].matchAll(/<a href="([^"]+)">([^<]+)/g)];
      assert.equal(targets.length, Object.keys(viewAxes[axis].options).length - 1, `${view.file} ${axis}`);
      for (const [, file, label] of targets) {
        const target = byFile.get(file);
        assert.equal(viewAxes[axis].options[target[axis]].label, label, `${view.file} ${axis}`);
        const changed = axes.filter((other) => other !== axis && target[other] !== undefined && target[other] !== view[other]);
        assert.deepEqual(changed, [], `${view.file} to ${file}`);
      }
    }
  }
});

test('changing the options changes every card about the nights, winners and characters included', () => {
  const changed = ['att', 'winners', 'form', 'upsets', 'rivals', 'attended', 'characters', 'all'];
  const pairs = {
    'index on-weeks': [...changed, 'location', 'runs', 'season', 'returns', 'churn', 'redemption'], 'offline offline-on-weeks': changed,
    'index offline': [...changed, 'location', 'returns'], 'index online': changed, 'offline online': [...changed, 'season'],
    'index royale': [...changed, 'crowds'], 'on-weeks royale-on-weeks': [...changed, 'crowds'],
  };
  for (const [pair, cards] of Object.entries(pairs)) {
    const [a, b] = pair.split(' ');
    assert.deepEqual(cards.filter((id) => wordsOf(a, id) === wordsOf(b, id)), [], pair);
  }
});

test('on weeks and off weeks add up to both', () => {
  for (const both of ['index', 'offline', 'royale']) {
    const [all, on, off] = ['', 'on-weeks', 'off-weeks'].map((half) => {
      const tiles = tilesOf(pageOf([both === 'index' ? '' : both, half].filter(Boolean).join('-') || 'index'));
      const count = (...labels) => numberIn(labels.map((label) => tiles[label]).find(Boolean).value);
      return {
        events: count('Events held', 'Events'), players: count('Unique lifetime players'), sets: count('Sets played', 'Sets'),
        largest: count('Largest Attendance'), wins: Number(tiles['Most wins'].value.match(/\((\d+)\)/)[1]),
      };
    });
    // the home page's numbers have Melee-only events and Misc. Events on top of these
    const more = both === 'index' ? 1 : 0;
    assert.ok(all.sets - on.sets - off.sets >= more && (more || all.sets === on.sets + off.sets), `${both} sets`);
    assert.ok(more || all.events <= on.events + off.events, `${both} events`);
    assert.ok(all.players > Math.max(on.players, off.players) && (more || all.players <= on.players + off.players), `${both} players`);
    assert.equal(all.largest, Math.max(on.largest, off.largest), both);
    // sets and most wins once stood still when off weeks came in
    for (const key of ['events', 'players', 'sets', 'wins']) assert.ok(all[key] > on[key], `${both} ${key}`);
  }
});

test('the running totals finish on the numbers at the top of the page', () => {
  let checked = 0;
  for (const file of UB_PAGES) {
    const tally = readPage(file).split('id="runs-tally"')[1]?.split('</dl>')[0];
    if (!tally) continue;
    checked++;
    const counts = Object.fromEntries(
      [...tally.matchAll(/<dt>([^<]+)<\/dt><dd data-stat="[^"]+">([^<]*)</g)].map(([, label, value]) => [label, value]),
    );
    const tiles = tilesOf(readPage(file));
    const shown = (...labels) => labels.map((label) => tiles[label]).find(Boolean)?.value;
    assert.equal(counts.Events, shown('Events held', 'Events'), file);
    assert.equal(counts['Unique lifetime players'], shown('Unique lifetime players'), file);
    assert.equal(counts['Recorded sets'], shown('Sets played', 'Sets'), file);
    if (tiles['Brackets run']) assert.deepEqual([counts.Brackets, counts['Games played']], [shown('Brackets run'), shown('Games played')]);
  }
  assert.ok(checked >= 8, 'most views have running totals');
});

test('all of UB Smash has the nights from both sides of the rename, off weeks marked and their format named', () => {
  const saved = readSaved('ub-smash-royale/pre-rebrand/nights.json');
  assert.ok(saved.every((night) => ['on', 'off'].includes(night.week) && night.why && night.date < '2023-09-06'));
  const [every, onWeeks, royale] = ['index', 'on-weeks', 'royale'].map(nightsOf);
  for (const rows of [every, onWeeks]) {
    assert.ok(nightIn(rows, 'UB Smash Ultimate Singles Spring 2020 #1'));
    assert.ok(nightIn(rows, 'Smash Royale #1 - UB Smash Club'));
    // nights of nothing but melee have their own page
    assert.equal(nightIn(rows, 'UB Playing Melee #0'), undefined);
  }
  for (const name of ['UB Smash Club #22 - Anything Goes', 'UB Smash Club Off Week #1 - Fall 2023']) {
    assert.match(nightIn(every, name), /off week/);
    assert.equal(nightIn(onWeeks, name), undefined);
  }
  assert.match(nightIn(every, 'UB Smash Club #20 (Offline)'), /Ultimate Squad Strike/);
  assert.ok(!onWeeks.some((row) => row.includes('off week')));
  assert.equal(nightIn(royale, 'UB Smash Ultimate Singles Spring 2020 #1'), undefined);
  assert.ok(nightIn(royale, 'Battle for the Buffalo - UB Smash Club'));
});

test('online has every online night, going by start.gg\'s flag and not the name, casual ones included', () => {
  const [offline, online, every] = ['offline', 'online', 'index'].map(nightsOf);
  const casual = ['UB Esports Welcome Week', 'Lambda Theta Phi Smash Tournament!'];
  for (const name of casual) {
    assert.match(nightIn(online, name), />one-off</);
    assert.doesNotMatch(nightIn(online, name), />(on|off) week</);
    assert.equal(nightIn(every, name), undefined);
  }
  assert.equal(online.length + offline.length, every.length + casual.length);
  // its page calls it an online tournament, whatever its name says
  for (const name of ['UB Smash Offline #1', 'UB Smash Ultimate Singles ONLINE #1']) {
    assert.ok(nightIn(online, name), name);
    assert.equal(nightIn(offline, name), undefined, name);
    assert.match(nightIn(every, name), />online</, name);
  }
  assert.ok(nightIn(offline, 'Smash Royale #1 - UB Smash Club'));
});

test('melee has the numbered royales and the melee-only nights together, and no Ultimate cards', () => {
  const nights = nightsOf('melee');
  for (const name of ['UB Playing Melee #0', 'Midweek Melee at UB #2', 'SMASH ROYALE #48']) assert.ok(nightIn(nights, name), name);
  assert.equal(nightIn(nights, 'Smash Royale #1 - UB Smash Club'), undefined);
  assert.doesNotMatch(nights.join(' '), />(on|off) week</);
  assert.match(wordsOf('melee', 'winners'), /Most Melee wins/);
  for (const id of ['cross', 'redemption']) assert.equal(wordsOf('melee', id), null, id);
});

test('the one-offs stay out of every other view but online, and are neither an on week nor an off week', () => {
  const oneOffs = readSaved('ub-smash-royale/one-offs/nights.json');
  const nights = nightsOf('one-offs');
  for (const { name, week } of oneOffs) {
    assert.equal(week, 'oneoff', name);
    assert.doesNotMatch(nightIn(nights, name), />(on|off) week</, name);
    for (const { file } of views.filter((view) => view.listNote && !/^(one-offs|online)/.test(view.file))) {
      assert.equal(nightIn(nightsOf(file.replace('.html', '')), name), undefined, `${name} on ${file}`);
    }
  }
});

test('the one-offs and NASB pages keep to their few numbers and lists', () => {
  // the map's locations are gitignored, so a checkout without them has none
  const mapped = existsSync('series/data/player-locations.json');
  const cards = (...ids) => ids.filter((id) => id !== 'map' || mapped);
  assert.deepEqual(cardIdsOf(pageOf('one-offs')).sort(), cards('about', 'all', 'map', 'recent').sort());
  assert.deepEqual(cardIdsOf(pageOf('nasb')).sort(), cards('about', 'map', 'misc-brackets', 'nasb-stats').sort());
  assert.deepEqual(sectionsOf(pageOf('nasb')), ['NASB brackets', ...(mapped ? ['Attendance'] : []), 'About']);
  const tiles = ['Brackets played', 'Unique players', 'Entries', 'Most wins', 'Biggest bracket', 'Dates'];
  assert.deepEqual(Object.keys(tilesOf(pageOf('nasb').split('class="viewnote"')[0])), tiles);
  for (const { file } of views.filter((view) => view.file !== 'nasb.html')) {
    assert.doesNotMatch(readPage(`${UB}/${file}`), /id="misc-brackets"/, file);
  }
});

test('the runs table lists every Ultimate run before every Melee one, oldest first', () => {
  const runs = rowsOf(cardOf(pageOf('index'), 'runs'), '<table class=')
    .map((cells) => ({ name: textOf(cells[0]), first: textOf(cells[6]).replaceAll(' ', '') }));
  for (const name of ['UB Smash Offline', 'UB Smash Club', 'Smash Royale Series', 'UB Playing Melee', 'Midweek Melee at UB']) {
    assert.ok(runs.some((run) => run.name === name), name);
  }
  const isMelee = (run) => /melee/i.test(run.name);
  const [ultimate, melee] = [runs.filter((run) => !isMelee(run)), runs.filter(isMelee)];
  assert.deepEqual(runs, [...ultimate, ...melee]);
  for (const each of [ultimate, melee]) assert.deepEqual(each, each.toSorted((a, b) => a.first.localeCompare(b.first)));
});

test('a venue goes by its building, and opens the tournaments played there', () => {
  const words = wordsOf('index', 'location');
  for (const name of ['Clemens Hall', 'Norton Hall', 'Student Union', 'Online']) assert.ok(words.includes(name), name);
  assert.doesNotMatch(words, /UB campus|N\/A|45 Lee Rd|Founders Prom|Mary Talbert Way/);
  const popups = popupsOf(pageOf('index'));
  const venues = [...cardOf(pageOf('index'), 'location').matchAll(/data-k="(v:[^"]+)">(\d+)</g)];
  assert.ok(venues.length);
  for (const [, key, events] of venues) assert.ok(popups[key].links.length >= Number(events), key);
});

test('the README names every off-weeks page and says what its numbers count', () => {
  const context = {
    events: 12, numbered: 8, offweeks: 4, highest: () => 8, top: { name: 'Example night', attendees: 23, date: '2026-10-01' },
    ultEvents: 8, meleeEvents: 2, redemptionEvents: 3, totalSets: 40, totalGames: 80, charCount: 6, enteredCount: 31,
  };
  const readme = VIEWER['ub-smash-royale'].readme(context);
  for (const { file } of views.filter((view) => view.nights === 'off')) assert.ok(readme.includes(`\`${file}\``), file);
  for (const text of [readme, VIEWER['monday-night-smashball'].readme(context)]) {
    assert.match(text, /Unique lifetime players: ~31, a best guess/);
    assert.match(text, /Largest Attendance: Example night, 23 attendees, 2026-10-01/);
  }
});
