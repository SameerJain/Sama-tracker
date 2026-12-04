import crypto from 'node:crypto';
import { guildLocal, isMultiGuild, state, save } from './store.js';
import { MESSAGE_TYPES, THREAD_MODES, TOURNAMENT_POSTS, messageSettings } from './message-settings.js';
import { getPlayer, getRegistration } from './startgg.js';
import { checkDmReminders, checkRegReminders, checkTournaments, newTracked, trackTournament } from './tracker.js';
import { secondsNow } from './tracker/shared.js';

// closed master web view. same pattern as sam.ai's admin page: one password kept in the env,
// sent as Authorization: Bearer, checked on every API call. the page itself holds no data.
export const masterKey = (env = process.env) => env.MASTER_KEY ?? env.ADMIN_SECRET ?? '';

export function masterAuthorized(req, env = process.env) {
  const key = masterKey(env);
  if (!key) return false;
  // same length first so the compare itself leaks nothing about the key
  const got = Buffer.from(String(req.headers?.authorization ?? ''));
  const want = Buffer.from(`Bearer ${key}`);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// read-only snapshot of one server. inside the guild so the state proxy reads that server's copy.
// structuredClone so the page can't hold (or change) the live objects
function readSnapshot() {
  return structuredClone({
    channelId: state.channelId,
    settings: messageSettings(),
    players: state.players,
    links: state.links,
    slippi: state.slippi,
    tournaments: state.tournaments,
    pings: {
      calls: state.callPings,
      next: state.nextPings,
      streams: state.streamPings,
      registration: state.regPings,
      dm_registration: state.regDmPings,
      dm_start: state.startDmPings,
    },
    toRole: state.toRole,
    socials: state.socials,
    threads: state.threads,
    discordEvents: state.discordEvents,
    buttons: state.buttons,
    nextPosts: state.nextPosts,
    resultPosts: state.resultPosts,
    callPosts: state.callPosts,
    deploy: state.deploy,
  });
}

function withGuild(guildId, fn) {
  if (isMultiGuild() && guildId) return guildLocal.run(guildId, fn);
  return fn();
}

export function masterGuilds() {
  return Object.keys(state.guilds);
}

// only a server the bot knows, else the default. anything else, like __proto__,
// falls back instead of reading or making a junk entry
function knownGuild(guildId) {
  const guilds = masterGuilds();
  return guildId != null && guilds.includes(guildId) ? guildId : guilds[0] ?? null;
}

export function masterSnapshot(guildId) {
  const current = knownGuild(guildId);
  const data = withGuild(current, readSnapshot);
  return { guilds: masterGuilds(), current, multi: isMultiGuild(), ...data };
}

// start.gg/user/f64a83c8 or just f64a83c8
const profileSlug = (input) => input.match(/user\/([\w-]+)/)?.[1] ?? input.trim();

// start.gg/tournament/genesis-x/details, a short link like start.gg/genesis, or just the slug
const tournamentSlug = (input) => {
  const path = input.replace(/^(https?:\/\/)?(www\.)?(start|smash)\.gg\//, '');
  return path.match(/tournament\/([\w-]+)/)?.[1] ?? path.split(/[/?#]/)[0];
};

const PING_LISTS = {
  calls: 'callPings', next: 'nextPings', streams: 'streamPings',
  registration: 'regPings', dm_registration: 'regDmPings', dm_start: 'startDmPings',
};

// every write the page can do. params come from JSON, so validate shapes, not discord permissions:
// whoever has the master key is the owner
export async function masterAction(guildId, action, params = {}) {
  const current = guildId ?? masterGuilds()[0];
  // writes fail closed: a typo must not make a junk server, and __proto__ must not reach the store
  if (current != null && !masterGuilds().includes(current)) return { error: 'unknown server' };
  return withGuild(current, async () => {
    if (action === 'settings') return settingsAction(params.changes ?? {});
    if (action === 'track.add') return trackAddAction(params.profile);
    if (action === 'track.remove') return trackRemoveAction(params.userId);
    if (action === 'track.posts') return trackPostsAction(params.player, params.sets, params.stream);
    if (action === 'notify') return notifyAction(params.discordId, params.ping, params.on);
    if (action === 'tournament.add') return tournamentAddAction(params.tournament);
    if (action === 'tournament.remove') return tournamentRemoveAction(params.id);
    if (action === 'tournament.posts') return tournamentPostsAction(params.id, params.changes ?? {});
    if (action === 'check') return checkAction(params.name);
    return { error: `unknown action ${action}` };
  });
}

function settingsAction(changes) {
  const saved = {};
  for (const [key, value] of Object.entries(changes)) {
    if (Object.hasOwn(MESSAGE_TYPES, key) && typeof value === 'boolean') saved[key] = value;
    else if (key === 'setColors' && typeof value === 'boolean') saved[key] = value;
    else if (key === 'threads' && Object.hasOwn(THREAD_MODES, value)) saved[key] = value;
    else if (key === 'eventLength' && Number.isInteger(value) && value >= 2 && value <= 12) saved[key] = value;
    else if (key === 'recapDay' && Number.isInteger(value) && value >= 0 && value <= 6) saved[key] = value;
    else if (key === 'recapTime' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)) saved[key] = value;
    else if (key === 'timezone' && typeof value === 'string') {
      try {
        saved.timezone = new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone;
      } catch { /* unknown zone, skip */ }
    } else if (key === 'language' && (value === 'en' || value === 'es')) saved[key] = value;
    else if (key === 'channelId' && typeof value === 'string' && value) saved.channelId = value;
  }
  const previous = messageSettings();
  const now = secondsNow();
  const reenabled = Object.keys(MESSAGE_TYPES).filter((type) => saved[type] && !previous[type]);
  if (reenabled.length) saved.enabledAt = { ...previous.enabledAt, ...Object.fromEntries(reenabled.map((type) => [type, now])) };
  if (['recapDay', 'recapTime', 'timezone'].some((key) => saved[key] !== undefined && saved[key] !== previous[key])) saved.recapChangedAt = now;
  if (saved.channelId) state.channelId = saved.channelId;
  delete saved.channelId;
  state.messages = { ...state.messages, ...saved };
  save();
  return { ok: true, settings: messageSettings() };
}

async function trackAddAction(profile) {
  if (!profile || typeof profile !== 'string') return { error: 'paste a start.gg profile link or ID' };
  const player = await getPlayer(profileSlug(profile));
  if (!player) return { error: `couldn't find a start.gg player for ${profile.slice(0, 100)}` };
  if (state.players[player.userId]) return { ok: true, already: true, player: state.players[player.userId] };
  state.players[player.userId] = newTracked(player);
  save();
  return { ok: true, player: state.players[player.userId] };
}

function trackRemoveAction(userId) {
  const player = state.players[String(userId)];
  if (!player) return { error: 'they aren\'t tracked anymore' };
  delete state.players[String(userId)];
  save();
  return { ok: true, tag: player.tag };
}

function trackPostsAction(player, sets, stream) {
  const apply = (entry) => {
    if (sets === 'on' || sets === 'off') {
      if (sets === 'on' && entry.setResults === false) entry.setResultsOnAt = secondsNow();
      entry.setResults = sets === 'on';
    }
    if (stream === 'on' || stream === 'off') entry.streamAlerts = stream === 'on';
  };
  if (player === 'all') {
    for (const entry of Object.values(state.players)) apply(entry);
  } else {
    const entry = state.players[String(player)];
    if (!entry) return { error: 'they aren\'t tracked anymore' };
    apply(entry);
  }
  save();
  return { ok: true };
}

function notifyAction(discordId, ping, on) {
  const list = PING_LISTS[ping];
  if (!discordId || !list || typeof on !== 'boolean') return { error: 'pick a person, a ping and on or off' };
  state[list] = state[list].filter((each) => each !== discordId);
  if (on) state[list].push(discordId);
  save();
  return { ok: true };
}

async function tournamentAddAction(input) {
  if (!input || typeof input !== 'string') return { error: 'paste a start.gg tournament link' };
  const found = await getRegistration(tournamentSlug(input));
  if (!found) return { error: `couldn't find a start.gg tournament for ${input.slice(0, 100)}` };
  if (state.tournaments[found.id]?.tracked) return { ok: true, already: true, id: found.id };
  const tournament = state.tournaments[found.id] ??= {
    id: found.id, name: found.name, slug: found.slug, startAt: found.startAt, endAt: found.endAt,
    city: found.city, addrState: found.addrState, venueName: found.venueName,
    venueAddress: found.venueAddress, isOnline: found.isOnline,
    images: (found.images ?? []).filter((image) => image.type === 'profile').map(({ url }) => ({ url })),
    entries: [], userIds: [],
  };
  trackTournament(tournament, 'manual');
  save();
  return { ok: true, id: found.id, name: found.name };
}

function tournamentRemoveAction(id) {
  const tournament = state.tournaments[String(id)];
  if (!tournament?.tracked) return { error: 'it isn\'t tracked anymore' };
  delete tournament.tracked;
  delete tournament.reminder;
  delete tournament.crew;
  save();
  return { ok: true, name: tournament.name };
}

function tournamentPostsAction(id, changes) {
  const tournament = state.tournaments[String(id)];
  if (!tournament?.tracked) return { error: 'it isn\'t tracked anymore' };
  tournament.tracked.posts ??= {};
  tournament.tracked.onAt ??= {};
  const now = secondsNow();
  for (const [kind, value] of Object.entries(changes)) {
    if (!TOURNAMENT_POSTS.includes(kind)) continue;
    if (value === 'default') delete tournament.tracked.posts[kind];
    else if (value === 'on' || value === 'off') {
      const was = tournament.tracked.posts[kind] ?? 'default';
      tournament.tracked.posts[kind] = value === 'on';
      if (value === 'on' && was !== true && kind !== 'registration') tournament.tracked.onAt[kind] = now;
      // no onAt for registration, like the discord path: reminders start from the next one still to come
      if (kind === 'registration') delete tournament.tracked.onAt.registration;
    }
  }
  save();
  return { ok: true, posts: tournament.tracked.posts };
}

async function checkAction(name) {
  if (name === 'tournaments') await checkTournaments();
  else if (name === 'reminders') await checkRegReminders();
  else if (name === 'dms') await checkDmReminders();
  else return { error: 'pick tournaments, reminders or dms' };
  return { ok: true };
}

// tiny single-page UI. no build step, no deps: password in, Bearer out, like sam.ai/admin
export const MASTER_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>master</title><meta name="robots" content="noindex,nofollow">
<style>
:root{color-scheme:light dark;--bg:#f4f5f7;--card:#fff;--line:#e3e5e9;--text:#16181d;--mute:#6b7280;--accent:#00338d;--accent-ink:#fff;--on:#0f7b3f;--on-bg:#e3f5ea;--offc:#8a8f98;--off-bg:#eef0f3;--bad:#c62828}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a21;--line:#262a33;--text:#e7e9ee;--mute:#8b93a1;--accent:#4d7fe0;--on:#5fd08f;--on-bg:#173325;--offc:#9aa1ad;--off-bg:#222630;--bad:#ff6b6b}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
header{position:sticky;top:0;z-index:1;background:var(--card);border-bottom:1px solid var(--line);padding:10px 20px}
header .row{max-width:1100px;margin:0 auto}
h1{font-size:16px;margin:0 12px 0 0;letter-spacing:.02em}
h1 span{color:var(--accent)}
main{max-width:1100px;margin:0 auto;padding:16px 20px 64px}
#app{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:16px}
section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px;min-width:0}
section.wide{grid-column:1/-1}
h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute);margin:0 0 10px}
table{border-collapse:collapse;width:100%;margin:8px 0 0}
th{font-weight:600;color:var(--mute);font-size:12px}
td,th{border-bottom:1px solid var(--line);padding:7px 8px;text-align:left;vertical-align:middle}
tr:last-child td{border-bottom:0}
.scroll{overflow-x:auto}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0}
label{display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:100%}
.toggles label{background:var(--off-bg);border-radius:999px;padding:4px 10px;cursor:pointer}
input,select,button{max-width:100%;font:inherit;color:inherit;padding:7px 10px;border:1px solid var(--line);border-radius:7px;background:var(--bg)}
input[type=checkbox]{padding:0;accent-color:var(--accent)}
input:focus,select:focus,button:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
button{cursor:pointer;background:var(--card)}
button:hover{border-color:var(--accent)}
#load,#save-settings,#add-player,#add-t,#ping-save{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
[data-untrack],[data-untournament]{color:var(--bad)}
.pill{display:inline-block;min-width:30px;text-align:center;border-radius:999px;padding:1px 8px;font-size:12px;font-weight:600}
.pill.on{color:var(--on);background:var(--on-bg)}.pill.off{color:var(--offc);background:var(--off-bg)}
.off,.mute{color:var(--mute)}
code{font-size:12px;color:var(--mute)}
#msg{margin:0 0 12px;min-height:1.4em}.err{color:var(--bad)}.ok{color:var(--on)}
</style>
</head><body>
<header><div class="row"><h1>sama<span>tracker</span> master</h1><input id="pw" type="password" placeholder="master password" style="flex:1;min-width:180px"><select id="guild"></select><button id="load">load</button></div></header>
<main><p id="msg" class="mute">enter the password and load</p>
<div id="app"></div></main>
<script>
let PW = sessionStorage.getItem('master_pw') || '';
if (PW) document.getElementById('pw').value = PW;
const auth = () => ({ Authorization: 'Bearer ' + PW });
function say(text, bad) { const m = document.getElementById('msg'); m.textContent = text; m.className = bad ? 'err' : 'ok'; }
async function api(path, body) {
  const res = await fetch(path, { headers: { ...auth(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('http ' + res.status));
  return data;
}
function box(title, inner, wide) { return '<section' + (wide ? ' class="wide"' : '') + '><h2>' + title + '</h2>' + inner + '</section>'; }
function pill(on) { return '<span class="pill ' + (on ? 'on' : 'off') + '">' + (on ? 'on' : 'off') + '</span>'; }
function esc(s) { return String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'); }
async function load() {
  PW = document.getElementById('pw').value;
  sessionStorage.setItem('master_pw', PW);
  const guildId = document.getElementById('guild').value || undefined;
  try {
    const s = await api('/api/master/snapshot' + (guildId ? '?guildId=' + encodeURIComponent(guildId) : ''));
    const g = document.getElementById('guild');
    g.innerHTML = s.guilds.map((id) => '<option value="' + esc(id) + '"' + (id === s.current ? ' selected' : '') + '>' + esc(id) + '</option>').join('') || '<option value="">single server</option>';
    render(s);
    say('loaded ' + Object.keys(s.players).length + ' tracked players, ' + Object.values(s.tournaments).filter((t) => t.tracked).length + ' tracked tournaments');
  } catch (e) { say(e.message, true); }
}
function render(s) {
  const app = document.getElementById('app');
  const sw = Object.entries(s.settings).filter(([k]) => ['sets', 'streams', 'calls', 'next', 'rollcall', 'results', 'top8', 'registration', 'events', 'slippi', 'recap', 'bills'].includes(k));
  let h = box('settings', '<div class="row toggles">' + sw.map(([k, v]) => '<label><input type="checkbox" data-set="' + k + '"' + (v ? ' checked' : '') + '> ' + esc(k) + '</label>').join(' ') + '</div>'
    + '<div class="row"><label>threads <select id="f-threads"><option value="off">off</option><option value="tournament">per tournament</option><option value="event">per event</option></select></label>'
    + '<label>event hours <input id="f-eventLength" size="3"></label><label>recap <input id="f-recapDay" size="2" placeholder="0-6"> <input id="f-recapTime" size="5" placeholder="21:00"> <input id="f-timezone" size="20" placeholder="America/New_York"></label>'
    + '<label>lang <select id="f-language"><option value="en">en</option><option value="es">es</option></select></label>'
    + '<label>set colors <input type="checkbox" id="f-setColors"></label><button id="save-settings">save settings</button></div>'
    + '<p class="mute">channel: <code>' + esc(s.channelId || 'not set') + '</code></p>', true);
  h += box('tracked players (' + Object.keys(s.players).length + ')', '<div class="row"><input id="add-profile" placeholder="start.gg/user/… or ID" style="flex:1"><button id="add-player">track player</button></div>'
    + '<div class="scroll"><table><tr><th>tag</th><th>discord</th><th>sets</th><th>streams</th><th></th></tr>' + Object.values(s.players).map((p) => '<tr><td>' + esc(p.tag) + '</td><td>' + esc(p.discordId || '') + '</td><td>' + pill(p.setResults !== false) + ' <button data-posts="' + esc(p.userId) + '" data-kind="sets">flip</button></td><td>' + pill(p.streamAlerts !== false) + ' <button data-posts="' + esc(p.userId) + '" data-kind="stream">flip</button></td><td><button data-untrack="' + esc(p.userId) + '">untrack</button></td></tr>').join('') + '</table></div>', true);
  h += box('tournaments (' + Object.values(s.tournaments).filter((t) => t.tracked).length + ' tracked)', '<div class="row"><input id="add-tournament" placeholder="start.gg/tournament/…" style="flex:1"><button id="add-t">track tournament</button></div>'
    + '<div class="scroll"><table><tr><th>name</th><th>start</th><th>posts</th><th></th></tr>' + Object.values(s.tournaments).filter((t) => t.tracked).map((t) => '<tr><td>' + esc(t.name) + '</td><td>' + (t.startAt ? new Date(t.startAt * 1000).toLocaleDateString() : '?') + '</td><td><code>' + esc(JSON.stringify(t.tracked.posts || {})) + '</code> <button data-tposts="' + esc(t.id) + '">edit</button></td><td><button data-untournament="' + esc(t.id) + '">stop</button></td></tr>').join('') + '</table></div>', true);
  h += box('pings', '<div class="row"><input id="ping-who" placeholder="discord id"><select id="ping-kind"><option value="calls">calls</option><option value="next">next</option><option value="streams">streams</option><option value="registration">registration</option><option value="dm_registration">dm_registration</option><option value="dm_start">dm_start</option></select><select id="ping-on"><option value="on">on</option><option value="off">off</option></select><button id="ping-save">set ping</button></div>'
    + '<p class="mute">' + ['calls', 'registration', 'streams', 'next', 'dm_registration', 'dm_start'].map((k) => esc(k) + ': ' + (s.pings[k] || []).length).join(' · ') + '</p>');
  h += box('checks', '<div class="row"><button data-check="tournaments">run tournament check</button><button data-check="reminders">run reminders</button><button data-check="dms">run 1-hour DMs</button></div><p class="off">same checks the bot runs on its loops</p>');
  h += box('more', '<p class="mute">TO role: ' + esc(s.toRole.id || 'none') + ' · known TOs: ' + s.toRole.members.length + ' · links: ' + Object.keys(s.links).length + ' · slippi: ' + Object.keys(s.slippi).length + ' · socials: ' + s.socials.length + ' · threads: ' + Object.keys(s.threads).length + ' · events: ' + Object.keys(s.discordEvents).length + ' · watched cards: ' + (s.buttons.length + s.nextPosts.length + s.resultPosts.length + s.callPosts.length) + '</p>');
  app.innerHTML = h;
  document.getElementById('f-threads').value = s.settings.threads || 'off';
  document.getElementById('f-eventLength').value = s.settings.eventLength ?? '';
  document.getElementById('f-recapDay').value = s.settings.recapDay ?? '';
  document.getElementById('f-recapTime').value = s.settings.recapTime ?? '';
  document.getElementById('f-timezone').value = s.settings.timezone ?? '';
  document.getElementById('f-language').value = s.settings.language || 'en';
  document.getElementById('f-setColors').checked = !!s.settings.setColors;
  const gid = () => document.getElementById('guild').value || undefined;
  const act = async (action, params) => { try { const r = await api('/api/master/action', { guildId: gid(), action, params }); say(JSON.stringify(r).slice(0, 200)); load(); } catch (e) { say(e.message, true); } };
  document.getElementById('save-settings').onclick = () => {
    const changes = {};
    document.querySelectorAll('[data-set]').forEach((el) => { changes[el.dataset.set] = el.checked; });
    changes.threads = document.getElementById('f-threads').value;
    const el = parseInt(document.getElementById('f-eventLength').value, 10);
    if (!isNaN(el)) changes.eventLength = el;
    const day = parseInt(document.getElementById('f-recapDay').value, 10);
    if (!isNaN(day)) changes.recapDay = day;
    if (document.getElementById('f-recapTime').value) changes.recapTime = document.getElementById('f-recapTime').value;
    if (document.getElementById('f-timezone').value) changes.timezone = document.getElementById('f-timezone').value;
    changes.language = document.getElementById('f-language').value;
    changes.setColors = document.getElementById('f-setColors').checked;
    act('settings', { changes });
  };
  document.getElementById('add-player').onclick = () => act('track.add', { profile: document.getElementById('add-profile').value });
  document.getElementById('add-t').onclick = () => act('tournament.add', { tournament: document.getElementById('add-tournament').value });
  document.getElementById('ping-save').onclick = () => act('notify', { discordId: document.getElementById('ping-who').value, ping: document.getElementById('ping-kind').value, on: document.getElementById('ping-on').value === 'on' });
  app.querySelectorAll('[data-untrack]').forEach((b) => { b.onclick = () => { if (confirm('untrack?')) act('track.remove', { userId: b.dataset.untrack }); }; });
  app.querySelectorAll('[data-untournament]').forEach((b) => { b.onclick = () => { if (confirm('stop tracking?')) act('tournament.remove', { id: b.dataset.untournament }); }; });
  app.querySelectorAll('[data-posts]').forEach((b) => { b.onclick = () => {
    const cur = b.parentElement.textContent.includes('on');
    act('track.posts', { player: b.dataset.posts, ...(b.dataset.kind === 'sets' ? { sets: cur ? 'off' : 'on' } : { stream: cur ? 'off' : 'on' }) });
  }; });
  app.querySelectorAll('[data-tposts]').forEach((b) => { b.onclick = () => {
    const kind = prompt('which kind? sets, streams, calls, next, top8, registration');
    if (!kind) return;
    const value = prompt('on, off or default?', 'off');
    if (!value) return;
    act('tournament.posts', { id: b.dataset.tposts, changes: { [kind]: value } });
  }; });
  app.querySelectorAll('[data-check]').forEach((b) => { b.onclick = () => act('check', { name: b.dataset.check }); });
}
document.getElementById('load').onclick = load;
document.getElementById('pw').onkeydown = (e) => { if (e.key === 'Enter') load(); };
if (PW) load();
</script></body></html>`;

// http handler shared with health.js. true when this answered, false for other paths
export async function handleMaster(req, res) {
  const path = (req.url ?? '').split('?')[0];
  // the page runs its own inline script and talks only to this host. only the samatracker shell (web/) may frame it
  const pageHeaders = {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self' https://samatracker.vercel.app",
    'x-content-type-options': 'nosniff',
  };
  const apiHeaders = { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' };
  if (req.method === 'GET' && path === '/master') {
    res.writeHead(200, pageHeaders);
    res.end(MASTER_PAGE);
    return true;
  }
  if (path === '/api/master/snapshot' || path === '/api/master/action') {
    if (!masterAuthorized(req)) {
      const missing = !masterKey();
      res.writeHead(missing ? 503 : 403, apiHeaders);
      res.end(JSON.stringify({ error: missing ? 'master view not configured, set MASTER_KEY' : 'forbidden' }));
      return true;
    }
    try {
      if (req.method === 'GET' && path === '/api/master/snapshot') {
        // params on the query half, not new URL(): //[ throws, and split('guildId=') also matches ?xguildId=
        const guildId = new URLSearchParams((req.url ?? '').split('?')[1] ?? '').get('guildId') || undefined;
        res.writeHead(200, apiHeaders);
        res.end(JSON.stringify(masterSnapshot(guildId)));
        return true;
      }
      if (req.method === 'POST' && path === '/api/master/action') {
        const body = await readJson(req);
        const result = await masterAction(body.guildId, body.action, body.params ?? {});
        const code = result?.error ? 400 : 200;
        res.writeHead(code, apiHeaders);
        res.end(JSON.stringify(result));
        return true;
      }
    } catch (err) {
      res.writeHead(400, apiHeaders);
      res.end(JSON.stringify({ error: err.message }));
      return true;
    }
  }
  return false;
}

function readJson(req, limit = 100_000) {
  return new Promise((resolve, reject) => {
    let text = '';
    let tooBig = false;
    req.on('data', (chunk) => {
      // past the limit the socket drains without keeping anything, so a huge body can't grow memory
      if (tooBig) return;
      text += chunk;
      if (text.length > limit) {
        tooBig = true;
        text = '';
      }
    });
    req.on('end', () => {
      if (tooBig) return reject(new Error('body too big'));
      try {
        resolve(JSON.parse(text || '{}'));
      } catch {
        reject(new Error('bad json'));
      }
    });
    req.on('error', reject);
  });
}
