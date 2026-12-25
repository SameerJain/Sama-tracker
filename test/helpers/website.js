// the website's own server in a test: discord servers for it to show, people to log in as, and requests to its handler
import './bot.js';
import { Readable } from 'node:stream';
import { beforeEach } from 'node:test';
import { Collection, PermissionsBitField } from 'discord.js';
import { forgetMembers } from '../../src/master/access.js';
import { botAction, serverAction } from '../../src/master/actions.js';
import { handleMaster, setMasterClient } from '../../src/master/index.js';
import { BOT_ACTIONS } from '../../src/master/levels.js';
import { startSession } from '../../src/master/sessions.js';
import { adminSnapshot, serverSnapshot } from '../../src/master/snapshot.js';
import { rememberUser } from '../../src/master/users.js';
import { state } from '../../src/store.js';
import { mockApi } from './startgg.js';

// long enough to count, since a short key is turned down
export const KEY = 'test-key-that-is-long-enough';
process.env.MASTER_KEY = KEY;
process.env.DISCORD_CLIENT_SECRET = 'client-secret';
process.env.GUILD_ID = 'home';

// each test starts with nothing saved
const nothingSaved = structuredClone({ ...state });
beforeEach(() => Object.assign(state, structuredClone(nothingSaved)));

const byId = (list) => new Collection(list.map((each) => [each.id, each]));

// type is discord's number for the kind of channel: 0 text, 2 voice, 11 thread. allowed answers what the bot may do in it
export const fakeChannel = (id, { name = id, type = 0, allowed = { has: () => true, missing: () => [] }, ...rest } = {}) => ({
  id, name, type, isTextBased: () => type !== 2, isThread: () => type === 11, permissionsFor: () => allowed, ...rest,
});

export const fakeServer = ({ id = 'home', name = 'Buffalo Smash', channels = [], roles = [], members = [], ...rest } = {}) => ({
  id, name, commands: { set: async () => {} },
  channels: { cache: byId(channels) }, roles: { cache: byId(roles) }, members: { cache: byId(members), fetch: async () => null, search: async () => new Collection() },
  leave: async () => {},
  ...rest,
});

// signs the bot in to these servers
export function signIn(...servers) {
  const client = {
    guilds: { cache: byId(servers) }, users: { fetch: async () => null },
    user: { id: 'bot', displayAvatarURL: () => 'https://cdn.example/avatar.png' }, application: { owner: { id: 'samatron' } },
  };
  setMasterClient(client);
  forgetMembers();
  return client;
}

export const OWNER = '300000000000000001';
export const MEMBER = '300000000000000002';
export const BOT_CHANNEL = '100000000000000001';
export const VOICE = '100000000000000002';
export const TO_ROLE = '200000000000000001';
export const OTHER_ROLE = '200000000000000002';

// the member's start.gg account, as start.gg sends it and as the bot saves it, and a tournament that's coming up
export const crew = {
  id: 1, slug: 'user/crew', images: [{ url: 'http://img/crew.png' }],
  player: { id: 10, gamerTag: 'Crew' }, authorizations: [{ externalId: MEMBER }],
};
export const trackedCrew = { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew', discordId: MEMBER };
const startAt = Math.floor(Date.now() / 1000) + 864_000;
export const local = {
  id: 7, name: 'Local', slug: 'tournament/local', startAt, endAt: startAt + 3600, numAttendees: 0,
  city: 'Buffalo', addrState: 'NY', venueName: 'Hall', venueAddress: '1 Main St', isOnline: false, isRegistrationOpen: true, images: [],
};

// everyone registered for a tournament, the way start.gg pages them
export const roster = (nodes) => ({ tournament: { participants: { pageInfo: { totalPages: 1 }, nodes } } });

function answerForLocal({ query }) {
  if (query.includes('participants(')) return roster([]);
  if (query.includes('user(slug:')) return { user: crew };
  return /tournament\((slug|id):/.test(query) ? { tournament: local } : {};
}

// a server with a channel for the bot, a TO role, and the bot's owner and one more member in it. roles can be handed out
export function signInToBuffalo() {
  const member = (id, username, displayName) => {
    const roles = new Set();
    return {
      id, displayName, user: { id, username, displayName: username, bot: false },
      permissions: new PermissionsBitField(),
      roles: { cache: roles, add: async (role) => roles.add(role.id), remove: async (role) => roles.delete(role.id) },
    };
  };
  const members = byId([member(OWNER, 'sam', 'Sammy'), member(MEMBER, 'crew', 'Crew Discord')]);
  const server = fakeServer({
    channels: [fakeChannel(BOT_CHANNEL, { name: 'bot' }), fakeChannel(VOICE, { type: 2 }), fakeChannel('100000000000000003', { type: 11 })],
    roles: [{ id: 'home', name: '@everyone' }, { id: TO_ROLE, name: 'TO' }, { id: OTHER_ROLE, name: 'Tournament Organizers' }],
    members: [...members.values()],
  });
  server.members.fetch = async (wanted) => {
    if (Array.isArray(wanted.user)) return members.filter(({ id }) => wanted.user.includes(id));
    const found = members.get(wanted.user ?? wanted);
    if (!found && wanted.force) throw Object.assign(new Error('Unknown Member'), { code: 10007 });
    return found;
  };
  const client = signIn(server);
  client.users.fetch = async (id) => members.get(id)?.user;
  client.application.owner = { id: OWNER };
  mockApi(answerForLocal);
  return { server, client };
}

// the bot's owner as the website sees them once they're logged in
export const owner = {
  id: OWNER, name: 'Sammy', avatar: null, owner: true, admin: false, locked: null, recent: true, recovery: false, twoFactor: true,
  sessionId: 'owner', guilds: [], at: 0,
};
// what the owner's press on a page does, and what a server's pages and the admin ones show them
export const asOwner = (server, action, params) => (
  Object.hasOwn(BOT_ACTIONS, action) ? botAction(owner, action, params) : serverAction(owner, server, action, params));
export const ownerSees = (server = 'home') => serverSnapshot(owner, server);
export const adminSees = () => adminSnapshot(owner);

// logs someone in the way coming back from discord does, and gives the cookie their browser sends from then on
export function logIn(id, { name = 'Someone', twoFactor = true, guilds = [{ id: 'home', name: 'Buffalo Smash', manages: false }], recovery = false } = {}) {
  if (!recovery) rememberUser({ id, name, avatar: null, twoFactor });
  return startSession({ user: recovery ? 'recovery' : id, browser: 'Chrome on Windows', guilds, recovery }).split(';')[0];
}

let asked = 0;
export const SITE = 'http://localhost:3000';

// one request to the website's handler, the way health.js hands it over. each comes from an address of its own, so one
// test's wrong tries can't lock another out. a change says it came from the site, the way a browser does
export async function request(url, { method = 'GET', cookie, body, ip = `address-${asked += 1}`, headers = {} } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body ?? {});
  const sent = {
    'x-real-ip': ip, ...(cookie && { cookie }), ...(method === 'POST' && { origin: SITE, 'content-type': 'application/json' }), ...headers,
  };
  const answer = {
    writeHead: (status, got) => Object.assign(answer, { status, headers: got }),
    end: (got) => { answer.body = got; },
    json: () => JSON.parse(answer.body),
  };
  answer.handled = await handleMaster(Object.assign(Readable.from([Buffer.from(text)]), { method, url, headers: sent }), answer);
  return answer;
}
