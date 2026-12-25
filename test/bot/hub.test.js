import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the old Vercel address forwards to the bot', () => {
  const { redirects: [{ destination, permanent }] } = JSON.parse(readFileSync('web/vercel.json', 'utf8'));
  assert.match(destination, /^https:\/\/[a-z0-9-]+\.up\.railway\.app\/:path\*$/);
  // a browser remembers a permanent one for good, and the site can move
  assert.equal(permanent, false);
});
