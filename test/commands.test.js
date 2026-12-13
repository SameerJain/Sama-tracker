import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EmbedBuilder, MessageFlags } from 'discord.js';

// every command once against a fake start.gg, so a handler that throws shows up here
const directory = mkdtempSync(join(tmpdir(), 'sama-commands-'));
process.env.STATE_DIR = directory;
// multi-server covers the complete global command definitions; partial interactions use root state
process.env.MULTI_GUILD = 'true';
// the fun posts would call Claude on import
delete process.env.ANTHROPIC_API_KEY;
const { state } = await import('../src/store.js');
const { commands, handleButton, handleCommand } = await import('../src/commands/index.js');
const { buttonRow, fullReport, h2hButton, sendEmbeds } = await import('../src/commands/shared.js');
const startgg = await import('../src/startgg.js');
startgg.setRequestGap(0);
const slippi = await import('../src/slippi.js');
slippi.setRequestGap(0);
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; rmSync(directory, { recursive: true, force: true }); });

const now = Math.floor(Date.now() / 1000);
const event = {
  name: 'Ultimate Singles', slug: 'tournament/local/event/singles', startAt: now - 3600, numEntrants: 32,
  videogame: { id: 1386, displayName: 'Ultimate' }, tournament: { name: 'Local', slug: 'tournament/local', isOnline: false, images: [] },
};
// crew (player 10, entrant 1) against rival (player 20, entrant 2)
const setNode = (id, completedAt, setState = 3) => ({
  id, state: setState, completedAt, updatedAt: completedAt ?? now, fullRoundText: 'Winners Final',
  winnerId: setState === 3 ? 1 : null, stream: null, event,
  slots: [[1, 10, 'Crew'], [2, 20, 'Rival']].map(([entrantId, playerId, name], i) => ({
    entrant: { id: entrantId, name, initialSeedNum: i + 1, participants: [{ player: { id: playerId } }] },
    standing: { stats: { score: { value: setState === 3 ? 2 - i : null } } },
  })),
  games: [{ winnerId: 1, selections: [{ entrant: { id: 1 }, character: { name: 'Fox' } }, { entrant: { id: 2 }, character: { name: 'Falco' } }] }],
});
const sets = [setNode('s1', now - 600), setNode('s2', now - 7200)];
// crew and partner (players 10 and 11, entrant 3) against rival and ally (players 20 and 21, entrant 4)
const doublesEvent = { ...event, id: 60, name: 'Ultimate Doubles', slug: 'tournament/local/event/doubles' };
const doublesNode = (id, completedAt) => ({
  id, completedAt, fullRoundText: 'Winners Final', winnerId: 3, event: doublesEvent,
  slots: [[3, [[10, 'Crew'], [11, 'Partner']], 'Crew / Partner'], [4, [[20, 'Rival'], [21, 'Ally']], 'Rival / Ally']].map(([entrantId, players, name], i) => ({
    entrant: { id: entrantId, name, initialSeedNum: i + 1, participants: players.map(([playerId, gamerTag]) => ({ player: { id: playerId, gamerTag } })) },
    standing: { stats: { score: { value: 2 - i } } },
  })),
});
// crew's slippi account. any other code or id has nobody
const slippiUser = {
  fbUid: 'crew-uid', displayName: 'Crew', connectCode: { code: 'CREW#1' },
  rankedNetplayProfile: {
    id: 'RANKED_SINGLES-crew-uid-season-5', ratingOrdinal: 1600, ratingUpdateCount: 20, wins: 12, losses: 8,
    dailyGlobalPlacement: null, dailyRegionalPlacement: null, continent: 'NORTH_AMERICA', characters: [{ character: 'FOX', gameCount: 30 }],
  },
  rankedNetplayProfileHistory: [{ ratingOrdinal: 1500, wins: 30, losses: 20, season: { name: 'Season 4', status: 'COMPLETED', endedAt: '2026-04-20T17:07:46.817Z' } }],
};
const live = { id: 5, name: 'Local', slug: 'tournament/local', startAt: now - 3600, endAt: now + 3600, city: 'Buffalo', addrState: 'NY', isOnline: false, images: [] };
const soon = { ...live, id: 6, name: 'Soon', slug: 'tournament/soon', startAt: now + 86400, endAt: now + 90000 };

function respond(query, variables) {
  const aliases = [...query.matchAll(/\b([pu])(\d+): /g)].map(([, kind, id]) => `${kind}${id}`);
  const each = (value) => Object.fromEntries(aliases.map((alias) => [alias, value]));
  if (query.includes('currentUser')) return { currentUser: { id: 1 } };
  // /stream_link: the streams on each tournament's page. registration lookups carry streams too now
  if (query.includes('streams { streamName') && !query.includes('registrationClosesAt')) return Object.fromEntries([...query.matchAll(/\bt(\d+): tournament/g)].map(([, id]) => [`t${id}`, { streams: [{ streamName: 'localstream', streamSource: 'TWITCH' }] }]));
  // /doubles: 2v2 sets, then the events they were in with crew's team
  if (query.includes('entrantSize: [2]')) return { player: { sets: { pageInfo: { totalPages: 1 }, nodes: [doublesNode('d1', now - 900), doublesNode('d2', now - 8000)] } } };
  if (/\be\d+: event\(id: \d+\)/.test(query) && query.includes('userEntrant')) {
    const participants = [{ player: { id: 10, gamerTag: 'Crew' } }, { player: { id: 11, gamerTag: 'Partner' } }];
    return Object.fromEntries([...query.matchAll(/\be(\d+): event/g)].map(([, id]) => [`e${id}`, {
      ...doublesEvent, state: 'COMPLETED', userEntrant: { initialSeedNum: 3, isDisqualified: false, standing: { placement: 1 }, participants },
    }]));
  }
  if (query.includes('user(slug:')) {
    // the matchup commands pair() something typed that isn't tracked or linked, so one slug resolves to nobody
    if (variables.slug?.includes('nobody')) return { user: null };
    if (variables.slug === 'user/crew') return { user: { id: 1, slug: 'user/crew', images: [], player: { id: 10, gamerTag: 'Crew' }, authorizations: [{ externalId: 'crew-discord' }] } };
    return { user: { id: 3, slug: 'user/opponent', images: [], player: { id: 30, gamerTag: 'Opponent' }, authorizations: [{ externalId: 'opponent-discord' }] } };
  }
  if (query.includes('registrationClosesAt')) {
    const tournament = variables.slug === 'soon' ? soon : live;
    return { tournament: { ...tournament, registrationClosesAt: tournament.startAt - 1800, isRegistrationOpen: true, numAttendees: 2, events: [{ name: event.name, slug: event.slug }] } };
  }
  if (query.includes('participants(')) {
    return { tournament: { participants: { pageInfo: { totalPages: 1 }, nodes: [{ gamerTag: 'Crew', user: { id: 1, authorizations: [{ externalId: 'crew-discord' }] } }] } } };
  }
  if (query.includes('streamQueue')) return { tournament: { streamQueue: [] } };
  if (query.includes('recentStandings')) {
    return { player: { recentStandings: [{ placement: 2, isFinal: true, entrant: { initialSeedNum: 4, isDisqualified: false, event: { ...event, tournament: event.tournament } } }], sets: { nodes: sets } } };
  }
  if (query.includes('events(query:')) {
    return { user: { events: { pageInfo: { totalPages: 1 }, nodes: [{ ...event, state: 'COMPLETED', userEntrant: { initialSeedNum: 4, isDisqualified: false, standing: { placement: 2 } } }] } } };
  }
  if (query.includes('videogame(id:')) return { videogame: { characters: [{ name: 'Fox', images: [{ url: 'https://images.example/fox.png' }] }] } };
  if (query.includes('event(id:')) return { event: { sets: { pageInfo: { totalPages: 1 }, nodes: [setNode('r1', now - 900), setNode('r2', null, 6)] } } };
  if (query.includes('tournament(id: $id)')) {
    const entrant = { id: 9, isDisqualified: false, standing: { placement: 3, isFinal: false } };
    const tournament = String(variables.id) === String(soon.id) ? soon : live;
    return { tournament: { ...tournament, events: [{ id: 50, name: event.name, slug: event.slug, state: 'ACTIVE', numEntrants: 32, ...each(entrant) }] } };
  }
  if (query.includes('tournamentView')) return each({ tournaments: { nodes: [] } });
  if (query.includes('tournaments(query:')) return each({ tournaments: { nodes: [live] } });
  // a button about someone only known from a set. 31 played without a start.gg account
  if (query.includes('player(id: $id)') && query.includes('user { id slug')) {
    return { player: { id: variables.id, gamerTag: 'Opponent', user: variables.id === '31' ? null : { id: 3, slug: 'user/opponent', images: [], authorizations: [] } } };
  }
  if (query.includes('authorizations')) return each({ slug: 'user/crew', images: [], player: { gamerTag: 'Crew' }, authorizations: [{ externalId: 'crew-discord' }] });
  // the connect code on crew's netplay registrations
  if (query.includes('isEventOnline')) {
    return each({ sets: { nodes: [{ slots: [{ entrant: { participants: [{ player: { id: 10 }, connectedAccounts: { slippi: { value: 'crew#1' } } }] } }] }] } });
  }
  if (aliases.length) return each({ sets: { nodes: sets } });
  if (query.includes('player(id: $id)')) return { player: { sets: { pageInfo: { totalPages: 1 }, nodes: sets } } };
  throw new Error(`no fake for ${query.slice(0, 80)}`);
}

// the command a request came from. background checks a command kicked off still count as that
// command, but by then it has answered
const runningCommand = new AsyncLocalStorage();
// discord gives up on a command that doesn't answer or defer within 3 seconds, and start.gg
// requests wait their turn 800ms apart, so nothing should go out before that
function beforeAnswer(run, what) {
  if (run && !run.replied && !run.deferred) run.waitedOn.push(what);
}

let lastFetch = Date.now();
// everything the bot asked the internet for, so a test can tell what a repeat press asked again
const fetched = [];
globalThis.fetch = async (url, options) => {
  beforeAnswer(runningCommand.getStore(), 'start.gg');
  lastFetch = Date.now();
  // a start.gg request is its query and variables, so the same one asked twice shows up twice
  fetched.push(String(url).includes('api.start.gg') ? `start.gg ${options.body}` : String(url));
  if (String(url).includes('commons.wikimedia.org')) return {
    ok: true,
    json: async () => ({ query: { pages: [{
      title: 'File:Bills Mafia.jpg',
      imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://images.example/bills.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Bills_Mafia.jpg' }],
    }] } }),
  };
  if (String(url).includes('sam-ai-olive.vercel.app')) return { ok: true, status: 200, text: async () => 'lucina, i just press A\n' };
  if (String(url).includes('internal.slippi.gg')) {
    const { variables } = JSON.parse(options.body);
    const data = Object.fromEntries(Object.entries(variables).map(([name, value]) => [name.replace('v', 'u'), ['CREW#1', 'crew-uid'].includes(value) ? slippiUser : null]));
    return { ok: true, json: async () => ({ data }) };
  }
  // character art
  if (!String(url).includes('api.start.gg')) return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) };
  const { query, variables } = JSON.parse(options.body);
  return { ok: true, json: async () => ({ data: respond(query, variables) }) };
};

// target is the member an Apps menu command was used on
function interaction(commandName, { group = null, subcommand = null, values = {}, user = 'crew-discord', target = null } = {}) {
  const calls = [];
  const discord = (what, result) => async () => { beforeAnswer(run, what); return result; };
  const run = {
    commandName, calls, waitedOn: [],
    user: { id: user, bot: false, displayName: 'Crew' },
    targetUser: target, targetMember: target && { displayName: target.displayName },
    guild: {
      id: 'guild-1',
      members: { fetch: async ({ user: ids }) => { beforeAnswer(run, 'discord members'); return new Map(ids.map((id) => [id, {}])); } },
      roles: { cache: { get: () => undefined, find: () => undefined }, create: discord('discord role create', { id: 'role-1', mentionable: true }) },
      channels: {
        fetch: async (id) => {
          beforeAnswer(run, 'discord channels');
          return { id, isTextBased: () => true, permissionsFor: () => ({ has: () => true }) };
        },
      },
      scheduledEvents: {
        fetch: async () => { beforeAnswer(run, 'discord events'); return new Map(); },
        create: async (options) => { beforeAnswer(run, 'discord events'); return { id: 'event-1', url: 'https://discord.com/events/guild-1/event-1', ...options }; },
      },
    },
    member: { displayName: 'Crew', displayAvatarURL: () => 'https://cdn.example/crew.png', roles: { cache: { has: () => false }, add: discord('discord role add'), remove: discord('discord role remove') } },
    memberPermissions: { has: () => true },
    client: { user: { displayAvatarURL: () => 'https://cdn.example/avatar.png' } },
    options: {
      getSubcommandGroup: () => group,
      getSubcommand: () => subcommand,
      getString: (name) => values[name] ?? null,
      getBoolean: (name) => values[name] ?? null,
      getInteger: (name) => values[name] ?? null,
      getNumber: (name) => values[name] ?? null,
      getChannel: (name) => values[name] ?? null,
      getRole: (name) => values[name] ?? null,
      getAttachment: (name) => values[name] ?? null,
      getUser: () => values.user ?? null,
      getMember: () => (values.user ? {
        displayName: values.user.displayName, displayAvatarURL: () => 'https://cdn.example/member.png',
        roles: { cache: { has: () => false }, add: discord('discord role add'), remove: discord('discord role remove') },
      } : null),
    },
    reply: async (result) => { calls.push(['reply', result]); run.replied = true; },
    // a private defer keeps its flags, so a test can tell it from a public one
    deferReply: async (options) => { calls.push(options ? ['defer', options] : ['defer']); run.deferred = true; },
    editReply: async (result) => calls.push(['edit', result]),
    deleteReply: async () => calls.push(['delete']),
    fetchReply: async () => ({ startThread: async () => ({}) }),
    followUp: async (result) => calls.push(['followUp', result]),
    channel: { send: async (result) => { calls.push(['send', result]); return {}; } },
  };
  return run;
}

// [command, options, what the answer should have in it]. players left out mean whoever ran it, which is Crew
const runs = [
  ['help', {}, /\/help verbose:True/], ['help', { values: { verbose: true } }, /Linking yourself/],
  ['sama-status', {}, /Status/],
  ['t-o', { subcommand: 'auto-posts', values: { channel: { id: 'channel-9', isTextBased: () => true }, events: false, language: 'en' } }, /Automatic posts.*Automatic posts go in <#channel-9>/s],
  ['t-o', { subcommand: 'schedule', values: { day: 5, time: '20:00' } }, /Friday 20:00/],
  ['t-o', { subcommand: 'auto-posts', values: { channel: { id: 'channel-1', isTextBased: () => true } } }, /Automatic posts go in <#channel-1>/],
  ['socials', {}, /Nothing yet/],
  ['data', {}, /Monday Night SmashBall.*monday-night-smashball\.vercel\.app.*University at Buffalo Smash.*ub-smash\.vercel\.app/],
  ['t-o', { group: 'socials', subcommand: 'add', values: { name: '716 Esports', link: 'twitch.tv/716esports' } }, /Added https:\/\/twitch\.tv\/716esports under 716 Esports/],
  ['t-o', { group: 'socials', subcommand: 'remove', values: { link: 'https://twitch.tv/716esports' } }, /Removed/],
  ['player-track', { subcommand: 'add', values: { profile: 'start.gg/user/opponent' } }, /Now tracking \[Opponent\].*Their placements, set results and stream alerts post here/],
  ['player-track', { subcommand: 'list' }, /Tracking 3.*Tracked tournaments · 0/],
  // press answers the Are you sure the command asked
  ['player-track', { subcommand: 'remove', values: { player: '3' }, press: 'Stop tracking' }, /Stop tracking Opponent\?.*"update",\{"content":"Stopped tracking Opponent\.".*"label":"Undo"/],
  ['link', { values: { profile: 'start.gg/user/opponent' }, user: 'opponent-discord' }, /Linked to Opponent/],
  // left out, it searches the accounts the bot has seen, and nobody has this discord
  ['link', { user: 'stranger-discord' }, /Couldn't find a start\.gg with this Discord connected/],
  ['unlink', { user: 'opponent-discord' }, /Unlinked from Opponent.*"label":"Undo"/],
  ['profile', {}, /"title":"Crew","url":"https:\/\/www\.start\.gg\/user\/crew"/],
  ['profile', { values: { player: '2' } }, /"title":"Rival","url":"https:\/\/www\.start\.gg\/user\/rival"/],
  ['profile', { values: { user: { id: 'stranger', bot: false, displayName: 'Stranger' } } }, /Couldn't find a start\.gg with Stranger's Discord connected/],
  ['upcoming', {}, /Crew has no upcoming tournament with 3 or more/], ['upcoming', { values: { player: 'all' } }, /No upcoming tournament has 3 or more/],
  ['recent', {}, /W · Crew 2-1 Rival/], ['recent', { values: { player: 'all' } }, /Crew 2-1 Rival/],
  ['run', {}, /Crew's run/], ['progress', {}, /Crew's progress/], ['progress', { values: { verbose: true } }, /Every 30 days, newest first/],
  // crew is on the slippi watchlist, rival and opponent aren't, so only crew shows up
  ['progress', { values: { melee: true } }, /No Melee singles results in the last 60 days.*Slippi ranked.*CREW#1.*Gold 2\*\* · 1600\.0 · 12-8 this season.*Since Season 4:\*\* 1500\.0 to 1600\.0 \(\+100\.0\)/],
  ['progress', { values: { verbose: true, melee: true } }, /No Melee singles results in the last 180 days/],
  ['scout', { values: { opponent: 'start.gg/user/opponent' } }, /Scouting Opponent/],
  ['scout', { values: { opponent: '2' } }, /Scouting Rival/],
  ['scout', { values: { opponent: 'start.gg/user/opponent', verbose: true } }, /Crew vs Opponent/],
  ['scout', { values: { opponent: 'start.gg/user/opponent', melee: true } }, /No recent Melee singles sets\..*"name":"Slippi ranked","value":"\*\*Crew\*\*: \[CREW#1\][^"\\]*\\n-# Netplay ranked/],
  ['scout', { values: { opponent: 'start.gg/user/opponent', verbose: true, melee: true } }, /No Melee sets or events on start\.gg yet\./],
  // the fake tournaments are all offline, so online leaves rival with no recent sets
  ['scout', { values: { opponent: '2', venue: 'online' } }, /No recent singles sets\./],
  ['scout', { values: { opponent: '2', since: '2026-01-01', venue: 'offline' } }, /Scouting Rival.*Offline only/],
  ['scout', { values: { user: { id: 'rival-discord', bot: false, displayName: 'Rival' } } }, /Scouting Rival/],
  ['scout', { values: { opponent: '2', user: { id: 'rival-discord', bot: false, displayName: 'Rival' } } }, /Pick either `opponent` or `user`, not both/],
  ['scout', { values: { user: { id: 'stranger-discord', bot: false, displayName: 'Stranger' } } }, /No start\.gg found for that member/],
  ['h2h', { values: { opponent: '2' } }, /Crew 2-0 Rival.*Predicted.*Ultimate/], ['h2h', { values: { opponent: '2', verbose: true } }, /Predicted.*Ultimate.*First played/],
  // the fake sets are all ultimate
  ['h2h', { values: { opponent: '2', melee: true } }, /in Melee singles on start\.gg yet\..*2 sets in other games left out.*Slippi ranked.*\*\*Crew\*\*: \[CREW#1\]/],
  // ultimate, so no slippi
  ['h2h', { values: { opponent: '2' } }, /^(?!.*Slippi ranked)/],
  ['h2h', { values: { opponent: '2', verbose: true, melee: true } }, /haven't played each other in Melee singles on start\.gg yet/],
  // the fake sets are recent and offline, so both filters keep the 2-0 record and name themselves
  ['h2h', { values: { opponent: '2', since: '2026-01-01', venue: 'offline' } }, /Crew 2-0 Rival.*Offline only/],
  ['h2h', { values: { opponent: '2', since: 'someday' } }, /Couldn't read `someday` as a date/],
  // either player can be a start.gg link or ID instead of a tracked or linked pick
  ['h2h', { values: { opponent: 'start.gg/user/opponent' } }, /Crew vs Opponent.*haven't played each other in singles on start\.gg yet/],
  ['h2h', { values: { player: 'start.gg/user/opponent', opponent: '2' } }, /Opponent vs Rival.*haven't played each other in singles on start\.gg yet/],
  ['h2h', { values: { opponent: 'start.gg/user/nobody' } }, /Couldn't find a start\.gg player for `start\.gg\/user\/nobody`/],
  ['h2h', { values: { user: { id: 'rival-discord', bot: false, displayName: 'Rival' } } }, /Crew 2-0 Rival.*Predicted/],
  ['h2h', { values: { opponent: '2', user: { id: 'rival-discord', bot: false, displayName: 'Rival' } } }, /Pick either `opponent` or `user`, not both/],
  ['h2h', { values: {} }, /Pick an opponent by name/],
  ['h2h', { values: { user: { id: 'stranger-discord', bot: false, displayName: 'Stranger' } } }, /No start\.gg found for that member/],
  // every stat command looks up a pasted profile link, tracked or not
  ['stats', { values: { player: 'start.gg/user/opponent' } }, /Opponent/],
  ['stats', { values: { user: { id: 'crew-discord', bot: false, displayName: 'Crew' } } }, /Crew/],
  // the fake answers every set lookup with crew's sets, so this shows the link got past the pick list
  ['recent', { values: { player: 'start.gg/user/opponent' } }, /^(?!.*Only tracked or linked).*Set result/],
  ['run', { values: { player: 'start.gg/user/opponent' } }, /Opponent/],
  ['characters', { values: { player: 'start.gg/user/opponent' } }, /Opponent/],
  ['stats', { values: { player: 'start.gg/user/nobody' } }, /Couldn't find a start\.gg player for `start\.gg\/user\/nobody`/],
  // long-press a member, then Apps. rival has this discord connected on start.gg
  ['H2H with me', { target: { id: 'rival-discord', bot: false, displayName: 'Rival' } }, /Crew 2-0 Rival.*Predicted/],
  ['Scout them', { target: { id: 'rival-discord', bot: false, displayName: 'Rival' } }, /Scouting Rival/],
  ['H2H with me', { target: { id: 'stranger-discord', bot: false, displayName: 'Stranger' } }, /Couldn't find a start\.gg with Stranger's Discord connected/],
  ['Scout them', { target: { id: 'crew-discord', bot: false, displayName: 'Crew' } }, /Pick someone else/],
  ['H2H with me', { target: { id: 'a-bot', bot: true, displayName: 'Bot' } }, /Bots don't have start\.gg accounts/],
  ['stats', {}, /Recent sets/], ['stats', { values: { verbose: true } }, /Lifetime stats/],
  // a netplay player can have a rank with nothing on start.gg
  ['stats', { values: { melee: true } }, /No Melee sets or events on start\.gg yet\..*Slippi ranked.*CREW#1.*Gold 2.*Characters:\*\* Fox 30 games/],
  ['stats', { values: { verbose: true, melee: true } }, /No Melee sets or events on start\.gg yet\..*Slippi ranked/],
  ['stats', { values: { since: '2026-01-01', venue: 'offline' } }, /Recent sets.*Offline only/],
  ['stats', { values: { venue: 'online' } }, /Nothing on start\.gg yet matching those filters/],
  ['doubles', {}, /Doubles stats.*Ultimate 2-0 \(100%\).*Best finish:\*\* 🥇 \*\*1st\*\* of 32.*with \*\*Partner\*\*.*### Partners\\n\*\*Partner\*\* · 2-0 \(100%\) · 1 event.*From their last 2 doubles sets and 1 event/],
  ['doubles', { values: { verbose: true } }, /Full doubles stats.*"name":"Partners","value":"1".*best 1st of 32.*Most played teams","value":"\*\*Rival \/ Ally\*\* 2-0/],
  // the fake doubles sets are all ultimate, and slippi ranked is singles, so no slippi either
  ['doubles', { values: { melee: true } }, /^(?!.*Slippi ranked).*No Melee doubles sets on start\.gg yet\./],
  ['characters', {}, /Fox/], ['characters', { values: { verbose: true } }, /Fox/],
  ['characters', { values: { game: 1 } }, /Slippi ranked.*Fox\*\* · 30 games.*CREW#1/],
  ['predict', { values: { opponent: '2' } }, /Crew \d+% · \d+% Rival/], ['predict', { values: { opponent: '2', verbose: true } }, /^(?!.*Slippi ranked).*Crew \d+% · \d+% Rival.*How it adds up.*How sure it is/],
  ['predict', { values: { opponent: '2', melee: true } }, /Neither Crew nor Rival has played Melee singles on start\.gg\..*Leave out `melee` for Ultimate odds.*"name":"Slippi ranked","value":"\*\*Crew\*\*: \[CREW#1\][^"\\]*\\n-# Netplay ranked/],
  ['predict', { values: { opponent: '2', verbose: true, melee: true } }, /Neither Crew nor Rival has played Melee singles/],
  ['predict', { values: { opponent: '2', verbose: true, since: '2026-01-01', venue: 'offline' } }, /How it adds up.*give or take.*Offline only/],
  ['predict', { values: { opponent: 'start.gg/user/opponent' } }, /"content":"Opponent hasn't played Ultimate singles on start\.gg\."/],
  ['predict', { values: { opponent: '2', since: 'someday' } }, /Couldn't read `someday` as a date/],
  ['predict', { values: { opponent: 'start.gg/user/nobody', verbose: true } }, /Couldn't find a start\.gg player for `start\.gg\/user\/nobody`/],
  ['predict', { values: { user: { id: 'rival-discord', bot: false, displayName: 'Rival' } } }, /Crew \d+% · \d+% Rival/],
  ['predict', { values: { opponent: '2', user: { id: 'rival-discord', bot: false, displayName: 'Rival' } } }, /Pick either `opponent` or `user`, not both/],
  // crew has no set results field, which counts as on
  // opt-out off: /player-track posts
  // ['player-track', { subcommand: 'posts', values: { player: '1' } }, /Crew: set results on, stream alerts on\.\\n-# These only cover tournaments nobody tracks\. A tracked tournament posts every set/],
  // opt-out off: /player-track posts
  // ['player-track', { subcommand: 'posts', values: { player: 'all', stream: 'off' } }, /Stream alerts off for everyone\./],
  // opt-out off: /player-track posts
  // ['player-track', { subcommand: 'posts', values: { player: 'all', sets: 'off' }, press: 'Turn off' }, /Turn set results off for all 2 tracked players\?.*"update",\{"content":"Set results off for everyone\."/],
  // everyone tracked has their discord in the fake server
  ['t-o', { subcommand: 'cleanup' }, /Everyone tracked has their start\.gg Discord in this server/],
  ['t-o', { group: 'saved-list', subcommand: 'show' }, /Saved list\*\* · 0 players.*Nobody on it yet.*No posts are narrowed to it yet/],
  ['t-o', { group: 'saved-list', subcommand: 'add', values: { player: '1' } }, /Put Crew on the list\..*Saved list\*\* · 1 player\\nCrew/],
  ['t-o', { group: 'saved-list', subcommand: 'add', values: { player: '1' } }, /Crew is already on the list\./],
  ['t-o', { group: 'saved-list', subcommand: 'settings', values: { name: 'Buffalo', streams: 'list', recap: 'list' } }, /Saved\..*\*\*Buffalo\*\* · 1 player.*Only covers the list:\*\* Stream alerts, Weekly recap.*Every other post covers everyone tracked/],
  ['t-o', { group: 'saved-list', subcommand: 'settings' }, /\*\*Buffalo\*\* · 1 player/],
  ['t-o', { group: 'saved-list', subcommand: 'remove', values: { player: '1' } }, /Took Crew off the list\..*Nobody on it yet.*won't go out until someone is/],
  ['t-o', { group: 'saved-list', subcommand: 'remove', values: { player: '1' } }, /Crew isn't on the list\./],
  ['t-o', { group: 'saved-list', subcommand: 'settings', values: { streams: 'everyone', recap: 'everyone' } }, /Saved\..*No posts are narrowed to it yet/],
  ['get-roles', {}, /Your pings.*Match calls:\*\* off.*Registration DMs:\*\* off.*Start DMs:\*\* off/],
  ['get-roles', { values: { calls: 'on' } }, /pinged when your match is called.*Match calls are off in `\/t-o auto-posts`/],
  ['get-roles', { values: { next: 'on' } }, /pinged when your next opponent is set/],
  ['get-roles', { values: { all: 'on' } }, /pinged when your match is called.*pinged when your next opponent is set.*pinged when your set is on stream.*Reg Reminders role and its pings.*DM 1 hour before registration closes.*DM 1 hour before the tournament starts/],
  ['get-roles', { values: { dm_registration: 'on', dm_start: 'on' } }, /DM 1 hour before registration closes.*DM 1 hour before the tournament starts/],
  ['matchmaking', { subcommand: 'role', values: { game: 'melee' } }, /You have the \*\*Melee Matchmaking\*\* role now/],
  ['matchmaking', { subcommand: 'role', values: { game: 'melee', duration: 0.5 } }, /for 30 minutes.*comes off on its own/],
  ['matchmaking', { subcommand: 'search', values: { game: 'ult' } }, /You need the \*\*Ultimate Matchmaking\*\* role to ping it\. `\/matchmaking role game:Ultimate`/],
  ['matchmaking', { subcommand: 'channel', values: { game: 'melee' } }, /searches post wherever the command runs/],
  ['matchmaking', { subcommand: 'channel', values: { game: 'melee', channel: { id: 'lfg-1' } } }, /searches will post in <#lfg-1>/],
  ['matchmaking', { subcommand: 'channel', values: { game: 'melee' } }, /searches post in <#lfg-1>/],
  ['slippi', { subcommand: 'leaderboard' }, /Slippi leaderboard · 1","thumbnail":\{"url":"attachment:\/\/rank-gold-2\.png"\}/],
  // left out, it's the code on crew's start.gg netplay registrations
  ['slippi', { subcommand: 'add' }, /Crew is already on the Slippi watchlist.*Crew · CREW#1.*Gold 2/],
  ['slippi', { subcommand: 'add', values: { code: 'not a code' } }, /isn't a connect code/],
  ['slippi', { subcommand: 'rank' }, /"thumbnail":\{"url":"attachment:\/\/rank-gold-2\.png"\}.*"author":\{"name":"Fox","icon_url":"attachment:\/\/character-1\.png"\}.*Crew · CREW#1.*Gold 2\*\* · 1600\.0.*Fox 30 games.*start\.gg:.*Crew.*Past seasons.*Season 4 · 1500\.0 · 30-20/],
  ['slippi', { subcommand: 'rank', values: { player: 'gone-1' } }, /Slippi has nobody with the code GONE#1/],
  ['slippi', { subcommand: 'leaderboard' }, /Slippi leaderboard · 1.*Crew.*Gold 2\*\* · 1600\.0 · 12-8 · Fox/],
  ['slippi', { subcommand: 'remove', values: { player: 'crew-uid' } }, /Took Crew \(CREW#1\) off the Slippi watchlist/],
  ['slippi', { subcommand: 'leaderboard' }, /"thumbnail":\{"url":"attachment:\/\/slippi\.png"\}.*Nobody on the watchlist yet.*"files":\[\{"attachment":"[^"]+slippi\.png","name":"slippi\.png"\}\]/],
  ['slippi', { subcommand: 'add', values: { code: 'crew-1' } }, /Added Crew to the Slippi watchlist/],
  // opt-out off: registration: 'on' made this one have reminders when the server had them off
  ['t-o', { group: 'tournament', subcommand: 'add', values: { tournament: 'start.gg/tournament/soon' } }, /Tracking Soon\..*Every set, stream alert.*`\/t-o auto-posts` has on posts from it\..*No reg reminders\./],
  // opt-out off: /t-o tournament posts
  // ['t-o', { group: 'tournament', subcommand: 'posts', values: { tournament: 'tournament/soon' } }, /Soon[^]*Set results:\*\* off \(default\)/],
  // ['t-o', { group: 'tournament', subcommand: 'posts', values: { tournament: 'tournament/soon', top8: 'off' } }, /Top 8s:\*\* off/],
  // ['t-o', { group: 'tournament', subcommand: 'posts', values: { tournament: 'tournament/soon', calls: 'on' } }, /Match calls:\*\* on/],
  // ['t-o', { group: 'tournament', subcommand: 'posts', values: { tournament: 'tournament/soon' } }, /Match calls:\*\* on/],
  // ['t-o', { group: 'tournament', subcommand: 'posts', values: { tournament: 'tournament/soon', schedule: '2d,6h' } }, /Reg reminders:\*\* on \(default is off\) · reminders 2d, 6h[^]*Reg reminders go out 2 days and 6 hours/],
  // ['t-o', { group: 'tournament', subcommand: 'posts', values: { tournament: 'tournament/soon', schedule: 'soon' } }, /Couldn't read `soon` as a reminder time/],
  ['t-o', { group: 'tournament', subcommand: 'event', values: { tournament: 'start.gg/tournament/soon' } }, /"content":"Made a Discord event for Soon/],
  ['t-o', { group: 'tournament', subcommand: 'add', values: { tournament: 'start.gg/tournament/soon', add_event: 'on' } }, /Already tracking Soon.*Made a Discord event for Soon/],
  // opt-out off: ['player-track', { subcommand: 'list' }, /Tracked tournaments · 1.*Soon.*top 8s off/],
  ['player-track', { subcommand: 'list' }, /Tracked tournaments · 1.*Soon.*Every set from these posts, whoever plays/],
  // opt-out off: ['t-o', { group: 'tournament', subcommand: 'list' }, /Tracked tournaments · 1.*\*\*\[Soon\]\(https:\/\/www\.start\.gg\/tournament\/soon\)\*\*\\n<t:\d+:f> · <t:\d+:R> · [^"]*top 8s off · reminders 2d, 6h · next reminder <t:\d+:R>/],
  ['t-o', { group: 'tournament', subcommand: 'list' }, /Tracked tournaments · 1.*\*\*\[Soon\]\(https:\/\/www\.start\.gg\/tournament\/soon\)\*\*\\n<t:\d+:f> · <t:\d+:R> · Buffalo, NY.*Every set from these posts, whoever plays.*\*\*Not tracked\*\*.*Only tracked players' sets post from these.*\[Local\]/],
  ['bracket', {}, /No tracked tournaments going on right now/],
  ['t-o', { group: 'tournament', subcommand: 'remove', values: { tournament: 'soon' }, press: 'Stop tracking' }, /Stop tracking Soon\?.*"update",\{"content":"Stopped tracking Soon\."/],
  // no TO role yet, so Manage Server counts as one, and /t-o role add makes the role
  ['t-o', { group: 'role', subcommand: 'list' }, /There's no TO role yet/],
  ['t-o', { group: 'role', subcommand: 'set', values: { role: { id: 'role-existing', name: 'TO Buffalo' } } }, /TO Buffalo is the TO role now/],
  ['t-o', { group: 'role', subcommand: 'add', values: { user: { id: 'someone', bot: false, displayName: 'Someone' } } }, /Someone is a TO now/],
  ['t-o', { group: 'role', subcommand: 'remove', values: { user: { id: 'someone', bot: false, displayName: 'Someone' } } }, /Someone isn't a TO/],
  ['t-o', { group: 'role', subcommand: 'set-matchmaking', values: { game: 'ult', role: { id: 'wifi-1', name: 'Wifi', mentionable: true } } }, /Using Wifi for Ultimate matchmaking pings now/],
  ['t-o', { group: 'role', subcommand: 'set-reminders', values: { role: { id: 'wifi-2', name: 'Wifi', mentionable: true } } }, /Using Wifi for reg reminder pings now/],
  ['ask-me', { values: { prompt: 'how do I use the bot' } }, /couldn't finish that answer/],
  ['stream_link', {}, /twitch\.tv\/localstream/],
  ['who-registered', { values: { tournament: 'start.gg/tournament/soon' } }, /Registered from this server · 1/],
  ['registration-warn', { values: { tournament: 'start.gg/tournament/soon', user: { id: 'someone', bot: false, displayName: 'Someone' } } }, /"content":"<@someone>"/],
  ['sm4sh'], ['melee'], ['ult'], ['64'], ['brawl'], ['pplus'], ['go-bills', {}, /Wikimedia Commons|Imgflip|GIPHY/], ['view_pfp', {}, /pfp\.png/],
  ['samai', { values: { prompt: 'whats your main' } }, /> whats your main\\n\\nlucina, i just press A"/],
  ['samai', { values: { prompt: 'what do you think', image: { url: 'https://cdn.discordapp.com/pic.png', contentType: 'image/png' } } }, /what do you think[\s\S]*lucina[\s\S]*pic\.png/],
  ['samai', { values: { image: { url: 'https://cdn.discordapp.com/pic.png', contentType: 'image/png' } } }, /lucina[\s\S]*pic\.png/],
  ['samai', { values: { prompt: 'hi', image: { url: 'https://cdn.discordapp.com/x.txt', contentType: 'text/plain' } } }, /doesn't look like a picture/],
  ['samai', { values: { prompt: '   hi   ' } }, /> hi\\n\\nlucina/],
  ['samai', { values: { prompt: 'x'.repeat(5000) } }, /> x{4000}\\n\\nlucina/],
  ['samai', { values: {} }, /Ask something, or add a picture/],
  ['samai', { values: { prompt: 'whats your main', link: true } }, /Talk to sam\.ai here: https:\/\/sam-ai-olive\.vercel\.app/],
  ['t-o', { subcommand: 'feature-select' }, /\*\*Fun commands:\*\* on · `\/64`.*Who sees stat answers/s],
  ['t-o', { subcommand: 'schedule' }, /\*\*Weekly recap\*\*.*Upcoming this week/],
  ['t-o', { subcommand: 'channels' }, /\*\*Main posts channel:\*\*.*Tournament feed/s],
];

test('every command and subcommand answers without throwing', async () => {
  state.players = {
    1: { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew', discordId: 'crew-discord', lastCheck: now, streamAlerts: true },
    2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', discordId: 'rival-discord', lastCheck: now, streamAlerts: true },
  };
  state.tournaments = { 5: { ...live, entries: [{ userId: 1, event: event.name, eventSlug: event.slug, eventId: 50, started: true }], userIds: [1] } };
  state.links = {};
  state.socials = [];
  state.slippi = {
    'crew-uid': {
      uid: 'crew-uid', code: 'CREW#1', name: 'Crew', userId: 1, rank: 'Gold 2', rating: 1600, updates: 20, wins: 12, losses: 8,
      characters: [{ name: 'Fox', games: 30 }], season: 'RANKED_SINGLES-crew-uid-season-5',
    },
  };
  state.slippiSkipped = [];
  state.savedList = { name: null, userIds: [], posts: [] };
  // checks that commands kick off run in the background, and shouldn't try to post here
  state.messages = Object.fromEntries(['sets', 'streams', 'calls', 'starting', 'placements', 'top8', 'registration', 'slippi', 'recap'].map((type) => [type, false]));

  const covered = new Set();
  for (const [name, options = {}, expected] of runs) {
    const key = [name, options.group, options.subcommand].filter(Boolean).join(' ');
    const label = `/${key}`;
    const run = interaction(name, options);
    await runningCommand.run(run, () => handleCommand(run));
    if (options.press) {
      // a command that looked something up first asks in its deferred reply
      const asked = run.calls.find(([kind, result]) => ['reply', 'edit'].includes(kind) && result?.components?.length)?.[1];
      const button = asked?.components?.flatMap((row) => row.toJSON().components).find((each) => each.label === options.press);
      assert.ok(button, `${label} has no ${options.press} button`);
      await handleButton({ customId: button.custom_id, user: run.user, update: async (result) => run.calls.push(['update', result]), editReply: async () => {} });
    }
    covered.add(key);
    assert.deepEqual(run.waitedOn, [], `${label} waits on ${run.waitedOn.join(', ')} before answering, so discord can give up on it`);
    const answers = run.calls.filter(([kind]) => kind !== 'defer');
    assert.ok(answers.length, `${label} never answered`);
    if (expected) assert.match(JSON.stringify(answers), expected, label);
  }

  // user commands run from the Apps menu, not chat, so the runs table only covers slash commands.
  // a subcommand group's subcommands count one by one, like /t-o tournament add
  const every = commands.flatMap((command) => {
    const nested = (command.options ?? []).flatMap((option) => {
      if (option.type === 1) return [`${command.name} ${option.name}`];
      if (option.type === 2) return option.options.map((sub) => `${command.name} ${option.name} ${sub.name}`);
      return [];
    });
    return nested.length ? nested : [command.name];
  });
  assert.deepEqual(every.filter((name) => !covered.has(name)), []);

  // let the background checks finish while the fake is still in place
  while (startgg.queueLength() || Date.now() - lastFetch < 2000) await new Promise((resolve) => setTimeout(resolve, 200));
});

test('command replies naming a player never ping, even for a tag like @everyone', async () => {
  state.players = { 9: { userId: 9, playerId: 90, tag: '@everyone', slug: 'user/evil' } };
  state.links = {};
  const remove = interaction('player-track', { subcommand: 'remove', values: { player: '9' } });
  await runningCommand.run(remove, () => handleCommand(remove));
  const said = remove.calls.find(([kind]) => kind === 'reply')?.[1];
  assert.match(said.content, /Stop tracking @everyone\?/);
  assert.deepEqual(said.allowedMentions, { parse: [] });

  // opt-out off: /player-track posts answered with the tag too, and never pinged
  // state.players = { 9: { userId: 9, playerId: 90, tag: '@everyone', slug: 'user/evil' } };
  // const toggled = interaction('player-track', { subcommand: 'posts', values: { player: '9', sets: 'off' } });
  // await runningCommand.run(toggled, () => handleCommand(toggled));
  // const switched = toggled.calls.find(([kind]) => kind === 'reply')?.[1];
  // assert.match(switched.content, /Set results off/);
  // assert.deepEqual(switched.allowedMentions, { parse: [] });

  state.players = {};
  state.links = { 'evil-discord': { userId: 9, playerId: 90, tag: '@everyone', slug: 'user/evil' } };
  const unlinked = interaction('unlink', { user: 'evil-discord' });
  await runningCommand.run(unlinked, () => handleCommand(unlinked));
  const told = unlinked.calls.find(([kind]) => kind === 'reply')?.[1];
  assert.match(told.content, /Unlinked/);
  assert.deepEqual(told.allowedMentions, { parse: [] });
});

// a press of a button on the message a command answered with
function press(message, label) {
  const button = message.components.flatMap((row) => row.toJSON().components).find((each) => each.label === label);
  assert.ok(button, `no ${label} button`);
  const calls = [];
  const run = {
    customId: button.custom_id, calls, waitedOn: [], user: { id: 'crew-discord' },
    message: { content: '', embeds: message.embeds, components: message.components, flags: { has: () => false } },
    isButton: () => true,
    deferUpdate: async () => { calls.push(['update']); run.deferred = true; },
    deferReply: async (options) => { calls.push(['defer', options]); run.deferred = true; },
    editReply: async (result) => calls.push(['edit', result]),
    deleteReply: async () => calls.push(['delete']),
    followUp: async (result) => calls.push(['followUp', result]),
  };
  return run;
}

// [command, options, button, what pressing it should show]
const presses = [
  ['stats', {}, 'Full report', /Lifetime stats/],
  ['doubles', {}, 'Full report', /Full doubles stats/],
  ['characters', {}, 'Full report', /Fox/],
  ['scout', { values: { opponent: '2' } }, 'Full report', /Crew vs Rival/],
  ['h2h', { values: { opponent: '2' } }, 'Full report', /First played/],
  // whoever's next, by the player id in the set. a shortcut for short /h2h, so no second press
  ['run', {}, 'H2H vs Rival', /Crew 2-0 Rival/],
];

test('every report button answers the way its command would, and the full reports have no Full report button', async () => {
  state.players = {
    1: { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew', discordId: 'crew-discord', lastCheck: now },
    2: { userId: 2, playerId: 20, tag: 'Rival', slug: 'user/rival', lastCheck: now },
  };
  state.links = {};

  for (const [name, options, label, expected] of presses) {
    const what = `/${name} ${label}`;
    const command = interaction(name, options);
    await runningCommand.run(command, () => handleCommand(command));
    const message = command.calls.findLast(([kind, result]) => kind === 'edit' && result.components?.length)?.[1];
    assert.ok(message, `/${name} has no buttons`);
    // short /h2h is one Full report button since the odds moved to /predict
    if (name === 'h2h' && label === 'Full report') {
      assert.deepEqual(message.components.flatMap((row) => row.toJSON().components).map((button) => button.label), ['Full report'], what);
    }

    const run = press(message, label);
    await runningCommand.run(run, () => handleButton(run));
    assert.deepEqual(run.waitedOn, [], `${what} waits on ${run.waitedOn.join(', ')} before answering, so discord can give up on it`);
    const [, answer] = run.calls.findLast(([kind]) => kind === 'edit');
    assert.match(JSON.stringify(answer), expected, what);
    const buttons = JSON.stringify(answer.components);
    if (label === 'Full report') {
      // greyed out before anything else, so nobody presses it twice
      assert.deepEqual(run.calls.slice(0, 2).map(([kind]) => kind), ['update', 'edit'], what);
      assert.ok(run.calls[1][1].components.every((row) => row.components.every((button) => button.disabled)), what);
      assert.doesNotMatch(buttons, /Full report/, what);
    } else {
      // a new message for the head-to-head, the short report with nothing more to show
      assert.equal(run.calls[0][0], 'defer', what);
      // /run is private, and so is the head to head from it
      assert.deepEqual(command.calls[0], ['defer', { flags: MessageFlags.Ephemeral }], `/${name} is public`);
      assert.deepEqual(run.calls[0], ['defer', { flags: MessageFlags.Ephemeral }], `${what} is public`);
      assert.doesNotMatch(buttons, /Full report/, what);
      assert.doesNotMatch(JSON.stringify(answer), /First played/, what);
    }
  }
  // short /progress and /predict have no Full report button, but one on a message from before still swaps in the full report
  const dropped = [
    ['progress', {}, /Last 30 days/, { player: state.players[1] }, /Every 30 days, newest first/],
    ['predict', { values: { opponent: '2' } }, /Crew \d+% · \d+% Rival/, { player: state.players[1], opponent: state.players[2] }, /How it adds up/],
  ];
  for (const [name, options, shortCard, buttonOptions, fullCard] of dropped) {
    const command = interaction(name, options);
    await runningCommand.run(command, () => handleCommand(command));
    const short = command.calls.findLast(([kind, result]) => kind === 'edit' && result.embeds?.length)?.[1];
    assert.match(JSON.stringify(short.embeds), shortCard, `/${name}`);
    assert.doesNotMatch(JSON.stringify(short.embeds), fullCard, `/${name}`);
    assert.deepEqual(short.components, [], `/${name}`);
    const old = press({ embeds: [], components: buttonRow(fullReport(name, buttonOptions)) }, 'Full report');
    await runningCommand.run(old, () => handleButton(old));
    assert.match(JSON.stringify(old.calls.findLast(([kind]) => kind === 'edit')[1]), fullCard, `/${name} old Full report`);
  }
  // /recent sets are over, so they get no head to head buttons
  const recent = interaction('recent', {});
  await runningCommand.run(recent, () => handleCommand(recent));
  const sent = recent.calls.filter(([kind]) => kind === 'edit' || kind === 'followUp').map(([, result]) => result);
  assert.ok(sent.some((result) => result.embeds?.length), '/recent never answers');
  assert.ok(sent.every((result) => !result.components?.length), '/recent has buttons');
  // verbose is the full report, so it never offers another one
  const verboseRuns = [
    ['stats', {}], ['doubles', {}], ['progress', {}], ['characters', {}],
    ['scout', { values: { opponent: '2' } }], ['h2h', { values: { opponent: '2' } }], ['predict', { values: { opponent: '2' } }],
  ];
  for (const [name, options] of verboseRuns) {
    const what = `/${name} verbose`;
    const verbose = interaction(name, { ...options, values: { ...options.values, verbose: true } });
    await runningCommand.run(verbose, () => handleCommand(verbose));
    const answer = verbose.calls.findLast(([kind, result]) => kind === 'edit' && 'components' in result)?.[1];
    assert.ok(answer, `${what} never answers`);
    assert.doesNotMatch(JSON.stringify(answer.components), /Full report/, what);
    if (name === 'h2h') assert.deepEqual(JSON.parse(JSON.stringify(answer.components)), [], what);
  }
});

test('a button about someone only known from a set finds their start.gg by player id, and private ones answer just the presser', async () => {
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew', discordId: 'crew-discord', lastCheck: now } };
  state.links = {};
  const pressed = async (customId) => {
    const message = { embeds: [], components: [{ toJSON: () => ({ components: [{ label: 'Head to head', custom_id: customId }] }) }] };
    const run = press(message, 'Head to head');
    await runningCommand.run(run, () => handleButton(run));
    assert.deepEqual(run.waitedOn, [], customId);
    return run.calls;
  };
  const calls = await pressed('private:h2h:crew:#30::::');
  assert.deepEqual(calls[0], ['defer', { flags: MessageFlags.Ephemeral }]);
  assert.match(JSON.stringify(calls.findLast(([kind]) => kind === 'edit')[1]), /Crew vs Opponent/);
  // a TO can add someone without an account, and there's nobody to look up then
  const missing = await pressed('new:h2h:crew:#31::::');
  assert.match(JSON.stringify(missing.at(-1)), /Couldn't find a start\.gg account for that player/);
});

test('a crowd pressing the same private Head to head button gets one start.gg lookup between them', async () => {
  // the opponent isn't tracked, like most of a tracked tournament, so the button only has their player id
  state.players = { 1: { userId: 1, playerId: 10, tag: 'Crew', slug: 'user/crew', discordId: 'crew-discord', lastCheck: now } };
  const set = { id: 1, sides: [{ id: 1, playerIds: [10], name: 'Crew' }, { id: 2, playerIds: [20], name: 'Rival' }], event: { videogame: { id: 1386 } } };
  const message = { embeds: [], components: buttonRow(h2hButton(set, state.players[1], { label: 'Head to head', action: 'private' })) };
  const before = fetched.length;
  // five people at once, each answered privately
  const crowd = Array.from({ length: 5 }, () => press(message, 'Head to head'));
  await Promise.all(crowd.map((each) => runningCommand.run(each, () => handleButton(each))));
  const asked = fetched.slice(before);
  assert.deepEqual(asked, [...new Set(asked)], 'the same start.gg request went out more than once');
  const answers = crowd.map((each) => {
    assert.deepEqual(each.calls[0], ['defer', { flags: MessageFlags.Ephemeral }]);
    return JSON.stringify(each.calls.findLast(([kind]) => kind === 'edit')[1].embeds);
  });
  assert.match(answers[0], /Crew/);
  assert.equal(new Set(answers).size, 1, 'everyone sees the same lookup');
  // and whoever presses it later in the next 10 minutes asks start.gg nothing at all
  const later = fetched.length;
  const late = press(message, 'Head to head');
  await runningCommand.run(late, () => handleButton(late));
  assert.deepEqual(fetched.slice(later), []);
  assert.equal(JSON.stringify(late.calls.findLast(([kind]) => kind === 'edit')[1].embeds), answers[0]);
});

test('a start.gg picture is downloaded once for every report it\'s on', async () => {
  const url = 'https://images.start.gg/images/user/1/image-crowd.png';
  const downloads = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (asked) => {
    downloads.push(String(asked));
    return { ok: true, headers: { get: (name) => (name === 'content-type' ? 'image/png' : null) }, arrayBuffer: async () => new ArrayBuffer(8) };
  };
  try {
    const sent = [];
    for (const who of ['first', 'second']) {
      const card = new EmbedBuilder().setTitle(who).setThumbnail(url);
      await sendEmbeds({ deferred: true, appPermissions: null, editReply: async (result) => sent.push(result), followUp: async () => {} }, [card]);
    }
    assert.deepEqual(downloads, [url]);
    // each message still names its own upload
    assert.deepEqual(sent.map((result) => result.files.map((file) => file.name)), [['picture-0.png'], ['picture-0.png']]);
    assert.deepEqual(sent.map((result) => result.embeds[0].data.thumbnail.url), ['attachment://picture-0.png', 'attachment://picture-0.png']);
  } finally {
    globalThis.fetch = real;
  }
});
