import http from 'node:http';
import { handleMaster } from './master/index.js';
import { state } from './store.js';

// railway asks /health before switching traffic to a new deploy, so it only answers 200 once the bot is logged in and
// tracking. the website is served from the same port
let ready = false;
let server;

// on every answer, since anyone can reach this port: https only, files are what they say they are, other sites can't load
// them or hold on to the tab, and the page never gets a camera and the like
const LOCKED_DOWN = new Headers({
  'strict-transport-security': 'max-age=63072000',
  'x-content-type-options': 'nosniff',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), display-capture=(), geolocation=(), microphone=(), payment=(), usb=()',
});

export function setHealthReady(value) {
  ready = value;
}

function healthStatus() {
  // a killed bot is still up, and the website has to stay reachable to bring it back
  if (state.emergency.killed) return [200, 'killed'];
  return ready ? [200, 'ok'] : [503, 'starting'];
}

async function answer(req, res) {
  // not new URL(), which throws on a path like //[. the port is public on railway, and a throw in here takes the bot down
  const [path] = req.url.split('?');
  const isHealthCheck = req.method === 'GET' && path === '/health';
  res.setHeaders(LOCKED_DOWN);
  if (!isHealthCheck && await handleMaster(req, res).catch(() => false)) return;
  const [code, status] = isHealthCheck ? healthStatus() : [404, 'not found'];
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ status }));
}

// railway sets PORT
export function startHealth(port = Number(process.env.PORT) || 3000) {
  server = http.createServer(answer);
  // with no listener a taken port throws and takes the bot down with it. a failed healthcheck is the right signal for
  // railway, and a local run doesn't need one
  server.on('error', (err) => {
    console.error(`the health check couldn't listen on port ${port} (${err.message}), the bot keeps running without it`);
  });
  return server.listen(port);
}

export const stopHealth = () => new Promise((resolve) => server.close(resolve));
