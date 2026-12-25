// tells whoever runs the bot that something broke, through a webhook into a private discord channel, so it gets through
// even when the bot's own login is what's broken. ALERT_WEBHOOK is its address, and without one it's only in the log
const EVERY_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
// when each kind of problem last went out, so one that keeps happening is one message an hour
const sent = new Map();

export async function alertOwner(problem, detail = '', now = Date.now()) {
  const address = process.env.ALERT_WEBHOOK;
  if (!address || now - (sent.get(problem) ?? 0) < EVERY_MS) return;
  sent.set(problem, now);
  const content = `**${problem}**\n${detail}\n-# At most once an hour. The rest is in the host's log.`.slice(0, 2000);
  try {
    const res = await fetch(address, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    // never the address, which is all anyone needs to post there
    console.error(`couldn't send an alert (${err.name === 'TypeError' ? 'no answer' : err.message})`);
  }
}

// for a catch that sees every kind of failure. start.gg, slippi or discord saying no isn't the bot being broken
export function alertBug(problem, err) {
  if (!/^(ApiError|DiscordAPIError|HTTPError)/.test(err?.name)) return alertOwner(problem, err?.message);
}
