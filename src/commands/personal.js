import * as embeds from '../embeds/index.js';
import { locale, t } from '../i18n/index.js';
import { messageSettings } from '../message-settings.js';
import { periodRange, wrappedYear } from '../stats/reports.js';
import * as startgg from '../startgg/index.js';
import { state } from '../store.js';
import { DAY, secondsNow } from '../time.js';
import { eventHistory, lifetimeHistory, setHistory } from './history.js';
import { matchup } from './matchups.js';
import { linkedPlayer, statPlayer } from './people.js';
import { replyEphemeral, sendEmbeds, withCountdown } from './replies.js';
import { scoped } from './report-options.js';
import { registeredFor } from './upcoming.js';
import { escapeMarkdown } from '../format.js';

// a card this short isn't worth a career's worth of start.gg pages. /rivals and /milestones go all the way back
const RECENT_DAYS = 90;
// two whole careers can be a hundred start.gg pages, and the same stretch for both is a fairer look anyway
const COMPARE_DAYS = 365;
// the admin side of a TO's account is in this list too, and each one costs a request to tell apart
const UPCOMING_CHECKED = 5;

// whole days, so asking twice reuses the same saved history
const daysAgo = (days) => (Math.floor(secondsNow() / DAY) - days) * DAY;

async function myStats(interaction) {
  const player = linkedPlayer(interaction.user.id);
  if (!player) return replyEphemeral(interaction, t('Connect Discord on start.gg, then look up your profile with `/profile player:`.'));
  await interaction.deferReply();
  const since = daysAgo(RECENT_DAYS);
  const scope = scoped({ since });
  const [events, sets, upcoming] = await withCountdown(interaction, t('Going through your sets'), Promise.all([
    eventHistory(player.userId, since), setHistory(player.playerId, since), registeredFor(player, { limit: UPCOMING_CHECKED }),
  ]));
  return sendEmbeds(interaction, embeds.myStats(player, scope.events(events), scope.sets(sets), upcoming, state.players));
}

// the player a command is about and what they've played, deferred and looked up. null when it answered
async function careerOf(interaction, lookups) {
  const player = await statPlayer(interaction);
  if (!player) return null;
  if (!interaction.deferred) await interaction.deferReply();
  return [player, ...await withCountdown(interaction, t`Going through ${escapeMarkdown(player.tag)}'s sets`, Promise.all(lookups(player)))];
}

async function rivals(interaction) {
  const career = await careerOf(interaction, ({ playerId }) => [lifetimeHistory(playerId)]);
  return career && sendEmbeds(interaction, embeds.rivals(...career, state.players));
}

async function milestones(interaction) {
  const career = await careerOf(interaction, ({ playerId, userId }) => [eventHistory(userId), lifetimeHistory(playerId)]);
  return career && sendEmbeds(interaction, embeds.milestones(...career));
}

async function compare(interaction) {
  const picked = await matchup(interaction);
  if (!picked) return null;
  const { player, opponent, venue } = picked;
  const since = picked.since ?? daysAgo(COMPARE_DAYS);
  const both = [player, opponent];
  const scope = scoped({ since, venue });
  const doing = t`Comparing ${escapeMarkdown(player.tag)} and ${escapeMarkdown(opponent.tag)}`;
  const [events, sets] = await withCountdown(interaction, doing, Promise.all([
    Promise.all(both.map(({ userId }) => eventHistory(userId, since))),
    Promise.all(both.map(({ playerId }) => lifetimeHistory(playerId, since))),
  ]));
  const options = { players: state.players, filters: scope.filters, now: secondsNow() };
  return sendEmbeds(interaction, embeds.compare(both, events.map(scope.events), sets.map(scope.sets), options));
}

async function wrapped(interaction) {
  const { timezone } = messageSettings();
  const period = interaction.options.getString('period') ?? wrappedYear(timezone) ?? 'last-year';
  const { since, until } = periodRange(period, timezone);
  const career = await careerOf(interaction, ({ playerId, userId }) => [
    // not the saved copy the other reports share, so a result counts as soon as start.gg has it
    startgg.getEventHistory(userId, { since }), startgg.getPeriodHistory(playerId, since, until),
  ]);
  if (!career) return null;
  const [player, events, sets] = career;
  const month = period.endsWith('month') && { month: 'long' };
  const what = new Date(since * 1000).toLocaleDateString(locale(), { timeZone: timezone, year: 'numeric', ...month });
  const inside = events.filter(({ event }) => event.startAt >= since && event.startAt < until);
  return sendEmbeds(interaction, embeds.wrapped(player, inside, sets, { what, players: state.players, ongoing: until > secondsNow() }));
}

export { compare, milestones, myStats, rivals, wrapped };
