import { MessageFlags } from 'discord.js';
import * as embeds from '../embeds/index.js';
import { state } from '../store.js';
import { verifiedCaller } from '../accounts.js';
import { predict as predictOdds, gameSets } from '../stats/predict.js';
import { LOGO as slippiLogo } from '../slippi/index.js';
import { t } from '../i18n/index.js';
import {
  SCOUT_CHARACTER_PAGES, SCOUT_PAGES, characterHistories, characterHistory, eventHistory, h2hHistory, setHistories,
  setHistory,
} from './history.js';
import {
  cantPick, fetchPlayer, findPlayer, linkedPlayer, looksLikeProfile, memberAccount, noAccount, notAPlayer, readPlayer,
} from './people.js';
import { answer, replyEphemeral, replyEphemeralAfterDefer, sendEmbeds, withCountdown } from './replies.js';
import { buttonRow, fullReport } from './report-buttons.js';
import { allMelee, filterOptions, reportOptions, scoped } from './report-options.js';
import { slippiLookup } from './slippi-lookup.js';
import { escapeMarkdown } from '../format.js';

// the reports about two players: /h2h, /predict and /scout, and the Apps menu ones on a member

const notLinked = () => t('/scout needs to know who you are on start.gg. Connect Discord on start.gg, then look up your profile with `/profile player:`.');

// what opponent: or user:, the discord member picker, holds: a player from the lists, or the member or typed text still
// to look up. problem says why neither will do
function readOpponent(interaction) {
  const user = interaction.options.getUser?.('user');
  const typed = interaction.options.getString('opponent');
  if (user && typed !== null) return { problem: t('Pick either `opponent` or `user`, not both.') };
  if (user) return { user, problem: cantPick(interaction, user) };
  if (typed === null) return { problem: t('Pick an opponent by name, a start.gg link or ID, or a server member with `user:`.') };
  return { typed, player: readPlayer(interaction, 'opponent') };
}

// a typed name that's on neither list gets the closest one straight away, before any wait
const typo = (player, typed) => (!player && typed && !looksLikeProfile(typed) ? notAPlayer(typed) : null);

// the two players a matchup command works on. either option also takes a start.gg profile link or ID, so it
// doesn't matter whether either is tracked or linked. null when it answered
async function pair(interaction) {
  const refuse = async (content) => {
    await replyEphemeralAfterDefer(interaction, content);
    return null;
  };
  const them = readOpponent(interaction);
  if (them.problem) return refuse(them.problem);
  const picked = readPlayer(interaction);
  const typed = interaction.options.getString('player');
  // left out with no start.gg linked, there's no player to look up
  if (!picked && typed === null) {
    return refuse(t('Pick a player by name, a start.gg link or ID, or connect Discord on start.gg and look up your profile with `/profile player:`.'));
  }
  const misspelled = typo(picked, typed) ?? typo(them.player, them.typed);
  if (misspelled) return refuse(misspelled);

  // a typed link or ID isn't on either list, so it gets looked up; that request waits for the defer
  if (!picked || !them.player) await interaction.deferReply();
  // a miss has already answered and deleted the thinking reply, so the other one doesn't get looked up
  const player = picked ?? await fetchPlayer(interaction, typed);
  if (!player) return null;
  const opponent = them.player ?? (them.user ? await memberAccount(interaction, them.user) : await fetchPlayer(interaction, them.typed));
  if (!opponent) return them.user ? refuse(noAccount()) : null;
  if (player.userId === opponent.userId) return refuse(t('Pick two different players.'));
  return { player, opponent };
}

// pair plus the since and venue filters, deferred and ready for a report. null when it answered
async function matchup(interaction) {
  const filters = filterOptions(interaction);
  if (filters.error) {
    await replyEphemeral(interaction, filters.error);
    return null;
  }
  const players = await pair(interaction);
  if (!players) return null;
  // pair only has to defer itself when it looked a link up
  if (!interaction.deferred) await interaction.deferReply();
  return { ...players, ...filters };
}

async function scout(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const player = await verifiedCaller(interaction.user.id);
  if (!player) return answer(interaction, notLinked());

  const them = readOpponent(interaction);
  const problem = them.problem ?? typo(them.player, them.typed);
  if (problem) return answer(interaction, problem);
  const opponent = them.player ?? (them.user ? await memberAccount(interaction, them.user) : await findPlayer(interaction, them.typed));
  if (!opponent) return them.user && answer(interaction, noAccount());
  if (player.playerId === opponent.playerId) return answer(interaction, t('Use an opponent\'s profile, not your own.'));
  const filters = filterOptions(interaction);
  if (filters.error) return answer(interaction, filters.error);

  return scoutReport(interaction, { player, opponent, ...reportOptions(interaction), ...filters });
}

// player is always whoever ran it, so its button only carries the opponent
async function scoutReport(interaction, { player, opponent, verbose, melee, since, venue, sinceText }) {
  const both = [player, opponent];
  const scope = scoped({ melee, since, venue });
  const ranked = slippiLookup(both, melee);
  const [mine, theirs, characters] = await withCountdown(interaction, t`Scouting ${escapeMarkdown(opponent.tag)}`, Promise.all([
    setHistory(player.playerId, since), setHistory(opponent.playerId, since), characterHistory(opponent.playerId, since),
  ]));
  const mySets = scope.sets(mine);
  const inMelee = allMelee(melee, theirs, characters);
  const profiles = await ranked(inMelee);
  const card = embeds.scout(player, opponent, mySets, scope.sets(theirs), scope.characters(characters), { melee, filters: scope.filters });
  const quick = embeds.withSlippi(card, both, profiles);
  if (!verbose) return sendEmbeds(interaction, quick, buttonRow(fullReport('scout', { opponent, melee, since: sinceText, venue })));

  // more of them on top of the same pages, so the quick one shows while it loads. yours is only for
  // meeting them and the odds, so the usual amount is plenty
  const [deeper, characterSets, events, myEvents] = await withCountdown(interaction, t('Full report on its way'), Promise.all([
    setHistories(opponent.playerId, SCOUT_PAGES, since),
    characterHistories(opponent.playerId, SCOUT_CHARACTER_PAGES, since),
    eventHistory(opponent.userId, since),
    eventHistory(player.userId, since).catch(() => null),
  ]), quick);
  const theirSets = scope.sets(deeper);
  const theirEvents = scope.events(events);
  const options = { game: melee ? 'Melee' : undefined, eventsA: myEvents && scope.events(myEvents), eventsB: theirEvents };
  const { odds, profiles: full } = await oddsWithSlippi(player, opponent, mySets, theirSets, options, ranked, inMelee);
  const report = embeds.scoutReport(player, opponent, {
    mine: mySets,
    theirs: theirSets,
    characterSets: scope.characters(characterSets),
    events: theirEvents,
    odds,
    players: state.players,
    melee,
    filters: scope.filters,
  });
  return sendEmbeds(interaction, withOdds(report, both, full ?? profiles, odds));
}

// the cards with slippi ranks on them, which say whether the odds counted those
const withOdds = (cards, both, profiles, odds) => embeds.withSlippi(cards, both, profiles, { odds: Boolean(odds), slippi: Boolean(odds?.slippi) });

// the game the odds are for. Ultimate unless melee:True, never whichever game the two share the most, which
// put two Melee mains on Melee odds without anyone asking
const oddsGame = (melee) => (melee ? 'Melee' : 'Ultimate');

// what the odds go by: both players' sets, and their events, which say how big each bracket was so seeding can count.
// null for events that couldn't be looked up, and the odds still work without them
const histories = (a, b, since) => [
  setHistory(a.playerId, since), setHistory(b.playerId, since),
  eventHistory(a.userId, since).catch(() => null), eventHistory(b.userId, since).catch(() => null),
];

// the odds for /h2h and /predict from those histories, already filtered. every meeting in scope goes in, so they
// go by the same record the card shows
async function oddsFrom(a, b, [setsA, setsB, eventsA, eventsB], { melee, scope, meetings, ranked }) {
  const options = { game: oddsGame(melee), eventsA: scope.events(eventsA), eventsB: scope.events(eventsB), meetings };
  if (melee) return oddsWithSlippi(a, b, setsA, setsB, options, ranked, true);
  return { odds: predictOdds(a, b, setsA, setsB, options), profiles: null };
}

// the same odds with slippi ratings when both are ranked and the game is melee. slippi never sinks
// the report, so anything going wrong here leaves the start.gg odds as they were
async function oddsWithSlippi(a, b, historyA, historyB, options, ranked, show) {
  const plain = predictOdds(a, b, historyA, historyB, options);
  let profiles = null;
  try {
    profiles = await ranked(show || plain?.game === 'Melee');
    if (plain?.game === 'Melee' && profiles?.[0] && profiles?.[1]) {
      const withSlippi = predictOdds(a, b, historyA, historyB, { ...options, slippiA: profiles[0], slippiB: profiles[1] });
      if (withSlippi?.slippi) return { odds: withSlippi, profiles };
    }
  } catch (err) {
    console.error('slippi odds failed:', err.message);
  }
  return { odds: plain, profiles };
}

async function headToHead(interaction) {
  const picked = await matchup(interaction);
  if (picked) return headToHeadReport(interaction, { ...picked, ...reportOptions(interaction) });
}

async function headToHeadReport(interaction, { player: a, opponent: b, verbose, melee, since, venue, sinceText }) {
  const scope = scoped({ melee, since, venue });
  const ranked = slippiLookup([a, b], melee);
  // meetings for the record, histories and events for one line of /predict odds
  const doing = t`Finding ${escapeMarkdown(a.tag)} and ${escapeMarkdown(b.tag)}'s meetings and odds`;
  const [sets, historyA, historyB, ...events] = await withCountdown(interaction, doing,
    Promise.all([h2hHistory(a.playerId, b.playerId, since), ...histories(a, b, since)]));
  const meetings = scope.sets(sets);
  const { odds, profiles } = await oddsFrom(a, b, [scope.anyGame(historyA), scope.anyGame(historyB), ...events], { melee, scope, meetings, ranked });
  const cards = embeds.headToHead(a, b, meetings, {
    verbose, melee, otherGames: sets.length - scope.only(sets).length, odds, filters: scope.filters,
  });
  // never having played, the full report would say the same thing. the odds stay one line in both,
  // run /predict for the reasoning behind them. a button press gets no second press
  const more = !verbose && meetings.length && !interaction.isButton?.();
  const buttons = buttonRow(more && fullReport('h2h', { player: a, opponent: b, melee, since: sinceText, venue }));
  return sendEmbeds(interaction, withOdds(cards, [a, b], profiles, odds), buttons);
}

// verbose explains the same odds instead of changing them
async function predict(interaction) {
  const picked = await matchup(interaction);
  if (picked) return predictReport(interaction, { ...picked, ...reportOptions(interaction) });
}

// verbose is the full breakdown: how much each part counts, with bars, and how sure the odds are
async function predictReport(interaction, { player: a, opponent: b, verbose, melee, since, venue }) {
  const [tagA, tagB] = [escapeMarkdown(a.tag), escapeMarkdown(b.tag)];
  const doing = verbose ? t`Going through ${tagA} and ${tagB}'s sets for the full breakdown` : t`Going through ${tagA} and ${tagB}'s sets`;
  const scope = scoped({ melee, since, venue });
  const ranked = slippiLookup([a, b], melee);
  // meetings go back past the histories, usually in one request, so head-to-head matches /h2h
  const [meetings, historyA, historyB, ...events] = await withCountdown(interaction, doing,
    Promise.all([h2hHistory(a.playerId, b.playerId, since).catch(() => []), ...histories(a, b, since)]));
  const sets = [scope.anyGame(historyA), scope.anyGame(historyB)];
  const { odds, profiles } = await oddsFrom(a, b, [...sets, ...events], { melee, scope, meetings: scope.sets(meetings), ranked });
  if (!odds) {
    // netplay players can have a rank without a melee set on start.gg, which is when it says the most
    const ranks = embeds.slippiMatchup([a, b], profiles);
    return answer(interaction, noOdds(a, b, sets, melee, scope.filters), ranks.length ? { embeds: ranks, files: [slippiLogo] } : {});
  }
  // no Full report button, since with little to go on the breakdown said the same thing. verbose:True is the way to it
  return sendEmbeds(interaction, withOdds(embeds.prediction(a, b, odds, verbose, { ...scope.filters, melee }), [a, b], profiles, odds));
}

// nothing to predict with: names whoever hasn't played the game, since the pair wording read like both hadn't,
// and points at the other game when both have played that one. sets are filtered by since and venue only
function noOdds(a, b, [setsA, setsB], melee, { since, venue }) {
  const filtered = Boolean(since || venue);
  const game = oddsGame(melee);
  const without = (name) => [[a, setsA], [b, setsB]].filter(([player, sets]) => !gameSets(sets, player, name).length)
    .map(([player]) => escapeMarkdown(player.tag));
  // the odds only come back empty when someone has no sets in the game, so there's always someone to name
  const [first, second] = without(game);
  let none;
  if (second) {
    none = filtered
      ? t`Neither ${first} nor ${second} has played ${game} singles on start.gg matching those filters.`
      : t`Neither ${first} nor ${second} has played ${game} singles on start.gg.`;
  } else {
    none = filtered ? t`${first} hasn't played ${game} singles on start.gg matching those filters.` : t`${first} hasn't played ${game} singles on start.gg.`;
  }
  if (without(oddsGame(!melee)).length) return none;
  return `${none}${melee ? t('\n-# Leave out `melee` for Ultimate odds') : t('\n-# Add `melee:True` for Melee odds')}`;
}

// long-press someone in the server, then Apps. nothing to type, which is the point on a phone. checks the
// member before deferring, and goes by the start.gg with their discord connected. null when it answered
async function memberPlayer(interaction, { defer }) {
  const target = interaction.targetUser;
  if (target.bot) {
    await replyEphemeral(interaction, t('Bots don\'t have start.gg accounts.'));
    return null;
  }
  if (target.id === interaction.user.id) {
    await replyEphemeral(interaction, t('Pick someone else. `/stats` is the one about you.'));
    return null;
  }
  await defer();
  const player = await memberAccount(interaction, target);
  if (player) return player;
  const name = escapeMarkdown(interaction.targetMember?.displayName ?? target.displayName);
  await answer(interaction, t`Couldn't find a start.gg with ${name}'s Discord connected.\n-# Ask them to connect Discord on start.gg and look up their profile with \`/profile player:\`. start.gg can't be searched by Discord`);
  return null;
}

// Apps > H2H with me, the same as /h2h with them as the opponent
async function memberHeadToHead(interaction) {
  const player = linkedPlayer(interaction.user.id);
  if (!player) return replyEphemeral(interaction, t('Connect Discord on start.gg, then look up your profile with `/profile player:`.'));
  const opponent = await memberPlayer(interaction, { defer: () => interaction.deferReply() });
  if (!opponent) return;
  if (opponent.userId === player.userId) return answer(interaction, t('That\'s your own start.gg.'));
  return headToHeadReport(interaction, { player, opponent, verbose: false, melee: false });
}

// Apps > Scout them, the same as /scout on them. just for whoever asked, like /scout
async function memberScout(interaction) {
  const opponent = await memberPlayer(interaction, { defer: () => interaction.deferReply({ flags: MessageFlags.Ephemeral }) });
  if (!opponent) return;
  const player = await verifiedCaller(interaction.user.id);
  if (!player) return answer(interaction, notLinked());
  if (player.playerId === opponent.playerId) return answer(interaction, t('That\'s your own start.gg.'));
  return scoutReport(interaction, { player, opponent, verbose: false, melee: false });
}

export {
  notLinked, matchup, scout, scoutReport, headToHead, headToHeadReport, predict, predictReport, oddsWithSlippi, memberHeadToHead, memberScout,
};
