// a whole page built from a small made-up series, so the parts that need gitignored data still run in a clean checkout
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildSite, report } from '../../series/page/site.mjs';
import { UB, UB_PAGES, MNSB, readPage } from '../helpers/built-pages.js';
import { event, night, quiet } from '../helpers/series-startgg.js';
import { tempFolder } from '../helpers/temp-folder.js';

const SLUG = 'monday-night-smashball';
const person = (id) => ({ id, tag: `P${id}` });
const entry = (id, placement) => ({ name: `P${id}`, players: [person(id)], ...(placement && { placement }) });
const BUFFALO = { city: 'Buffalo', state: 'NY', country: 'United States', at: 1 };

const mains = [event(11, 'Ultimate Singles', 4), event(12, 'Ultimate Singles', 4)];
const venue = { city: 'Buffalo', addrState: 'NY', venueAddress: '85 S Rossler Ave' };
const nights = [night(1, 1_700_000_000, [mains[0], event(91, 'Casual Cup', 2)], venue), night(2, 1_720_000_000, [mains[1]], venue)];
const bracket = (at, { id, name, numEntrants, slug }, standings) => ({
  tournamentId: at.id, tournamentName: at.name, slug: at.slug, startAt: at.startAt, numAttendees: 4,
  eventId: id, eventName: name, numEntrants, game: 'Ultimate', eventSlug: slug, standings,
});
// a set with its characters and no score, which the coverage label has other words for
const charRow = (at, main, winner, loser) => {
  const players = { wPlayers: [person(winner)], lPlayers: [person(loser)] };
  return {
    eventId: main.id, tournamentId: at.id, tournamentName: at.name, startAt: at.startAt, game: 'Ultimate',
    eventName: main.name, numEntrants: 4, totalSets: 1, gamesReported: 1, gamesTotal: 1, setsWithChars: 1,
    gamesPlayed: 0, sets: [{ id: main.id, ...players, dq: false }],
    games: [{ wChar: 'Fox', lChar: 'Falco', setId: main.id, ...players }],
  };
};

function build(t, files) {
  const root = tempFolder(t, {
    'series/player-aliases.json': {},
    'series/series.json': {
      [SLUG]: { name: 'Small', short: 'S', researchDir: 'notes', outDir: 'out', schedule: { tz: 'America/New_York' } },
    },
    'notes/tournaments-events.json': nights,
    'notes/standings.json': [
      bracket(nights[0], mains[0], [entry(1, 1), entry(2, 2)]),
      bracket(nights[1], mains[1], [entry(2, 1), entry(1, 2)]),
      // a side bracket no group claims, with and without a winner
      bracket(nights[0], nights[0].events[1], [entry(1, 1)]),
      bracket(nights[1], event(92, 'Unclaimed'), []),
    ],
    'notes/attendance-ultimate.json': nights.map(({ id }, i) => ({
      eventId: mains[i].id,
      tournamentId: id,
      entrants: [1, 2, 3].map((each) => entry(each)),
    })),
    'notes/chars-by-event.jsonl': [charRow(nights[0], mains[0], 1, 2), charRow(nights[1], mains[1], 2, 1)],
    'notes/organizers.json': { 1: 'winters', 2: '<b>Hostile</b>' },
    'notes/organizer-profiles.json': { winters: 'user/7564dbcc', '<b>Hostile</b>': null },
    'notes/next-event.json': { id: 3, name: 'Night <3>', slug: 't/3', startAt: 9_999_999_999 },
    'notes/player-slugs.json': { 1: 'user/aaa', 2: 'user/bbb', 3: 'user/ccc' },
    ...files,
  });
  const said = quiet(t);
  buildSite(SLUG, { root });
  return { root, said, html: readFileSync(path.join(root, 'out/index.html'), 'utf8') };
}

test('a small series builds a whole page, its images and its deploy files', (t) => {
  // under the real slug, a fixture's numbers once replaced the real page's link preview
  const real = `series/.previews/${SLUG}/index.html`;
  const before = existsSync(real) && readFileSync(real, 'utf8');
  const { root, html, said } = build(t, { 'series/data/player-locations.json': { 1: BUFFALO, 2: BUFFALO, 3: BUFFALO } });
  assert.match(html, /<h1>Monday Night SmashBall Competitive History/);
  assert.match(readFileSync(path.join(root, real), 'utf8'), /<b>2<\/b><span>Events<\/span>/);
  assert.equal(existsSync(real) && readFileSync(real, 'utf8'), before);
  assert.match(html, /Night &lt;3&gt;/);
  assert.doesNotMatch(html, /<b>Hostile/);
  // no score on any set, so the label goes by sets instead
  assert.match(html, /of sets include character data/);
  assert.match(html, /Other side events[\s\S]*<i>unknown<\/i>/);
  assert.match(html, /id="map"[\s\S]*Biggest city/);
  for (const file of ['images/attendance.svg', 'images/chars/1-fox-2.png', 'vercel.json', 'README.md', 'data/winners.csv'])
    assert.ok(existsSync(path.join(root, 'out', file)), file);
  assert.match(said.join('\n'), /viewer built/);
});

test('a series with nothing to map still builds', (t) => {
  assert.doesNotMatch(build(t).html, /id="map"/);
});

test('the build report calls out a player count that does not add up', (t) => {
  const said = quiet(t);
  report({
    out: 'out', standings: [], bracketLists: [], tournaments: [], entrantsOf: new Map(), mainStandings: [],
    coverage: { sets: 0, sampleGames: 0 }, winners: [], characters: [], sums: { total: 2 }, shown: { uniqueEntrants: 1 },
  });
  assert.match(said.join('\n'), /DATA CHECKS \(1\):[\s\S]*the player sums add to 2 but the page shows 1/);
});

test('every UB page has the UB tab icon in the page itself, and MNSB the shared picture', () => {
  const iconOf = (file) => readPage(file).match(/<link rel="icon" type="([^"]+)" href="data:[^,]+,([^"]+)">/).slice(1);
  const svg = readFileSync(`${UB}/favicon.svg`).toString('base64'), png = readFileSync('series/page/favicon.png').toString('base64');
  for (const file of UB_PAGES) assert.deepEqual(iconOf(file), ['image/svg+xml', svg], file);
  assert.deepEqual(iconOf(`${MNSB}/index.html`), ['image/png', png]);
});
