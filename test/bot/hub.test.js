import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the old Vercel address forwards to the bot', () => {
  const { redirects: [{ source, destination, permanent }] } = JSON.parse(readFileSync('web/vercel.json', 'utf8'));
  // "/:path*" looks right but Vercel doesn't match the home page with it
  for (const path of ['/', '/servers', '/some/old/page'])
    assert.match(path.replace(new RegExp(`^${source}$`), destination), new RegExp(`^https://[a-z0-9-]+\\.up\\.railway\\.app${path}$`));
  // a browser remembers a permanent one for good, and the site can move
  assert.equal(permanent, false);
});
