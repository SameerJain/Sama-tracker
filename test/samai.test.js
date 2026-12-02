import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'sama-samai-'));
process.env.STATE_DIR = directory;
// the fun posts would call Claude on import
delete process.env.ANTHROPIC_API_KEY;
const { askSamAi, SAM_AI } = await import('../src/samai.js');
const { samAi } = await import('../src/embeds/system.js');
const { state } = await import('../src/store.js');
const { ApiError } = await import('../src/errors.js');
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });
beforeEach(() => { state.messages = {}; });

// what sam.ai's site got asked, and a reply in place of it
function site(reply) {
  const asked = [];
  globalThis.fetch = async (url, options) => {
    asked.push({ url, ...options, body: JSON.parse(options.body) });
    return reply();
  };
  return asked;
}
const answers = (text) => () => ({ ok: true, status: 200, text: async () => text });
const haiku = (create) => ({ messages: { create } });
const said = (text) => async () => ({ content: [{ type: 'text', text }] });

test('asks sam.ai one question as its own page, with no history', async () => {
  const asked = site(answers('lucina, i just press A\n'));
  const nobody = haiku(async () => assert.fail('an english server needs no rewrite'));
  assert.equal(await askSamAi('whats your main', '42', nobody), 'lucina, i just press A');
  assert.equal(asked[0].url, `${SAM_AI}/api/chat`);
  assert.equal(asked[0].method, 'POST');
  // the site turns away any other origin
  assert.equal(asked[0].headers.Origin, SAM_AI);
  assert.deepEqual(asked[0].body, { messages: [{ role: 'user', content: 'whats your main' }], sessionId: 'discord-42' });
});

test('a failure names sam.ai, with the status when it answered', async () => {
  const fails = async (reply, status) => {
    site(reply);
    await assert.rejects(askSamAi('hi', '1', null), (err) => err instanceof ApiError && err.source === 'sam.ai' && err.status === status);
  };
  await fails(() => { throw new Error('timed out'); }, null);
  await fails(() => ({ ok: true, status: 200, text: async () => { throw new Error('cut off'); } }), null);
  await fails(() => ({ ok: false, status: 403 }), 403);
  await fails(answers('  \n'), 200);
});

test('a spanish server gets the answer rewritten in the same voice, or the english when that fails', async () => {
  state.messages = { language: 'es' };
  site(answers('lucina, i just press A'));
  const sent = [];
  const rewritten = await askSamAi('cual es tu main', '7', haiku(async (request) => { sent.push(request); return said('lucina, solo aprieto A')(); }));
  assert.equal(rewritten, 'lucina, solo aprieto A');
  assert.match(sent[0].system, /Latin American Spanish with tú/);
  assert.deepEqual(sent[0].messages, [{ role: 'user', content: 'lucina, i just press A' }]);

  assert.equal(await askSamAi('hola', '8', haiku(async () => { throw new Error('overloaded'); })), 'lucina, i just press A');
  assert.equal(await askSamAi('hola', '9', haiku(said(''))), 'lucina, i just press A');
  // no key, so no rewrite
  assert.equal(await askSamAi('hola', '10', null), 'lucina, i just press A');
});

test('the card quotes the question above the answer, with sam.ai\'s picture', () => {
  const [card] = samAi('whats your main', 'lucina\nsome zss');
  assert.equal(card.data.title, 'sam.ai');
  assert.equal(card.data.url, SAM_AI);
  assert.equal(card.data.thumbnail.url, `${SAM_AI}/pfp.jpg`);
  assert.equal(card.data.description, '> whats your main\n\nlucina\nsome zss');
});
