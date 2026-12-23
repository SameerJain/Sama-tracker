import { escapeMarkdown } from 'discord.js';
import { startggUrl } from '../startgg/index.js';
import { secondsNow } from '../time.js';
import { baseEmbed, colors, t, thumbnail } from './shared.js';
import { locationText } from './tournaments.js';

const registerUrl = (tournament) => startggUrl(`${tournament.slug}/register`);
const imageOf = (tournament, type) => tournament.images?.find((image) => image.type === type)?.url;
const isPast = (seconds) => seconds <= secondsNow();

// a big picture so a reminder stands out: the banner with the logo beside it, or the logo alone
function withBanner(embed, tournament) {
  const banner = imageOf(tournament, 'banner');
  const logo = imageOf(tournament, 'profile');
  if (banner ?? logo) embed.setImage(banner ?? logo);
  return banner ? thumbnail(embed, logo) : embed;
}

export function regReminder(tournament, deadline, lastCall) {
  const register = registerUrl(tournament);
  const closesFirst = deadline < tournament.startAt;
  // a late post reads wrong in present tense, like closes 21 hours ago
  const closed = isPast(deadline);

  let head = t('Starts');
  if (closesFirst) head = closed ? t('Registration closed') : t('Registration closes');
  const lines = [`## ${head} <t:${deadline}:R>`];
  if (closesFirst) lines.push(t`**${closed ? t('Closed') : t('Closes')}:** <t:${deadline}:F>`);
  lines.push(t`**Starts:** <t:${tournament.startAt}:F>`, t`**Location:** ${locationText(tournament)}`);
  if (tournament.numAttendees) lines.push(t`**Registered so far:** ${tournament.numAttendees}`);
  lines.push('', t`**[Register on start.gg](${register})**`);

  const embed = baseEmbed(lastCall ? colors.reg : colors.regEarly)
    .setAuthor({ name: lastCall ? t('Last call to register') : t('Registration reminder') })
    .setTitle(t`Registration reminder · ${escapeMarkdown(tournament.name)}`.slice(0, 256))
    .setURL(register)
    .setDescription(lines.join('\n'));
  return withBanner(embed, tournament);
}

// DM 1 hour before the start, with the same picture, link and location as the reg reminder. once the start time
// passes it reads in past tense, which is what the DM gets edited to when the tournament starts
export function startReminder(tournament) {
  const { startAt, numAttendees } = tournament;
  const page = startggUrl(tournament.slug);
  const name = escapeMarkdown(tournament.name);
  const started = isPast(startAt);
  const lines = started
    ? [t`## Started <t:${startAt}:R>`, t`**Started:** <t:${startAt}:F>`]
    : [t`## Starts <t:${startAt}:R>`, t`**Starts:** <t:${startAt}:F>`];
  lines.push(t`**Location:** ${locationText(tournament)}`);
  if (numAttendees) lines.push(started ? t`**Registered:** ${numAttendees}` : t`**Registered so far:** ${numAttendees}`);
  lines.push('', t`**[Tournament page on start.gg](${page})**`);
  if (!started && tournament.isRegistrationOpen !== false) lines.push(t`**[Register on start.gg](${registerUrl(tournament)})**`);

  // a reminder like the reg ones, not a live card
  const embed = baseEmbed(colors.regEarly)
    .setAuthor({ name: started ? t('Tournament started') : t('Tournament starts soon') })
    .setTitle((started ? t`Started · ${name}` : t`Starts soon · ${name}`).slice(0, 256))
    .setURL(page)
    .setDescription(lines.join('\n'));
  return withBanner(embed, tournament);
}

const WARNINGS = [
  'This is your official warning',
  'The registration police have been notified',
  'No reg, no bracket',
  'The bracket isn\'t waiting for you',
  'Registration won\'t wait for you',
  'Registration closes with or without you',
  'The bracket moves on without you',
  'Your seat isn\'t saved yet',
  'Don\'t sit this one out',
  'Your friend sent this warning',
  'Someone thinks you forgot to reg',
  'The clock is ticking on reg',
  'Don\'t let the cap fill without you',
  'Bracket starts with or without you',
  'Don\'t be that guy',
  'Bruh wya',
  'You don\'t have top player privilege to reg late',
  'reg now and you won\'t be seeded against steve',
  'reg u fool',
];

// /registration-warn, for someone whose discord isn't on any registration for it
export function regWarning(tournament, deadline) {
  const register = registerUrl(tournament);
  const lines = [
    t`**NOT REGISTERED YET!!!!** Registration closes <t:${deadline}:R>.`,
    '',
    t`**[Register on start.gg](${register})**`,
  ];
  const embed = baseEmbed(colors.reg)
    .setAuthor({ name: t(WARNINGS[Math.floor(Math.random() * WARNINGS.length)]) })
    .setTitle(escapeMarkdown(tournament.name))
    .setURL(register)
    .setDescription(lines.join('\n'));
  return thumbnail(embed, imageOf(tournament, 'profile'));
}
