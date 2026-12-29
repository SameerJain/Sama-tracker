import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { state } from '../store.js';
import { periodSummary } from '../stats/reports.js';
import { DAY, secondsNow } from '../time.js';
import { t } from '../i18n/index.js';
import { characterHistory, doublesEvents, doublesHistory, eventHistory, lifetimeHistory, statsHistory } from './history.js';
import { statPlayer } from './people.js';
import { replyEphemeral, sendEmbeds, withCountdown } from './replies.js';
import { buttonRow, fullReport } from './report-buttons.js';
import { allMelee, filterOptions, onlyMelee, reportOptions, scoped } from './report-options.js';
import { slippiLookup } from './slippi-lookup.js';
import { escapeMarkdown } from '../format.js';

// the reports about one player: /stats, /doubles and /progress

// the short /doubles window, the same as /stats
const DOUBLES_SETS = 30;

// /progress compares the last two of these, verbose lists this many as a trend
const PROGRESS_DAYS = 30;
const TREND_PERIODS = 6;

async function progress(interaction) {
  const player = await statPlayer(interaction);
  if (!player) return null;

  if (!interaction.deferred) await interaction.deferReply();
  return progressReport(interaction, { player, ...reportOptions(interaction) });
}

async function progressReport(interaction, { player, verbose, melee }) {
  const only = onlyMelee(melee);
  const now = secondsNow();
  const span = PROGRESS_DAYS * DAY;
  const ranked = slippiLookup([player], melee);
  // newest first, the first two get compared
  const periods = Array.from({ length: verbose ? TREND_PERIODS : 2 }, (_, i) => ({ since: now - (i + 1) * span, until: now - i * span }));
  const [sets, events, characterSets] = await withCountdown(interaction, t`Going through ${escapeMarkdown(player.tag)}'s sets`, Promise.all([
    startgg.getPeriodHistory(player.playerId, periods.at(-1).since, now),
    eventHistory(player.userId),
    // the rest still says plenty without characters, so start.gg failing here doesn't sink it
    verbose ? characterHistory(player.playerId).catch(() => null) : null,
  ]));
  const played = only(sets);
  const finishes = only(events);
  for (const period of periods) period.summary = periodSummary(player, played, finishes, period.since, period.until);
  // no Full report button, verbose:True is the way to the longer one
  const cards = embeds.progress(player, periods, { verbose, characterSets: characterSets && only(characterSets), melee });
  return sendEmbeds(interaction, embeds.withSlippi(cards, [player], await ranked(allMelee(melee, sets, events)), { seasons: true }));
}

async function stats(interaction) {
  // before the player, since a typed link gets looked up after the defer, and this answers privately
  const filters = filterOptions(interaction);
  if (filters.error) return replyEphemeral(interaction, filters.error);
  const player = await statPlayer(interaction);
  if (!player) return null;

  if (!interaction.deferred) await interaction.deferReply();
  return statsReport(interaction, { player, ...reportOptions(interaction), ...filters });
}

async function statsReport(interaction, { player, verbose, melee, since, venue, sinceText }) {
  const scope = scoped({ melee, since, venue });
  const options = { melee, filters: scope.filters };
  const ranked = slippiLookup([player], melee);
  const { standings, sets } = await statsHistory(player.playerId, { videogameId: melee ? startgg.MELEE : undefined, since, venue });
  const profiles = await ranked(allMelee(melee, standings, sets));
  const placings = scope.events(standings);
  const played = scope.sets(sets);
  const [recent] = embeds.withSlippi([embeds.stats(player, placings, played, options)], [player], profiles);
  if (!verbose) {
    // nothing recent on start.gg means nothing older either
    const more = placings.length || played.length ? buttonRow(fullReport('stats', { player, melee, since: sinceText, venue })) : [];
    return sendEmbeds(interaction, [recent], more);
  }
  // show the recent card while the lifetime report loads
  const [events, history] = await withCountdown(interaction, t('Lifetime report on its way'),
    Promise.all([eventHistory(player.userId, since), lifetimeHistory(player.playerId, since)]), [recent]);
  const lifetime = embeds.lifetimeStats(player, scope.events(events), scope.sets(history), state.players, options);
  return sendEmbeds(interaction, embeds.withSlippi(lifetime, [player], profiles));
}

async function doubles(interaction) {
  const player = await statPlayer(interaction);
  if (!player) return null;

  if (!interaction.deferred) await interaction.deferReply();
  return doublesReport(interaction, { player, ...reportOptions(interaction) });
}

// the short window's sets, then the events they came from, which is how doubles placements get found.
// Slippi ranked is singles, so melee only filters
async function doublesLookup(player, { verbose, melee }) {
  const all = onlyMelee(melee)(await doublesHistory(player.playerId, { verbose, melee }));
  const sets = verbose ? all : all.slice(0, DOUBLES_SETS);
  const events = await doublesEvents(player, [...new Set(sets.map((set) => set.event.id).filter(Boolean))]);
  return { sets, events };
}

async function doublesReport(interaction, { player, verbose, melee }) {
  const doing = t`Going through ${escapeMarkdown(player.tag)}'s doubles`;
  const recent = await withCountdown(interaction, doing, doublesLookup(player, { verbose: false, melee }));
  const quick = embeds.doubles(player, recent.sets, recent.events, { melee });
  if (!verbose) {
    // nothing recent on start.gg means nothing older either
    const more = recent.sets.length || recent.events.length ? buttonRow(fullReport('doubles', { player, melee })) : [];
    return sendEmbeds(interaction, [quick], more);
  }
  // the short card shows while the rest loads
  const full = await withCountdown(interaction, t('Full doubles report on its way'), doublesLookup(player, { verbose, melee }), [quick]);
  return sendEmbeds(interaction, embeds.doublesReport(player, full.sets, full.events, { melee }));
}

export { progress, progressReport, stats, statsReport, doubles, doublesReport };
