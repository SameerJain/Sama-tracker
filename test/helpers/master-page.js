// the owner's page at /master in a fake browser, talking to the real handler, and discord servers for it to show
import './bot.js';
import { Readable } from 'node:stream';
import { beforeEach } from 'node:test';
import { Collection } from 'discord.js';
import { handleMaster, setMasterClient } from '../../src/master/index.js';
import { state } from '../../src/store.js';
import { fakeDocument, fakeStorage } from './fake-dom.js';
import { mockApi } from './startgg.js';

process.env.MASTER_KEY = 'test-key';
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
  channels: { cache: byId(channels) }, roles: { cache: byId(roles) }, members: { cache: byId(members), fetch: async () => null },
  ...rest,
});

// signs the bot in to these servers
export function signIn(...servers) {
  const client = {
    guilds: { cache: byId(servers) }, users: { fetch: async () => null },
    user: { id: 'bot', displayAvatarURL: () => 'https://cdn.example/avatar.png' }, application: { owner: { id: 'samatron' } },
  };
  setMasterClient(client);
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
      roles: { cache: roles, add: async (role) => roles.add(role.id), remove: async (role) => roles.delete(role.id) },
    };
  };
  const members = byId([member(OWNER, 'sam', 'Sammy'), member(MEMBER, 'crew', 'Crew Discord')]);
  const server = fakeServer({
    channels: [fakeChannel(BOT_CHANNEL, { name: 'bot' }), fakeChannel(VOICE, { type: 2 }), fakeChannel('100000000000000003', { type: 11 })],
    roles: [{ id: 'home', name: '@everyone' }, { id: TO_ROLE, name: 'TO' }, { id: OTHER_ROLE, name: 'Tournament Organizers' }],
    members: [...members.values()],
  });
  server.members.fetch = async (wanted) => (wanted.user ? members.filter(({ id }) => wanted.user.includes(id)) : members.get(wanted));
  const client = signIn(server);
  client.users.fetch = async (id) => members.get(id)?.user;
  client.application.owner = { id: OWNER };
  mockApi(answerForLocal);
  return { server, client };
}

let opened = 0;

// one request to the panel's handler, the way health.js hands it over. each comes from an address of its own, so one test's
// wrong passwords can't lock another out
export async function request(url, { method = 'GET', key = 'test-key', body = '', ip = `address-${opened += 1}` } = {}) {
  const headers = { 'x-real-ip': ip, ...(key && { authorization: `Bearer ${key}` }) };
  const answer = {
    writeHead: (status, sent) => Object.assign(answer, { status, headers: sent }),
    end: (text) => { answer.body = text; },
  };
  answer.handled = await handleMaster(Object.assign(Readable.from([Buffer.from(body)]), { method, url, headers }), answer);
  return answer;
}

// opens the page and waits for it. it signs in by itself unless the storage given has no password. answers are handed back
// instead of the bot's own, one per action, and sent has every action it asked for
export async function openPage({ storage = fakeStorage({ master_pw: 'test-key' }), clipboard = true } = {}) {
  const doc = fakeDocument();
  const page = { doc, storage, answers: [], sent: [], files: [], copied: [], intervals: [], reloads: 0, scrolls: 0, fetch: ask };
  const ip = `page-${opened += 1}`;
  let waiting = 0;

  async function ask(url, { method, headers, body } = {}) {
    if (body) page.sent.push(JSON.parse(body));
    if (body && page.answers.length) return { ok: true, status: 200, json: async () => page.answers.shift() };
    const answer = await request(url, { method, body, ip, key: headers.Authorization.slice('Bearer '.length) });
    return { ok: answer.status < 400, status: answer.status, json: async () => JSON.parse(answer.body) };
  }

  const listeners = {};
  const win = {
    sessionStorage: storage,
    location: { reload: () => { page.reloads += 1; } },
    history: { pushState() {} },
    addEventListener: (type, listener) => { listeners[type] = listener; },
    scrollTo: () => { page.scrolls += 1; },
    // nothing here waits for real time to pass
    setTimeout: (run) => { run(); },
    clearTimeout() {},
    setInterval: (run) => page.intervals.push(run),
    clearInterval: (id) => { page.intervals[id - 1] = null; },
    navigator: { clipboard: { writeText: async (text) => {
      if (!clipboard) throw new Error('not allowed');
      page.copied.push(text);
    } } },
    Blob,
    URL: { createObjectURL: (blob) => { page.files.push(blob); return 'blob:copy'; }, revokeObjectURL() {} },
    fetch: async (...sent) => {
      waiting += 1;
      return page.fetch(...sent).finally(() => { waiting -= 1; });
    },
  };

  const $ = doc.getElementById;
  const all = (selector) => $('view').querySelectorAll(selector);
  Object.assign(page, {
    $,
    all,
    back: () => listeners.popstate(),
    // until every request it made is answered and drawn
    settle: async () => {
      do await new Promise(setImmediate); while (waiting);
    },
    view: () => $('view').innerHTML,
    said: () => $('msg').textContent,
    // the last one, which is the one a question put there when there is one
    find: (selector) => all(selector).at(-1),
    labelled: (label) => all('button').find((button) => button.textContent === label),
    beside: (selector) => page.find(selector).closest('.switch').querySelector('small').textContent,
    // these press or change something and wait for what comes of it
    click: async (selector) => {
      page.find(selector).click();
      await page.settle();
    },
    press: async (label) => {
      page.labelled(label).click();
      await page.settle();
    },
    openCommand: async (name) => {
      $('nav').querySelector(`[data-open="${name}"]`).click();
      await page.settle();
    },
    flip: (selector, on) => {
      Object.assign(page.find(selector), { checked: on }).dispatch('change');
      return page.settle();
    },
    choose: (selector, value) => {
      Object.assign(page.find(selector), { value }).dispatch('change');
      return page.settle();
    },
  });

  Object.assign(globalThis, { document: doc, window: win });
  await import(`../../src/master/page/main.js?open=${opened}`);
  await page.settle();
  return page;
}
