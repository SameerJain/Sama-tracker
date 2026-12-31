import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { callerOf, limiter, siteUrl } from './guard.js';
import { cookieFrom } from './sessions.js';

// Log in with Discord. the browser goes to discord, says yes there, and comes back with a code only this bot can use. it says
// who they are and which servers they're in, and then discord's tokens are dropped, so there's none here to steal. what
// someone may do in a server isn't decided here: access.js asks discord every time

const DISCORD = 'https://discord.com';
const COOKIE = '__Host-login';
const LOGIN_SECONDS = 600;
// discord's own codes are 30 characters. anything much longer isn't one
const LONGEST_CODE = 512;

const secret = () => process.env.DISCORD_CLIENT_SECRET;
export const loginReady = () => Boolean(secret());
export const callbackUrl = () => `${siteUrl()}/login/callback`;

// what the bot asks for when it's added to a server
const BOT_PERMISSIONS = [
  'ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ReadMessageHistory', 'CreatePublicThreads', 'SendMessagesInThreads',
  'PinMessages', 'ManageRoles', 'CreateEvents', 'ManageEvents',
].reduce((all, name) => all | PermissionFlagsBits[name], 0n);

const random = () => randomBytes(32).toString('base64url');
// lax, since it has to come along on the way back from discord
const setCookie = (value, seconds) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
export const FORGET_LOGIN = setCookie('', 0);

// a page to land on afterwards, only ever one of this site's own
export const ownPage = (path) => (/^\/(servers|account|admin)(\/[\w-]+)*$/.test(path ?? '') ? path : '/servers');

// where to send the browser, and the cookie that proves the answer comes back to the same one. without it, someone could
// send their own finished login to another person and have them work in the wrong account. again has discord ask first,
// for switching accounts. add also puts the bot in a server, which one being up to them when there's no id. old is the login
// this one takes over from, which has to come along here: a browser holds its cookie back on the way in from discord
export function startLogin(clientId, { next, again = false, add = null, old = '' }) {
  const [state, verifier] = [random(), random()];
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: callbackUrl(),
    scope: add === null ? 'identify guilds' : 'identify guilds bot applications.commands',
    state,
    // so a code that leaks on the way back is no use without the verifier in the cookie
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  if (add === null) params.set('prompt', again ? 'consent' : 'none');
  else params.set('permissions', String(BOT_PERMISSIONS));
  if (/^\d{17,20}$/.test(add)) {
    params.set('guild_id', add);
    params.set('disable_guild_select', 'true');
  }
  return {
    location: `${DISCORD}/oauth2/authorize?${params}`,
    cookie: setCookie([state, verifier, Buffer.from(ownPage(next)).toString('base64url'), old].join('.'), LOGIN_SECONDS),
  };
}

function same(...texts) {
  const [a, b] = texts.map((text) => Buffer.from(text));
  return a.length === b.length && timingSafeEqual(a, b);
}

// each finished login is a few requests to discord, which blocks a bot after 10,000 bad ones in 10 minutes. this stays far
// under that, and far over what real people need, so it takes a crowd of addresses to use it up
const exchanges = limiter(300, 1);
// one address only gets a few of those
const exchangesFrom = limiter(5, 1);

async function ask(path, options) {
  const response = await fetch(`${DISCORD}/api/v10${path}`, { ...options, redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw Object.assign(new Error(`Discord answered ${response.status} to ${path}`), { path, status: response.status });
  return response.json();
}

async function tokenFor(clientId, code, verifier) {
  const { access_token: token, scope } = await ask('/oauth2/token', {
    method: 'POST',
    headers: { authorization: `Basic ${Buffer.from(`${clientId}:${secret()}`).toString('base64')}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl(), code_verifier: verifier }),
  });
  const scopes = String(scope).split(' ');
  if (!['identify', 'guilds'].every((each) => scopes.includes(each))) throw new Error('Discord left out part of what the login needs');
  return token;
}

const manages = ({ owner, permissions }) => owner === true || new PermissionsBitField(BigInt(permissions)).has('ManageGuild');

// who came back from discord, as { user, guilds, next, old }, or { problem }: cancelled when they said no, expired when this
// browser didn't start it or took too long, busy when discord can't be asked right now, and secret when discord doesn't take
// the bot's own client secret
export async function finishLogin(req, clientId, query) {
  const [state = '', verifier = '', next = '', old = ''] = cookieFrom(req, COOKIE).split('.');
  const iss = query.get('iss');
  if (!state || !same(state, query.get('state') ?? '') || (iss !== null && iss !== DISCORD)) return { problem: 'expired' };
  if (query.get('error')) return { problem: query.get('error') === 'access_denied' ? 'cancelled' : 'discord' };
  const code = query.get('code') ?? '';
  if (!code || code.length > LONGEST_CODE) return { problem: 'expired' };
  const caller = callerOf(req);
  if (exchanges.over('all') || exchangesFrom.over(caller)) return { problem: 'busy' };
  exchanges.note('all');
  exchangesFrom.note(caller);
  try {
    const headers = { authorization: `Bearer ${await tokenFor(clientId, code, verifier)}` };
    const [user, guilds] = await Promise.all([ask('/users/@me', { headers }), ask('/users/@me/guilds', { headers })]);
    const added = query.get('guild_id');
    return {
      user: { id: user.id, name: user.global_name ?? user.username, avatar: user.avatar ?? null, twoFactor: user.mfa_enabled === true },
      guilds: guilds.map((guild) => ({ id: guild.id, name: guild.name, manages: manages(guild) })),
      next: /^\d{17,20}$/.test(added ?? '') ? `/servers/${added}` : ownPage(Buffer.from(next, 'base64url').toString()),
      old,
    };
  } catch (err) {
    console.error(`a login with discord failed: ${err.message}`);
    return { problem: err.status === 401 && err.path === '/oauth2/token' ? 'secret' : 'discord' };
  }
}
