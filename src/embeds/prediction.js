import { startggUrl } from '../startgg/index.js';
import { FORM_SETS, chanceOf } from '../stats/odds.js';
import { STARTGG_FOOTER, OPPONENTS_SHOWN, bold, count, filterLine, percent, section, t, topText, versusCard, withLines } from './shared.js';
import { escapeMarkdown, linkText } from '../format.js';

const factorName = (key) => ({ h2h: t('Head-to-head'), common: t('Common opponents'), seeding: t('Seeding and form'), slippi: t('Slippi ranked') })[key];

// what each part counted, by the sets, opponents, brackets or rating behind it
function counted(key, n) {
  if (key === 'h2h') return count(n, 'set');
  if (key === 'common') return count(n, 'opponent');
  return key === 'seeding' ? count(n, 'bracket') : count(n, 'rating');
}

// a's odds as a whole percent. never 0 or 100, nothing's certain
export function chancePercent(odds) {
  return Math.min(99, Math.max(1, Math.round(odds.chance * 100)));
}

// common opponents both played, the ones with the most sets between them first
export function commonOpponentLines(odds, tagA, tagB) {
  const played = ({ a: x, b: y }) => x.total + y.total;
  return odds.common.opponents.toSorted((x, y) => played(y) - played(x)).slice(0, OPPONENTS_SHOWN)
    .map(({ name, a: x, b: y }) => `${bold(name)}: ${tagA} ${x.wins}-${x.total - x.wins} · ${tagB} ${y.wins}-${y.total - y.wins}`);
}

// a bar for a share 0-1, 10 blocks wide. higher means it counted more
export function shareBar(share) {
  const filled = Math.min(10, Math.max(0, Math.round(share * 10)));
  return `${'█'.repeat(filled)}${'░'.repeat(10 - filled)}`;
}

// full is /predict verbose: how much each part counted, with bars and what each had to go on, what it says on
// its own, how sure the model is, and what's behind it all. filters only narrowed the sets behind the odds,
// so the card names them on its small line
export function prediction(a, b, odds, full, filters = {}) {
  const chanceA = chancePercent(odds);
  const title = `${escapeMarkdown(a.tag)} ${chanceA}% · ${100 - chanceA}% ${escapeMarkdown(b.tag)}`;
  const embed = versusCard(a, b, title, { melee: odds.game === 'Melee', footer: `${STARTGG_FOOTER} · ${odds.game}` });
  const tags = [bold(a.tag), bold(b.tag)];
  // slippi only shows on a melee:True report
  const withSlippi = Boolean(filters.melee);
  const lines = summaryLines(odds, tags, withSlippi);
  if (full) {
    section(lines, t('How it adds up'), factorLines(odds, tags, withSlippi));
    section(lines, t('How sure it is'), sureLines(odds, tags));
    addDetails(lines, odds, tags, withSlippi);
  }
  const line = filterLine(filters);
  if (line) lines.push(line);
  return full ? withLines(embed, lines) : [embed.setDescription(lines.join('\n'))];
}

// the short card, which the longer one starts from
function summaryLines(odds, [tagA, tagB], withSlippi) {
  const { h2h, common, seeding, level, form, slippi } = odds;
  const lines = [];

  const losses = h2h.total - h2h.wins;
  if (!h2h.total) lines.push(t('**Head-to-head:** never played, so it comes down to the rest'));
  else if (h2h.wins === losses) lines.push(t`**Head-to-head:** even at ${h2h.wins}-${losses}`);
  else if (h2h.wins > losses) lines.push(t`**Head-to-head:** ${tagA} leads ${h2h.wins}-${losses}`);
  else lines.push(t`**Head-to-head:** ${tagB} leads ${losses}-${h2h.wins}`);

  if (common.total) {
    // equal records against someone count for neither, so the rest get named
    const even = common.total - common.better - common.worse;
    const rest = even ? t`, even against the other ${even}` : '';
    lines.push(t`**Common opponents:** ${common.total} shared. ${tagA} did better against ${common.better}, ${tagB} against ${common.worse}${rest}`);
  }
  if (seeding.total) {
    const aLeads = seeding.ratio >= 1;
    const [leader, trailing] = aLeads ? [tagA, tagB] : [tagB, tagA];
    // the trailing player's average seed number over the leader's
    const times = aLeads ? seeding.ratio : 1 / seeding.ratio;
    const by = times < 1.15
      ? t('their average seed numbers were about the same')
      : t`${trailing}'s average seed number was ${times.toFixed(1)}x ${leader}'s`;
    const better = aLeads ? seeding.higher : seeding.lower;
    lines.push(t`**Seeding:** ${leader} got the better seed in ${better} of ${seeding.total} shared brackets, ${by}`);
  } else if (level.a && level.b) {
    lines.push(t`**Usual seed:** ${tagA} ${topText(level.a.share)} of their brackets · ${tagB} ${topText(level.b.share)}`);
  }
  if (withSlippi && slippi) {
    const rank = (name, rating) => `${escapeMarkdown(name)} ${rating.toFixed(1)}`;
    lines.push(t`**Slippi ranked:** ${tagA} ${rank(slippi.aRank, slippi.aRating)} · ${tagB} ${rank(slippi.bRank, slippi.bRating)}`);
  }
  lines.push(t`**Form, last ${FORM_SETS} sets:** ${formText(tagA, form.a)} · ${formText(tagB, form.b)}`);
  return lines;
}

// 28-12 in seeded sets, seeding expected 24-16. just the record if none of their sets were seeded
function formText(tag, { wins, total, seededWins, seeded, expected }) {
  if (!seeded) return `${tag} ${wins}-${total - wins}`;
  const said = Math.round(expected);
  return t`${tag} ${seededWins}-${seeded - seededWins} in seeded sets, seeding expected ${said}-${seeded - said}`;
}

function factorLines(odds, [tagA, tagB], withSlippi) {
  const weight = (share) => `${shareBar(share)} ${percent(share, 1)}`;
  const lines = odds.factors.filter(({ key }) => withSlippi || key !== 'slippi').map(({ key, n, share, chance }) => {
    if (!n) return t`**${factorName(key)}:** nothing to go on, so it doesn't count`;
    const lean = Math.round(chance * 100);
    let says = t('even');
    if (lean > 50) says = `${tagA} ${lean}%`;
    if (lean < 50) says = `${tagB} ${100 - lean}%`;
    return t`**${factorName(key)}:** ${weight(share)} · on its own, ${says} (${counted(key, n)})`;
  });
  return [...lines, t`**Starting from even:** ${weight(odds.prior)}, so the less there is to go on, the closer it stays to 50%`];
}

// the odds before and after the model's doubt pulls them toward even, plus what the short lines leave out
function sureLines(odds, [tagA, tagB]) {
  const { gap, variance, form, level, seeding, slippi } = odds;
  const certain = chancePercent({ chance: chanceOf(gap, 0) });
  const lines = [
    t`**If the evidence were certain:** ${tagA} ${certain}%. How thin or mixed it is brings that to ${chancePercent(odds)}%`,
    t`-# The gap is ${gap.toFixed(2)} in log-odds, give or take ${Math.sqrt(variance).toFixed(2)}`,
  ];
  // the form line above already shows these when neither had a seeded set
  if (form.a.seeded || form.b.seeded) {
    const record = ({ wins, total }) => `${wins}-${total - wins}`;
    lines.push(t`**Last ${FORM_SETS} sets, seeded or not:** ${tagA} ${record(form.a)} · ${tagB} ${record(form.b)}`);
  }
  if (seeding.total && level.a && level.b) {
    const usual = ({ share, brackets }) => t`${topText(share)} over ${count(brackets, 'bracket')}`;
    lines.push(t`**Usual seed:** ${tagA} ${usual(level.a)} · ${tagB} ${usual(level.b)}`);
  }
  if (slippi) lines.push(t`**Slippi gap:** ${Math.abs(slippi.diff).toFixed(1)} rating points`);
  return lines;
}

// what's behind the odds
function addDetails(lines, odds, [tagA, tagB], withSlippi) {
  section(lines, t('Common opponents'), commonOpponentLines(odds, tagA, tagB));
  section(lines, t('Shared brackets'), odds.seeding.brackets.slice(0, OPPONENTS_SHOWN)
    .map(({ slug, name, a: x, b: y }) => t`[${linkText(name)}](${startggUrl(slug)}) · ${tagA} seed ${x} · ${tagB} seed ${y}`));
  // seedEdge is an estimate that starts at 67% and moves with their seeded sets, not a count of what happened
  const game = escapeMarkdown(odds.game);
  const basis = odds.seededSets
    ? t`Going by the ${count(odds.seededSets, 'seeded set')} the two of them played in ${game}`
    : t`With none of their ${game} sets seeded`;
  lines.push(t`-# Newer sets count more, a year old counts half. ${basis}, when one seed number is double the other's, the player with the lower one wins about ${percent(odds.seedEdge, 1)}. That's how much seeding counts`);
  if (withSlippi && odds.slippi) lines.push(t('-# Slippi ratings are netplay Elo, so they count conservatively and only for Melee when both players are ranked'));
}
