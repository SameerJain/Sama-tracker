import http from 'node:http';
import { handleMaster } from './master.js';
import { state } from './store.js';

// railway hits this before switching traffic to a new deploy, so it only answers
// 200 once the bot is logged in and tracking. anything else is still starting or stopping
let ready = false;
let server = null;

// on every answer, since anyone can reach this port: https only, files are what they say they are, other sites can't load
// them or hold on to the tab, and the page never gets a camera and the like
const LOCKED_DOWN = new Headers({
  'strict-transport-security': 'max-age=63072000',
  'x-content-type-options': 'nosniff',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), display-capture=(), geolocation=(), microphone=(), payment=(), usb=()',
});

export const isHealthReady = () => ready;

export function setHealthReady(value = true) {
  ready = value;
}

// railway injects PORT, which doubles as the healthcheck port. anywhere else it listens on 3000
export function healthPort(env = process.env) {
  const port = Number(env.PORT);
  return Number.isInteger(port) && port > 0 ? port : 3000;
}

export function startHealth(port = healthPort()) {
  if (server) return server;
  const created = http.createServer(async (req, res) => {
    // not new URL(): a path like //[ makes it throw, and a throw in here takes the whole bot down. this port is
    // public on railway, so anyone could send one
    const path = (req.url ?? '').split('?')[0];
    res.setHeaders(LOCKED_DOWN);
    if (req.method === 'GET' && path === '/health') {
      // killed still answers 200: the process is up and /master has to stay reachable to bring it back
      const killed = Boolean(state.emergency?.killed);
      const code = killed || ready ? 200 : 503;
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: killed ? 'killed' : ready ? 'ok' : 'starting' }));
      return;
    }
    if (await handleMaster(req, res).catch(() => false)) return;
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'not found' }));
  });
  // with no listener a taken port throws and takes the bot down with it. a failed healthcheck is the
  // right signal for railway, and a local run doesn't need one
  created.on('error', (err) => {
    console.error(`the health check couldn't listen on port ${port} (${err.message}), the bot keeps running without it`);
    if (server === created) server = null;
  });
  server = created;
  server.listen(port);
  return server;
}

export function stopHealth() {
  return new Promise((resolve) => {
    if (!server) return resolve();
    const closing = server;
    server = null;
    closing.close(() => resolve());
  });
}
