import { MessageFlags } from 'discord.js';
import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { isLive } from '../tracker/index.js';
import { findAccount, optIn } from '../accounts.js';
import { resultColors } from '../message-settings.js';
import { secondsNow } from '../time.js';
import { t } from '../i18n/index.js';
import { cantPick, playerOrAll, statPlayer } from './people.js';
import { answer, answerCard, replyEphemeral, sendEmbeds } from './replies.js';
import { buttonRow, h2hButton } from './report-buttons.js';
import { escapeMarkdown } from '../format.js';

// who someone is and what they've been playing: /profile, /recent and /run

// /recent all only asks start.gg about whoever played most recently
const RECENT_ALL_PLAYERS = 40;

// only start.gg can identify the caller. looking someone else up never claims their profile
function rememberProfile(discordId, player) {
  if (player.discordId !== discordId || !player.playerId) return;
  optIn(discordId);
  const tracked = state.players[player.userId];
  if (tracked) tracked.discordId = discordId;
  else state.links[discordId] = player;
  save();
}

async function profile(interaction) {
  if (interaction.options.getString('player')) {
    const player = await statPlayer(interaction);
    if (!player) return;
    if (!interaction.deferred) await interaction.deferReply();
    rememberProfile(interaction.user.id, player);
    return answerCard(interaction, embeds.profile(player, { name: player.tag }));
  }
  const picked = interaction.options.getUser('user');
  const problem = picked && cantPick(interaction, picked);
  if (problem) return replyEphemeral(interaction, problem);
  const user = picked ?? interaction.user;
  const member = picked ? interaction.options.getMember('user') : interaction.member;
  // the bot's staff can run this from the website, and might not be in the server
  if (!member) return replyEphemeral(interaction, t('Pick someone in this server.'));

  await interaction.deferReply();
  const account = await findAccount(user.id);
  if (account) {
    rememberProfile(interaction.user.id, account);
    return answerCard(interaction, embeds.profile(account, { name: member.displayName, avatar: member.displayAvatarURL() }));
  }
  if (user.id === interaction.user.id) {
    return answer(interaction, t('Couldn\'t find a start.gg with your Discord connected. Connect Discord on start.gg, then paste your link in `/profile player:`.'));
  }
  // their name and not a mention, so nobody gets pinged
  return answer(interaction, t`Couldn't find a start.gg with ${escapeMarkdown(member.displayName)}'s Discord connected.\n-# Paste their link in \`/profile player:\`. They need to connect Discord on start.gg for \`user:\` to find them`);
}

async function recent(interaction) {
  const choice = await playerOrAll(interaction);
  if (!choice) return null;
  const everyone = choice === 'all';

  if (!interaction.deferred) await interaction.deferReply();
  // the latest 20 sets come from whoever played last, no need to ask about everyone
  const asking = everyone
    ? Object.values(state.players).sort((a, b) => (b.lastSetAt ?? 0) - (a.lastSetAt ?? 0)).slice(0, RECENT_ALL_PLAYERS)
    : [choice];
  const sets = await startgg.getSets(asking.map((player) => player.playerId), { perPage: everyone ? 3 : 5 });
  // 20 max so it's two messages at most
  const latest = sets.sort((a, b) => b.completedAt - a.completedAt).slice(0, 20);
  if (!latest.length) return answer(interaction, t('No sets found.'));

  // they might not be tracked, the cards still need to know which side is theirs
  const players = everyone ? state.players : { ...state.players, [choice.userId]: choice };
  const cards = latest.map((set) => embeds.setResult(set, players, resultColors()));
  // sort is stable, so each player's sets stay newest first
  if (everyone) cards.sort((a, b) => (a.data.author?.name ?? '').localeCompare(b.data.author?.name ?? ''));

  // finished sets, so no head to head buttons. /run has them for who's next
  await sendEmbeds(interaction, cards);
}

// private /h2h buttons for the first few different opponents in these sets, named for who it's against. discord fits 5 in a row
function h2hButtons(player, sets) {
  const buttons = new Map();
  for (const set of sets) {
    const opponent = startgg.fromSide(set, player.playerId)?.them.playerIds[0];
    if (!opponent || buttons.has(opponent)) continue;
    const button = h2hButton(set, player, { action: 'private' });
    if (button) buttons.set(opponent, button);
  }
  return buttonRow(...[...buttons.values()].slice(0, 5));
}

// the tournaments they're at right now, latest start first. the saved ones too, in case start.gg's upcoming list
// drops one that's running late
async function currentTournaments(player) {
  const [[, upcoming]] = await startgg.getUpcomingTournaments([player.userId]);
  const saved = Object.values(state.tournaments);
  const finished = new Set(saved.filter((tournament) => tournament.resultsPosted).map((tournament) => String(tournament.id)));
  const theirs = saved.filter((tournament) => tournament.userIds?.includes(player.userId));
  const byId = new Map([...theirs, ...upcoming].map((tournament) => [String(tournament.id), tournament]));
  return [...byId.values()]
    .filter((tournament) => !finished.has(String(tournament.id)) && isLive(tournament))
    .sort((a, b) => b.startAt - a.startAt);
}

// only whoever ran it sees /run, and its head to head buttons answer just whoever presses them
async function run(interaction) {
  const player = await statPlayer(interaction, { ephemeral: true });
  if (!player) return null;

  if (!interaction.deferred) await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const now = secondsNow();
  const cards = [];
  const nextSets = [];
  for (const { id } of await currentTournaments(player)) {
    const tournament = await startgg.getTournament(id, [player.userId]);
    // no entries means they only admin it
    if (!tournament?.entries.length) continue;
    // every bracket they're in, asked for at once. ones that haven't started yet still get a line
    const runs = await Promise.all(tournament.entries.map(async (entry) => ({
      entry, sets: entry.started ? await startgg.getRunSets(entry.eventId, player.playerId) : [],
    })));
    cards.push(...embeds.run(player, tournament, runs, now));
    nextSets.push(...embeds.nextOpponents(player, runs).map(({ set }) => set));
  }
  if (!cards.length) return answer(interaction, t`${escapeMarkdown(player.tag)} has no current tournament run on start.gg.`);
  // the record against whoever's next is one tap away
  return sendEmbeds(interaction, cards, h2hButtons(player, nextSets));
}

export { profile, recent, run };
