import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fakeDocument, fakeStorage } from '../helpers/fake-dom.js';

const html = readFileSync('web/index.html', 'utf8');
const [, builtIn] = html.match(/data-bot=["']([^"']+)["']/);
const INVITE = 'https://discord.gg/DZr28HYrWM';

test('the hub loads and frames only what its policy allows', () => {
  const { headers: [{ headers }] } = JSON.parse(readFileSync('web/vercel.json', 'utf8'));
  const sent = Object.fromEntries(headers.map(({ key, value }) => [key, value]));
  const policy = new Map(sent['Content-Security-Policy'].split(';').map((rule) => {
    const [name, ...sources] = rule.trim().split(/\s+/);
    return [name, sources];
  }));

  const loaded = [...html.matchAll(/<(script|link)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/g)];
  assert.equal(loaded.length, 3, 'an icon, a stylesheet and a script');
  for (const [, tag, address] of loaded) {
    if (address.startsWith('/')) {
      assert.ok(existsSync(`web${address}`), address);
      assert.deepEqual(policy.get(tag === 'script' ? 'script-src' : 'style-src'), ["'self'"]);
    } else {
      assert.deepEqual(policy.get('img-src'), [new URL(address).origin]);
    }
  }
  assert.deepEqual(policy.get('frame-src'), ['https://*.up.railway.app']);
  assert.deepEqual(policy.get('connect-src'), ["'none'"]);
  assert.ok(html.includes('name="viewport" content="width=device-width,initial-scale=1"'));
  assert.equal(new URL(builtIn).hostname.endsWith('.up.railway.app'), true);

  // nothing else loads, and nobody else can frame the page
  for (const rule of ['default-src', 'object-src', 'base-uri', 'form-action', 'frame-ancestors']) {
    assert.deepEqual(policy.get(rule), ["'none'"]);
  }
  assert.deepEqual(policy.get('upgrade-insecure-requests'), []);
  assert.equal(sent['X-Content-Type-Options'], 'nosniff');
  assert.equal(sent['X-Frame-Options'], 'DENY');
  assert.equal(sent['Referrer-Policy'], 'no-referrer');
  assert.equal(sent['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.equal(sent['Cross-Origin-Resource-Policy'], 'same-origin');
  assert.equal(sent['Origin-Agent-Cluster'], '?1');
  assert.equal(sent['X-XSS-Protection'], '0');
  assert.match(sent['Permissions-Policy'], /camera=\(\),.*geolocation=\(\),.*microphone=\(\)/);
  assert.doesNotMatch(sent['Permissions-Policy'], /clipboard-write/);
});

test('the hub links to the bot test server, opening outside the panel', () => {
  const link = html.match(/<a [^>]*href="(https:\/\/discord\.gg\/[^"]+)"[^>]*>/);
  assert.ok(link);
  assert.equal(link[1], INVITE);
  assert.match(link[0], /target="_blank"/);
  assert.match(link[0], /rel="noopener noreferrer"/);
});

// runs the page's script with the bot it was deployed with, what's in the address bar and what this browser remembers
let opened = 0;
async function openHub({ bot = '', search = '', remembered = {} }) {
  const doc = fakeDocument();
  doc.body.dataset.bot = bot;
  doc.getElementById('setup').hidden = true;
  const page = { $: doc.getElementById, storage: fakeStorage(remembered), reloads: 0 };
  const location = { search, reload: () => { page.reloads += 1; } };
  Object.assign(globalThis, { document: doc, localStorage: page.storage, location });
  await import(`../../web/app.js?open=${opened += 1}`);
  page.element = doc.querySelector('iframe');
  page.frame = page.element?.src;
  return page;
}

test('the hub frames its own bot, whatever a link says, with the frame locked down', async () => {
  const { $, frame, element } = await openHub({ bot: builtIn, search: '?bot=https://look-alike.example' });
  assert.equal(frame, `${builtIn}/master`);
  assert.equal($('setup').hidden, true);
  assert.equal(element.allow, 'clipboard-write');
  assert.equal(element.referrerPolicy, 'no-referrer');
  // without the last one, a start.gg or discord page opened from the panel couldn't even take a sign-in
  assert.equal(
    element.getAttribute('sandbox'),
    'allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox',
  );
});

test('a hub with no bot of its own asks for one and remembers it', async () => {
  const { $, storage, frame } = await openHub({});
  assert.equal(frame, undefined);
  assert.equal($('setup').hidden, false);
  for (const wrong of [
    '', 'http://bot.up.railway.app', 'https://bot.up.railway.app/master', 'https://look-alike.example',
    'https://evil.up.railway.app.example', 'https://user:pass@bot.up.railway.app', 'https://bot.up.railway.app:8443',
  ]) {
    $('bot').value = wrong;
    $('save').click();
    assert.match($('err').textContent, /not an https Railway address/, wrong);
  }
  assert.equal(storage.getItem('master_bot'), null);
  $('bot').value = ' https://bot.up.railway.app ';
  $('save').click();
  assert.equal(storage.getItem('master_bot'), 'https://bot.up.railway.app');

  assert.equal((await openHub({ remembered: { master_bot: 'https://bot.up.railway.app' } })).frame, 'https://bot.up.railway.app/master');
  assert.equal((await openHub({ search: '?bot=https://other.up.railway.app' })).frame, 'https://other.up.railway.app/master');
});
