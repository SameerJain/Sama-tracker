import { savedFor } from '../accounts.js';
import { PINGS } from '../commands/pings.js';
import { flushSave, inGuildContext, isMultiGuild, save, state } from '../store.js';
import { servers } from './bot.js';
import { personCode } from './usage.js';

// everything saved about one person, for them to download or delete. each row is a place that's kept: key is where, find
// is their part of it, without anyone else's discord id, and drop takes it out. who is { id, accounts, code }, accounts
// being their start.gg user ids and code what usage counts them by

// kept under their id, one thing or a list of them
const underId = (key, label) => ({
  key,
  label,
  find: (saved, { id }) => (Object.hasOwn(saved[key], id) ? [saved[key][id]].flat() : []),
  drop: (saved, { id }) => { delete saved[key][id]; },
});

// the ones in a list that are only about them. show leaves out what isn't
const inList = (key, label, isTheirs, show = (each) => each) => ({
  key,
  label,
  find: (saved, who) => saved[key].filter((each) => isTheirs(each, who)).map((each) => show(each, who)),
  drop: (saved, who) => { saved[key] = saved[key].filter((each) => !isTheirs(each, who)); },
});

const isThem = (each, { id }) => each === id;
const sentIt = ({ by }, { id }) => by === id;

// posts that pinged more people than them, so only their id comes off
const pingedIn = (key) => ({
  key,
  label: 'Recent posts that pinged you',
  find: (saved, { id }) => saved[key].filter((post) => post.discordIds.includes(id)).map(({ discordIds: _, ...post }) => post),
  drop: (saved, { id }) => {
    for (const post of saved[key]) post.discordIds = post.discordIds.filter((each) => each !== id);
  },
});

const withTheirDiscord = (records, id) => Object.values(records).filter(({ discordId }) => discordId === id);
const codesOf = ({ slippi }, { id, accounts }) => Object.values(slippi)
  .filter(({ discordId, userId }) => discordId === id || accounts.has(String(userId)));
const isTheirTORole = ({ area, key }, id) => area === 'tos' && key === id;
const crewIn = ({ crew = {} }, { accounts }) => Object.values(crew).filter(({ userId }) => accounts.has(String(userId)));
const timersOf = ({ matchmakingExpiry }, { id }) => Object.keys(matchmakingExpiry).filter((key) => key.startsWith(`${id}:`));

const IN_A_SERVER = [
  underId('links', 'Places your start.gg account is saved'),
  underId('accounts', 'Places your start.gg account is saved'),
  {
    key: 'players',
    label: "Track lists you're on",
    find: ({ players }, { id }) => withTheirDiscord(players, id),
    // a TO picked them, and it's all public on start.gg, so only who they are on discord goes
    drop: ({ players }, { id }) => {
      for (const player of withTheirDiscord(players, id)) delete player.discordId;
    },
  },
  {
    key: 'slippi',
    label: 'Your Slippi code',
    // someone else can have added it as theirs
    find: (saved, who) => codesOf(saved, who).map(({ discordId, ...entry }) => (discordId === who.id ? { ...entry, discordId } : entry)),
    // a tracked player's code comes from start.gg, so it stays like they do
    drop(saved, who) {
      for (const entry of codesOf(saved, who)) {
        if (entry.discordId === who.id) delete entry.discordId;
        if (!entry.discordId && !saved.players[entry.userId]) delete saved.slippi[entry.uid];
      }
    },
  },
  ...Object.values(PINGS).map(({ list }) => inList(list, 'Pings and DMs you turned on', isThem)),
  {
    key: 'toRole',
    label: "TO lists you're on",
    find: ({ toRole }, who) => toRole.members.filter((each) => isThem(each, who)),
    drop: ({ toRole }, who) => { toRole.members = toRole.members.filter((each) => !isThem(each, who)); },
  },
  underId('recentPicks', 'Players you looked up last'),
  inList('askHistory', 'Questions you asked the Smash helper', sentIt),
  inList('feedback', 'Feedback you sent', sentIt),
  {
    ...inList(
      'regWarned',
      'Registration warnings from the last day',
      ({ by, discordId }, { id }) => [by, discordId].includes(id),
      ({ tournamentId, by, at }, { id }) => ({ tournamentId, at, sentByYou: by === id }),
    ),
    // or deleting would let someone past the daily limit
    drop() {},
  },
  {
    key: 'activity',
    label: "Changes to a server's setup",
    find: ({ activity }, { id }) => activity
      .filter(({ by, changes }) => by === id || changes.some((change) => isTheirTORole(change, id)))
      .map(({ at, what, by, changes }) => ({
        at, what, madeByYou: by === id, changes: changes.filter((change) => (change.area === 'tos' ? isTheirTORole(change, id) : by === id)),
      })),
    // the server still needs to see what changed, just not who did it
    drop(saved, { id }) {
      for (const entry of saved.activity) {
        if (entry.by === id) Object.assign(entry, { by: null, name: 'Someone who deleted their data' });
        entry.changes = entry.changes.filter((change) => !isTheirTORole(change, id));
      }
      saved.activity = saved.activity.filter(({ changes }) => changes.length);
    },
  },
  {
    key: 'tournaments',
    label: "Tournaments you're registered for",
    find: ({ tournaments }, who) => Object.values(tournaments)
      .flatMap((tournament) => crewIn(tournament, who).map((entry) => ({ tournament: tournament.name, ...entry }))),
    drop({ tournaments }, who) {
      for (const tournament of Object.values(tournaments)) {
        for (const { userId } of crewIn(tournament, who)) delete tournament.crew[userId];
        // it used to be the discord id of whoever tracked it
        if (tournament.tracked?.by === who.id) tournament.tracked.by = 'manual';
      }
    },
  },
  ...['callPosts', 'nextPosts', 'streamPinged'].map(pingedIn),
  {
    key: 'matchmakingExpiry',
    label: 'Matchmaking roles on a timer',
    find: (saved, who) => timersOf(saved, who).map((key) => ({ game: key.split(':')[1], until: saved.matchmakingExpiry[key] })),
    drop(saved, who) {
      for (const key of timersOf(saved, who)) delete saved.matchmakingExpiry[key];
    },
  },
  {
    key: 'usage',
    label: 'Days you used a command, counted under a code',
    find: ({ usage }, { code }) => Object.keys(usage).filter((day) => usage[day].people.includes(code)),
    drop: ({ usage }, { code }) => {
      for (const day of Object.values(usage)) day.people = day.people.filter((each) => each !== code);
    },
  },
];

// the same for what's kept once for the whole bot. the first two are on their page already, so they have no label
const IN_THE_BOT = [
  {
    ...underId('users'),
    // deleting everything isn't a way out of a block
    drop: ({ users }, { id }) => { if (!users[id]?.blocked) delete users[id]; },
  },
  {
    key: 'webSessions',
    find: ({ webSessions }, { id }) => Object.values(webSessions).filter(({ user }) => user === id),
    drop: ({ webSessions }, { id }) => {
      for (const [session, { user }] of Object.entries(webSessions)) if (user === id) delete webSessions[session];
    },
  },
  inList('dmsSent', 'Reminder DMs you got', (each, { id }) => each.startsWith(`${id}:`)),
  { ...inList('audit', "What you did as the bot's owner or admin, which stays", sentIt), drop() {} },
];

// what deleting doesn't take out, for the page and for the answer once it's done
export const STAYS = [
  "If a server tracks you, it keeps tracking your start.gg account, since that's public. Only your Discord ID comes off.",
  'Your Discord ID goes on a list of people not to save again from tournaments. Logging in here takes it off, and so does looking yourself '
    + 'up with /profile or tracking yourself.',
  "What the bot's owner and admins did here stays in the bot's own log.",
  'A matchmaking role you took for a while stays on you in Discord until you take it off with /matchmaking role.',
  "Registration warnings you sent or got stay until they're a day old, so nobody gets around the daily limit.",
  'Questions and pictures you sent with /samai stay in sam.ai\'s own log, without your name or ID. Ask in the support server to have them taken out.',
];

// every copy of a server's data. the root's is the only one in a single-server build, and can be left over from one in
// the others
function copies() {
  const known = servers();
  const root = { id: null, name: isMultiGuild() ? 'Saved before the bot was in more than one server' : known[0]?.name, saved: state };
  return [root, ...Object.entries(state.guilds).map(([id, saved]) => ({ id, name: known.find((server) => server.id === id)?.name ?? id, saved }))];
}

const whoIs = (id) => ({ id, accounts: new Set(savedFor(id).filter(Boolean).map(String)), code: personCode(id) });

// what the rows find in one place, leaving out the ones with nothing
const foundIn = (saved, rows, who) => rows.map((row) => ({ ...row, found: row.find(saved, who) })).filter(({ found }) => found.length);

const byKey = (rows) => Object.fromEntries(rows.map(({ key, found }) => [key, found]));

export function myData(id) {
  const who = whoIs(id);
  return {
    discordId: id,
    bot: byKey(foundIn(state, IN_THE_BOT, who)),
    servers: copies().map(({ name, saved }) => ({ server: name, ...byKey(foundIn(saved, IN_A_SERVER, who)) }))
      .filter((server) => Object.keys(server).length > 1),
  };
}

// how much of each kind there is, in every server together
export function countMyData(id) {
  const who = whoIs(id);
  const counts = {};
  for (const { label, found } of [...copies().flatMap(({ saved }) => foundIn(saved, IN_A_SERVER, who)), ...foundIn(state, IN_THE_BOT, who)]) {
    if (label) counts[label] = (counts[label] ?? 0) + found.length;
  }
  return Object.entries(counts).map(([label, count]) => ({ label, count }));
}

export function deleteMyData(id) {
  const who = whoIs(id);
  for (const { id: server, saved } of copies()) {
    for (const row of IN_A_SERVER) row.drop(saved, who);
    // so it isn't logged under whoever is changing something there right now
    inGuildContext(server, save);
  }
  for (const row of IN_THE_BOT) row.drop(state, who);
  state.optedOut = [...new Set([...state.optedOut, id])];
  // the backup still has it all
  flushSave({ backup: true });
}
