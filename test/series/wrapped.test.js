// Wrapped, the small recap of a year that only shows from december 16 through january 10
import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveCard, inSeason, thisYearCard, wrapUp } from '../../series/page/cards/wrapped.mjs';
import { esc } from '../../series/page/page.mjs';
import { BUILT, cardIdsOf, cardOf, numberIn, popupsOf, readPage, sectionsOf, textOf, tilesOf } from '../helpers/built-pages.js';

const WEEK = 7 * 86400;
const TAGS = { 1: 'Ana', 2: 'Bo', 3: '<b>Cy</b>', 4: 'Di' };
const person = (id) => ({ id: String(id), tag: TAGS[id] });
const entrant = (id, placement) => ({ name: TAGS[id], placement, players: [person(id)] });

// events a week apart from each year's february on, or from `start`. order is who placed where, and every pair on it plays `rounds` sets
function seriesOf(years) {
  const nights = [], mainStandings = [], attendanceRows = [], charRows = [];
  for (const [year, { orders, rounds = 10, characters = [], start = Date.UTC(year, 1, 1, 23) / 1000 }] of Object.entries(years)) orders.forEach((order, week) => {
    const startAt = start + week * WEEK;
    const night = { eventId: nights.length + 1, name: `Night ${year} ${week}`, slug: `tournament/${year}-${week}`, startAt };
    const pairs = order.flatMap((winner, i) => order.slice(i + 1).map((loser) => [person(winner), person(loser)]));
    nights.push({ ...night, attendees: order.length });
    mainStandings.push({ ...night, eventName: 'Singles', standings: order.map((id, i) => entrant(id, i + 1)) });
    attendanceRows.push({ ...night, entrants: order.map((id) => entrant(id)) });
    charRows.push({
      ...night,
      sets: Array.from({ length: rounds }, () => pairs).flat().map(([w, l]) => ({ wPlayers: [w], lPlayers: [l], dq: false, startAt })),
      games: characters.flatMap(([wChar, lChar, games]) => Array.from({ length: games }, () => (
        { wChar, lChar, wPlayers: [person(order[0])], lPlayers: [person(order[1])] }))),
    });
  });
  const popups = new Map();
  const addPopup = (key, popup) => popups.set(key, popup);
  const opensNew = (key, value, popup) => {
    addPopup(key, popup);
    return `<a data-k="${key}">${value}</a>`;
  };
  const page = {
    game: 'Ultimate', cfg: { short: 'S & T' }, nights, mainStandings, attendanceRows, charRows, tournaments: nights, popups, addPopup, opensNew,
    calendarYears: Object.entries(years).map(([key, { orders }]) => ({ key, avgAtt: Math.round(orders.flat().length / orders.length) })),
    startAtOf: (row) => row.startAt, tagOf: (id, tag) => tag, personLink: (id, tag) => esc(tag), resultLink: (row) => ({ n: row.name }),
    opensPeople: (key, value, title, ids) => opensNew(key, value, { title, items: ids }),
  };
  page.wrapped = wrapUp(page);
  return page;
}
const weeks = (count, order) => Array(count).fill(order);
const bodyOf = (page, year) => page.wrapped.find((each) => each.year === year)?.html;

test('each year gets its own numbers and winners, newest first', () => {
  const page = seriesOf({
    2024: { orders: weeks(8, [1, 2]), rounds: 20 },
    2025: { orders: [...weeks(6, [2, 1, 3]), ...weeks(3, [1, 2])] },
    2026: { orders: weeks(8, [1, 2, 4]) },
  });
  assert.deepEqual(page.wrapped.map(({ year }) => year), [2026, 2025, 2024]);
  // 6 nights of 3 pairs and 3 of 1, ten sets each
  assert.match(textOf(bodyOf(page, 2025)), /^9 events · ~3 players · 1 first-timer · 210 Ultimate sets · 3 people per event, 1 more than 2024 /);
  assert.match(textOf(bodyOf(page, 2026)), /3 people per event, the same as 2025/);
  const values = Object.entries(tilesOf(bodyOf(page, 2025))).map(([label, { value }]) => [label, value]);
  assert.deepEqual(Object.fromEntries(values), {
    Champion: 'Bo (6 wins)', 'Most events': 'Ana, Bo (9 events)', 'Best newcomer': '&lt;b&gt;Cy&lt;/b&gt; (6 top 8s)',
    'Biggest rivalry': 'Bo vs. Ana (90 sets)', 'Most sets played': 'Bo, Ana (150 sets)', 'Longest win streak': 'Bo (6 wins)',
    'Biggest event': '6 tied (3 people)',
  });
  assert.deepEqual(page.popups.get('wr:2025:Biggest rivalry').items, [
    'Bo 60–30 Ana · 90 sets', 'Bo 60–0 &lt;b&gt;Cy&lt;/b&gt; · 60 sets', 'Ana 60–0 &lt;b&gt;Cy&lt;/b&gt; · 60 sets',
  ]);
  assert.equal(page.popups.get('wr:2025:events').links.length, 9);
});

test('nobody is new in a series\' first year, and fewer people than the year before says so', () => {
  const page = seriesOf({ 2024: { orders: weeks(8, [1, 2, 3]) }, 2025: { orders: weeks(10, [1, 2]) } });
  assert.doesNotMatch(bodyOf(page, 2024), /first-timer|Best newcomer|than \d{4}/);
  assert.match(bodyOf(page, 2025), /2 people per event, 1 fewer than 2024/);
  // and nobody new turned up the second year either
  assert.doesNotMatch(bodyOf(page, 2025), /first-timer|Best newcomer/);
});

test('a year without much in it gets nothing, and neither do the short pages', () => {
  const years = { 2024: { orders: weeks(7, [1, 2]), rounds: 50 }, 2025: { orders: weeks(12, [1, 2]), rounds: 8 } };
  const page = seriesOf({ ...years, 2026: { orders: weeks(8, [1, 2]), rounds: 13 } });
  assert.deepEqual(page.wrapped.map(({ year }) => year), [2026]);
  assert.deepEqual(wrapUp({ ...page, slim: true }), []);
  assert.ok(!archiveCard(seriesOf(years)));
});

test('a year\'s character needs enough games reported, and random isn\'t one', () => {
  const picks = (games) => seriesOf({ 2026: { orders: weeks(10, [1, 2]), characters: [['Fox', 'Falco', games], ['Random Character', 'Falco', games]] } });
  assert.equal(tilesOf(bodyOf(picks(10), 2026))['Top character'].value, 'Falco (200 games)');
  assert.equal(tilesOf(bodyOf(picks(1), 2026))['Top character'], undefined);
});

test('a new event changes the recap through december 31 in Buffalo, and one after that doesn\'t', () => {
  // the 9th is 11 pm on new year's eve in Buffalo, already 2027 in utc
  const start = Date.UTC(2027, 0, 1, 4) / 1000 - 8 * WEEK;
  const after = (played) => {
    const page = seriesOf({ 2026: { orders: weeks(played, [1, 2]), rounds: 20, start } });
    return [page.wrapped.length, textOf(bodyOf(page, 2026)).match(/^\d+ events/)[0], tilesOf(bodyOf(page, 2026)).Champion.value];
  };
  assert.deepEqual([8, 9, 10].map(after), [[1, '8 events', 'Ana (8 wins)'], [1, '9 events', 'Ana (9 wins)'], [1, '9 events', 'Ana (9 wins)']]);
});

test('the top only has the year ending, and the archive has them all', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2025, 11, 20) });
  const page = seriesOf({ 2024: { orders: weeks(8, [1, 2]), rounds: 20 }, 2025: { orders: weeks(12, [1, 2]) } });
  assert.match(thisYearCard(page), /<h2>S &amp; T 2025 Wrapped/);
  assert.ok(thisYearCard(page).includes(bodyOf(page, 2025)) && !thisYearCard(page).includes('2024 Wrapped'));
  assert.deepEqual([...archiveCard(page).html.matchAll(/<h3>(\d+)/g)].map(([, year]) => year), ['2025', '2024']);
  // a page built on january 10 still opens with 2025, under the dates it already had. the 11th starts the next year
  const inDecember = thisYearCard(page);
  t.mock.timers.setTime(Date.UTC(2026, 0, 11, 4, 59));
  assert.equal(thisYearCard(page), inDecember);
  t.mock.timers.setTime(Date.UTC(2026, 0, 11, 5));
  assert.equal(thisYearCard(page), '');
});

test('the season is december 16 through january 10 in Buffalo', () => {
  const [, from, until] = inSeason('', 2026).match(/hidden data-from="(\d+)" data-until="(\d+)"/);
  const inBuffalo = (at) => new Date(at * 1000).toLocaleString('en-US', { timeZone: 'America/New_York' });
  assert.deepEqual([from, until].map(inBuffalo), ['12/16/2026, 12:00:00 AM', '1/11/2027, 12:00:00 AM']);
});

test('a built page keeps Wrapped hidden, right before About, with each year\'s events in its list', () => {
  const withOne = BUILT.filter((file) => cardOf(readPage(file), 'wrapped'));
  assert.ok(withOne.length > 1);
  for (const file of BUILT) {
    const page = readPage(file);
    if (/nasb|one-offs/.test(file)) assert.doesNotMatch(page, /class="seasonal"|"wr:/, file);
    assert.equal(sectionsOf(page).includes('Wrapped'), withOne.includes(file), file);
  }
  for (const file of withOne) {
    const page = readPage(file), popups = popupsOf(page);
    assert.deepEqual(sectionsOf(page).slice(-2), ['Wrapped', 'About'], file);
    assert.equal(cardIdsOf(page).at(-2), 'wrapped', file);
    // the menu's link and the section, and this year's at the top when it has enough
    const parts = [...page.matchAll(/<div class="seasonal"( hidden data-from="\d+" data-until="\d+")?>/g)];
    assert.ok([2, 3].includes(parts.length) && parts.every(([, dates]) => dates), file);
    for (const [, year, body] of cardOf(page, 'wrapped').matchAll(/<h3>(\d+)<\/h3>([\s\S]*?)(?=<h3>|$)/g)) {
      const events = popups[`wr:${year}:events`].links;
      assert.equal(events.length, numberIn(body.match(/>([\d,]+) events?</)[1]), `${file} ${year}`);
      assert.ok(events.every(({ d }) => d.startsWith(`<b>${year}</b>`)), `${file} ${year}`);
      for (const { key } of Object.values(tilesOf(body))) assert.ok(popups[key].items.length, `${file} ${key}`);
    }
  }
});
