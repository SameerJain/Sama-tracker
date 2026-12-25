import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';
import { guildId, onSave, state } from '../store.js';
import { messageSettings, savedList } from '../message-settings.js';
import { language } from '../i18n/index.js';
import { secondsNow } from '../time.js';
import { atLeast } from './levels.js';

// who changed what in a server's setup, for the website's Activity section. nothing has to report a change: every save gets
// compared with the one before it, and what's different goes under whoever's command or button it happened in. what the
// bot does by itself, like tracking a tournament by name, has nobody to go under and isn't listed
const KEPT = 200;

const actor = new AsyncLocalStorage();
// each server's setup as of its last save
const last = new Map();

const allTrue = (keys) => Object.fromEntries(keys.map((key) => [key, true]));
const byKey = (list, pair) => Object.fromEntries(list.map(pair));

// everything that counts as setup, by area and key, so two of them compare one value at a time. it's a copy, so a later
// change to the saved data doesn't reach it
function setup() {
  // the times that go along with a setting aren't settings
  const { commandsOff, enabledAt, recapChangedAt, upcomingChangedAt, ...settings } = messageSettings();
  const { userIds, posts, name } = savedList();
  const tracked = Object.values(state.tournaments).filter((tournament) => tournament.tracked);
  return structuredClone({
    settings: { ...settings, language: language() },
    commandsOff: allTrue(commandsOff),
    channels: { main: state.channelId, ...state.channels },
    matchmakingChannels: state.matchmakingChannels,
    roles: { to: state.toRole.id, reminders: state.regRole, ...state.matchmaking },
    tos: allTrue(state.toRole.members ?? []),
    players: byKey(Object.values(state.players), ({ userId, tag }) => [userId, tag]),
    tournaments: byKey(tracked, (tournament) => [tournament.id, tournament.name]),
    list: { ...allTrue(userIds), name, ...allTrue(posts) },
    socials: byKey(state.socials, (social) => [social.name, social.url]),
  });
}

// a key nobody set is the same as one that's null
const valueIn = (from, area, key) => from[area][key] ?? null;

function differences(before, after) {
  return Object.keys(after).flatMap((area) => {
    const keys = new Set([...Object.keys(before[area]), ...Object.keys(after[area])]);
    return [...keys]
      .map((key) => ({ area, key, from: valueIn(before, area, key), to: valueIn(after, area, key) }))
      .filter(({ from, to }) => !isDeepStrictEqual(from, to));
  });
}

// runs a page action or a command as this person: { by, name, what }, by being their discord id
export function asActor(who, run) {
  last.set(guildId(), setup());
  return actor.run({ ...who }, run);
}

// runs a command or button as whoever used it
export function actingAs(interaction, what, run) {
  const { id: by, globalName, username } = interaction.user;
  return asActor({ by, name: globalName ?? username, what }, run);
}

onSave(() => {
  const before = last.get(guildId());
  if (!before) return;
  const after = setup();
  last.set(guildId(), after);
  const who = actor.getStore();
  const changes = who ? differences(before, after) : [];
  if (!changes.length) return;
  // a command that saves more than once is still one entry
  if (!who.entry) {
    const { by, name, what } = who;
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    who.entry = { id, at: secondsNow(), by, name, what, changes: [] };
    state.activity = [...state.activity, who.entry].slice(-KEPT);
  }
  who.entry.changes.push(...changes);
});

// only settings can go back by themselves. the rest does more than save a value, like handing out a role
const CAN_UNDO = new Set(['settings', 'commandsOff', 'channels', 'matchmakingChannels']);

export const canUndo = ({ undone, changes }, level) => !undone && changes.every(({ area, key, from }) => (
  // a server that had no main channel can't go back to none, and the fun post limits are the bot's staff's to change
  CAN_UNDO.has(area) && (key !== 'main' || from) && (key !== 'funLimits' || atLeast(level, 'admin'))));

// one entry can hold the same setting twice, so the first from and the last to are what count
function netChanges({ changes }) {
  const net = new Map();
  for (const change of changes) {
    const id = `${change.area} ${change.key}`;
    net.set(id, { ...change, from: net.get(id)?.from ?? change.from });
  }
  return [...net.values()];
}

// puts one entry's settings back. guild finds its main channel in discord, and apply is applySettings. an error if
// something changed again since, because going back would undo that too
export function undoActivity(id, guild, apply, level) {
  const entry = state.activity.find((one) => one.id === id);
  if (!entry || !canUndo(entry, level)) return { error: 'That one can\'t be undone.' };
  const changes = netChanges(entry);
  const now = setup();
  if (changes.some(({ area, key, to }) => !isDeepStrictEqual(valueIn(now, area, key), to))) {
    return { error: 'Something in it was changed again since, so undoing it would undo that too.' };
  }
  const main = changes.find(({ area, key }) => area === 'channels' && key === 'main');
  const channel = main && guild?.channels.cache.get(main.from);
  if (main && !channel) return { error: 'The old main channel is gone, so pick one under Posts and channels.' };

  const settings = {};
  const commandsOff = new Set(messageSettings().commandsOff);
  for (const { area, key, from, to } of changes) {
    if (area === 'commandsOff') {
      commandsOff[from ? 'add' : 'delete'](key);
    } else if (area === 'settings') {
      // a pause ends now instead of going away, like a resume, so what came due during it still gets skipped
      const endsPause = key === 'pause' && !from;
      settings[key] = endsPause ? { ...to, until: Math.min(to.until ?? Infinity, secondsNow()) } : from;
    } else if (key !== 'main') {
      const { [key]: _, ...others } = state[area];
      state[area] = from ? { ...others, [key]: from } : others;
    }
  }
  entry.undone = true;
  apply({ changes: { ...settings, commandsOff: [...commandsOff] }, channel });
  return { said: 'Put it back how it was.' };
}
