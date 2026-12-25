import { randomFact } from '../buffalo/boards.js';
import * as embeds from '../embeds/index.js';
import { messageSettings } from '../message-settings.js';
import { periodRange } from '../stats/reports.js';
import * as startgg from '../startgg/index.js';
import { state } from '../store.js';
import { DAY, secondsNow } from '../time.js';
import { regDeadline } from '../tracker/index.js';
import { keptPromises } from './lookup-cache.js';
import { PICKABLE_GAMES } from './options.js';
import { sendEmbeds } from './replies.js';

// commands about Buffalo as a whole. all but /today read the brackets saved with the bot, so they never wait on start.gg

const randomStat = (interaction) => sendEmbeds(interaction, embeds.randomStat(randomFact()));

// one search for everyone who asks within 5 minutes
const nearby = keptPromises(5, 1);
const CLOSING_DAYS = 3;

async function today(interaction) {
  await interaction.deferReply();
  const found = await nearby('buffalo', () => startgg.findUpcomingTournaments({ gameIds: PICKABLE_GAMES.map(({ id }) => id) }));
  const now = secondsNow();
  const { since, until } = periodRange('today', messageSettings().timezone, now);
  // start.gg stops calling one upcoming once it starts, so today's come from the ones the bot follows too
  const following = Object.values(state.tournaments);
  // the search has no ids, so it's the link that says which ones got archived
  const archived = new Set(following.filter(({ archivedAt }) => archivedAt).map(({ slug }) => slug));
  // dates first, since one that just moved can still have its old date in the other list
  const upcoming = [...following, ...found].filter(({ slug, startAt }) => !archived.has(slug) && startAt >= since && startAt < now + 7 * DAY);
  const thisWeek = [...new Map(upcoming.map((one) => [one.slug, one])).values()].sort((a, b) => a.startAt - b.startAt);
  const later = thisWeek.filter(({ startAt }) => startAt >= until);
  const closesSoon = (one) => {
    if (!one.isRegistrationOpen || !one.registrationClosesAt) return false;
    return regDeadline(one) > now && regDeadline(one) < now + CLOSING_DAYS * DAY;
  };
  return sendEmbeds(interaction, embeds.today({
    today: thisWeek.filter(({ startAt }) => startAt < until),
    closing: later.filter(closesSoon).map((one) => ({ ...one, registrationClosesAt: regDeadline(one) })),
    week: later.filter((one) => !closesSoon(one)),
  }));
}

export { randomStat, today };
