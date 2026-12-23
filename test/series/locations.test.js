// where players are from: only ever a place and how many, with small places rolled up so nobody can be picked out
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { backfillLocations, locationPlan } from '../../series/backfill/locations.mjs';
import { LOCATIONS_FILE, MIN_PEOPLE, placeTotals, seriesPlaces } from '../../series/stats/locations.mjs';
import { BUILT, cardOf, MNSB, readPage, UB } from '../helpers/built-pages.js';
import { putFiles, tempFolder } from '../helpers/temp-folder.js';

const at = (city, state, country = 'United States') => ({ city, state, country });
const many = (n, place) => Array.from({ length: n }, () => place);
const pinOf = (totals, name) => totals.pins.find((pin) => pin.name === name)?.count;

test('a city with enough people gets a pin, and a smaller one counts toward its region, then its state', () => {
  const totals = placeTotals([
    ...many(5, at('Buffalo', 'NY')),
    at('Hamburg', 'NY'), at('Akron', 'NY'), at('Depew', 'NY'),
    ...many(2, at('Albany', 'NY')), at('Corning', 'NY'),
    ...many(2, at('Merrick', 'NY')), at('Babylon', 'NY'),
  ]);
  assert.equal(pinOf(totals, 'Buffalo, NY'), 5);
  assert.equal(pinOf(totals, 'Western NY'), 3);
  assert.equal(pinOf(totals, 'Long Island'), 3);
  assert.equal(pinOf(totals, 'Rest of New York'), 3);
  assert.equal(pinOf(totals, 'Hamburg, NY'), undefined);
  // a state with its own city pins still just says its name, and new york with none isn't the rest of anything
  const states = placeTotals([...many(3, at('Chicago', 'IL')), ...many(3, at('Peoria', 'IL')), ...many(3, at('Corning', 'NY'))]);
  assert.deepEqual([pinOf(states, 'Chicago, IL'), pinOf(states, 'Illinois'), pinOf(states, 'New York')], [3, 3, 3]);
  assert.ok(totals.pins.concat(states.pins).every((pin) => !pin.name.startsWith('Elsewhere')));
  assert.equal(totals.onMap, 14);
  assert.equal(totals.cities, 1);
});

test('a city or state under 3 people never shows alone, and a whole country always shows', () => {
  const totals = placeTotals([
    at('Toledo', 'OH'), at('Dayton', 'OH'),
    at('Lansing', 'MI'),
    at('Halifax', 'NS', 'Canada'),
    { country: 'France' }, { country: 'France' },
    { city: 'Tokyo', country: 'Japan' },
    ...many(MIN_PEOPLE, at('Ottawa', 'ON', 'Canada')),
  ]);
  assert.deepEqual(
    totals.pins.map((pin) => [pin.name, pin.count, pin.area]),
    [['Ottawa, ON', 3, 'ca'], ['France', 2, 'world'], ['Canada', 1, 'ca'], ['Japan', 1, 'world']],
  );
  // ohio's two and michigan's one
  assert.equal(totals.tooThin, 3);
  assert.ok(totals.pins.every((pin) => pin.level === 'country' || pin.count >= MIN_PEOPLE));
  assert.deepEqual(
    totals.countryList.map((each) => [each.name, each.count]),
    [['Canada', 4], ['United States', 3], ['France', 2], ['Japan', 1]],
  );
  assert.deepEqual([totals.stateList, totals.fewStates], [[], 2]);
  // the map has no spot for this one, so it counts as too thin instead of a broken pin
  const unknown = placeTotals(many(3, { country: 'Atlantis' }));
  assert.deepEqual([unknown.tooThin, unknown.pins], [3, []]);
});

test('what people type folds together, and a place the table has never seen counts toward its state', () => {
  const totals = placeTotals([
    at('Buffalo', 'NY'), at('buffalo', 'NY'), at('BUFFALO', 'NY'), at('Buffall', 'NY'), at(' Buffalo/LI ', 'NY'),
    at('NYC', 'NY'), at('New york', 'NY'), at('New York City', 'NY'),
    ...many(3, at('Nowhereville', 'TX')),
  ]);
  assert.equal(pinOf(totals, 'Buffalo, NY'), 5);
  assert.equal(pinOf(totals, 'New York, NY'), 3);
  assert.equal(pinOf(totals, 'Texas'), 3);
});

test('no location, and only saying the US, count as no location; the stats still count what was seen', () => {
  const totals = placeTotals([
    null,
    {},
    { country: 'United States' },
    ...many(3, { state: 'OH', country: 'United States' }),
    ...many(3, { country: 'Mexico' }),
  ]);
  assert.equal(totals.total, 9);
  assert.equal(totals.noPlace, 3);
  assert.equal(pinOf(totals, 'Ohio'), 3);
  assert.equal(pinOf(totals, 'Mexico'), 3);
  assert.deepEqual([totals.states, totals.countries], [1, 2]);
});

const BUFFALO = at('Buffalo', 'NY');

test('merged accounts count once, under the account played on most, and a person with no location is still counted', (t) => {
  const row = (eventId, ...ids) => ({ eventId, entrants: ids.map((id) => ({ name: `p${id}`, players: [{ id, tag: `p${id}` }] })) });
  const root = tempFolder(t, {
    'research/one/attendance-ultimate.json': [row(1, 10, 20, 30, 40, 50), row(2, 10, 20, 30), row(3, 11)],
    [LOCATIONS_FILE]: { 10: BUFFALO, 11: at('Seattle', 'WA'), 20: BUFFALO, 30: BUFFALO, 40: { at: 1 } },
  });
  const dir = path.join(root, 'research/one'), people = { folded: new Map([['11', '10']]) };
  const totals = seriesPlaces(dir, { root, people });
  assert.deepEqual(totals.pins.map((pin) => [pin.name, pin.count]), [['Buffalo, NY', 3]]);
  // 40 has nothing listed and 50 is a guest with no saved answer
  assert.deepEqual([totals.total, totals.noPlace], [5, 2]);
  // a view counts only its own people, and the minimum holds on each view
  const view = seriesPlaces(dir, { root, people, only: ['10', '20', 50] });
  assert.deepEqual([view.total, view.pins.length, view.tooThin, view.noPlace], [3, 0, 2, 1]);
  assert.equal(seriesPlaces(dir, { root: dir, people }), null);
});

test('new accounts get asked about right away, and old answers only go out to fill a request of 50, oldest first', async (t) => {
  const now = 2_000_000_000, day = 86400;
  const ids = Array.from({ length: 150 }, (_, i) => String(i + 1));
  const daysOld = (id) => {
    if (id <= 10) return 120;
    return id <= 60 ? 100 : 10;
  };
  const root = tempFolder(t, {
    'series/series.json': { one: { researchDir: 'research/one' } },
    'series/player-aliases.json': {},
    'research/one/player-slugs.json': { ...Object.fromEntries(ids.map((id) => [id, `user/${id}`])), 151: null },
    'research/one/attendance-ultimate.json': [
      { eventId: 1, entrants: [...ids, '151'].map((id) => ({ name: id, players: [{ id, tag: id }] })) },
    ],
    [LOCATIONS_FILE]: Object.fromEntries(ids.slice(0, 147).map((id) => [id, { at: now - daysOld(Number(id)) * day }])),
  });
  const plan = locationPlan(root, now);
  // a guest has nothing to ask about, the new ones go first, and the oldest fill the rest of their request
  assert.equal(plan.accounts.length, 150);
  assert.deepEqual(plan.due, ['148', '149', '150', ...ids.slice(0, 47)]);
  assert.equal(plan.batches, 1);
  const asked = [];
  const api = {
    aliases: (group) => group.map((id) => `p${id}: player`).join(' '),
    query: async (text) => {
      const group = [...text.matchAll(/p(\d+):/g)].map(([, id]) => id);
      asked.push(group.length);
      return Object.fromEntries(group.map((id) => [`p${id}`, { id, user: { location: BUFFALO } }]));
    },
  };
  assert.deepEqual(await backfillLocations(root, { api, now }), { checked: 50 });
  // 13 old answers left can't fill a request, so they wait, and nothing asked about this run comes up again
  assert.deepEqual(locationPlan(root, now).due, []);
  // once 50 are old, they go out together
  assert.deepEqual(locationPlan(root, now + 85 * day).due, ids.slice(47, 97));
  // a run with a bigger backlog still sends at most 50 an ask
  putFiles(root, { [LOCATIONS_FILE]: {} });
  await backfillLocations(root, { api, now });
  assert.deepEqual(asked, [50, 50, 50, 50]);
});

test('per-player locations stay out of git, and every built page maps its own people with nobody alone in a town', (t) => {
  assert.match(readFileSync('.gitignore', 'utf8'), /^series\/data\/player-locations\.json\r?$/m);
  if (!existsSync('series/data/player-locations.json')) return t.skip('this checkout has no saved locations');
  for (const site of [UB, MNSB]) {
    const maps = new Set();
    for (const file of BUILT.filter((each) => each.startsWith(`${site}/`))) {
      const card = cardOf(readPage(file), 'map');
      assert.match(card, /<h2>Where players are from<\/h2>/, file);
      assert.doesNotMatch(card, /start\.gg\/user/, file);
      const [, data] = card.match(/\(document, window, (\{"pins".*)\);/) ?? [];
      if (!data) {
        assert.match(card, /Nobody at these events/, file);
        continue;
      }
      const { pins } = JSON.parse(data);
      maps.add(JSON.stringify(pins));
      for (const pin of pins) {
        assert.deepEqual(Object.keys(pin).sort(), ['area', 'count', 'lat', 'level', 'lng', 'name'], file);
        assert.ok(pin.level === 'country' || pin.count >= MIN_PEOPLE, `${file} ${pin.name}`);
      }
      const attendance = readPage(file).match(/<span class="navhead">Attendance<\/span>([\s\S]*?)(?:<span|<\/nav>)/)[1];
      const cards = [...attendance.matchAll(/href="#([^"]+)"/g)].map(([, id]) => id);
      // right under the chart on a page with the whole section, which seasonality closes
      if (cards.includes('att')) assert.deepEqual([...cards.slice(0, 2), cards.at(-1)], ['att', 'map', 'season'], file);
      else assert.ok(cards.includes('map'), file);
    }
    assert.ok(maps.size > 1, `${site} maps change with the options`);
    assert.equal(existsSync(`${site}/data/player-locations.json`), false);
  }
});
