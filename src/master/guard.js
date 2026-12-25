import { isIPv6 } from 'node:net';

// what stands between the public port and everything else: how often one address can ask, and whether a change really came
// from the website's own page

const MINUTE_MS = 60_000;
// past this many addresses the oldest go, so made-up ones can't grow memory
const MOST_KEYS = 5000;

// counts what someone did in the last while. over says how many seconds are left to wait, or 0 when they can go on
export function limiter(most, minutes) {
  const times = new Map();
  const recent = (key) => (times.get(key) ?? []).filter((at) => at > Date.now() - minutes * MINUTE_MS);
  return {
    over(key) {
      const list = recent(key);
      return list.length < most ? 0 : Math.ceil((list[0] + minutes * MINUTE_MS - Date.now()) / 1000);
    },
    note(key) {
      const list = [...recent(key), Date.now()];
      // last in line again, so the ones that go are the ones not seen for longest
      times.delete(key);
      times.set(key, list);
      if (times.size > MOST_KEYS) times.delete(times.keys().next().value);
    },
    forget: (key) => times.delete(key),
  };
}

// railway's edge sets x-real-ip to the caller's address and replaces any copy they send. one home gets a whole /64 of
// ipv6 addresses, so those count as one
export function callerOf(req) {
  const address = String(req.headers['x-real-ip'] ?? req.socket?.remoteAddress ?? '');
  if (!isIPv6(address) || address.startsWith('::ffff:')) return address;
  const [head, tail = ''] = address.split('::');
  const groups = (part) => part.split(':').filter(Boolean);
  const zeros = Array(Math.max(0, 8 - groups(head).length - groups(tail).length)).fill('0');
  return [...groups(head), ...(address.includes('::') ? zeros : []), ...groups(tail)].slice(0, 4).join(':');
}

export function tooMany(seconds, doing) {
  const minutes = Math.ceil(seconds / 60);
  return {
    status: 429,
    headers: { 'retry-after': String(seconds) },
    error: `${doing} Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
  };
}

// where the website is. never taken from the request, since anyone can send any host name
export function siteUrl() {
  const { SITE_URL, RAILWAY_PUBLIC_DOMAIN, PORT = '3000' } = process.env;
  if (SITE_URL) return SITE_URL.replace(/\/+$/, '');
  return RAILWAY_PUBLIC_DOMAIN ? `https://${RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${PORT}`;
}

// the same for a link in discord, or null when nobody there could log in to it or open it
export function publicSite(path = '') {
  const { DISCORD_CLIENT_SECRET, SITE_URL, RAILWAY_PUBLIC_DOMAIN } = process.env;
  return DISCORD_CLIENT_SECRET && (SITE_URL || RAILWAY_PUBLIC_DOMAIN) ? `${siteUrl()}${path}` : null;
}

// where people get help from whoever runs the bot, the same link the website has
export const SUPPORT = 'https://discord.gg/DZr28HYrWM';

// another website can make a browser send a request here, but it can't send one that says it came from this site, or one
// that's json. why a change is turned down, or nothing
export function notFromHere({ headers }) {
  if (!/^application\/json\b/i.test(headers['content-type'] ?? '')) return { status: 415, error: 'Send this as JSON.' };
  const site = headers['sec-fetch-site'];
  if (headers.origin === siteUrl() && (site === undefined || site === 'same-origin')) return null;
  return { status: 403, error: `Open the website at ${siteUrl()} to make changes. This request came from somewhere else.` };
}
