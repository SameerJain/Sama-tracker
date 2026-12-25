import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { mockApi } from '../helpers/startgg.js';

// someone in two servers the bot is in. a connected profile or a tracked discord in one used to mean nothing in the other,
// so /scout, /slippi rank, H2H with me and their /notification-settings pings only worked in the server they linked in
process.env.MULTI_GUILD = 'true';
const { guildLocal, forGuild } = await import('../../src/store.js');
const { verifiedCaller, findAccount, forgetParticipants } = await import('../../src/accounts.js');
const { linkedPlayer } = await import('../../src/commands/people.js');
const startgg = await import('../../src/startgg/index.js');

const me = { userId: 7, playerId: 70, tag: 'Me', slug: 'user/me' };

// start.gg has this discord connected to user 7, or to nobody with null. participants is who's registered
// for any tournament it's asked about
function startgg7(discordId, participants = []) {
  const asked = [];
  mockApi(({ query }) => {
    asked.push(query);
    if (query.includes('participants(')) return { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: participants } } };
    if (query.includes('authorizations')) {
      const authorizations = discordId ? [{ externalId: discordId }] : [];
      return { u7: { id: '7', slug: 'user/me', images: [], player: { id: 70, gamerTag: 'Me' }, authorizations } };
    }
    throw new Error(`no fake for ${query.slice(0, 60)}`);
  });
  return asked;
}

beforeEach(() => {
  for (const id of ['first', 'second']) Object.assign(forGuild(id), { players: {}, links: {}, accounts: {}, tournaments: {} });
  forgetParticipants();
});

test('a connected profile in one server finds you in the other, and that server\'s own link or tracking comes first', async () => {
  forGuild('first').links['me-discord'] = me;
  assert.equal(await guildLocal.run('second', () => linkedPlayer('me-discord')?.tag), 'Me');
  // tracked in the second server under their own entry, which has the second server's switches on it
  forGuild('second').players[7] = { ...me, tag: 'Me here', setResults: false };
  assert.equal(await guildLocal.run('second', () => linkedPlayer('me-discord')?.tag), 'Me here');
  // somebody else's discord never matches
  assert.equal(await guildLocal.run('second', () => linkedPlayer('someone-else')), undefined);
});

test('a tracked player with their discord on start.gg counts in a server that never tracked them', async () => {
  forGuild('first').players[7] = { ...me, discordId: 'me-discord' };
  assert.equal(await guildLocal.run('second', () => linkedPlayer('me-discord')?.userId), 7);
});

test('/scout\'s caller check takes a link from another server, but still asks start.gg', async () => {
  forGuild('first').links['me-discord'] = me;
  startgg7('me-discord');
  assert.equal((await guildLocal.run('second', () => verifiedCaller('me-discord')))?.tag, 'Me');
  // disconnected on start.gg since, so the old link stops counting everywhere at once
  startgg7(null);
  assert.equal(await guildLocal.run('second', () => verifiedCaller('me-discord')), null);
});

test('the account finder looks through this server\'s tracked tournaments, but not a huge one\'s or another server\'s', async () => {
  const tournament = (id, more) => ({ id, name: 'Local', slug: `tournament/${id}`, tracked: { by: 'manual', at: 0, posts: {} }, ...more });
  forGuild('first').tournaments[5] = tournament(5);
  Object.assign(forGuild('second').tournaments, {
    6: tournament(6), 7: tournament(7, { events: [{ numEntrants: 257 }] }), 8: tournament(8, { resultsPosted: true }),
  });
  const registered = [
    { gamerTag: 'Me', user: { id: 7, slug: 'user/me', authorizations: [{ externalId: 'me-discord' }] } },
    { gamerTag: 'Stranger', user: { id: 8, slug: 'user/stranger', authorizations: [{ externalId: 'stranger-discord' }] } },
  ];
  const asked = startgg7('me-discord', registered);
  const listsRead = () => asked.filter((query) => query.includes('participants(')).length;
  forGuild('third');
  assert.equal(await guildLocal.run('third', () => findAccount('me-discord')), null);
  assert.equal(listsRead(), 0);
  const found = await guildLocal.run('second', () => findAccount('me-discord'));
  assert.deepEqual([found?.userId, listsRead()], ['7', 1]);
  // only whoever asked gets saved, not everyone registered
  assert.deepEqual(forGuild('second').accounts, { 'me-discord': 7 });
});
