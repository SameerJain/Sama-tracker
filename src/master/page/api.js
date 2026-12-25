// asks the bot for something, or for a change when there's a body. what goes wrong comes back as an error that says what to
// do. status is what the bot answered with. lost means it may never have arrived, and again that it needs a newer login
export async function ask({ win }, path, body) {
  const change = body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const response = await win.fetch(path, change).catch(() => null);
  const data = (await response?.json().catch(() => null)) ?? {};
  if (response?.ok) return data;
  const status = response?.status ?? 0;
  const lost = !data.error && [0, 502, 503, 504].includes(status);
  let said = data.error ?? `Something went wrong on the bot's side (error ${status}).`;
  if (lost) said = "Can't reach the bot. It may be restarting, so try again in a minute.";
  if (body && status === 401) said = "You're logged out. Log in again in another tab, then come back and try this again.";
  throw Object.assign(new Error(said), { status, lost, again: data.again === true });
}

export const getServer = (page, id) => ask(page, `/api/server?id=${encodeURIComponent(id)}`);

// does something in the open server, or in another one when it's named. the account and admin pages have their own
export function act(page, action, params, server = page.route.area === 'server' && page.snap.current) {
  return server ? ask(page, '/api/server', { server, action, params }) : ask(page, `/api/${page.route.area}`, { action, params });
}
