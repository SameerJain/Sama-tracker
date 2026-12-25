import { FOOTER, baseEmbed, colors, withSections } from '../embeds/shared.js';
import { SWITCHES, commandsOn, messageSettings, switchedOn } from '../message-settings.js';
import { t } from '../i18n/index.js';
import { SUPPORT, publicSite } from '../master/guard.js';
import { availableCommands, commandList } from './definitions.js';

// the picker only has these games' catchphrases, which don't say what you get
const funLines = () => ({
  64: t('A 64 old head who says 64 did it first'),
  melee: t('A Melee purist with a take'),
  brawl: t('The last person still defending Brawl'),
  sm4sh: t('A love letter to Smash 4'),
  ult: t('An Ultimate player who hates Ultimate'),
  pplus: t('A Project+ player who wants you on netplay'),
});

// a line each, the first sentence of what Discord's picker says, so the two can't drift apart
function commandSections(full) {
  const fun = funLines();
  const shown = commandList(availableCommands()).filter(({ name }) => full || !name.startsWith('t-o ') || name === 't-o auto-posts');
  return [...Map.groupBy(shown, ({ area }) => area)].map(([area, commands]) => [
    `### ${t(area)}`,
    ...commands.map(({ name, description }) => `**/${name}** ${fun[name] ?? t(description).split('. ')[0]}`),
  ]);
}

function optionLines() {
  const { statReplies } = messageSettings();
  return [
    `### ${t('Options on stat commands')}`,
    t('**verbose:True** The longer report'),
    t('**melee:True** Only Melee, with Slippi ranks'),
    t('**since:2026-01-01** Only sets since that date'),
    t('**venue:** Only online or only offline tournaments'),
    t('**user:** Pick a server member instead of typing a name'),
    statReplies === 'both' ? t('**private:True** Only you see the answer')
      : statReplies === 'private' ? t('-# Stat replies here are private.') : t('-# Stat replies here are public. `/scout` and `/run` stay private.'),
    t('-# Player boxes also take a start.gg link. Long-press someone, then Apps, for **H2H with me** and **Scout them**'),
  ];
}

function postLines() {
  const on = Object.entries(SWITCHES).filter(([type]) => switchedOn(type));
  const lines = on.map(([, { label, about }]) => `**${t(label)}** ${t(about)}`);
  if (switchedOn('backOnline')) lines.push(t('**Back online** How long the bot was down, after 10 minutes or more'));
  return lines.length ? [`### ${t('Automatic posts')}`, ...lines] : [];
}

const links = (site) => t`-# [Website](${site}) · [Support server](${SUPPORT}) · [Privacy](${site}/privacy)`;

// /help in a DM or group chat, where there's no server to go by
export function aboutBot() {
  const site = publicSite();
  const lines = [t('I follow Smash players and tournaments on start.gg and post their results in your server, with stats, match calls and reminders.')];
  lines.push(site ? t`Add me to a server: ${site}` : t('I work in servers. Run `/help` in one I\'m in to see what I do there.'));
  return withSections(baseEmbed(colors.brand, FOOTER).setTitle(t('Sama-tracker')), [lines, ...(site ? [[links(site)]] : [])]);
}

// /help. full adds every /t-o command, the options and what posts on its own. the README has the rest. next is what a
// server that isn't set up yet has to do first
export function help(full = false, next = null) {
  const sections = commandSections(full);
  if (next) sections.unshift([`### ${t('Start here')}`, next]);
  if (full) sections.push(...(commandsOn('stats') ? [optionLines()] : []), postLines());
  else sections.push([availableCommands().some(({ name }) => name === 't-o') ? t('-# `/help verbose:True` adds the TO commands, options and automatic posts') : t('-# `/help verbose:True` adds the options and automatic posts')]);
  const site = publicSite();
  if (site) sections.push([links(site)]);
  return withSections(baseEmbed(colors.brand, FOOTER).setTitle(t('Sama-tracker')), sections);
}
