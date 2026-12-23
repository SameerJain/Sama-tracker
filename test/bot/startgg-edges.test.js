import assert from 'node:assert/strict';
import test from 'node:test';
import { mockApi } from '../helpers/startgg.js';
import * as startgg from '../../src/startgg/index.js';

const profile = (id) => ({ slug: `user/${id}`, images: [], player: { gamerTag: `Player ${id}` }, authorizations: [] });

test('a group of lookups start.gg says is too complex gets split in half until it fits', async () => {
  const groups = [];
  globalThis.fetch = async (_url, options) => {
    const ids = [...JSON.parse(options.body).query.matchAll(/\bu(\d+): user/g)].map(([, id]) => id);
    groups.push(ids.length);
    if (ids.length > 1) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'Your query complexity is too high.' }] }) };
    return { ok: true, status: 200, json: async () => ({ data: { [`u${ids[0]}`]: profile(ids[0]) } }) };
  };
  const found = await startgg.getProfiles(['1', '2', '3']);
  assert.deepEqual(found.map(([id, each]) => [id, each.tag]), [['1', 'Player 1'], ['2', 'Player 2'], ['3', 'Player 3']]);
  // all three, then two and one, then the two apart
  assert.deepEqual(groups.toSorted(), [1, 1, 1, 2, 3]);
});

test('one lookup too complex to split, or any other error, comes back as the error it is', async () => {
  const says = (message) => { globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ errors: [{ message }] }) }); };
  says('Your query complexity is too high.');
  await assert.rejects(startgg.getProfiles(['1']), /complexity/);
  says('Something else broke');
  await assert.rejects(startgg.getProfiles(['1', '2']), /Something else broke/);
});

test('character art downloads once and is shared, and one that failed gets tried again', async () => {
  const asked = [];
  let down = true;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('api.start.gg')) {
      return { ok: true, status: 200, json: async () => ({ data: { videogame: { characters: [{ name: 'Fox', images: [{ url: 'https://images.start.gg/fox.png' }] }] } } }) };
    }
    asked.push(String(url));
    if (down) return { ok: false, status: 503 };
    return { ok: true, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(4) };
  };
  await assert.rejects(startgg.getCharacterArt('Fox', 999), /503/);
  down = false;
  // the failed one isn't kept, and two at once share the retry
  const [first, second] = await Promise.all([startgg.getCharacterArt('Fox', 999), startgg.getCharacterArt('Fox', 999)]);
  assert.equal(first, second);
  assert.equal(first.name, 'character-999.png');
  assert.equal(await startgg.getCharacterArt('Fox', 999), first);
  assert.deepEqual(asked, ['https://images.start.gg/fox.png', 'https://images.start.gg/fox.png']);
});

test('a profile or tournament link that finds nobody is remembered for 5 minutes', async () => {
  let requests = 0;
  mockApi(() => {
    requests++;
    return { user: null, tournament: null };
  });
  for (let i = 0; i < 2; i++) {
    assert.equal(await startgg.getPlayer('missing-person'), null);
    assert.equal(await startgg.getRegistration('missing-tournament'), null);
  }
  assert.equal(requests, 2);
  startgg.forgetMisses();
  assert.equal(await startgg.getPlayer('missing-person'), null);
  assert.equal(requests, 3);
});
