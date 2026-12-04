import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ApplicationCommandOptionType as Option, MessageFlags } from 'discord.js';
import { guildLocal, isMultiGuild, postsChannelId, state } from './store.js';
import { messageSettings } from './message-settings.js';
import { checkDmReminders, checkRegReminders, checkTournaments } from './tracker.js';
import { commands } from './commands/definitions.js';
import { handleAutocomplete, handleButton, handleCommand } from './commands/index.js';
import { inTurn } from './commands/turns.js';
import { failureMessage } from './commands/shared.js';
import { funCommands } from './fun/index.js';
import { masterScript } from './master-page.js';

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

// the logged in discord client, for server names, channels, roles and members. index.js hands it over once live
let client = null;
export const setMasterClient = (value) => { client = value; };

// these only make sense as a post in the channel: a ping for someone, or a fun post taken off its made-ahead queue
const DISCORD_ONLY = new Set(['matchmaking search', 'reg_warn', ...Object.values(funCommands).map((fun) => fun.name)]);

// every slash command and subcommand as one entry, named "t-o tournament add" like commandName in commands/index.js.
// the Apps menu ones are /h2h and /scout on a member, which the page has as they are
function runnable() {
  const flat = [];
  const walk = (path, item) => {
    const subs = (item.options ?? []).filter((option) => option.type === Option.Subcommand || option.type === Option.SubcommandGroup);
    if (subs.length) for (const sub of subs) walk([...path, sub.name], sub);
    else flat.push({ name: path.join(' '), path, description: item.description, options: item.options ?? [] });
  };
  for (const command of commands.filter((each) => !each.type)) walk([command.name], command);
  return flat.filter((entry) => !DISCORD_ONLY.has(entry.name));
}
const COMMANDS = runnable();

// read-only snapshot of one server. inside the guild so the state proxy reads that server's copy.
// structuredClone so the page can't hold (or change) the live objects
function readSnapshot() {
  return structuredClone({
    channelId: postsChannelId(),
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
    matchmaking: state.matchmaking,
    matchmakingChannels: state.matchmakingChannels,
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

// every server the bot serves, by name: the saved ones and any it joined since, or GUILD_ID in a single-server build
export function masterServers() {
  const ids = isMultiGuild() ? new Set([...Object.keys(state.guilds), ...(client?.guilds.cache.keys() ?? [])]) : [process.env.GUILD_ID].filter(Boolean);
  return [...ids].map((id) => ({ id, name: client?.guilds.cache.get(id)?.name ?? id }));
}

// only a server the bot knows, else the default. anything else, like __proto__,
// falls back instead of reading or making a junk entry
function knownGuild(guildId) {
  const ids = masterServers().map(({ id }) => id);
  return guildId != null && ids.includes(guildId) ? guildId : ids[0] ?? null;
}

// what the page's pickers offer: the server's text channels and roles. people come from the snapshot's start.gg side
function pickers(guild) {
  const channels = [...(guild?.channels.cache.values() ?? [])].filter((channel) => channel.isTextBased?.() && !channel.isThread?.());
  const roles = [...(guild?.roles.cache.values() ?? [])].filter((role) => role.id !== guild.id);
  return {
    channels: channels.map(({ id, name, type }) => ({ id, name, type })),
    roles: roles.map(({ id, name }) => ({ id, name })),
  };
}

export function masterSnapshot(guildId) {
  const current = knownGuild(guildId);
  const data = withGuild(current, readSnapshot);
  return {
    servers: masterServers(), current, multi: isMultiGuild(), commands: COMMANDS,
    ...pickers(client?.guilds.cache.get(current)), ...data,
  };
}

// discord checks every option against its definition before a handler sees it, and the handlers count on that, like
// /t-o settings saving threads as it comes. so the page's values get the same checks here, and user, channel and role
// ids become the objects discord would send
async function readOption(option, raw, guild) {
  const bad = new Error(`${option.name} can't be ${String(raw).slice(0, 60)}`);
  let value = raw;
  let member = null;
  if (option.type === Option.Boolean) {
    if (typeof raw !== 'boolean') throw bad;
  } else if (option.type === Option.String) {
    value = String(raw);
    if (value.length > (option.max_length ?? 6000)) throw bad;
  } else if (option.type === Option.Integer || option.type === Option.Number) {
    value = Number(raw);
    if (!Number.isFinite(value) || (option.type === Option.Integer && !Number.isInteger(value))) throw bad;
    if (value < (option.min_value ?? -Infinity) || value > (option.max_value ?? Infinity)) throw bad;
  } else if (option.type === Option.User) {
    value = /^\d{17,20}$/.test(raw) ? await client?.users.fetch(raw).catch(() => null) : null;
    if (!value) throw bad;
    member = await guild?.members.fetch(raw).catch(() => null) ?? null;
  } else if (option.type === Option.Channel) {
    value = guild?.channels.cache.get(String(raw));
    if (!value || (option.channel_types && !option.channel_types.includes(value.type))) throw bad;
  } else if (option.type === Option.Role) {
    value = guild?.roles.cache.get(String(raw));
    if (!value) throw bad;
  } else {
    // attachments only ever come from discord
    throw bad;
  }
  if (option.choices && !option.choices.some((choice) => choice.value === value)) throw bad;
  return { value, member };
}

async function readOptions(entry, values) {
  const guild = client?.guilds.cache.get(guildIdNow()) ?? null;
  const read = {};
  const members = {};
  for (const option of entry.options) {
    const raw = values[option.name];
    if (raw === undefined || raw === null || raw === '') {
      if (option.required) throw new Error(`${option.name} is needed`);
      continue;
    }
    ({ value: read[option.name], member: members[option.name] } = await readOption(option, raw, guild));
  }
  return { read, members };
}

const guildIdNow = () => guildLocal.getStore() ?? masterServers()[0]?.id ?? null;

// the page acts as the bot's owner, or the team owner for an app a team owns
async function owner() {
  const app = client?.application;
  if (app && !app.owner) await app.fetch().catch(() => null);
  const id = app?.owner?.ownerId ?? app?.owner?.id;
  return (id && await client.users.fetch(id).catch(() => null)) ?? { id: id ?? 'master', bot: false, username: 'master', displayName: 'master' };
}

// a picture a reply uploads, like character art or a rank badge, as something the page can show. a link stays one
async function asPicture({ attachment, name }) {
  if (typeof attachment === 'string' && /^https?:\/\//.test(attachment)) return [name, attachment];
  const bytes = typeof attachment === 'string' ? await readFile(attachment) : attachment;
  return [name, `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`];
}

// a reply as the page shows it. a field left out of an edit stays as it was, the way discord keeps it
async function shown(payload, into = {}) {
  const data = typeof payload === 'string' ? { content: payload } : payload ?? {};
  if ('content' in data) into.content = data.content;
  if ('embeds' in data) into.embeds = data.embeds.map((card) => card.toJSON?.() ?? card);
  if ('components' in data) {
    into.buttons = data.components.flatMap((row) => (row.toJSON?.() ?? row).components).map((button) => button.toJSON?.() ?? button)
      .map(({ custom_id: customId, label, url, disabled }) => ({ customId, label, url, disabled }));
  }
  if ('files' in data) into.files = Object.fromEntries(await Promise.all(data.files.map(asPicture)));
  return into;
}

// a stand-in for a discord interaction, so the page runs the bot's own handlers with their checks and wording.
// what they reply collects in messages instead of going to discord. master tells isTO to let the owner through
async function standIn({ entry, values = {}, customId = null, focused = null }) {
  const guild = client?.guilds.cache.get(guildIdNow()) ?? null;
  const { read, members } = entry ? await readOptions(entry, values) : { read: {}, members: {} };
  const user = await owner();
  const member = guild && await guild.members.fetch(user.id).catch(() => null);
  const messages = [];
  let current = null;
  const add = async (payload, extra = {}) => {
    current = await shown(payload, extra);
    messages.push(current);
    return current;
  };
  // a button's own message, which more and Are you sure change in place
  const pressed = () => (current?.replaces ? current : add({}, { replaces: true }));
  const get = (name) => read[name] ?? null;
  const interaction = {
    master: true, messages, choices: null,
    id: crypto.randomUUID(), guildId: guildIdNow(), guild, member, user, client: client ?? {},
    commandName: entry?.path[0] ?? null, customId, createdTimestamp: Date.now(),
    memberPermissions: { has: () => true },
    // nothing uploads, the browser loads start.gg's pictures from their links
    appPermissions: { has: () => false },
    deferred: false, replied: false, ephemeral: false,
    message: customId ? { id: 'master', content: null, embeds: [], components: [], flags: { has: () => false } } : undefined,
    isButton: () => Boolean(customId),
    options: {
      getSubcommandGroup: () => (entry?.path.length === 3 ? entry.path[1] : null),
      getSubcommand: () => (entry?.path.length > 1 ? entry.path.at(-1) : null),
      getString: get, getBoolean: get, getInteger: get, getNumber: get, getChannel: get, getRole: get, getUser: get,
      getAttachment: get,
      getMember: (name) => members[name] ?? null,
      getFocused: (full) => (full ? focused : focused?.value ?? ''),
    },
    reply: (payload) => {
      Object.assign(interaction, { replied: true, ephemeral: Boolean(payload?.flags & MessageFlags.Ephemeral) });
      return add(payload);
    },
    deferReply: (options) => {
      Object.assign(interaction, { deferred: true, ephemeral: Boolean(options?.flags & MessageFlags.Ephemeral) });
      return add({});
    },
    editReply: async (payload) => shown(payload, current ?? await add({})),
    followUp: (payload) => add(payload),
    deleteReply: async () => {
      if (current) messages.splice(messages.indexOf(current), 1);
      current = null;
    },
    deferUpdate: async () => {
      interaction.deferred = true;
      await pressed();
    },
    update: async (payload) => {
      interaction.replied = true;
      return shown(payload, await pressed());
    },
    respond: async (choices) => { interaction.choices = choices; },
  };
  return interaction;
}

// a command, button press or autocomplete, the way index.js runs them for discord, through the same turns
async function answer(request, handler) {
  let interaction;
  try {
    interaction = await standIn(request);
  } catch (err) {
    return { error: err.message };
  }
  if (request.focused) {
    await handler(interaction);
    return { ok: true, choices: interaction.choices ?? [] };
  }
  // shortcut: the page waits on one request, so a report slower than the host's request timeout still runs but its
  // reply never reaches the page. stream the replies to the page if long verbose reports from here become common
  try {
    await inTurn(interaction, () => handler(interaction));
  } catch (err) {
    console.error(`master view ${request.entry?.name ?? 'button'} failed:`, err);
    interaction.messages.push({ content: failureMessage(err) });
  }
  return { ok: true, messages: interaction.messages };
}

// every write the page can do: the bot's own commands and buttons, plus running a background check now.
// whoever has the master key is the owner
export async function masterAction(guildId, action, params = {}) {
  const current = guildId ?? masterServers()[0]?.id ?? null;
  // writes fail closed: a typo must not make a junk server, and __proto__ must not reach the store
  if (current != null && !masterServers().some(({ id }) => id === current)) return { error: 'unknown server' };
  return withGuild(current, () => {
    if (action === 'check') return checkAction(params.name);
    if (action === 'button') {
      if (typeof params.customId !== 'string' || !params.customId) return { error: 'pick a button' };
      return answer({ customId: params.customId.slice(0, 100) }, handleButton);
    }
    if (action !== 'command' && action !== 'autocomplete') return { error: `unknown action ${action}` };
    const entry = COMMANDS.find(({ name }) => name === params.name);
    if (!entry) return { error: 'unknown command' };
    if (action === 'command') return answer({ entry, values: params.values ?? {} }, handleCommand);
    const focused = { name: String(params.option ?? ''), value: String(params.value ?? '').slice(0, 100) };
    return answer({ entry, focused }, handleAutocomplete);
  });
}

async function checkAction(name) {
  if (name === 'tournaments') await checkTournaments();
  else if (name === 'reminders') await checkRegReminders();
  else if (name === 'dms') await checkDmReminders();
  else return { error: 'pick tournaments, reminders or dms' };
  return { ok: true };
}

// tiny single-page UI. no build step, no deps: password in, Bearer out, like sam.ai/admin. the script is
// masterScript from master-page.js, put in with toString so the test runs the same code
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
#app,#dash{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:16px}
#app{margin-bottom:16px}
section{background:var(--card);border:1px solid var(--line);border-radius:2px;padding:14px 16px;min-width:0}
section.wide{grid-column:1/-1}
h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute);margin:0 0 10px}
table{border-collapse:collapse;width:100%;margin:8px 0 0}
th{font-weight:600;color:var(--mute);font-size:12px}
td,th{border-bottom:1px solid var(--line);padding:7px 8px;text-align:left;vertical-align:middle}
tr:last-child td{border-bottom:0}
.scroll{overflow-x:auto}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0}
label{display:inline-flex;flex-direction:column;gap:3px;max-width:100%}
label small{color:var(--mute)}
#opts{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(240px,100%),1fr));gap:10px;margin:10px 0}
input,select,button{max-width:100%;font:inherit;color:inherit;padding:7px 10px;border:1px solid var(--line);border-radius:2px;background:var(--bg)}
input:focus,select:focus,button:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
button,a.button{cursor:pointer;background:var(--card)}
a.button{display:inline-block;padding:7px 10px;border:1px solid var(--line);border-radius:2px;color:inherit;text-decoration:none}
button:hover{border-color:var(--accent)}
button:disabled{opacity:.5;cursor:default}
.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.danger{color:var(--bad)}
.pill{display:inline-block;min-width:30px;text-align:center;border-radius:999px;padding:1px 8px;font-size:12px;font-weight:600}
.pill.on{color:var(--on);background:var(--on-bg)}.pill.off{color:var(--offc);background:var(--off-bg)}
.mute{color:var(--mute)}
code{font-size:12px;color:var(--mute)}
#msg{margin:0 0 12px;min-height:1.4em}.err{color:var(--bad)}.ok{color:var(--on)}
.reply{border:1px solid var(--line);border-radius:2px;padding:10px 12px;margin:10px 0;white-space:pre-wrap;overflow-wrap:anywhere}
.reply .who{font-size:12px;color:var(--mute);margin-bottom:4px}
.card{border-left:4px solid var(--accent);padding:6px 10px;margin:8px 0;background:var(--bg)}
.card img.thumb{float:right;max-width:72px;max-height:72px;margin:0 0 6px 8px}
.card img.big{display:block;max-width:100%;max-height:360px;margin-top:6px}
.card .field{margin-top:6px}
small.tiny{color:var(--mute)}
</style>
</head><body>
<header><div class="row"><h1>sama<span>tracker</span> master</h1><input id="pw" type="password" placeholder="master password" style="flex:1;min-width:180px"><select id="guild" aria-label="server"></select><button id="load" class="primary">load</button></div></header>
<main><p id="msg" class="mute">enter the password and load</p>
<div id="app"></div><div id="dash"></div></main>
<datalist id="people"></datalist>
<script>(${masterScript})(document, window);</script></body></html>`;

// http handler shared with health.js. true when this answered, false for other paths
export async function handleMaster(req, res) {
  const path = (req.url ?? '').split('?')[0];
  // the page runs its own inline script and talks only to this host. pictures come from start.gg, discord and
  // uploads shown as data. only the samatracker shell (web/) may frame it
  const pageHeaders = {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https: data:; connect-src 'self'; frame-ancestors 'self' https://samatracker.vercel.app",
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
