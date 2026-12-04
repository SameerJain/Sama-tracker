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
const { MODEL } = await import('../src/fun/generated.js');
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
const claude = (create) => ({ messages: { create: async (request) => {
  assert.equal(request.model, MODEL);
  return create(request);
} } });
const said = (text) => async () => ({ content: [{ type: 'text', text }] });

test('asks sam.ai one question as its own page, with no history', async () => {
  const asked = site(answers('lucina, i just press A\n'));
  const nobody = claude(async () => assert.fail('an english server needs no rewrite'));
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
  const rewritten = await askSamAi('cual es tu main', '7', claude(async (request) => { sent.push(request); return said('lucina, solo aprieto A')(); }));
  assert.equal(rewritten, 'lucina, solo aprieto A');
  assert.match(sent[0].system, /Latin American Spanish with tú/);
  assert.deepEqual(sent[0].messages, [{ role: 'user', content: 'lucina, i just press A' }]);

  assert.equal(await askSamAi('hola', '8', claude(async () => { throw new Error('overloaded'); })), 'lucina, i just press A');
  assert.equal(await askSamAi('hola', '9', claude(said(''))), 'lucina, i just press A');
  // no key, so no rewrite
  assert.equal(await askSamAi('hola', '10', null), 'lucina, i just press A');
});

test('a picture goes as a discord cdn link on the message', async () => {
  const asked = site(answers('nice pic\n'));
  const nobody = claude(async () => assert.fail('an english server needs no rewrite'));
  assert.equal(await askSamAi('', '43', nobody, 'https://cdn.discordapp.com/pic.png'), 'nice pic');
  assert.deepEqual(asked[0].body, { messages: [{ role: 'user', content: '', image: { type: 'url', url: 'https://cdn.discordapp.com/pic.png' } }], sessionId: 'discord-43' });
});

test('the question can come with a picture, which the card then shows', async () => {
  const asked = site(answers('nice pic\n'));
  const nobody = claude(async () => assert.fail('an english server needs no rewrite'));
  assert.equal(await askSamAi('what is this', '44', nobody, 'https://cdn.discordapp.com/pic.png'), 'nice pic');
  assert.deepEqual(asked[0].body, { messages: [{ role: 'user', content: 'what is this', image: { type: 'url', url: 'https://cdn.discordapp.com/pic.png' } }], sessionId: 'discord-44' });
});

test('the card quotes the question above the answer, with sam.ai\'s picture', () => {
  const [card] = samAi('whats your main', 'lucina\nsome zss');
  assert.equal(card.data.title, 'sam.ai');
  assert.equal(card.data.url, SAM_AI);
  assert.equal(card.data.thumbnail.url, `${SAM_AI}/pfp.jpg`);
  assert.equal(card.data.description, '> whats your main\n\nlucina\nsome zss');
});

test('the card shows a picture the question came with, with no empty quote', () => {
  const [card] = samAi('', 'nice pic', 'https://cdn.discordapp.com/pic.png');
  assert.equal(card.data.image.url, 'https://cdn.discordapp.com/pic.png');
  assert.equal(card.data.description, 'nice pic');
  const [withPrompt] = samAi('what is this', 'nice pic', 'https://cdn.discordapp.com/pic.png');
  assert.equal(withPrompt.data.image.url, 'https://cdn.discordapp.com/pic.png');
  assert.match(withPrompt.data.description, /> what is this/);
});

test('a non-string prompt goes as text, and only an https picture goes along', async () => {
  const asked = site(answers('ok\n'));
  const nobody = claude(async () => assert.fail('an english server needs no rewrite'));
  assert.equal(await askSamAi(42, '50', nobody), 'ok');
  assert.deepEqual(asked[0].body.messages, [{ role: 'user', content: '42' }]);

  // sam.ai only takes pictures, so a plain http link or a non-link stays out of the request
  assert.equal(await askSamAi('hi', '51', nobody, 'http://evil/x.png'), 'ok');
  assert.deepEqual(asked[1].body.messages, [{ role: 'user', content: 'hi' }]);
  assert.equal(await askSamAi('hi', '52', nobody, 123), 'ok');
  assert.deepEqual(asked[2].body.messages, [{ role: 'user', content: 'hi' }]);
});

test('a spanish server with a picture still rewrites the answer and keeps the picture', async () => {
  state.messages = { language: 'es' };
  const asked = site(answers('nice pic'));
  const sent = [];
  const out = await askSamAi('que es esto', '60', claude(async (request) => { sent.push(request); return said('qué foto')(); }), 'https://cdn.discordapp.com/pic.png');
  assert.equal(out, 'qué foto');
  assert.deepEqual(sent[0].messages, [{ role: 'user', content: 'nice pic' }]);
  assert.deepEqual(asked[0].body.messages, [{ role: 'user', content: 'que es esto', image: { type: 'url', url: 'https://cdn.discordapp.com/pic.png' } }]);
});

test('a long answer splits into cards with the picture only on the first', () => {
  const cards = samAi('what is this', 'a '.repeat(3000), 'https://cdn.discordapp.com/pic.png');
  assert.ok(cards.length > 1);
  assert.equal(cards[0].data.image.url, 'https://cdn.discordapp.com/pic.png');
  assert.equal(cards.slice(1).every((card) => card.data.image === undefined), true);
});
