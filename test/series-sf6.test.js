import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { scrapeExtraGame } from '../series/shared/nights.mjs';
import { SF6_ROSTER } from '../series/shared/compute.mjs';
import { setRequestGap } from '../src/startgg/queue.js';

const SF6 = { id: 43868, displayName: 'Street Fighter 6' };
const event = (id, numEntrants, videogame = SF6) => ({ id, name: 'Street Fighter 6', slug: `event/${id}`, numEntrants, videogame });
const night = (id, startAt, events) => ({ id, name: `Night ${id}`, slug: `tournament/${id}`, startAt, numAttendees: 40, events });
const slot = (id, score) => ({ entrant: { id, participants: [{ player: { id: id * 10, gamerTag: `P${id}` } }] }, standing: { stats: { score: { value: score } } } });
const set = (id, a, b) => ({ id, winnerId: a, slots: [slot(a, 2), slot(b, 1)], games: [] });
const placed = (...places) => places.map((placement, i) => ({ placement, entrant: { name: `P${i + 1}`, participants: [{ player: { id: (i + 1) * 10, gamerTag: `P${i + 1}` } }] } }));

test('only a bracket with a real set counts, an unfinished one has no placements, and a second run asks nothing', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'series-sf6-'));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); setRequestGap(800); });
  process.env.STARTGG_TOKEN = 'test-token';
  setRequestGap(0);
  const now = 2_000_000_000;
  const old = now - 400 * 86400;
  writeFileSync(join(dir, 'tournaments-events.json'), JSON.stringify([
    night(1, old, [event(10, 4), event(90, 30, { id: 1386, displayName: 'Ultimate' })]),
    night(2, old + 1, [event(20, 1), event(21, 0)]),
    night(3, old + 2, [event(30, 3)]),
    night(4, old + 3, [event(40, 4)]),
    night(5, now + 86400, [event(50, 6)]),
  ]));
  const asked = new Set();
  globalThis.fetch = async (_url, options) => {
    const { query, variables } = JSON.parse(options.body);
    asked.add(String(variables.id));
    const reply = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (query.includes('standings(query')) {
      return reply({ event: { standings: { nodes: variables.id === 40 ? placed(4, 4, 4, 4) : placed(1, 2, 3, 3) } } });
    }
    if (query.includes('entrants(query')) return reply({ event: { entrants: { pageInfo: { totalPages: 1 }, nodes: [{ id: 1, name: 'P1', participants: [{ player: { id: 10, gamerTag: 'P1' } }] }] } } });
    if (query.includes('sets(page')) {
      const nodes = variables.id === 30 ? [] : [set(variables.id * 100, 1, 2), set(variables.id * 100 + 1, 3, 4)];
      return reply({ event: { sets: { pageInfo: { totalPages: 1 }, nodes } } });
    }
    throw new Error(`nothing else should be asked: ${query.slice(0, 60)}`);
  };
  const game = { id: SF6.id, folder: 'sf6' };
  assert.deepEqual(await scrapeExtraGame(dir, game, { now }), { checked: 3, brackets: 2 });
  // a lone entrant, an empty bracket, a night still to come and the ultimate bracket never get asked about
  assert.deepEqual([...asked].sort(), ['10', '30', '40']);
  const read = (file) => JSON.parse(readFileSync(join(dir, 'sf6', file), 'utf8'));
  const standings = read('standings.json');
  assert.deepEqual(standings.map((row) => [row.eventId, row.game, row.standings.length]), [[10, 'Street Fighter 6', 4], [40, 'Street Fighter 6', 0]]);
  assert.deepEqual(read('attendance-melee.json').map((row) => row.eventId), [10, 40]);
  assert.deepEqual(read('done.json'), { 10: 'played', 30: 'no sets played', 40: 'played' });
  const chars = readFileSync(join(dir, 'sf6', 'chars-by-event.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(chars.map((row) => row.game), ['Street Fighter 6', 'Street Fighter 6']);
  // each night's crowd is its own bracket, and it keeps only that game's events
  const nights = read('tournaments-events.json');
  assert.deepEqual(nights.map((row) => [row.id, row.numAttendees, row.events.map((each) => each.id)]), [[1, 4, [10]], [4, 4, [40]]]);
  // nothing's new, so nothing's asked
  asked.clear();
  assert.deepEqual(await scrapeExtraGame(dir, game, { now }), { checked: 0, brackets: 2 });
  assert.equal(asked.size, 0);
  // a night recent enough to still be changing gets asked about again
  assert.equal((await scrapeExtraGame(dir, game, { now: old + 5, recheckDays: 30 })).checked, 3);
});

test('the SF6 page counts only its own brackets, with the roster and its icons, and every MNSB page can reach it', async (t) => {
  if (!existsSync('monday-night-smashball/sf6.html')) return t.skip('not built here');
  const page = readFileSync('monday-night-smashball/sf6.html', 'utf8');
  const saved = JSON.parse(readFileSync('research_notes/monday-night-smashball/sf6/standings.json', 'utf8'));
  assert.equal(page.match(/<body data-view="([^"]+)"/)[1], 'sf6');
  assert.match(page, new RegExp(`All ${saved.length}<`));
  // a bracket start.gg never finished can't be anyone's win
  const wins = saved.filter((row) => row.standings.some((each) => each.placement === 1)).length;
  assert.ok(wins < saved.length);
  assert.ok(saved.every((row) => !row.standings.length || row.standings.some((each) => each.placement === 1)));
  assert.match(page, /Playing more than one bracket on the same day counts once\./);
  // the card has no doubles section to point at
  const winners = page.slice(page.indexOf('id="winners"'), page.indexOf('<div class="scroll">', page.indexOf('id="winners"')));
  assert.doesNotMatch(winners, /Doubles wins/);
  const roster = page.slice(page.indexOf('class="rostergrid"'), page.indexOf('</div>', page.indexOf('class="rostergrid"')));
  assert.equal(SF6_ROSTER.length, 32);
  for (const name of SF6_ROSTER) assert.ok(roster.includes(`${name}</span>`), name);
  assert.equal([...roster.matchAll(/<img class="chead"/g)].length, SF6_ROSTER.length);
  assert.doesNotMatch(roster, /Random/);
  assert.doesNotMatch(page, /Smash Ultimate roster/);
  // the icons stay small, since every site carries a copy
  const icons = readdirSync('series/shared/char-icons').filter((file) => file.startsWith('43868-'));
  assert.ok(icons.length >= SF6_ROSTER.length);
  for (const file of icons) assert.ok(statSync(`series/shared/char-icons/${file}`).size < 40_000, file);
  for (const file of ['index.html', 'melee.html']) {
    assert.match(readFileSync(`monday-night-smashball/${file}`, 'utf8'), /<a href="sf6\.html">Street Fighter 6</, file);
  }
  // no Smash page reads the game's folder, so a smash page's sides card doesn't call it missing either
  assert.doesNotMatch(readFileSync('monday-night-smashball/index.html', 'utf8'), /aren't covered here/);
});
