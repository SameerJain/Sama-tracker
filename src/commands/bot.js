import { hostname } from 'node:os';
import * as startgg from '../startgg/index.js';
import * as embeds from '../embeds/index.js';
import { askSmash } from '../ai/ask.js';
import { logAskHistory } from '../ai/ask-history.js';
import { countQuestion, countSamAiQuestion } from '../ai/daily-limit.js';
import { askSamAi, SAM_AI } from '../ai/samai.js';
import { switchedOn } from '../message-settings.js';
import { state } from '../store.js';
import { deployedAt, health } from '../tracker/index.js';
import { t } from '../i18n/index.js';
import { NO_PINGS, answer, replyEphemeral, replyInParts, sendEmbeds } from './replies.js';
import { flag } from './shared.js';

// the commands about the bot itself, and the two that put a question to an AI

export function status(interaction) {
  const tournaments = Object.values(state.tournaments).filter((tournament) => tournament.tracked && !tournament.resultsPosted);
  const info = {
    ...health,
    // only off the server, to spot a copy running somewhere it shouldn't. the server's is a random container id
    host: process.env.RAILWAY_ENVIRONMENT_NAME ? null : hostname(),
    deployedAt: deployedAt(),
    deployMessage: state.deploy?.message,
    avatar: interaction.client.user.displayAvatarURL(),
    players: Object.keys(state.players).length,
    slippi: Object.keys(state.slippi).length,
    tournaments: tournaments.length,
    queued: startgg.queueLength(),
    startggDownSince: startgg.startggDownSince(),
    billsOn: switchedOn('bills'),
    sabresOn: switchedOn('sabres'),
    killed: Boolean(state.emergency?.killed),
  };
  return interaction.reply({ embeds: [embeds.status(info)], ...NO_PINGS });
}

// just the picture, as big as discord has it
export async function viewPfp(interaction) {
  const url = interaction.client.user.displayAvatarURL({ extension: 'png', size: 4096 });
  await interaction.deferReply();
  await interaction.editReply({ files: [{ attachment: url, name: `pfp.${new URL(url).pathname.split('.').pop()}` }] });
}

export async function samAi(interaction) {
  // just the site, so nothing typed goes to sam.ai
  if (flag(interaction, 'link')) return replyEphemeral(interaction, t`Talk to sam.ai here: ${SAM_AI}`);
  const prompt = (interaction.options.getString('prompt') ?? '').trim().slice(0, 4000);
  const image = interaction.options.getAttachment?.('image') ?? null;
  // a discord attachment that isn't a picture can't go to sam.ai, which only takes images
  if (image && !(image.contentType ?? '').startsWith('image/')) {
    return replyEphemeral(interaction, t('That doesn\'t look like a picture. Pick an image file.'));
  }
  if (!prompt && !image) return replyEphemeral(interaction, t('Ask something, or add a picture.'));
  const noMore = countQuestion(interaction);
  if (noMore) return replyEphemeral(interaction, noMore);
  const samAiOut = countSamAiQuestion(interaction);
  if (samAiOut) return replyEphemeral(interaction, samAiOut);
  await interaction.deferReply();
  const said = await askSamAi(prompt, interaction.id, undefined, image?.url);
  await sendEmbeds(interaction, embeds.samAi(prompt, said, image?.url));
}

// /ask-me: the Smash helper as plain text, from Buffalo stats, start.gg links and supermajor.gg
export async function askMe(interaction) {
  const { guildId, channelId, user } = interaction;
  const question = interaction.options.getString('prompt', true).trim().slice(0, 2000);
  if (!question) return replyEphemeral(interaction, t('Ask something, like "how often did Tea attend" or "how do I beat Snake".'));
  const noMore = countQuestion(interaction);
  if (noMore) return replyEphemeral(interaction, noMore);
  await interaction.deferReply();
  const said = await askSmash(question, {
    scope: `${guildId}:${user.id}`,
    contextKey: `${guildId}:${user.id}:${channelId ?? ''}`,
    onStatus: (content) => answer(interaction, content),
  });
  await replyInParts(interaction, said.split('\n'));
  if (!interaction.master) logAskHistory({ kind: 'ask-me', question, answer: said, by: user.id, name: user.displayName ?? user.username });
}
