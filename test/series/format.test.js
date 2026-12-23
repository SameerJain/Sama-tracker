import assert from 'node:assert/strict';
import test from 'node:test';
import { tiedNames, topOf, topWithTies } from '../../src/format.js';

test('everyone level on top counts, and a list keeps whoever ties the last of it', () => {
  const rows = [5, 5, 3, 3, 1].map((wins) => ({ wins }));
  const winsOf = (row) => row.wins;
  assert.deepEqual([topOf(rows, winsOf), topOf([], winsOf)], [rows.slice(0, 2), []]);
  assert.deepEqual([['A'], ['A', 'B', 'C'], ['A', 'B', 'C', 'D']].map((names) => tiedNames(names)), ['A', 'A, B, C', '4 tied']);
  for (const [length, kept] of [[3, 4], [4, 4], [9, 5]]) assert.deepEqual(topWithTies(rows, length, winsOf), rows.slice(0, kept));
  assert.deepEqual(topWithTies([], 3, winsOf), []);
});
