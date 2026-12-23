async function ask({ win, password }, path, body) {
  const headers = { Authorization: `Bearer ${password}` };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await win.fetch(path, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  const data = await response.json().catch(() => ({}));
  if (response.status === 403) throw new Error("That password didn't work.");
  if (!response.ok) throw new Error(data.error || `Something went wrong on the bot's side (error ${response.status}).`);
  return data;
}

// everything about one server, or the bot's first one when none is picked yet
export const getSnapshot = (page, guildId) => ask(page, `/api/master/snapshot${guildId ? `?guildId=${encodeURIComponent(guildId)}` : ''}`);

export const act = (page, action, params, guildId = page.snap.current) => ask(page, '/api/master/action', { guildId, action, params });
