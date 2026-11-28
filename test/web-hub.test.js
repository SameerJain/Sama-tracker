import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-webhub-'));
process.env.STATE_DIR = directory;
// the fun posts would call Claude on import
delete process.env.ANTHROPIC_API_KEY;
const { dataPages } = await import('../src/embeds/system.js');
const { commands } = await import('../src/commands/definitions.js');
const { hubBundle, profileLinker, unifyPlayers } = await import('../web/build.mjs');
const { loadSeriesPlayers } = await import('../series/shared/player-data.mjs');
const { loadPlayerAliases } = await import('../series/shared/players.mjs');

test('a name links to its start.gg when it has one, and a tag can\'t get markup into the page either way', () => {
  const link = profileLinker({ 7: 'user/abcd1234' });
  assert.equal(link(7, 'Crew'), '<a href="https://www.start.gg/user/abcd1234">Crew</a>');
  assert.equal(link(8, 'Guest'), 'Guest');
  assert.equal(link(7, '<img src=x onerror="a&b">'), '<a href="https://www.start.gg/user/abcd1234">&lt;img src=x onerror=&quot;a&amp;b&quot;></a>');
  assert.equal(link(8, null), '');
});

test('every player count on the hub says it is a best guess', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const counted = app.match(/.?\$\{count\([^)]*'player'\)\}/g);
  assert.ok(counted.length >= 2);
  for (const shown of counted) assert.ok(shown.startsWith('~'), shown);
});

const registry = JSON.parse(readFileSync(new URL('../series/series.json', import.meta.url), 'utf8'));
const { folded } = loadPlayerAliases();
const savedEntries = Object.entries(registry).map(([slug, reg]) => ({ slug, reg, data: loadSeriesPlayers(reg.researchDir, { folded }) }));
const savedBundle = hubBundle(savedEntries, { folded });
import { after } from 'node:test';
after(() => rmSync(directory, { recursive: true, force: true }));

test('/data lists both series pages plus the hub now that it deploys', () => {
  const text = dataPages()[0].data.description;
  assert.ok(text.includes('monday-night-smashball.vercel.app'));
  assert.ok(text.includes('ub-smash.vercel.app'));
  // HUB.url names the deployed hub, so the hub line goes out with the two series
  assert.ok(text.includes('https://samatracker.vercel.app'));
});

test('/data description names Samatracker within discord limits', () => {
  const def = commands.find((c) => c.name === 'data');
  assert.ok(def.description.includes('Samatracker'));
  assert.ok(def.description.length <= 100);
});

test('hub bundle assembles from saved series data without writing build output', () => {
  const bundle = savedBundle;
  assert.equal(bundle.series.length, 2);
  assert.ok(bundle.players.length > 100);
  assert.ok(bundle.bothSeries.length > 0);
  for (const s of bundle.series) {
    assert.ok(s.tournaments > 0);
    assert.ok(s.recent.length > 0 && s.recent.length <= 8);
    assert.ok(s.topWinners.length > 0);
  }
  // every unified player sorts by events first, and name: ids never join
  assert.ok(bundle.players.every((p) => !String(p.id).startsWith('name:')));
  const events = bundle.players.map((p) => p.totalEvents);
  assert.deepEqual(events, [...events].sort((a, b) => b - a));
});

test('bundle carries top 8s, characters, actual tournament membership and finals', () => {
  const bundle = savedBundle;
  const champ = bundle.players.find((p) => p.totalWins > 10);
  assert.ok(champ.seconds + champ.thirds + champ.fourths > 0);
  assert.ok(champ.first && champ.last && champ.first <= champ.last);
  assert.ok(champ.aliases.length >= 1);
  assert.ok(champ.totalTop8 >= champ.totalWins + champ.seconds + champ.thirds + champ.fourths);
  assert.ok(bundle.players.every((p) => !('totalPodiums' in p)));
  // same-date tournaments count as one night, but retain separate membership
  const expected = new Map();
  for (const { data } of savedEntries) for (const r of data.tournamentRows) for (const e of r.entrants) for (const p of e.players ?? []) {
    if (p.id == null) continue;
    const id = String(p.id);
    if (!expected.has(id)) expected.set(id, new Set());
    expected.get(id).add(String(r.tournamentId));
  }
  for (const p of bundle.players) assert.deepEqual(new Set(p.tids), expected.get(p.id) ?? new Set(), p.tag);
  assert.ok(bundle.players.some((p) => p.tids.length > 50));
  // finals point at real tournaments, characters come most-played first
  assert.ok(bundle.events.length > 100);
  const final = bundle.events.find((e) => e.w && e.r);
  assert.ok(bundle.tmap[final.t].u.startsWith('https://'));
  const ch = bundle.players.find((p) => p.topChars.length >= 2);
  assert.ok(ch.topChars[0].g >= ch.topChars[1].g);
});

test('shared bundle math: search, shared events, finals, recent wins', async () => {
  const { searchPlayers, sharedEvents, finalsBetween, recentWins } = await import('../web/stats.js');
  const players = [{ id: '1', tag: 'Ann' }, { id: '2', tag: 'Annie' }, { id: '3', tag: 'Bo' }];
  assert.deepEqual(searchPlayers(players, 'an').map((p) => p.id), ['1', '2']);
  assert.deepEqual(searchPlayers(players, 'ANN').map((p) => p.id), ['1']);
  assert.deepEqual(searchPlayers(players, '  '), []);
  const tmap = { 10: { d: '2024-01-01' }, 20: { d: '2024-02-01' }, 30: { d: '2024-03-01' } };
  assert.deepEqual(sharedEvents([10, 20, 30], [30, 10], tmap), [30, 10]);
  const events = [{ t: 10, w: '1', r: '2' }, { t: 20, w: '2', r: '1' }, { t: 30, w: '1', r: '3' }];
  assert.deepEqual(finalsBetween('1', '2', events), [events[0], events[1]]);
  assert.deepEqual(finalsBetween('1', '3', events), [events[2]]);
  assert.deepEqual(recentWins('1', events, 1), [events[2]]);
});

test('head-to-head set records read the same from either side', async () => {
  const { setRecord } = await import('../web/stats.js');
  // keyed lower id first: 10 won 7 sets and 15 games, 20 won 5 and 12, 9 sets had a score
  const h2h = { '10|20': [7, 5, 15, 12, 9, '2026-10-19'] };
  assert.deepEqual(setRecord('10', '20', h2h), { sets: 12, aSets: 7, bSets: 5, aGames: 15, bGames: 12, scored: 9, last: '2026-10-19' });
  assert.deepEqual(setRecord('20', '10', h2h), { sets: 12, aSets: 5, bSets: 7, aGames: 12, bGames: 15, scored: 9, last: '2026-10-19' });
  assert.equal(setRecord('10', '30', h2h), null);

  // the built bundle keys every pair lower id first, with every set they played
  const { h2h: built } = savedBundle;
  for (const [key, row] of Object.entries(built).slice(0, 200)) {
    const [lo, hi] = key.split('|');
    assert.ok(lo < hi, key);
    assert.equal(row.length, 6);
    assert.ok(row[0] + row[1] >= 1 && row[4] <= row[0] + row[1]);
  }
});

test('shared events normalize saved id types without merging separate tournaments on one date', async () => {
  const { sharedEvents } = await import('../web/stats.js');
  const map = { 10: { d: '2026-01-01' }, 20: { d: '2026-01-01' } };
  assert.deepEqual(sharedEvents(['10', 10, '20'], [10], map), [10]);
  assert.deepEqual(sharedEvents(['10'], ['20'], map), []);
});

test('unified top 8 totals include placements from a series with no entrant list', () => {
  const players = unifyPlayers([
    { slug: 'a', entered: [{ id: '1', tag: 'Ann', events: 2 }], winners: [{ id: '1', tag: 'Ann', wins: 1, top8: 2 }] },
    { slug: 'b', entered: [], winners: [{ id: '1', tag: 'Ann', wins: 3, top8: 5 }] },
  ]);
  assert.deepEqual(players[0], {
    id: '1', tag: 'Ann', totalEvents: 2, totalWins: 4, totalTop8: 7,
    per: { a: { events: 2, wins: 1, top8: 2 }, b: { events: 0, wins: 3, top8: 5 } },
  });
});

test('hub styles shrink instead of scrolling sideways on a phone', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../web/styles.css', import.meta.url), 'utf8');
  // no page-level sideways scroll; tables scroll inside their own card only
  assert.match(css, /overflow-x:clip/);
  assert.match(css, /#help td:nth-child\(2\)\{white-space:normal/);
  // second columns wrap instead of forcing a finger scroll
  assert.match(css, /#both-tbl td:nth-child\(2\)/);
  assert.match(css, /#leaders-tbls td:nth-child\(2\)/);
  // injected series tables keep their phone column rules on the hub too
  assert.match(css, /\.lo-1 tr>:\s*nth-child\(1\)/);
  assert.match(css, /\.tx-1 tr>:/);
  assert.match(css, /\.viewtiles\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
});

test('hub keeps merged placement metadata, dates, and aliases across series', () => {
  const data = (w) => ({ tournaments: [], attendance: [], tournamentRows: [], retention: { distinctPlayers: 0 }, standings: [], charRows: [], winners: [w] });
  const bundle = hubBundle([
    { slug: 'a', reg: { name: 'A' }, data: data({ id: '1', tag: 'Ann', aliases: ['Old Ann'], wins: 1, top8: 4, seconds: 1, thirds: 1, fourths: 0, fifths: 1, sevenths: 0, first: '2020-01-01', last: '2022-01-01' }) },
    { slug: 'b', reg: { name: 'B' }, data: data({ id: '1', tag: 'Ann', aliases: ['New Ann'], wins: 2, top8: 5, seconds: 0, thirds: 0, fourths: 1, fifths: 0, sevenths: 2, first: '2021-01-01', last: '2026-01-01' }) },
  ]);
  const p = bundle.players[0];
  assert.deepEqual([p.totalWins, p.totalTop8, p.seconds, p.thirds, p.fourths, p.fifths, p.sevenths], [3, 9, 1, 1, 1, 1, 2]);
  assert.deepEqual([p.first, p.last, p.aliases], ['2020-01-01', '2026-01-01', ['Old Ann', 'New Ann']]);
});
