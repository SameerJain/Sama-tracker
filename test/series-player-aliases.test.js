import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { guessGuests, loadPlayerAliases, loadPlayerIdentities } from '../series/shared/players.mjs';
import { backfillPlan, backfillSlugs, collectPlayerIds } from '../series/backfill-slugs.mjs';
import { aliases, query, setRequestGap } from '../src/startgg/queue.js';

const reviewed = JSON.parse(readFileSync(new URL('../series/player-aliases.json', import.meta.url), 'utf8'));

function fixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'series-aliases-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (file, value) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.endsWith('.jsonl') ? value.map((row) => JSON.stringify(row)).join('\n') + '\n' : JSON.stringify(value));
  };
  write('series/series.json', { first: { researchDir: 'research/first' }, second: { researchDir: 'research/second' } });
  write('series/player-aliases.json', reviewed);
  write('research/first/player-slugs.json', {});
  write('research/second/player-slugs.json', {});
  const read = (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
  return { root, write, read };
}

const person = (id) => ({ id, tag: 'Same name' });
const attendance = (...ids) => [{ eventId: 9999999, entrants: ids.map((id) => ({ id: 8888888, players: [person(id)] })) }];

function fakeApi(t, respond) {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; setRequestGap(800); });
  setRequestGap(0);
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    const text = JSON.parse(options.body).query;
    requests.push(text);
    const data = respond(text, requests.length);
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  return { api: { query, aliases }, requests };
}

const reply = (text) => Object.fromEntries([...text.matchAll(/p(\d+): player\(id: (\d+)\)/g)].map((m) => {
  assert.equal(m[1], m[2]);
  return [`p${m[1]}`, { id: m[1], user: { slug: `user/account-${m[1]}` } }];
}));

test('reviewed guest groups fold to their established first id without merging Corey, CoreyIsHot or CGK', (t) => {
  const { root } = fixture(t);
  const { folded, ghostsOf } = loadPlayerAliases(root);
  const expected = {
    KingCoreyFTW: ['989934', '2568017', '2723056'],
    CGK: ['1696867', '2555360', '2949971', '3031009', '3043336', '3054716'],
    CoreyIsHot: ['3907470', '5568564'],
    Tone: ['1285997', '1706422', '3330677'], Samatron: ['1176894', '3320911'],
    magnumgunn3r: ['585248', '1735742'], SWISH: ['148134', '3118760'],
    Playmaker: ['2025333', '2091218'], ShockFire101: ['1997837', '5010722'],
    Dook: ['861679', '1652111'], Jank: ['14579', '4029828'],
    Jacy: ['4115776', '4359792'], WoJo: ['2976929', '5039467'],
    DG: ['2450682', '3975956'], Vital: ['1693519', '3480773', '4392069', '4953334'], C: ['234080', '2649169'],
  };
  for (const [name, group] of Object.entries(expected)) assert.deepEqual(reviewed[name], group);
  for (const group of Object.values(reviewed)) {
    assert.equal(folded.has(group[0]), false);
    assert.deepEqual(ghostsOf.get(group[0]), group.slice(1));
    for (const id of group.slice(1)) assert.equal(folded.get(id), group[0]);
  }
  assert.notEqual(folded.get('5568564'), '989934');
  assert.notEqual(folded.get('3054716'), '989934');
  assert.equal(reviewed.Kabayeezy.length, 11);
  assert.equal(reviewed.MRW.length, 6);
});

test('exports profiles across registry series and merges only exact nonempty profile slugs', (t) => {
  const { root, write } = fixture(t);
  write('research/first/player-slugs.json', { 10: 'user/shared', 11: null, 12: 'user/corey', 13: 'user/corey-hot', 14: 'user/kept', 16: {} });
  write('research/second/player-slugs.json', { 20: 'user/shared', 21: null, 22: 'user/another', 14: null, 15: '', bad: 'user/shared' });
  const { profiles, folded } = loadPlayerAliases(root);
  assert.deepEqual(profiles, { 10: 'user/shared', 11: null, 12: 'user/corey', 13: 'user/corey-hot', 14: 'user/kept', 20: 'user/shared', 21: null, 22: 'user/another' });
  assert.equal(folded.get('20'), '10');
  for (const id of ['11', '12', '13', '14', '15', '16', '21', '22', 'bad']) assert.equal(folded.has(id), false);
});

test('plan includes attendance, every placement and character-only players in all folders without writing', (t) => {
  const { root, write, read } = fixture(t);
  write('research/first/attendance-ultimate.json', attendance(1, '2', 'bad) { injected', null));
  write('research/first/pre-rebrand/offweek-standings.json', [{ standings: [{ placement: 1, players: [person(3)] }, { placement: 9, players: [person(4)] }] }]);
  write('research/first/melee/chars-by-event.jsonl', [{ games: [{ wPlayers: [person(5)], lPlayers: [person(6)] }] }]);
  write('research/first/one-offs/offweek-chars-by-event.jsonl', [{ sets: [{ id: 77777, wPlayers: [person(7)], lPlayers: [person(8)] }] }]);
  write('research/first/misc-standings.json', [{ standings: [{ players: [person(9)] }] }]);
  write('research/second/attendance-melee.json', attendance(2, 10));
  write('research/second/doubles.json', { events: [{ entrants: [{ players: [person(11), person(12)] }] }] });
  write('research/second/player-slugs.json', { 1: 'user/one', 10: null });
  const before = read('research/first/player-slugs.json');
  const plan = backfillPlan(root);
  assert.deepEqual(plan.ids, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
  assert.deepEqual(plan.missing, ['2', '3', '4', '5', '6', '7', '8', '9', '11', '12']);
  assert.equal(plan.batches, 1);
  assert.equal(plan.seconds, 4);
  assert.deepEqual(read('research/first/player-slugs.json'), before);
  assert.equal(readdirSync(path.join(root, 'research/first')).some((name) => name.endsWith('.tmp')), false);
});

test('batches 20 queued player aliases, checkpoints each batch and reuses confirmed guests across series and reruns', async (t) => {
  const { root, write, read } = fixture(t);
  write('research/first/attendance-ultimate.json', attendance(...Array.from({ length: 41 }, (_, i) => i + 1)));
  write('research/second/standings.json', [{ standings: [{ placement: 7, players: [person(1), person(41)] }] }]);
  const { api, requests } = fakeApi(t, (text, count) => {
    if (count > 1) {
      const prior = read('research/first/player-slugs.json');
      assert.equal(Object.keys(prior).length, (count - 1) * 20);
      assert.equal(prior[1], null);
      assert.equal(read('research/second/player-slugs.json')[1], null);
    }
    const data = reply(text);
    if (data.p1) data.p1.user = null;
    return data;
  });
  const progress = [];
  await backfillSlugs(root, { api, onProgress: (value) => progress.push(value.completed) });
  assert.deepEqual(requests.map((text) => [...text.matchAll(/: player\(/g)].length), [20, 20, 1]);
  for (const text of requests) assert.match(text, /id user \{ slug \}/);
  assert.deepEqual(progress, [20, 40, 41]);
  assert.equal(Object.keys(read('research/first/player-slugs.json')).length, 41);
  assert.deepEqual(read('research/second/player-slugs.json'), { 1: null, 41: 'user/account-41' });
  await backfillSlugs(root, { api });
  assert.equal(requests.length, 3);
});

test('failed batches leave earlier checkpoints resumable without marking unknown profiles as guests', async (t) => {
  const { root, write, read } = fixture(t);
  write('research/first/attendance-ultimate.json', attendance(...Array.from({ length: 21 }, (_, i) => i + 1)));
  const { api, requests } = fakeApi(t, (text, count) => count === 2 ? {} : reply(text));
  await assert.rejects(backfillSlugs(root, { api }), /missing player response for 21/);
  assert.equal(Object.keys(read('research/first/player-slugs.json')).length, 20);
  assert.deepEqual(backfillPlan(root).missing, ['21']);
  await backfillSlugs(root, { api });
  assert.equal(requests.length, 3);
  assert.equal([...requests[2].matchAll(/: player\(/g)].length, 1);
  assert.equal(read('research/first/player-slugs.json')[21], 'user/account-21');
});

test('explicit missing players, accounts and unavailable profile slugs are cached without merging them', async (t) => {
  const { root, write, read } = fixture(t);
  write('research/first/attendance-ultimate.json', attendance(1, 2, 3));
  const { api } = fakeApi(t, () => ({ p1: null, p2: { id: 2, user: null }, p3: { id: 3, user: { slug: null } } }));
  await backfillSlugs(root, { api });
  assert.deepEqual(read('research/first/player-slugs.json'), { 1: null, 2: null, 3: null });
  assert.equal(loadPlayerAliases(root).folded.has('3'), false);
});

test('wrong player ids and incomplete accounts never become cached guest identities', async (t) => {
  const { root, write, read } = fixture(t);
  write('research/first/attendance-ultimate.json', attendance(1));
  const { api } = fakeApi(t, (_text, count) => ({ p1: count === 1 ? { id: 99, user: null } : { id: 1 } }));
  await assert.rejects(backfillSlugs(root, { api }), /wrong player response/);
  await assert.rejects(backfillSlugs(root, { api }), /missing account response/);
  assert.deepEqual(read('research/first/player-slugs.json'), {});
});

test('shared cache hits populate each series even when no API requests remain', async (t) => {
  const { root, write, read } = fixture(t);
  write('research/first/attendance-ultimate.json', attendance(10, 11));
  write('research/second/player-slugs.json', { 10: 'user/ten', 11: null });
  await backfillSlugs(root, { api: { query: () => assert.fail('cached player was requested') } });
  assert.deepEqual(read('research/first/player-slugs.json'), { 10: 'user/ten', 11: null });
});

const entered = (eventId, ...people) => ({ eventId, entrants: people.map(([id, tag]) => ({ name: tag, players: [{ id, tag }] })) });

test('guests with one name fold together, or into the account they played most on', () => {
  const profiles = { 1: 'user/main', 2: 'user/other', 3: null, 4: null, 5: null, 6: null };
  const guessed = guessGuests([[
    entered(10, [1, 'Dino'], [6, 'Alone']), entered(11, [1, 'Dino'], [2, 'Dino!!']), entered(12, [3, 'DINO']), entered(13, [4, 'dino']),
    entered(14, [5, 'Sir']), entered(15, [7, 'Sir']),
  ]], { profiles: { ...profiles, 7: null } });
  assert.equal(guessed.get('3'), '1');
  assert.equal(guessed.get('4'), '1');
  assert.equal(guessed.get('7'), '5');
  // two real accounts sharing a name stay two people, and the oldest guest keeps its id
  assert.equal(guessed.has('1'), false);
  assert.equal(guessed.has('2'), false);
  assert.equal(guessed.has('5'), false);
  assert.equal(guessed.has('6'), false);
});

test('a name guess never merges two people in one bracket, placeholders, or across series', () => {
  const profiles = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: 'user/real' };
  const sameBracket = guessGuests([[entered(10, [1, 'Sam'], [2, 'Sam'])]], { profiles });
  assert.equal(sameBracket.size, 0);
  // a third guest can still join either of them
  assert.equal(guessGuests([[entered(10, [1, 'Sam'], [2, 'Sam']), entered(11, [3, 'Sam'])]], { profiles }).get('3'), '1');
  assert.equal(guessGuests([[entered(10, [4, 'Deleted User']), entered(11, [5, 'Deleted User'])]], { profiles }).size, 0);
  assert.equal(guessGuests([[entered(10, [6, 'Mike'])], [entered(11, [7, 'Mike'])]], { profiles }).size, 0);
  // a guest beside the account with its name in one bracket is someone else
  assert.equal(guessGuests([[entered(10, [8, 'Rex'], [1, 'Rex'])]], { profiles }).size, 0);
  // a player whose account nobody has looked up yet isn't treated as a guest
  assert.equal(guessGuests([[entered(10, [90, 'New']), entered(11, [91, 'New'])]], { profiles }).size, 0);
});

test('a merged person links to the account they use most, not the oldest id the merge keeps', (t) => {
  const { root, write } = fixture(t);
  write('research/first/player-slugs.json', { 234080: 'user/rare', 2649169: 'user/main' });
  write('research/first/attendance-ultimate.json', [entered(10, [2649169, 'C']), entered(11, [2649169, 'C']), entered(12, [234080, 'C'])]);
  const { folded, mainProfiles, profiles } = loadPlayerIdentities(root);
  assert.equal(folded.get('2649169'), '234080');
  assert.equal(mainProfiles.get('234080'), 'user/main');
  // each account still knows its own page, for the popup that chooses between them
  assert.equal(profiles['234080'], 'user/rare');
});

test('an owner-confirmed group takes guests in and never moves, and ghostsOf stays the certain merges', (t) => {
  const { root, write } = fixture(t);
  write('research/first/player-slugs.json', { 1176894: 'user/sama', 3320911: null, 500: null, 600: null });
  write('research/first/attendance-ultimate.json', [entered(10, [1176894, 'Samatron']), entered(11, [500, 'Samatron']), entered(12, [600, 'Lone'])]);
  const { folded, guessed, ghostsOf } = loadPlayerIdentities(root);
  assert.equal(guessed.get('500'), '1176894');
  assert.equal(folded.get('500'), '1176894');
  assert.equal(folded.get('3320911'), '1176894');
  assert.equal(guessed.has('600'), false);
  assert.ok(!ghostsOf.get('1176894').includes('500'));
  assert.equal(loadPlayerAliases(root).folded.has('500'), false);
});

test('query aliases validate numeric ids and extraction never treats event, entrant or set ids as players', () => {
  assert.throws(() => aliases(['1) { id }'], 'p', 'player', 'id user { slug }'), /bad start.gg id/);
  assert.deepEqual([...collectPlayerIds({ id: 100, eventId: 200, entrants: [{ id: 300, players: [person(4)] }], sets: [{ id: 400, wPlayers: [person(5)], lPlayers: [person('invalid')] }] })], ['4', '5']);
});
