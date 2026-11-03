import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MIN_PEOPLE, placeTotals, seriesPlaces } from '../series/shared/locations.mjs';
import { playerMap } from '../series/shared/player-map.mjs';
import { backfillLocations, locationPlan } from '../series/backfill-locations.mjs';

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
  assert.deepEqual(totals.pins.map((pin) => [pin.name, pin.count, pin.area]), [['Ottawa, ON', 3, 'ca'], ['France', 2, 'world'], ['Canada', 1, 'ca'], ['Japan', 1, 'world']]);
  // ohio's two and michigan's one
  assert.equal(totals.tooThin, 3);
  assert.ok(totals.pins.every((pin) => pin.level === 'country' || pin.count >= MIN_PEOPLE));
  assert.deepEqual(totals.countryList.map((each) => [each.name, each.count]), [['Canada', 4], ['United States', 3], ['France', 2], ['Japan', 1]]);
  assert.deepEqual([totals.stateList, totals.fewStates], [[], 2]);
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
  const totals = placeTotals([null, {}, { country: 'United States' }, ...many(3, { state: 'OH', country: 'United States' }), ...many(3, { country: 'Mexico' })]);
  assert.equal(totals.total, 9);
  assert.equal(totals.noPlace, 3);
  assert.equal(pinOf(totals, 'Ohio'), 3);
  assert.equal(pinOf(totals, 'Mexico'), 3);
  assert.deepEqual([totals.states, totals.countries], [1, 2]);
});

test('merged accounts count once, under the account played on most, and a person with no location is still counted', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'series-locations-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'research', 'one');
  mkdirSync(dir, { recursive: true });
  mkdirSync(path.join(root, 'research_notes'));
  const row = (eventId, ...ids) => ({ eventId, entrants: ids.map((id) => ({ name: `p${id}`, players: [{ id, tag: `p${id}` }] })) });
  writeFileSync(path.join(dir, 'attendance-ultimate.json'), JSON.stringify([row(1, 10, 20, 30, 40, 50), row(2, 10, 20, 30), row(3, 11)]));
  writeFileSync(path.join(root, 'research_notes/player-locations.json'), JSON.stringify({
    10: { at: 1, city: 'Buffalo', state: 'NY', country: 'United States' }, 11: { at: 1, city: 'Seattle', state: 'WA', country: 'United States' },
    20: { at: 1, city: 'Buffalo', state: 'NY', country: 'United States' }, 30: { at: 1, city: 'Buffalo', state: 'NY', country: 'United States' }, 40: { at: 1 },
  }));
  const totals = seriesPlaces(dir, { root, people: { folded: new Map([['11', '10']]) } });
  assert.equal(totals.total, 5);
  assert.deepEqual(totals.pins.map((pin) => [pin.name, pin.count]), [['Buffalo, NY', 3]]);
  // 40 has nothing listed and 50 is a guest with no saved answer
  assert.equal(totals.noPlace, 2);
  assert.equal(seriesPlaces(path.join(root, 'research', 'none'), { root: path.join(root, 'research'), people: { folded: new Map() } }), null);
  // a view counts only its own people, and the minimum holds on each view
  const view = seriesPlaces(dir, { root, people: { folded: new Map([['11', '10']]) }, only: ['10', '20', 50] });
  assert.deepEqual([view.total, view.pins.length, view.tooThin, view.noPlace], [3, 0, 2, 1]);
});

test('new accounts get asked about right away, and old answers only go out to fill a request of 50, oldest first', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'series-location-checks-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (file, value) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), JSON.stringify(value));
  };
  const ids = Array.from({ length: 150 }, (_, i) => String(i + 1));
  write('series/series.json', { one: { researchDir: 'research/one' } });
  write('series/player-aliases.json', {});
  write('research/one/player-slugs.json', { ...Object.fromEntries(ids.map((id) => [id, `user/${id}`])), 151: null });
  write('research/one/attendance-ultimate.json', [{ eventId: 1, entrants: [...ids, '151'].map((id) => ({ name: id, players: [{ id, tag: id }] })) }]);
  const now = 2_000_000_000, day = 86400;
  // 1 to 10 are the oldest answers, 1 to 60 are over 90 days old, 148 to 150 have none yet, and the rest are recent
  write('research_notes/player-locations.json', Object.fromEntries(ids.slice(0, 147).map((id) => [id, { at: now - (Number(id) <= 10 ? 120 : Number(id) <= 60 ? 100 : 10) * day }])));
  const plan = locationPlan(root, now);
  // a guest has nothing to ask about, the new ones go first, and the oldest fill the rest of their request
  assert.equal(plan.accounts.length, 150);
  assert.deepEqual(plan.due, ['148', '149', '150', ...ids.slice(0, 47)]);
  assert.equal(plan.batches, 1);
  const asked = [];
  const api = {
    aliases: (group) => group.map((id) => `p${id}: player(id: ${id}) { id }`).join(' '),
    query: async (text) => {
      const group = [...text.matchAll(/p(\d+):/g)].map((m) => m[1]);
      asked.push(group.length);
      return Object.fromEntries(group.map((id) => [`p${id}`, { id, user: { location: { city: 'Buffalo', state: 'NY', country: 'United States' } } }]));
    },
  };
  assert.deepEqual(await backfillLocations(root, { api, now }), { checked: 50 });
  assert.deepEqual(asked, [50]);
  // 13 old answers left can't fill a request, so they wait, and nothing asked about this run comes up again
  assert.deepEqual(locationPlan(root, now).due, []);
  // once 50 are old, they go out together
  assert.deepEqual(locationPlan(root, now + 85 * day).due, ids.slice(47, 97));
  // a run with a bigger backlog still sends at most 50 an ask
  write('research_notes/player-locations.json', {});
  asked.length = 0;
  await backfillLocations(root, { api, now });
  assert.deepEqual(asked, [50, 50, 50]);
});

test('the card carries places and counts only, its stats open lists of the same, and it works with nothing to show', () => {
  const { html, info } = playerMap(placeTotals([...many(3, at('Buffalo', 'NY')), ...many(3, at('Rochester', 'NY')), { country: 'France' }]));
  for (const key of ['map:on', 'map:states', 'map:countries', 'map:biggest']) {
    assert.match(html, new RegExp(`class="viewtile clickable" data-k="${key}"`));
    assert.doesNotMatch(JSON.stringify(info[key]), /start\.gg\/|user\//);
  }
  // the owner took these two off on 2026-11-03
  assert.doesNotMatch(html, /Cities with a pin|No location listed/);
  assert.deepEqual(Object.keys(info).sort(), ['map:biggest', 'map:countries', 'map:on', 'map:states']);
  assert.deepEqual(info['map:countries'].items, ['United States · ~6', 'France · ~1']);
  assert.deepEqual(info['map:states'].items, ['New York · ~6']);
  // each part of the map has its color and a key to it, and nothing about who's there
  assert.match(html, /pmap-legend/);
  assert.match(html, /Western NY<\/span>/);
  assert.match(html, /Rest of New York<\/span>/);
  assert.match(html, /Other countries<\/span>/);
  assert.doesNotMatch(html, /Other US states<\/span>/);
  assert.doesNotMatch(html, /Totals only|too spread out to show/);
  assert.match(html, /Buffalo, NY/);
  assert.doesNotMatch(html, /start\.gg\/user|href="https:\/\/www\.start\.gg/);
  assert.match(html, /Leaflet|leaflet/);
  // the outside map only loads once someone's near it, with the file pinned by its hash
  assert.match(html, /IntersectionObserver/);
  assert.match(html, /sha256-20nQCchB9co0qIjJZRGuk2\/Z9VM\+kNiyxNV1lvTlZBo=/);
  assert.match(html, /<details><summary>Every place on the map \(3\)/);
  assert.match(html, /tile\.openstreetmap\.org/);
  // level with Rochester, so it names both
  assert.match(html, /<span>Biggest city<\/span><b>Buffalo, Rochester<\/b>/);
  // a state's leftovers are the biggest pin in the real data, and they aren't a city
  assert.match(playerMap(placeTotals([...many(9, { state: 'OH', country: 'United States' }), ...many(4, at('Buffalo', 'NY'))])).html, /<span>Biggest city<\/span><b>Buffalo<\/b>/);
  const { pins } = JSON.parse(html.match(/parentElement, (\{[\s\S]*?\})\);<\/script>/)[1]);
  assert.deepEqual(Object.keys(pins[0]).sort(), ['area', 'count', 'lat', 'level', 'lng', 'name']);
  // pins only: the shaded state and region shapes came off at the owner's word
  assert.doesNotMatch(html, /us-atlas|geoJSON|L\.polygon|shades/);
  assert.match(html, /\.pmap-pin:focus\{|\.leaflet-container:focus/);
  assert.match(playerMap(placeTotals([])).html, /Nobody at these events has a location/);
});

test('per-player locations stay out of git, and every built page maps its own people with nobody alone in a town', async (t) => {
  assert.match(readFileSync('.gitignore', 'utf8'), /^research_notes\/player-locations\.json$/m);
  if (!existsSync('research_notes/player-locations.json')) return t.skip('this checkout has no saved locations');
  const saved = JSON.parse(readFileSync('research_notes/player-locations.json', 'utf8'));
  for (const dir of ['ub-smash-royale', 'monday-night-smashball']) {
    const maps = new Set();
    for (const file of readdirSync(dir).filter((each) => each.endsWith('.html'))) {
      const html = readFileSync(`${dir}/${file}`, 'utf8');
      const start = html.indexOf('<div class="card" id="map"');
      assert.ok(start >= 0, `${dir}/${file} has the map`);
      if (/Nobody at these events/.test(html.slice(start, start + 300))) continue;
      const card = html.slice(start, html.indexOf('</script></div>', start));
      assert.doesNotMatch(card, /start\.gg\/user/, `${dir}/${file}`);
      const match = card.match(/parentElement, (\{[\s\S]*)\);$/);
      maps.add(JSON.stringify(JSON.parse(match[1]).pins));
      for (const pin of JSON.parse(match[1]).pins) {
        assert.deepEqual(Object.keys(pin).sort(), ['area', 'count', 'lat', 'level', 'lng', 'name'], `${dir}/${file}`);
        assert.ok(pin.level === 'country' || pin.count >= MIN_PEOPLE, `${dir}/${file} ${pin.name}`);
      }
      assert.match(card, /Based on the entered location on every start\.gg profile that has one\./, `${dir}/${file}`);
      assert.doesNotMatch(card, /not where they were when they played/, `${dir}/${file}`);
      assert.doesNotMatch(card, /Totals only|Elsewhere/, `${dir}/${file}`);
      assert.match(card, /<h2>Where players are from<\/h2>/, `${dir}/${file}`);
      // it's the Attendance menu's, and Community doesn't have it
      const nav = html.match(/<nav class="side">([\s\S]*?)<\/nav>/)[1];
      const heads = nav.split('<span class="navhead">');
      assert.ok(heads.find((part) => part.startsWith('Attendance<')).includes('href="#map">Player map'), `${dir}/${file}`);
      assert.ok(!heads.find((part) => part.startsWith('Community<'))?.includes('#map'), `${dir}/${file}`);
      // on a page with the whole section, it sits right under the chart and seasonality closes it
      const attendance = [...heads.find((part) => part.startsWith('Attendance<')).matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
      if (attendance.includes('att')) {
        assert.deepEqual(attendance.slice(0, 2), ['att', 'map'], `${dir}/${file}`);
        assert.equal(attendance.at(-1), 'season', `${dir}/${file}`);
        assert.ok(html.indexOf('id="att"') < start && start < html.indexOf('id="crowds"') && html.indexOf('id="crowds"') < html.indexOf('id="season"'), `${dir}/${file}`);
      }
    }
    assert.ok(maps.size > 1, `${dir} maps change with the options`);
    // nothing saved under the data folder or in a page ties an account to a place
    assert.ok(Object.keys(saved).length > 100);
    assert.equal(existsSync(`${dir}/data/player-locations.json`), false);
  }
});
