import '../helpers/bot.js';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';
import { setHealthReady, startHealth, stopHealth } from '../../src/health.js';
import { state } from '../../src/store.js';

const listening = (server) => new Promise((resolve) => server.on('listening', () => resolve(server.address().port)));

// a server on a free port, stopped once the test is done
async function start(t) {
  t.after(stopHealth);
  return listening(startHealth(0));
}

async function get(port, path) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`);
  return [res.status, await res.json()];
}

test('the health endpoint answers 503 while starting and stopping, and 200 in between', async () => {
  const port = await listening(startHealth(0));
  assert.deepEqual(await get(port, '/health'), [503, { status: 'starting' }]);
  setHealthReady(true);
  // a query string doesn't hide the health check
  assert.deepEqual(await get(port, '/health?from=railway'), [200, { status: 'ok' }]);
  setHealthReady(false);
  assert.deepEqual(await get(port, '/health'), [503, { status: 'starting' }]);
  await stopHealth();
  await assert.rejects(fetch(`http://127.0.0.1:${port}/health`));
  // a shutdown that comes twice still finishes
  await stopHealth();
});

test('a killed bot answers health killed, so the page stays up to bring it back', async (t) => {
  t.after(() => { state.emergency.killed = false; });
  state.emergency.killed = true;
  assert.deepEqual(await get(await start(t), '/health'), [200, { status: 'killed' }]);
});

test('the website is on the same port, and anything it has nothing for is a 404', async (t) => {
  const port = await start(t);
  const page = async (path) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    return [res.status, res.headers.get('content-type')];
  };
  for (const path of ['/', '/login', '/privacy', '/servers']) assert.deepEqual(await page(path), [200, 'text/html; charset=utf-8'], path);
  assert.deepEqual(await get(port, '/api/me'), [401, { error: 'Log in to see this.' }]);
  for (const path of ['/nope', '/master/', '/assets/index.html', '/assets/nope.js', '/assets/sections']) {
    assert.deepEqual(await page(path), [404, 'text/html; charset=utf-8'], path);
  }
  assert.deepEqual(await get(port, '/api/nope'), [404, { status: 'not found' }]);
});

test('every answer from the public port is locked down the same way', async (t) => {
  const port = await start(t);
  for (const path of ['/health', '/', '/assets/main.js', '/api/me', '/nope', '/api/nope']) {
    const { headers } = await fetch(`http://127.0.0.1:${port}${path}`);
    assert.match(headers.get('strict-transport-security'), /^max-age=\d{8}$/, path);
    assert.equal(headers.get('x-content-type-options'), 'nosniff', path);
    assert.equal(headers.get('cross-origin-opener-policy'), 'same-origin', path);
    assert.equal(headers.get('cross-origin-resource-policy'), 'same-origin', path);
    assert.match(headers.get('permissions-policy'), /camera=\(\).*geolocation=\(\).*microphone=\(\)/, path);
    // the page copies the server summary, so this can't turn that off
    assert.doesNotMatch(headers.get('permissions-policy'), /clipboard/, path);
  }
});

// a raw request, since fetch won't send a path this broken. node's URL parser throws on //[, and a throw in the handler
// used to crash the whole bot from anyone who could reach the port
function rawGet(port, path) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(`GET ${path} HTTP/1.1\r\nHost: bot\r\nConnection: close\r\n\r\n`));
    let reply = '';
    socket.on('data', (chunk) => { reply += chunk; });
    socket.on('end', () => resolve(reply.split('\r\n')[0]));
    socket.on('error', reject);
  });
}

test('broken request paths get a 404 instead of taking the bot down', async (t) => {
  const port = await start(t);
  for (const path of ['//[', '//a:b@[x', '//%zz', '/../../etc/passwd', '/assets/../index.js', '/assets/..%2findex.js']) {
    assert.equal(await rawGet(port, path), 'HTTP/1.1 404 Not Found', path);
  }
});

test('it listens on PORT, and a taken one logs and leaves the bot running', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const holder = http.createServer().listen(0);
  process.env.PORT = await listening(holder);
  t.after(() => {
    delete process.env.PORT;
    holder.close();
  });
  await new Promise((resolve) => startHealth().on('error', resolve));
  assert.match(errors.mock.calls[0].arguments[0], new RegExp(`couldn't listen on port ${process.env.PORT}.*keeps running`));
});
