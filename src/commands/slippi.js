import * as startgg from '../startgg/index.js';
import * as slippi from '../slippi/index.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { TRACK_LIMITS, trackedCount, trackingRoom } from '../message-settings.js';
import { slippiEntry } from '../tracker/index.js';
import { asKept } from '../accounts.js';
import { t } from '../i18n/index.js';
import { SUPPORT } from '../master/guard.js';
import { confirmable, undoRow } from './confirm.js';
import { didYouMean, linkedPlayer } from './people.js';
import { NO_PINGS, answer, replyEphemeral, replyEphemeralAfterDefer, sendEmbeds } from './replies.js';
import { isTO, notTO } from './to.js';
import { escapeMarkdown } from '../format.js';

const NOT_A_CODE = 'That isn\'t a connect code. Use the one Slippi Launcher shows, like ABCD#123.';

// a pick from the list sends the slippi id, typing sends a code or display name. undefined if nobody on the watchlist matches
function watched(value) {
  if (Object.hasOwn(state.slippi, value)) return state.slippi[value];
  const code = slippi.readCode(value);
  const typed = value.trim().toLowerCase();
  return Object.values(state.slippi).find((entry) => (code && entry.code === code) || entry.name.toLowerCase() === typed);
}

// the connect code on a tracked or linked player's start.gg netplay registrations. called after deferring
async function codeOnStartgg(player) {
  const code = (await startgg.getConnectCodes([player.playerId])).get(player.playerId);
  return code ? slippi.readCode(code) : null;
}

// " Did you mean Name (CODE)?" for a name or code that's on nobody, closest by name, then by code
function nearestWatched(typed) {
  const entries = Object.values(state.slippi);
  const describe = (entry) => `${entry.name} (${entry.code})`;
  return didYouMean(entries, typed, 'name', describe) || didYouMean(entries, typed, 'code', describe);
}

function noCodeOnStartgg(player) {
  return t`Couldn't find a connect code on ${escapeMarkdown(player.tag)}'s start.gg. It's saved when you register for a netplay tournament that asks for one. Use \`code:\` instead, like \`/slippi add code:ABCD#123\`.`;
}

// whose watchlist entry this is: the start.gg player it came from, or whoever it was added as by hand.
// a TO's typed code with nobody picked belongs to nobody
function ownedBy(discordId, entry) {
  if (entry.discordId === discordId) return true;
  const linked = linkedPlayer(discordId);
  return Boolean(linked && entry.userId) && String(entry.userId) === String(linked.userId);
}

// someone's own entry in this server, or with everywhere, one from another server when this one has none.
// that's only read, for /slippi rank and /slippi add, so a code typed once finds you in every server
function ownEntry(discordId, { everywhere = false } = {}) {
  const here = Object.values(state.slippi).find((entry) => ownedBy(discordId, entry));
  if (here || !everywhere) return here ?? null;
  for (const server of Object.values(state.guilds ?? {})) {
    const found = Object.values(server.slippi ?? {}).find((entry) => ownedBy(discordId, entry));
    if (found) return found;
  }
  return null;
}

// someone's live slippi profile, by their watchlist entry or a connect code. null once it has said slippi has nobody there
async function fetchProfile(interaction, { entry, code, near = '' }) {
  const profile = entry ? (await slippi.getProfiles([entry.uid])).get(entry.uid) : await slippi.getProfileByCode(code);
  if (profile) return profile;
  await replyEphemeralAfterDefer(interaction, entry
    ? t`Slippi doesn't have ${entry.name} (${entry.code}) anymore.`
    : t`Slippi has nobody with the code ${code}.${near}`);
  return null;
}

// with the code left out, it's from their start.gg, or the code they added in another server. a code found on
// start.gg is tied to that start.gg player. slippi can't tie a code to a discord, so a typed one goes on as whoever
// typed it, one each, or as the member a TO picks with user. a TO's typed code with nobody picked is nobody's,
// since TOs add people who aren't in the server too
async function slippiAdd(interaction) {
  const typed = interaction.options.getString('code');
  const code = typed && slippi.readCode(typed);
  if (typed && !code) return replyEphemeral(interaction, t(NOT_A_CODE));
  const picked = interaction.options.getUser?.('user') ?? null;
  if (picked?.bot) return replyEphemeral(interaction, t('Bots don\'t have connect codes.'));
  const self = !picked || picked.id === interaction.user.id;
  const to = isTO(interaction);
  if (!self && !to) return notTO(interaction, t('add someone else to the watchlist. Leave out `user` to add yourself'));
  const owner = picked ?? (typed && to ? null : interaction.user);
  const who = picked && escapeMarkdown(interaction.options.getMember?.('user')?.displayName ?? picked.displayName ?? picked.username);
  const player = typed ? null : linkedPlayer(owner.id);
  const elsewhere = typed || player ? null : ownEntry(owner.id, { everywhere: true });
  if (!typed && !player && !elsewhere) {
    return replyEphemeral(interaction, self
      ? t('Add a connect code, like `/slippi add code:ABCD#123`. To find yours automatically, connect Discord on start.gg.')
      : t`${who} isn't tracked or linked, so there's no start.gg to find a code on. Add theirs with \`code:\`.`);
  }
  const theirs = typed && owner && ownEntry(owner.id);
  if (theirs && theirs.code !== code) return replyEphemeral(interaction, hasAnotherCode(theirs, { who, self, to }));

  await interaction.deferReply();
  const found = code ?? (player && await codeOnStartgg(player));
  if (!found && player) return replyEphemeralAfterDefer(interaction, noCodeOnStartgg(player));
  const profile = await fetchProfile(interaction, { entry: elsewhere, code: found });
  if (!profile) return;

  const existing = state.slippi[profile.uid];
  if (!existing && !trackingRoom('slippi')) return answer(interaction, tooMany());
  // the rank check moves an existing entry's numbers, so a rank change can't go unposted
  const entry = existing ?? slippiEntry(profile);
  if (player) entry.userId = player.userId;
  // typing someone's code doesn't make it yours. one already on the list only changes hands when a TO says whose
  // it is and nobody had it, which is how a TO's own typed code becomes theirs
  const handed = owner && !player && (!existing || (to && picked && !existing.discordId && !existing.userId));
  if (handed) entry.discordId = owner.id;
  putOn(entry);

  const lines = [addedLine(escapeMarkdown(profile.name), { existing, handed, self, who })];
  if (to && !entry.discordId && !entry.userId) {
    lines.push(t('-# Not tied to anyone, so `/slippi rank` with `player` left out won\'t find them. Add `user:` to say whose code it is.'));
  }
  const { files, characterFile } = await slippi.slippiArt(profile);
  const cards = embeds.slippiRank(profile, { entry, players: state.players, characterFile });
  await answer(interaction, lines.join('\n'), { embeds: cards, files });
}

const tooMany = () => t`This server already has ${TRACK_LIMITS.slippi} people on the Slippi watchlist, the most one server can. Take someone off first, or ask for more in the support server: ${SUPPORT}`;

function hasAnotherCode({ name: saved, code }, { who, self, to }) {
  const name = escapeMarkdown(saved);
  if (!self) return t`${who} is on the watchlist as ${name} (${code}). \`/slippi remove\` takes them off first if their code changed.`;
  return to
    ? t`You're on the watchlist as ${name} (${code}). \`/slippi remove\` takes you off first if your code changed.`
    : t`You're on the watchlist as ${name} (${code}). Only TOs can add someone else. \`/slippi remove\` takes you off first if your code changed.`;
}

function addedLine(name, { existing, handed, self, who }) {
  if (!existing) return t`Added ${name} to the Slippi watchlist. Their rank changes get posted here.`;
  if (!handed) return t`${name} is already on the Slippi watchlist.`;
  return self ? t`${name} is on the Slippi watchlist as yours now.` : t`${name} is on the Slippi watchlist as ${who}'s now.`;
}

// the daily search leaves whoever got taken off alone, so being put on clears that
function putOn(entry) {
  state.slippi[entry.uid] = entry;
  state.slippiSkipped = state.slippiSkipped.filter((uid) => uid !== entry.uid);
  save();
}

// the daily search skips them after this, /slippi add brings them back. left out, it's your own entry.
// only TOs can take someone else off
function slippiRemove(interaction) {
  const typed = interaction.options.getString('player');
  if (typed === null) {
    const own = ownEntry(interaction.user.id);
    return own ? takeOff(interaction, own) : replyEphemeral(interaction, t('You aren\'t on the Slippi watchlist. Pick someone to take off, if you\'re a TO.'));
  }
  const entry = watched(typed);
  if (!entry) {
    const near = nearestWatched(typed) || t(' Pick someone from the list.');
    return replyEphemeral(interaction, t`They aren't on the Slippi watchlist.${near}`);
  }
  if (!ownedBy(interaction.user.id, entry) && !isTO(interaction)) return notTO(interaction, t('take someone else off the watchlist. Leave out `player` to take yourself off'));
  return takeOff(interaction, entry);
}

// an Undo button puts them back for a minute after, with the saved rank and season that /slippi add would start over
function takeOff(interaction, entry) {
  const kept = { entry, before: trackedCount('slippi') };
  delete state.slippi[entry.uid];
  state.slippiSkipped.push(entry.uid);
  save();
  return interaction.reply({
    content: t`Took ${escapeMarkdown(entry.name)} (${entry.code}) off the Slippi watchlist.`,
    components: undoRow(interaction, 'slippi_remove', entry.uid, kept),
    ...NO_PINGS,
  });
}

confirmable('slippi_remove', {
  command: '/slippi remove',
  authorize: (press, _uid, { entry }) => ownedBy(press.user.id, entry) || isTO(press),
  undo: ({ entry, before }) => {
    if (state.slippi[entry.uid]) return t`${escapeMarkdown(entry.name)} is already back on the Slippi watchlist.`;
    if (!trackingRoom('slippi', before)) return tooMany();
    putOn(asKept(entry));
    return t`Put ${escapeMarkdown(entry.name)} (${entry.code}) back on the Slippi watchlist, with the same rank history as before.`;
  },
  tooLate: () => t('Too late to undo. `/slippi add` them again.'),
});

// someone on the watchlist, any connect code, or whoever ran it: the code they're on the watchlist with, here or in
// another server, then the one on their start.gg
async function slippiRank(interaction) {
  const typed = interaction.options.getString('player');
  const me = linkedPlayer(interaction.user.id);
  const entry = typed ? watched(typed) : ownEntry(interaction.user.id, { everywhere: true });
  const code = typed && !entry ? slippi.readCode(typed) : null;
  if (typed && !entry && !code) {
    const near = nearestWatched(typed) || t(' Pick someone from the list, or type a connect code like ABCD#123.');
    return replyEphemeral(interaction, t`Nobody on the watchlist goes by that.${near}`);
  }
  if (!typed && !entry && !me) {
    return replyEphemeral(interaction, t('Pick someone, or add your code with `/slippi add code:ABCD#123` so leaving it out finds you.'));
  }

  await interaction.deferReply();
  const found = entry ? null : code ?? await codeOnStartgg(me);
  if (!entry && !found) {
    return replyEphemeralAfterDefer(interaction, t`Couldn't find a connect code on ${escapeMarkdown(me.tag)}'s start.gg. Add yours with \`/slippi add code:ABCD#123\` and leaving \`player\` out finds it after that.`);
  }
  const profile = await fetchProfile(interaction, { entry, code: found, near: typed && found ? nearestWatched(found) : '' });
  if (!profile) return;
  // the card says whether they're on this server's watchlist, which yours might not be, or might be under an old code
  const listed = state.slippi[profile.uid] ?? null;
  const { files, characterFile } = await slippi.slippiArt(profile);
  return sendEmbeds(interaction, embeds.slippiRank(profile, { entry: listed, players: state.players, characterFile }), [], files);
}

// the leader's rank badge goes with it, or the slippi logo when there's nobody to show
function slippiLeaderboard(interaction) {
  const [leader] = embeds.leaderboardOrder(state.slippi);
  const badge = leader ? slippi.rankImage(leader.rank) : slippi.LOGO;
  return sendEmbeds(interaction, embeds.slippiLeaderboard(state.slippi, state.players), [], [badge]);
}

// watchlist picks for remove and rank, matching names, codes and start.gg tags. rank also takes a typed code
function slippiChoices(focused, { anyCode = false } = {}) {
  const typed = focused.trim().toLowerCase();
  const label = (entry) => {
    const tag = entry.userId && state.players[entry.userId]?.tag;
    return `${tag && tag !== entry.name ? `${tag} · ${entry.name}` : entry.name} · ${entry.code}`;
  };
  const starts = (choice) => choice.name.toLowerCase().startsWith(typed);
  const choices = Object.values(state.slippi)
    .map((entry) => ({ name: label(entry), value: entry.uid }))
    .filter(({ name }) => name.toLowerCase().includes(typed))
    .sort((a, b) => starts(b) - starts(a));

  const code = anyCode && slippi.readCode(focused);
  if (code && !choices.some(({ value }) => state.slippi[value].code === code)) choices.unshift({ name: t`Look up ${code}`, value: code });
  // an empty list looks broken, so say why. picking it gets the not found reply
  if (!choices.length) {
    const why = Object.keys(state.slippi).length ? t`Nobody on the watchlist matches "${focused}"` : t('Nobody on the Slippi watchlist yet, /slippi add someone first');
    choices.push({ name: why, value: focused.slice(0, 100) || 'nobody' });
  }
  return choices.slice(0, 25).map(({ name, value }) => ({ name: name.slice(0, 100), value }));
}

export { slippiAdd, slippiRemove, slippiRank, slippiLeaderboard, slippiChoices };
