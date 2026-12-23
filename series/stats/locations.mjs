// where a page's players are from, as totals per place. the cities people list on start.gg stay in a gitignored file, and
// all a page ever gets is what comes out of here: a place and how many people, never who
import path from 'node:path';
import { readJSON, ROOT } from '../shared/files.mjs';
import { listedPlayers } from './entrants.mjs';
import { loadPlayerIdentities, savedLists } from './players.mjs';
import { CITIES, COUNTRIES, NY_SPELLINGS, PROVINCES, REGIONS, STATES } from './places.mjs';

export const LOCATIONS_FILE = 'series/data/player-locations.json';
// fewer people than this in one city, region or state roll up into a bigger spot, so nobody can be picked out of a small
// town. a whole country is broad enough to show even with one person
export const MIN_PEOPLE = 3;

const regionOf = (city, state) => (state === 'NY' ? Object.keys(REGIONS).find((key) => REGIONS[key].towns.has(city)) : undefined);
// which part of the world a pin's in, for its color
const areaOf = (city, state) => {
  if (PROVINCES[state] && !STATES[state]) return 'ca';
  if (state !== 'NY') return 'us';
  return city === 'buffalo' || regionOf(city, state) === 'wny' ? 'wny' : 'ny';
};

// one person's saved location, in the spellings the tables use. a state only means something in the two countries that have them
function placeOf(saved) {
  const country = String(saved?.country ?? '').trim();
  if (!country && !saved?.state && !saved?.city) return null;
  const state = String(saved?.state ?? '').trim().toUpperCase();
  const usa = country === 'United States' || (!country && STATES[state]);
  const canada = country === 'Canada' || (!country && PROVINCES[state]);
  if (!usa && !canada) return { country };
  const kept = (usa ? STATES : PROVINCES)[state] ? state : null;
  let city = String(saved?.city ?? '').trim().toLowerCase();
  if (kept === 'NY' && Object.hasOwn(NY_SPELLINGS, city)) city = NY_SPELLINGS[city] ?? '';
  return { country: usa ? 'United States' : 'Canada', state: kept, city: kept && city ? city : null };
}

export function placeTotals(people) {
  const bump = (map, key, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
  const cities = new Map(), regions = new Map(), states = new Map(), countries = new Map();
  const everyState = new Map(), everyCountry = new Map();
  let noPlace = 0;
  for (const saved of people) {
    const place = placeOf(saved);
    if (!place) { noPlace++; continue; }
    bump(everyCountry, place.country);
    if (place.country === 'United States' && place.state) bump(everyState, place.state);
    if (place.city) bump(cities, `${place.city}|${place.state}`);
    else if (place.state) bump(states, place.state);
    // knowing only someone's in the US says nothing a pin could show
    else if (place.country === 'United States') noPlace++;
    else bump(countries, place.country);
  }
  const pins = [];
  const pin = (name, lat, lng, count, level, area) => pins.push({ name, lat, lng, count, level, area });
  // each level keeps what's big enough for a pin and hands the rest up
  const pinnedStates = new Set();
  for (const [key, count] of cities) {
    const [city, state] = key.split('|');
    const known = CITIES[key];
    if (known && count >= MIN_PEOPLE) {
      pin(known[0], known[1], known[2], count, 'city', areaOf(city, state));
      pinnedStates.add(state);
      continue;
    }
    const region = regionOf(city, state);
    if (region) bump(regions, region, count);
    else bump(states, state, count);
  }
  for (const [key, count] of regions) {
    if (count >= MIN_PEOPLE) {
      const { name, at } = REGIONS[key];
      pin(name, at[0], at[1], count, 'region', key === 'wny' ? 'wny' : 'ny');
      pinnedStates.add('NY');
    } else bump(states, 'NY', count);
  }
  let tooThin = 0;
  for (const [state, count] of states) {
    const known = STATES[state] ?? PROVINCES[state];
    const [name, lat, lng] = known;
    const label = state === 'NY' && pinnedStates.has('NY') ? 'Rest of New York' : name;
    if (count >= MIN_PEOPLE) pin(label, lat, lng, count, 'state', areaOf(null, state));
    else if (PROVINCES[state] && !STATES[state]) bump(countries, 'Canada', count);
    else tooThin += count;
  }
  for (const [country, count] of countries) {
    const known = COUNTRIES[country];
    if (known) pin(country, known[0], known[1], count, 'country', country === 'Canada' ? 'ca' : 'world');
    else tooThin += count;
  }
  const byCount = (a, b) => b.count - a.count || a.name.localeCompare(b.name);
  pins.sort(byCount);
  const stateList = [...everyState].filter(([, count]) => count >= MIN_PEOPLE)
    .map(([state, count]) => ({ name: STATES[state][0], count })).sort(byCount);
  return {
    pins, total: people.length, onMap: pins.reduce((sum, each) => sum + each.count, 0), tooThin, noPlace,
    cities: pins.filter((each) => each.level === 'city').length, states: everyState.size, countries: everyCountry.size,
    stateList, fewStates: everyState.size - stateList.length,
    countryList: [...everyCountry].map(([name, count]) => ({ name, count })).sort(byCount),
  };
}

// a person's location is the one on the account they play on most
const whereTheyList = (saved, accounts) => [...accounts].sort((a, b) => b[1] - a[1])
  .map(([id]) => saved[id]).find((each) => each?.city || each?.state || each?.country) ?? null;

// how many lists name each of a person's accounts. every view of a series asks, so it's worked out once
const accountsMade = new Map();
function accountsOf(dir, folded) {
  if (accountsMade.has(dir)) return accountsMade.get(dir);
  const byPerson = new Map();
  for (const { player } of listedPlayers(savedLists(dir))) {
    const id = String(player.id);
    const person = folded.get(id) ?? id;
    if (!byPerson.has(person)) byPerson.set(person, new Map());
    const accounts = byPerson.get(person);
    accounts.set(id, (accounts.get(id) ?? 0) + 1);
  }
  accountsMade.set(dir, byPerson);
  return byPerson;
}

// the people a view counts, or everyone in the series without a list. each view gets its own totals, so the minimum holds on each
export function seriesPlaces(dir, { root = ROOT, people, only } = {}) {
  const saved = readJSON(path.join(root, LOCATIONS_FILE), null);
  if (!saved) return null;
  const accounts = accountsOf(dir, (people ?? loadPlayerIdentities(root)).folded);
  const ids = only ? [...new Set([...only].map(String))] : [...accounts.keys()];
  return placeTotals(ids.map((id) => (accounts.has(id) ? whereTheyList(saved, accounts.get(id)) : null)));
}
