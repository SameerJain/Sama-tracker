import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-startgg-edges-'));
process.env.STATE_DIR = directory;
delete process.env.ANTHROPIC_API_KEY;
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });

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
