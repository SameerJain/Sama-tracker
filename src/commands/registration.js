import { MessageFlags } from 'discord.js';
import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { state, save } from '../store.js';
import { endTime, regDeadline, runsUntil } from '../tracker/index.js';
import { registrants, serverMembers } from '../accounts.js';
import { TRACK_LIMITS, isTooBig } from '../message-settings.js';
import { DAY, HOUR, secondsNow } from '../time.js';
import { listOf, t } from '../i18n/index.js';
import { SUPPORT } from '../master/guard.js';
import { answer, replyEphemeral, replyEphemeralAfterDefer, sendEmbeds } from './replies.js';
import { flag } from './shared.js';
import { isTO } from './to.js';
import { escapeMarkdown } from '../format.js';

// /bracket-path shows a tournament this long before it starts
const BRACKET_MINUTES_BEFORE = 30;

// /registration-warn pings someone once per tournament in this long
const REG_WARN_COOLDOWN = 12 * HOUR;
// warnings one person can send in a day, so /registration-warn can't be used to ping people over and over. TOs aren't
// held to it, since nudging people to register is part of running a tournament
const REG_WARNS_PER_DAY = 10;

// null when they can send another, otherwise the reply saying when
function overDailyCap(interaction, now = secondsNow()) {
  if (isTO(interaction)) return null;
  // oldest first. ones saved before `by` existed don't count
  const sent = state.regWarned.filter((each) => each.by === interaction.user.id && each.at > now - DAY);
  if (sent.length < REG_WARNS_PER_DAY) return null;
  return t`You've sent ${REG_WARNS_PER_DAY} registration warnings in the last day, the most anyone but a TO can. You can send another <t:${sent[0].at + DAY}:R>.`;
}

// start.gg/tournament/genesis-x/details, a short link like start.gg/genesis, or just the slug
function tournamentSlug(input) {
  const path = input.replace(/^(https?:\/\/)?(www\.)?(start|smash)\.gg\//, '');
  return path.match(/tournament\/([\w-]+)/)?.[1] ?? path.split(/[/?#]/)[0];
}

// defers, then looks up the tournament in the command's box. null when start.gg has none, once it said so
async function typedTournament(interaction, deferOptions) {
  const input = interaction.options.getString('tournament', true).trim();
  await interaction.deferReply(deferOptions);
  const found = await startgg.getRegistration(tournamentSlug(input));
  if (!found) {
    // backticks stripped so it can't break the code span
    const shown = input.replaceAll('`', '').slice(0, 100);
    await answer(interaction, t`Couldn't find a start.gg tournament for \`${shown}\`. Paste its link, like start.gg/tournament/genesis-x.`);
  }
  return found;
}

// autocomplete, so nobody has to paste a link for a tournament the bot already knows: tracked ones and ones
// tracked players are in, soonest first. only says which: new is the ones /t-o tournament add can still track, tracked
// the ones it already does, event is the upcoming ones for /t-o tournament event, since discord events have to
// start in the future. a pasted link of one of them shows its name, and anything else typed is offered back as it is
function tournamentChoices(typed, { only }) {
  const now = secondsNow();
  const input = typed.trim();
  const search = input.toLowerCase();
  const canPick = (tournament) => {
    if (tournament.archivedAt || !tournament.slug || !tournament.name) return false;
    if (only === 'tracked') return Boolean(tournament.tracked);
    // discord events have to start in the future, so started and finished ones would only fail
    if (only === 'event' && tournament.startAt && tournament.startAt <= now) return false;
    // one saved without dates is let through
    if (tournament.startAt && endTime(tournament) < now) return false;
    return only !== 'new' || !tournament.tracked;
  };
  const matches = Object.values(state.tournaments)
    .filter(canPick)
    .filter(({ name, slug }) => name.toLowerCase().includes(search) || slug === `tournament/${tournamentSlug(search)}`)
    .sort((a, b) => (a.startAt ?? Infinity) - (b.startAt ?? Infinity));
  // a tournament can be saved twice
  const choices = distinct(matches, ({ slug }) => slug).map(({ name, slug }) => ({ name: name.slice(0, 100), value: slug }));
  if (choices.length) return choices.slice(0, 25);
  if (input) return [{ name: input.slice(0, 100), value: input.slice(0, 100) }];
  // picking this one gets the not found reply
  const empty = only === 'tracked' ? t('No tracked tournaments yet, /t-o tournament add one') : t('No tournaments to pick yet, paste a start.gg link');
  return [{ name: empty, value: 'none' }];
}

// the first of each, by whatever key gives
function distinct(tournaments, key) {
  const seen = new Set();
  return tournaments.filter((tournament) => !seen.has(key(tournament)) && seen.add(key(tournament)));
}

// from a little before the start until well after the end, since locals run late. soonest first, each tournament once
function goingOn(tournaments) {
  const now = secondsNow();
  const live = tournaments.filter((tournament) => now >= tournament.startAt - BRACKET_MINUTES_BEFORE * 60 && now <= runsUntil(tournament));
  return distinct(live, ({ id }) => String(id)).sort((a, b) => a.startAt - b.startAt);
}

// tracked tournaments only, they're the ones the server cares about
function bracket(interaction) {
  const live = goingOn(Object.values(state.tournaments).filter((tournament) => tournament.tracked));
  if (!live.length) {
    return interaction.reply(t('No tracked tournaments going on right now. Check the other channels if you\'re expecting one.'));
  }
  return sendEmbeds(interaction, live.flatMap((tournament) => embeds.bracket(tournament)));
}

const ASK_A_TO = 'If you were expecting a stream, ask a TO in another channel. `/socials` has the server\'s saved streams.';

// tracked tournaments and the ones tracked players are in. start.gg only has the streams a TO added on the
// tournament page, so a tournament with none is left out and named instead
async function streamLink(interaction) {
  const live = goingOn(Object.values(state.tournaments).filter((tournament) => !tournament.archivedAt && !tournament.resultsPosted));
  if (!live.length) return interaction.reply(t`No tracked tournaments are going on right now. ${t(ASK_A_TO)}`);

  await interaction.deferReply();
  let streams;
  try {
    streams = await startgg.getTournamentStreams(live.map((tournament) => tournament.id));
  } catch (err) {
    console.error('stream links failed:', err.message);
    return answer(interaction, t`Couldn't get stream links from start.gg right now. ${t(ASK_A_TO)}`);
  }
  const shown = live.filter((tournament) => streams.get(String(tournament.id))?.length);
  if (!shown.length) {
    const names = live.slice(0, 5).map((tournament) => escapeMarkdown(tournament.name));
    if (live.length > 5) names.push(t`${live.length - 5} more`);
    const list = listOf(names);
    return answer(interaction, t`No stream links on start.gg for ${list}. ${t(ASK_A_TO)}`);
  }
  return sendEmbeds(interaction, shown.flatMap((tournament) => embeds.streamLinks(tournament, streams.get(String(tournament.id)))));
}

const tooBig = ({ name }) => t`${escapeMarkdown(name)} has more than ${TRACK_LIMITS.entrants} people, the most this server can look up. Ask for more in the support server: ${SUPPORT}`;

// like /tracked-upcoming for one tournament, but anyone in the server instead of the tracked list
async function registered(interaction) {
  const found = await typedTournament(interaction);
  if (!found) return;
  if (isTooBig(found.numAttendees)) return answer(interaction, tooBig(found));

  const participants = await registrants(found.id);
  if (startgg.attendeesHidden(found, participants)) {
    return answer(interaction, t`start.gg hides who's registered for ${escapeMarkdown(found.name)}, so there's no list to show.`);
  }
  const linked = participants.filter((participant) => participant.discordId);
  const members = await serverMembers(interaction.guild, [...new Set(linked.map((participant) => participant.discordId))]);
  // their name in this server goes on the card instead of a mention
  const here = linked
    .filter((participant) => members.has(participant.discordId))
    .map((participant) => ({ ...participant, name: members.get(participant.discordId).displayName }));
  // for the events each of them is in
  const tournament = await startgg.getTournament(found.id, here.map((participant) => participant.userId));
  return sendEmbeds(interaction, embeds.registered(tournament ?? found, here, { byEvent: flag(interaction, 'by_event') }));
}

// goes by the discord connected on start.gg, and only pings when they're not registered
async function regWarn(interaction) {
  const user = interaction.options.getUser('user', true);
  if (user.bot) return replyEphemeral(interaction, t('Bots don\'t need to register.'));
  // before anything asks start.gg, so someone at their cap costs nothing
  const capped = overDailyCap(interaction);
  if (capped) return replyEphemeral(interaction, capped);

  // private, so a warning that doesn't go out only tells whoever ran it. one that does posts on its own below
  const tournament = await typedTournament(interaction, { flags: MessageFlags.Ephemeral });
  if (!tournament) return;
  if (isTooBig(tournament.numAttendees)) return answer(interaction, tooBig(tournament));

  const participants = await registrants(tournament.id);
  const name = escapeMarkdown(interaction.options.getMember('user')?.displayName ?? user.displayName);
  const title = escapeMarkdown(tournament.name);
  if (participants.some((participant) => participant.discordId === user.id)) return answer(interaction, t`Already registered.\n-# ${name} · ${title}`);
  const deadline = regDeadline(tournament);
  if (deadline <= secondsNow()) return answer(interaction, t`Registration for ${title} already closed.`);
  if (!tournament.isRegistrationOpen) return answer(interaction, t`Registration for ${title} isn't open right now.`);
  // not on a hidden list means nothing, so no warning
  if (startgg.attendeesHidden(tournament, participants)) {
    return answer(interaction, t`start.gg hides who's registered for ${title}, so there's no telling if they are. No warning sent.`);
  }
  // two people warning the same person about the same tournament is one too many. checked last, with nothing
  // awaited before it's saved, so two at once can't both get through. the daily cap gets checked again here for
  // the same reason, since someone's second /registration-warn can pass the first check while the first one is looking up
  const now = secondsNow();
  // the daily cap looks back further than the cooldown
  state.regWarned = state.regWarned.filter((each) => each.at > now - DAY);
  const earlier = state.regWarned.find((each) => String(each.tournamentId) === String(tournament.id)
    && each.discordId === user.id && each.at > now - REG_WARN_COOLDOWN);
  if (earlier) {
    return replyEphemeralAfterDefer(interaction, t`${name} was already warned about ${title} <t:${earlier.at}:R>. They can be warned again <t:${earlier.at + REG_WARN_COOLDOWN}:R>.`);
  }
  const stillCapped = overDailyCap(interaction, now);
  if (stillCapped) return replyEphemeralAfterDefer(interaction, stillCapped);
  state.regWarned = [...state.regWarned, { tournamentId: tournament.id, discordId: user.id, by: interaction.user.id, at: now }].slice(-200);
  save();

  // editing the reply wouldn't ping them, and a follow-up shows "Original message was deleted"
  // once the thinking reply is gone, so the warning goes in the channel as its own message
  const warning = {
    content: `<@${user.id}>`,
    embeds: embeds.withImage([embeds.regWarning(tournament, deadline)]),
    allowedMentions: { users: [user.id] },
  };
  const sent = await interaction.channel?.send(warning).catch(() => null);
  await interaction.deleteReply();
  // can't post in that channel, a follow-up still pings them
  if (!sent) return interaction.followUp(warning);
}

export { bracket, streamLink, registered, regWarn, tournamentChoices, tournamentSlug, typedTournament };
