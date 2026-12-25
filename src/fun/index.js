import { MessageFlags } from 'discord.js';
import * as embeds from '../embeds/index.js';
import { t } from '../i18n/index.js';
import sm4sh from './sm4sh.js';
import melee from './melee.js';
import ult from './ult.js';
import smash64 from './smash64.js';
import brawl from './brawl.js';
import pplus from './pplus.js';
import { bills, sabres } from './sports.js';
import { messageSettings } from '../message-settings.js';

// release order, with project+ after the official games
export const funCommands = Object.fromEntries([smash64, melee, brawl, sm4sh, ult, pplus, bills, sabres].map((fun) => [fun.name, fun]));

// a server picked a language, so the posts made ahead follow it. team commands only translate their titles when shown
export function switchFunLanguage(lang) {
  for (const fun of Object.values(funCommands)) fun.useLanguage?.(lang);
}

export function warmFunPosts() {
  for (const fun of Object.values(funCommands)) fun.warmPosts?.();
}

// the website's clear button: the paid-for meme posts waiting go, and fresh ones get made. the team photo queues
// have no Claude posts in them, so they keep theirs
export function clearFunPosts() {
  for (const fun of Object.values(funCommands)) fun.clearQueue?.();
}

// the fun posts each server, or DM for the team commands, had lately: { userId, at }, newest last. kept in memory, since
// a restart forgetting them only lets one extra post through
const recent = new Map();
export const forgetFunPosts = () => recent.clear();

// takes this person's turn and returns 0, or returns when they can post, in unix seconds. it decides and saves
// before anything waits, so two commands at once can't both get the last slot
export function takeTurn(place, userId, { user, server, minute }, now = Date.now() / 1000) {
  const longest = Math.max(user, server, 60);
  for (const [key, posts] of recent) if (posts.at(-1).at <= now - 3600) recent.delete(key);
  const posts = (recent.get(place) ?? []).filter(({ at }) => at > now - longest);
  const free = Math.max(
    (posts.findLast((each) => each.userId === userId)?.at ?? 0) + user,
    (posts.at(-1)?.at ?? 0) + server,
    minute ? (posts.at(-minute)?.at ?? 0) + 60 : 0,
  );
  if (free > now) return Math.ceil(free);
  recent.set(place, [...posts, { userId, at: now }]);
  return 0;
}

export async function post(interaction, fun) {
  // the owner's page only previews them
  const free = !interaction.master && takeTurn(interaction.guildId ?? interaction.channelId, interaction.user.id, messageSettings().funLimits);
  if (free) return interaction.reply({ content: t`Fun posts are taking a breather. Try again <t:${free}:R>.`, flags: MessageFlags.Ephemeral });
  if (!fun.enabled) return interaction.reply(t(fun.line));

  await interaction.deferReply();
  try {
    const content = await fun.takePost();
    const reply = fun.format?.(content) ?? { embeds: [embeds.fun(fun.name, t(fun.line), content)], files: [content.image] };
    // claude and wiki text are quoted material, so they never get to ping
    await interaction.editReply({ ...reply, allowedMentions: { parse: [] } });
  } catch (err) {
    // a source is down, so fall back to the line
    console.error(`${fun.name} failed:`, err.message);
    await interaction.editReply(t(fun.line));
  }
}
